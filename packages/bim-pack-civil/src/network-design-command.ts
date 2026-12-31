// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, draftElements, finish, guard, partTypeDefinitionSchema, refuse, TrackedReader,
  type BimElement, type ElementId, type ModelState, type PartInstance, type PortRef,
} from "@permitzip/bim-kernel";
import { END_INVERT_KEY, START_INVERT_KEY, type PackCommandDef } from "@permitzip/bim-pack/runtime";
import { CIVIL_CLASS, CIVIL_PARAM } from "./ids";
import { UTILITY_CLASS, UTILITY_PARAM } from "./utility-catalog";
import {
  listCivilNetworks, networkDesignSchema, networkMaterials, networkServices, NETWORK_TAG, NETWORK_FLOW, type NetworkDesign, type NetworkNode,
} from "./network-design";

const key = z.string().trim().min(1).max(98).refine(k => !(k in Object.prototype), "Choose another ID.");
const command = z.strictObject({
  type: z.literal("civil.save_network"), id: key, levelId: key, design: networkDesignSchema.nullable(),
  expectedRevision: z.number().int().nonnegative().optional(),
});
export type SaveNetworkCommand = z.infer<typeof command>;
declare module "@permitzip/bim-kernel/commands" {
  interface PackCommandTypes { "civil.save_network": SaveNetworkCommand }
}

export function networkCommand(id: string, levelId: string, design: NetworkDesign | null, expectedRevision?: number): SaveNetworkCommand {
  return { type: "civil.save_network", id, levelId, design, ...(expectedRevision === undefined ? {} : { expectedRevision }) };
}

const systemClass = {
  storm: CIVIL_CLASS.stormSystem, sanitary: UTILITY_CLASS.sanitarySystem, water: UTILITY_CLASS.waterSystem,
  fire_water: UTILITY_CLASS.fireWaterSystem, electric: undefined, telecom: undefined, gas: undefined,
};
const nodeId = (id: string, i: number) => asElementId(id + ":n:" + i);
const typeId = (id: string, i: number) => asElementId(id + ":t:" + i);
const pipeId = (id: string, i: number) => asElementId(id + ":p:" + i);

function nodeClass(d: NetworkDesign, i: number) {
  if (d.service === "storm") return !i ? CIVIL_CLASS.stormInlet : i === d.nodes.length - 1 ? CIVIL_CLASS.outfall : CIVIL_CLASS.manhole;
  if (d.service === "sanitary") return UTILITY_CLASS.sanitaryManhole;
  if (d.service === "water" || d.service === "fire_water") return UTILITY_CLASS.gateValve;
  return undefined;
}

/** One dedicated type per structure keeps the connector bearings and cover depth exact. */
function structure(d: NetworkDesign, i: number, id: ElementId) {
  const current = d.nodes[i];
  if (!current) refuse("invalid_value", "Missing network node.");
  const kind = nodeClass(d, i);
  const links: Record<string, PortRef> = {};
  const connectors = [];
  for (const n of [i - 1, i + 1]) {
    const other = d.nodes[n];
    if (!other) continue;
    const dx = other.xMm - current.xMm, dy = other.yMm - current.yMm;
    const len = Math.hypot(dx, dy);
    const port = n > i ? "out" : "in";
    links[port] = { elementId: pipeId(id, Math.min(i, n)), port: n > i ? "start" : "end" };
    connectors.push({ id: port, label: port, domain: "pipe", systemKind: networkServices[d.service], shape: "none",
      position: [0, 0, d.diameterMm / 2], direction: [dx / len, dy / len, 0], flowDirection: "bidirectional" });
  }
  const radius = Math.max(d.service === "storm" || d.service === "sanitary" ? 450 : 160, d.diameterMm * .75);
  const height = current.rimMm - current.invertMm;
  const definition = partTypeDefinitionSchema.parse({
    familyName: kind ?? "Utility access", typeName: current.name, category: "pipe_accessory",
    typeParams: [], typeValues: {}, instanceParams: [], connectors, tagFields: [],
    geometry: [{ kind: "cylinder", axis: "z", radius, height, center: [0, 0, height / 2] }],
    symbol: [{ kind: "circle", center: [0, 0], radius }], source: { kind: "builtin", libraryVersion: "civil-linear-v1" },
  });
  return { definition, links, radius, kind };
}

/** Protect connected, shared and independently revised components against silent replacement. */
function owned(model: ModelState, id: ElementId, levelId: ElementId, revision?: number) {
  const prior = model.elements[id];
  const members = new Set<ElementId>();
  if (!prior && revision === undefined) return members;
  if (revision === undefined) refuse("already_exists", "Choose a new network ID.", [id]);
  if (revision !== model.revision || !prior) refuse("invalid_value", "The model has changed. Reopen the network.", [id]);
  const saved = listCivilNetworks(model).find(n => n.id === id);
  if (!saved?.design || saved.levelId !== levelId) refuse("invalid_value", "Only an intact linear network can be revised on its own level.", [id]);
  members.add(id);
  for (const [i, node] of saved.nodes.entries()) {
    const part = model.elements[node.id], type = model.elements[typeId(id, i)];
    if (part?.kind !== "part" || part.typeId !== type?.id || type.kind !== "part_type" || part.levelId !== levelId ||
        part.values[NETWORK_TAG] !== id || type.definition.source?.kind !== "builtin" ||
        Object.keys(part.links ?? {}).length !== (!i || i === saved.nodes.length - 1 ? 1 : 2)) {
      refuse("invalid_value", "This network has modified or shared structures. Edit the individual components in BIM.", [id]);
    }
    members.add(part.id);
    members.add(type.id);
  }
  for (const pipe of saved.pipes) {
    const run = model.elements[pipe.id];
    if (run?.kind !== "run_segment" || run.branches.length || run.levelId !== levelId || run.values?.[NETWORK_TAG] !== id) {
      refuse("invalid_value", "This network has branch connections or modified runs.", [id]);
    }
    members.add(run.id);
  }
  for (const e of Object.values(model.elements)) {
    if (members.has(e.id)) continue;
    if ((e.kind === "part" && members.has(e.typeId)) || ((e.kind === "run_segment" || e.kind === "run_fitting") && e.systemId === id)) {
      refuse("invalid_value", "Another component uses this network or its structure types.", [id, e.id]);
    }
  }
  return members;
}

export const SAVE_NETWORK_COMMAND: PackCommandDef = {
  type: "civil.save_network", schema: command,
  execute(model, input) {
    return guard(() => {
      const parsed = command.safeParse(input);
      if (!parsed.success) refuse("invalid_value", parsed.error.issues[0]?.message ?? "Invalid network.");
      const { design: d, expectedRevision } = parsed.data;
      const id = asElementId(parsed.data.id), levelId = asElementId(parsed.data.levelId);
      const reader = new TrackedReader(model);
      const level = reader.get(levelId);
      if (level.kind !== "level") refuse("wrong_kind", "Choose the site level for the network.", [levelId]);
      const working = draftElements(model.elements);
      const old = owned(model, id, levelId, expectedRevision);
      for (const member of old) reader.get(member);
      if (!d && !old.size) refuse("invalid_value", "Choose a saved network to remove.", [id]);
      const touched: ElementId[] = [];
      function write(record: BimElement) {
        const prior = reader.find(record.id);
        if (prior && !old.has(record.id)) refuse("already_exists", "A network component ID is in use.", [record.id]);
        old.delete(record.id);
        working[record.id] = record;
        touched.push(record.id);
      }
      if (d) {
        const base = { version: 0, authoredRev: {}, partition: { level: level.name, zone: "Z1", discipline: "civil" } };
        const original = working[id];
        const values = { ...original?.kind === "mep_system" ? original.values : {}, [NETWORK_TAG]: "linear-v1",
          [NETWORK_FLOW]: d.flowLps ?? 0, [UTILITY_PARAM.minCover]: d.minCoverMm ?? 0 };
        write({ ...base, ...original?.kind === "mep_system" ? original : {}, id, kind: "mep_system", domain: "pipe",
          name: d.name, systemKind: networkServices[d.service], classId: systemClass[d.service], values });
        const centre = (p: NetworkNode) => ({ x: p.xMm, y: p.yMm, z: p.invertMm + d.diameterMm / 2 - level.elevationMm });
        for (const [i, p] of d.nodes.entries()) {
          const { definition, kind, radius, links } = structure(d, i, id);
          const tid = typeId(id, i), nid = nodeId(id, i);
          const part = working[nid], type = working[tid];
          write({ version: 0, authoredRev: {}, ...type?.kind === "part_type" ? type : {}, id: tid, kind: "part_type", definition });
          const node: PartInstance = { ...base, ...part?.kind === "part" ? part : {}, id: nid, kind: "part", typeId: tid, levelId,
            position: { x: p.xMm, y: p.yMm }, offsetMm: p.invertMm - level.elevationMm, mark: p.name, rotationDeg: 0,
            classId: kind, links, values: { ...part?.kind === "part" ? part.values : {}, [NETWORK_TAG]: id, [CIVIL_PARAM.rimElevation]: p.rimMm,
              [CIVIL_PARAM.invertElevation]: p.invertMm, "civil.structure_diameter_mm": 2 * radius } };
          write(node);
          const next = d.nodes[i + 1];
          if (!next) continue;
          const pid = pipeId(id, i), pipe = working[pid];
          write({ ...base, ...pipe?.kind === "run_segment" ? pipe : {}, id: pid, kind: "run_segment", domain: "pipe", systemId: id, levelId,
            start: centre(p), end: centre(next), size: { shape: "pipe", nominalMm: d.diameterMm, ...networkMaterials[d.material] },
            links: { start: { elementId: nid, port: "out" }, end: { elementId: nodeId(id, i + 1), port: "in" } }, branches: [], flow: 0,
            values: { ...pipe?.kind === "run_segment" ? pipe.values : {}, [NETWORK_TAG]: id, [START_INVERT_KEY]: p.invertMm,
              [END_INVERT_KEY]: next.invertMm, "civil.pipe_name": "P" + (i + 1) } });
        }
      }
      for (const removed of old) delete working[removed];
      return finish(reader, working, touched, [], () => [], {
        removedIds: [...old], summary: [d ? "Saved " + d.name + " (" + (d.nodes.length - 1) + " pipes)." : "Removed network " + id + "."],
      });
    });
  },
};

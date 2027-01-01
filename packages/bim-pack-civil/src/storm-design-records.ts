// SPDX-License-Identifier: Apache-2.0
import { existingStudySchema } from "./existing-types";
import { z } from "zod";
import { asElementId, recordsOfKinds, refuse, type BimElement, type ElementId, type ModelState, type TrackedReader } from "@permitzip/bim-kernel";
import { OUTER_DIAMETER_KEY } from "@permitzip/bim-pack/runtime";
import type { DrainageJob, DrainageSettings, UtilityRoute } from "./drainage-planner";
import { CIVIL_PARAM } from "./ids";
import { stagePipeNetworks } from "./landxml-networks";
import { networkMaterials } from "./network-design";
import { stormLayoutSchema } from "./storm-layout";
import { diversionMember, diversionNetwork, diversionProjection } from "./storm-diversion-records";

const text = z.string().trim().min(1).max(160);
const number = z.number().finite();
const point = z.strictObject({ x: number, y: number, z: number });
const route: z.ZodType<UtilityRoute> = z.strictObject({
  Id: text, Kind: text, Diameter: number.min(.001).max(10), Points: z.array(point).min(2).max(1001),
  Source: z.string().max(2048).optional(),
});
const bore = z.strictObject({
  diameter: number.min(.05).max(3), suppliedlength: number.min(.01).max(100).optional(),
  outsideDiameter: number.min(.051).max(4).optional(),
});
const settings: z.ZodType<DrainageSettings> = z.strictObject({
  existing: existingStudySchema.optional(),
  rain: number.min(1).max(500), runoff: number.min(.01).max(1), spacing: number.min(5).max(100),
  cover: number.min(.1).max(5), slope: number.min(.05).max(10), maxDepth: number.min(.5).max(15),
  n: number.min(.005).max(.1), clearance: number.min(0).max(5), utilisation: number.min(.1).max(1),
  duration: number.min(1).max(1440), discharge: number.min(0).max(10000), bed: number.min(0).max(2),
  workingSpace: number.min(.05).max(5), material: text, objective: z.enum(["balanced", "length", "chambers"]),
  outlet: point.extend({ rim: number }), catalogue: z.array(bore).min(1).max(128).optional(),
  overrides: z.array(z.strictObject({
    Type: z.enum(["Gully", "Manhole"]), HostId: text, ChainageM: number, InvertLevel: number, Side: text.optional(),
  })).max(250),
});

const stamp = z.string().regex(/^[a-f0-9]{8}$/);
export const stormInputs = {
  settings, utilities: z.array(route).max(500).refine(routes => routes.reduce((n, r) => n + r.Points.length - 1, 0) <= 1000,
    "Select up to 1,000 service segments."), rank: z.number().int().min(1).max(72), sourceFingerprint: stamp,
};

const title = "Highway drainage (review only)";
const prefix = "highway-sw";
export const stormId = asElementId("highway-sw-sys-highway-drainage-review-only");
const tag = "civil.highway_storm";
const saved = z.strictObject({
  ...stormInputs, geometry: stamp, layout: stormLayoutSchema,
  assessment: z.strictObject({
    connection: text.optional(), reused: z.array(text).max(200), combined: number.nonnegative(),
    flags: number.int().nonnegative(), unresolvedExits: number.int().nonnegative(),
  }).optional(),
  diversions: z.array(diversionMember).max(10000).optional(),
  flows: z.array(z.strictObject({ name: text, flow: number.nonnegative(), capacity: number.positive(), outside: number.positive() })).max(5000),
});
export type StormRecord = z.infer<typeof saved>;

export function recordFor(input: DrainageJob, levelId: string, utilities: UtilityRoute[], geometry: string): StormRecord {
  const { job, diversions } = diversionProjection(input);
  // Grid metres to model millimetres. Match native 0.001 mm precision before
  // comparing coincident sump and pipe inverts.
  const mm = (m: number) => Math.round(m * 1e6) / 1000;
  const height = (z: number) => mm(z - job.Origin.z);
  const kind = { Gully: "catchBasin", Manhole: "manhole", Outfall: "outfall" };
  return saved.parse({
    diversions,
    assessment: job.Assessment && {
      connection: job.Assessment.connection, reused: job.Assessment.reused.map(n => n.id),
      combined: job.Assessment.hydraulics.combined + job.Assessment.separateLps,
      flags: job.Assessment.impact.rows.filter(r => r.conflict).length + job.Conflicts.length,
      unresolvedExits: job.Assessment.hydraulics.rows.filter(r => r.kind === "Outfall" && r.capacity === undefined).length,
    },
    settings: job.Settings, utilities, rank: job.Search.Rank, geometry, sourceFingerprint: job.SourceFingerprint,
    layout: {
      type: "civil.layout_storm", idPrefix: prefix, name: title, levelId,
      structures: job.Nodes.map(n => ({
        name: n.Id, kind: kind[n.Type], x: mm(n.Easting - job.Origin.x), y: mm(n.Northing - job.Origin.y),
        rim: height(n.CoverLevel), sump: height(n.InvertLevel - n.SumpDepth), width: mm(n.Width || n.Diameter),
        ...(n.Width > 0 ? { length: mm(n.Width) } : {}),
      })),
      pipes: job.Pipes.map(p => ({
        name: p.Id, from: p.USNode, to: p.DSNode, diameter: mm(p.Diameter),
        startInvert: height(p.USInvert), endInvert: height(p.DSInvert),
      })),
    },
    flows: job.Pipes.map(p => ({ name: p.Id, flow: p.FlowLps, capacity: p.CapacityLps, outside: mm(p.OutsideDiameterM) })),
  });
}

// Split long route lists across scalar system parameters. Never trust a list
// of member IDs from a file: derive all IDs from the original native layout.
function encode(record: StormRecord) {
  const data = JSON.stringify(record);
  const values: Record<string, string> = { [tag]: "v1" };
  for (let i = 0; i < data.length; i += 60000) values[tag + "_" + i / 60000] = data.slice(i, i + 60000);
  return values;
}

export function storedStorm(model: ModelState) {
  const system = model.elements[stormId];
  if (!system) return;
  if (system.kind !== "mep_system" || system.values?.[tag] !== "v1")
    refuse("already_exists", "The highway drainage ID is occupied by a different system.", [stormId]);
  let data = "";
  for (let i = 0; i < 48; i++) {
    const field = system.values[tag + "_" + i];
    if (typeof field !== "string") break;
    data += field;
  }
  const raw: unknown = JSON.parse(data);
  const record = saved.parse(raw);
  if (record.layout.name !== title || record.layout.idPrefix !== prefix || !record.layout.levelId)
    refuse("invalid_value", "The highway drainage record is inconsistent.", [stormId]);
  return { record, systemVersion: system.version };
}

/** Stage in isolation. Native IDs never get an automatic suffix when a
 * manual network uses one of the proposed IDs. */
export function nativeStorm(reader: TrackedReader, record: StormRecord) {
  const { layout, settings } = record;
  const level = reader.get(asElementId(layout.levelId ?? ""));
  if (level.kind !== "level") refuse("wrong_kind", "The highway drainage datum is missing.");
  const items: Record<string, BimElement> = { [level.id]: level };
  const diversions = new Map(record.diversions?.map(member => [member.name, member]));
  const { touched } = stagePipeNetworks(reader, items, layout, [diversionNetwork(layout, diversions)], []);
  const flows = new Map(record.flows.map(p => [p.name, p]));
  const material = settings.material.toLowerCase();
  const pipeMaterial = material === "hdpe" || material === "pvc" || material === "ductile"
    ? networkMaterials[material] : networkMaterials.concrete;
  const members = new Map<ElementId, BimElement>();
  for (const id of touched) {
    const item = items[id];
    if (!item) refuse("invalid_value", "Missing drainage member.", [id]);
    if (item.kind === "mep_system") {
      if (item.id !== stormId) refuse("invalid_value", "Unexpected highway drainage system ID.");
      members.set(id, { ...item, values: { ...item.values, [CIVIL_PARAM.minSlope]: settings.slope,
        [CIVIL_PARAM.designIntensity]: settings.rain / 25.4, ...encode(record) } });
    } else if (item.kind === "run_segment" && item.size.shape === "pipe") {
      const info = flows.get(String(item.values?.["civil.pipe_name"]));
      if (!info) refuse("invalid_value", "Missing highway pipe data.", [id]);
      const diversion = diversions.get(info.name);
      members.set(id, { ...item, size: { ...item.size, ...pipeMaterial }, values: { ...item.values,
        ...(diversion && { "civil.diversion_role": diversion.role, "civil.diversion_source": diversion.source }),
        [CIVIL_PARAM.manningN]: diversion?.n ?? settings.n, [OUTER_DIAMETER_KEY]: info.outside,
        "civil.design_flow_lps": info.flow, "civil.design_capacity_lps": info.capacity, "civil.design_material": settings.material } });
    } else if (item.kind === "part" && item.mark && diversions.has(item.mark)) {
      const info = diversions.get(item.mark);
      if (!info) refuse("invalid_value", "Missing diverted structure data.", [id]);
      members.set(id, { ...item, values: { ...item.values, "civil.diversion_role": info.role,
        "civil.diversion_source": info.source, "civil.design_flow_lps": info.flow } });
    } else members.set(id, item);
  }
  return members;
}

function content(item: BimElement) {
  // Undo and replay assign fresh versions. Compare authored content including
  // every link, connector, fitting, structure definition and parameter.
  const { version: _version, authoredRev: _authored, ...rest } = item;
  return JSON.stringify(rest);
}

export function ownedStorm(reader: TrackedReader, record: StormRecord) {
  const expected = nativeStorm(reader, record);
  for (const [id, prior] of expected) {
    const current = reader.find(id);
    if (!current || content(prior) !== content(current))
      refuse("invalid_value", "Highway drainage member " + id + " was edited or removed. Undo that change before replacing or removing the design.", [id]);
  }
  const model = reader.model;
  if (model.connections.some(c => expected.has(c.a.elementId) || expected.has(c.b.elementId)))
    refuse("in_use", "Another component connects to the highway drainage.", [stormId]);
  const member = (id?: ElementId) => id !== undefined && expected.has(id);
  for (const item of recordsOfKinds(model.elements, ["part", "run_segment", "run_fitting", "zone"])) {
    if (member(item.id)) continue;
    if ((item.kind === "part" && (member(item.typeId) || Object.values(item.links ?? {}).some(p => member(p.elementId)))) ||
        (item.kind === "zone" && member(item.servedBy)) ||
        (item.kind === "run_segment" && (member(item.systemId) || member(item.links.start?.elementId) || member(item.links.end?.elementId))) ||
        (item.kind === "run_fitting" && (member(item.systemId) || member(item.host?.segmentId) || item.ports.some(p => member(p.link?.elementId)))))
      refuse("in_use", "Another component uses the highway drainage or one of its structure types.", [stormId, item.id]);
  }
  return expected;
}

// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { DrainageJob, DrainageNode, DrainagePipe } from "./drainage-planner";
import { diversionFlows } from "./existing-hydraulics";
import { CIVIL_CLASS } from "./ids";
import { stormNetwork, type StormLayout } from "./storm-layout";

export const diversionMember = z.strictObject({
  name: z.string().min(1).max(64),
  source: z.string().min(1).max(128),
  role: z.enum(["Interface", "Moved", "Chamber", "Pipe"]),
  flow: z.number().nonnegative(),
  n: z.number().min(.005).max(.1).optional(),
  invert: z.number().optional(),
});
type Member = z.infer<typeof diversionMember>;

// Native LandXML identifiers keep 36 characters. Disambiguate before staging
// so a change in survey array order cannot silently exchange two members.
function namesFor(job: DrainageJob) {
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
  const reserved = new Set([...job.Nodes, ...job.Pipes, ...job.Utilities].map(item => key(item.Id)));
  return (id: string) => {
    const base = id.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36) || "DV";
    let name = base;
    for (let i = 2; reserved.has(key(name)); i++) name = base.slice(0, 30) + "-" + i;
    reserved.add(key(name));
    return name;
  };
}

/** Project only the changed reaches and their incident structures. The whole
 * revised graph is used for hydraulic loads, never staged as a new survey. */
export function diversionProjection(job: DrainageJob): { job: DrainageJob; diversions?: Member[] } {
  const { Diversions: plan, Assessment: assessment, Settings: settings } = job;
  if (!plan?.pipes.length) return { job };
  const study = settings.existing;
  if (!study || !assessment) throw Error("A diversion needs its existing drainage assessment.");
  const { network } = plan;
  const report = diversionFlows(network, job);
  const flows = new Map(report.rows.map(row => [row.id, row]));
  const outgoing = new Map(network.pipes.map(p => [p.from, p.id]));
  const sourceNodes = new Set(study.network.nodes.map(n => n.id));
  const moved = new Set(plan.nodes);
  const source = new Map(plan.rows.filter(row => row.kind === "Pipe")
    .flatMap(row => row.replacements.map(id => [id, row] as const)));
  const nodes = new Map(network.nodes.map(n => [n.id, n]));
  const pipes = new Map(network.pipes.map(p => [p.id, p]));
  const ends = new Map<string, string>();
  const identify = namesFor(job);
  const diversions: Member[] = [];
  const newNodes = new Map<string, DrainageNode>();
  const newPipes: DrainagePipe[] = [];
  const active = [...new Set(plan.pipes)].sort().map(id => {
    const p = pipes.get(id), origin = source.get(id);
    if (!p || !origin) throw Error("Missing diversion pipe or source for " + id);
    ends.set(p.from, origin.id);
    ends.set(p.to, origin.id);
    return { p, origin, name: identify(id) };
  });

  // A new highway connection already has an outlet marker. Replace the
  // marker by its receiving structure so both branches use the same ports.
  const outlet = job.Nodes.find(n => n.Type === "Outfall");
  const tie = assessment.connection && ends.has(assessment.connection) ? assessment.connection : undefined;
  for (const id of [...ends.keys()].sort()) {
    const node = nodes.get(id);
    if (!node) throw Error("Missing diversion structure " + id);
    const role = !sourceNodes.has(id) ? "Chamber" : moved.has(id) ? "Moved" : "Interface";
    const original = role === "Chamber" ? ends.get(id) ?? id : id;
    const shared = tie === id && outlet;
    if (shared && Math.hypot(node.x - shared.Easting, node.y - shared.Northing, node.invert - shared.InvertLevel) > 1e-5)
      throw Error("The diversion changed the highway connection. Review the connection level and location.");
    const name = shared ? shared.Id : identify(role === "Chamber" ? id : (role === "Moved" ? "DV-M-" : "DV-I-") + id);
    const flow = flows.get(outgoing.get(id) ?? id)?.combined;
    if (flow === undefined) throw Error("Missing diversion node flow for " + id);
    const gully = node.kind === "Gully";
    const reason = role === "Interface" ? "Existing interface" : role === "Moved" ? "Diverted structure" : "Diversion chamber";
    const local = (study.replaceRoad ? 0 : node.areaM2 ?? 0) + (shared ? job.Summary.area : 0) +
      assessment.reused.reduce((sum, r) => sum + (r.id === id ? r.areaM2 : 0), 0);
    newNodes.set(id, {
      Id: name, Name: reason + " · " + original, Type: node.kind, Easting: node.x, Northing: node.y,
      CoverLevel: node.rim, InvertLevel: node.invert, Depth: node.rim - node.invert,
      Diameter: node.diameter ?? (gully || node.kind === "Outfall" ? .45 : 1.2), Width: 0, SumpDepth: gully ? .25 : 0,
      Reason: reason + " · " + original + ". Check chamber dimensions and sump.", AreaM2: local, FlowLps: flow,
      Locked: role === "Interface",
    });
    diversions.push({ name, source: original, role, flow, invert: node.invert - job.Origin.z });
  }

  for (const { p, origin, name } of active) {
    const a = newNodes.get(p.from), b = newNodes.get(p.to), row = flows.get(p.id);
    if (!a || !b || !row?.capacity || !row.length || !row.gradient) throw Error("Check diversion levels for " + p.id);
    const d = p.diameter, nominal = p.outer === undefined || p.outer <= d;
    const wall = nominal ? Math.max(.012, .075 * d) : ((p.outer ?? d) - d) / 2;
    const width = d + 2 * wall + 2 * settings.workingSpace;
    const us = a.CoverLevel - p.us, ds = b.CoverLevel - p.ds;
    const stock = settings.catalogue?.find(c => c.diameter === d)?.suppliedlength;
    newPipes.push({
      Id: name, Name: "Diversion " + name + " · " + origin.id, USNode: a.Id, DSNode: b.Id,
      USInvert: p.us, DSInvert: p.ds, Diameter: d, WallM: wall, OutsideDiameterM: d + 2 * wall, NominalWall: nominal,
      Length: row.length, Gradient: row.gradient, Material: settings.material, FlowLps: row.combined, CapacityLps: row.capacity,
      MinCoverM: Math.min(origin.minCover ?? Infinity, Math.min(us, ds) - d - wall),
      MissingCoverSamples: origin.minCover === undefined ? 1 : 0, StockLengthM: stock ?? null,
      StockCountUpperEstimate: stock ? Math.ceil(Math.hypot(row.length, p.us - p.ds) / stock) : null,
      GrossTrenchM3: width * row.length * ((us + ds) / 2 + wall + settings.bed),
      IllustrativeTrenchWidthM: width, BeddingDepthM: settings.bed, BeddingM3: width * row.length * settings.bed,
    });
    diversions.push({ name, source: origin.id, role: "Pipe", flow: row.combined, n: p.n ?? settings.n });
  }
  return {
    job: {
      ...job, Nodes: [...job.Nodes.filter(n => !tie || n !== outlet), ...newNodes.values()], Pipes: [...job.Pipes, ...newPipes],
      ReviewRequired: [...job.ReviewRequired, "Check diversion interfaces, nominal structure sizes and trench assumptions."],
    },
    diversions,
  };
}

/** Native and IFC review geometry use identical identifiers and levels. */
export function diversionGeometry(job: DrainageJob): DrainageJob {
  return diversionProjection(job).job;
}

/** The generic storm validator requires a sink at the end of a run. A
 * diversion may stop at a surveyed chamber whose onward pipe is unchanged.
 * Validate the cut, then restore the actual class, ports and recorded invert. */
export function diversionNetwork(layout: StormLayout, members: Map<string, Member>) {
  if (!members.size) return stormNetwork(layout);
  const outgoing = new Set(layout.pipes.map(p => p.from));
  const originals = new Map(layout.structures.map(s => [s.name, s]));
  const net = stormNetwork({ ...layout, structures: layout.structures.map(s =>
    members.has(s.name) && !outgoing.has(s.name) ? { ...s, kind: "outfall" } : s) });
  return { ...net, structures: net.structures.map(s => {
    const member = members.get(s.name), original = originals.get(s.name);
    if (!member || !original || member.invert === undefined) return s;
    const kind = original.kind;
    const classId = kind === "catchBasin" ? CIVIL_CLASS.stormInlet : kind === "outfall" ? CIVIL_CLASS.outfall : CIVIL_CLASS.manhole;
    return { ...s, structureKind: kind, classId, invertMm: Math.round(member.invert * 1e6) / 1000 };
  }) };
}

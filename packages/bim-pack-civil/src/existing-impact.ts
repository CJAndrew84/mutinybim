// SPDX-License-Identifier: Apache-2.0
import { nativeRoutes, separation } from "./drainage-planner";
import type { DrainageJob, DrainageRoad, DrainageSettings, GridPoint } from "./drainage-planner";
import type {
  Decision, ExistingNetwork, HydraulicReport, ImpactReport, ImpactRow, Intervention, Rates,
} from "./existing-types";

type XY = Pick<GridPoint, "x" | "y">;
type Node = ExistingNetwork["nodes"][number];
type Pipe = ExistingNetwork["pipes"][number];
type Span = { id: string; a: GridPoint; b: GridPoint; radius: number; joins?: string[] };
type Projection = { level?: number; partial?: boolean; delta?: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const cross = (a: XY, b: XY, c: XY) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const EPS = 1e-7;
const rimTolerance = 0.025;

function faces(road: DrainageRoad) {
  return road.corridors.flatMap(c => {
    const points = c.sections.flatMap(r => r.points);
    return c.faces.map(f => {
      const a = points[f.a], b = points[f.b], d = points[f.c];
      if (!a || !b || !d) throw Error("Check road face indices.");
      return { a, b, d, det: cross(a, b, d), minX: Math.min(a.x, b.x, d.x), maxX: Math.max(a.x, b.x, d.x),
        minY: Math.min(a.y, b.y, d.y), maxY: Math.max(a.y, b.y, d.y) };
    }).filter(f => Math.abs(f.det) >= 2e-10);
  });
}
type Faces = ReturnType<typeof faces>;

// Clip the pipe in plan against each triangle's three half-planes. Surface and
// outside crown are linear over every clipped interval, so the cover minimum
// occurs at an interval end, even at narrow dips between profile samples.
function project(surface: Faces, start: XY, end: XY, z0 = 0, z1 = 0, rim0 = 0, rim1 = 0): Projection {
  const minX = Math.min(start.x, end.x), maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y), maxY = Math.max(start.y, end.y);
  let level = Infinity, delta = 0;
  const intervals: [number, number][] = [];
  for (const box of surface) {
    if (minX > box.maxX || maxX < box.minX || minY > box.maxY || maxY < box.minY) continue;
    const { a, b, d, det } = box;
    const v0 = cross(a, start, d) / det, w0 = cross(a, b, start) / det;
    const v1 = cross(a, end, d) / det, w1 = cross(a, b, end) / det;
    let lo = 0, hi = 1;
    for (const [u, v] of [[v0, v1], [w0, w1], [1 - v0 - w0, 1 - v1 - w1]] as const) {
      if (u < -EPS && v < -EPS) { hi = -1; break; }
      if (u < -EPS) lo = Math.max(lo, u / (u - v));
      if (v < -EPS) hi = Math.min(hi, u / (u - v));
    }
    if (lo > hi + EPS) continue;
    intervals.push([lo, hi]);
    for (const t of [lo, hi]) {
      const ground = a.z + mix(v0, v1, t) * (b.z - a.z) + mix(w0, w1, t) * (d.z - a.z);
      const cover = ground - mix(z0, z1, t);
      if (cover < level) {
        level = cover;
        delta = ground - mix(rim0, rim1, t);
      }
    }
  }
  if (!Number.isFinite(level)) return {};
  let through = 0;
  for (const [a, b] of intervals.sort((x, y) => x[0] - y[0])) {
    if (a > through + EPS) break;
    through = Math.max(through, b);
  }
  return { level, delta, partial: through < 1 - EPS };
}

// Share solved geometry across options. Compare the actual surfaces as a
// caller can edit a Civil exchange in memory without changing its revision.
const cache = new WeakMap<DrainageRoad, {
  key: string; surface: Faces; network?: string; projections: Map<string, Projection>;
}>();
function terrain(road: DrainageRoad) {
  const key = JSON.stringify(road.corridors.map(c => [c.sections, c.faces]));
  const saved = cache.get(road);
  if (saved?.key === key) return saved;
  const fresh = { key, surface: faces(road), network: undefined as string | undefined, projections: new Map<string, Projection>() };
  cache.set(road, fresh);
  return fresh;
}

export function diversionSurface(road: DrainageRoad) {
  const surface = terrain(road).surface;
  return (start: XY, end: XY, crown0 = 0, crown1 = 0) => project(surface, start, end, crown0, crown1);
}

export function roadLevel(road: DrainageRoad, x: number, y: number): number | undefined {
  return project(terrain(road).surface, { x, y }, { x, y }).level;
}

function outside(p: Pipe) {
  return p.outer ?? p.diameter + 2 * Math.max(0.012, p.diameter * 0.075);
}
const crownHeight = (p: Pipe) => (p.diameter + outside(p)) / 2;
function survey(network: ExistingNetwork, nodes: Map<string, Node>, road: DrainageRoad) {
  const ground = terrain(road), key = JSON.stringify(network);
  if (ground.network === key) return ground.projections;
  const data = new Map<string, Projection>();
  for (const n of network.nodes) data.set(n.id, project(ground.surface, n, n, 0, 0, n.rim, n.rim));
  for (const p of network.pipes) {
    const a = nodes.get(p.from), b = nodes.get(p.to);
    if (a && b) data.set(p.id, project(ground.surface, a, b,
      p.us + crownHeight(p), p.ds + crownHeight(p), a.rim, b.rim));
  }
  ground.network = key;
  ground.projections = data;
  return data;
}

function chamber(id: string, site: XY, top: number, bottom: number, diameter: number): Span {
  return { id, a: { x: site.x, y: site.y, z: top }, b: { x: site.x, y: site.y, z: bottom }, radius: diameter / 2 };
}

function obstacles(network: ExistingNetwork, road: DrainageRoad, job: DrainageJob | undefined, reused: Set<string>) {
  const known = new Set(network.pipes.flatMap(p => [p.id, "Civil-" + p.id]));
  const spans: Span[] = [];
  for (const u of job?.Utilities ?? nativeRoutes(road)) {
    if (known.has(u.Id)) continue;
    for (const [i, b] of u.Points.entries()) {
      const a = u.Points[i - 1];
      if (a) spans.push({ id: u.Id, a, b, radius: u.Diameter / 2 });
    }
  }
  const ties = new Map<string, string>();
  if (job) {
    const nodes = new Map(job.Nodes.map(n => [n.Id, { x: n.Easting, y: n.Northing }]));
    for (const n of job.Nodes) {
      const existing = n.Type === "Outfall" && network.nodes.find(q => reused.has(q.id) &&
        Math.hypot(q.x - n.Easting, q.y - n.Northing, q.invert - n.InvertLevel) < 0.001);
      if (existing) ties.set(n.Id, existing.id);
      else spans.push(chamber(n.Id, { x: n.Easting, y: n.Northing }, n.CoverLevel, n.InvertLevel - n.SumpDepth, n.Diameter));
    }
    for (const p of job.Pipes) {
      const a = nodes.get(p.USNode), b = nodes.get(p.DSNode);
      if (!a || !b) throw Error("Check proposed pipe endpoints for " + p.Id);
      const join = ties.get(p.DSNode);
      spans.push({ id: p.Id, a: { ...a, z: p.USInvert + p.Diameter / 2 },
        b: { ...b, z: p.DSInvert + p.Diameter / 2 }, radius: p.OutsideDiameterM / 2, joins: join ? [join] : [] });
    }
  }
  return { spans, ties };
}

function nearest(asset: Span, spans: Span[]) {
  let gap = Infinity, other = "";
  for (const s of spans) {
    if (s.joins?.some(id => asset.id === id || asset.joins?.includes(id))) continue;
    const distance = separation(asset.a, asset.b, s.a, s.b) - asset.radius - s.radius;
    if (distance < gap) { gap = distance; other = s.id; }
  }
  return { gap: Number.isFinite(gap) ? gap : undefined, other };
}

export function assessImpact(
  network: ExistingNetwork, road: DrainageRoad, settings: DrainageSettings, job: DrainageJob | undefined,
  hydraulics: HydraulicReport, decisions: Decision[], rates: Rates, reused: string[],
): ImpactReport {
  const nodes = new Map(network.nodes.map(n => [n.id, n]));
  const pipes = new Map(network.pipes.map(p => [p.id, p]));
  const projections = survey(network, nodes, road);
  const active = new Set(reused);
  const { spans, ties } = obstacles(network, road, job, active);
  const connections = new Set(ties.values());
  const locks = new Map(decisions.map(d => [d.id, d]));
  const rows: ImpactRow[] = [], warnings: string[] = [], blocked: string[] = [];
  const loaded = new Set<string>(), overloaded = new Set<string>();
  for (const h of hydraulics.rows) {
    if (h.overload) overloaded.add(h.id);
    if (h.combined > 0) {
      loaded.add(h.id);
      const pipe = pipes.get(h.id);
      if (pipe) { loaded.add(pipe.from); loaded.add(pipe.to); }
    }
  }
  if (locks.size !== decisions.length) blocked.push("Resolve duplicate intervention decisions.");
  for (const id of locks.keys()) {
    if (!nodes.has(id) && !pipes.has(id)) blocked.push(id + " has a saved decision but is missing from the survey.");
  }

  let newLength = 0, excavation = 0, reusedLength = 0;
  let structures = (job?.Nodes.length ?? 0) - ties.size;
  for (const pipe of job?.Pipes ?? []) {
    newLength += pipe.Length;
    excavation += pipe.GrossTrenchM3;
  }
  let missed = 0, partial = 0, allowances = 0, excluded = 0;
  function inspect(item: Node | Pipe, body: Span, existingCover: number, proposedCover: number | undefined) {
    const { id, condition } = item;
    const kind = "kind" in item ? item.kind : "Pipe";
    const projection = projections.get(id);
    const levelDelta = projection?.delta;
    const { gap, other } = nearest(body, spans);
    const clash = gap !== undefined && gap + EPS < settings.clearance;
    const shallow = kind === "Pipe" && proposedCover !== undefined && proposedCover + EPS < settings.cover;
    // Marginal existing cover requires verification. Avoid inferring a new
    // road-driven diversion solely because the original is below target.
    const unchangedShortfall = shallow && existingCover + EPS < settings.cover &&
      proposedCover + EPS >= existingCover;
    const adjust = kind !== "Pipe" && Math.abs(levelDelta ?? 0) > rimTolerance + EPS;
    const renew = condition === "Poor" || condition === "Failed" || overloaded.has(id);
    const used = active.has(id);
    const reason: string[] = [];
    if (projection?.level === undefined) { missed++; reason.push("Outside road faces. Verify levels."); }
    else if (projection.partial) { partial++; reason.push("Partial road coverage."); }
    if (clash) reason.push("Clearance to " + other + " below target.");
    if (unchangedShortfall) reason.push("Pre-existing crown cover shortfall. Verify before reuse.");
    else if (shallow) reason.push("Outside crown cover below target.");
    if (adjust) reason.push("Rim change exceeds 25 mm.");
    if (condition === "Poor" || condition === "Failed") reason.push(condition + " condition.");
    if (overloaded.has(id)) reason.push("Combined flow above limit.");
    if (connections.has(id)) reason.push("Tie-in to existing system.");
    else if (used) reason.push("Carries proposed runoff.");
    if ("boundary" in item && item.boundary) reason.push("Survey boundary. Verify downstream system.");
    const suggested: Intervention = clash || (shallow && !unchangedShortfall) ? "Divert" : renew ? "Replace" : adjust ? "Adjust" :
      connections.has(id) ? "Extend" : used ? "Reuse" : "Retain";
    const lock = locks.get(id), action = lock?.action ?? suggested;
    const decommission = action === "Abandon" || action === "Remove";
    const preserve = action === "Retain" || action === "Reuse";
    const rebuild = action === "Replace" || action === "Divert";
    const hazard = clash || shallow || renew;
    const incompatible = ((used || action === "Reuse") && (hazard || decommission || rebuild || action === "Retain")) ||
      (decommission && loaded.has(id)) || (preserve && (clash || renew || adjust || (shallow && !unchangedShortfall))) ||
      (job && action === "Reuse" && !used);
    if (incompatible) {
      const message = decommission ? "Active drainage requires an alternative flow path." :
        used ? "Resolve conflict on the proposed reuse path." :
        action === "Reuse" && !used && job ? "Option does not use this asset." : "Decision conflicts with assessment.";
      reason.push(message);
      blocked.push(id + " · " + message);
    }
    if (lock && lock.action !== suggested) reason.push("Screen suggests " + suggested + ".");
    if (lock?.note) reason.push(lock.note);
    if (reason.length === 0) reason.push("No intervention identified by screening.");
    rows.push({ id, kind, action, reason: reason.join(" "), locked: !!lock, conflict: !!incompatible || hazard || adjust,
      existingCover, proposedCover, levelDelta, gap });
    if (decommission) excluded++;
    else if (!preserve) allowances++;
    return action;
  }

  for (const n of network.nodes) {
    const z = projections.get(n.id)?.level;
    const diameter = n.diameter ?? (n.kind === "Gully" ? 0.45 : 1.2);
    const action = inspect(n, chamber(n.id, n, n.rim, n.invert, diameter), n.rim - n.invert,
      z === undefined ? undefined : z - n.invert);
    if (action === "Adjust" || action === "Extend" || action === "Replace" || action === "Divert") structures++;
  }
  for (const p of network.pipes) {
    const a = nodes.get(p.from), b = nodes.get(p.to);
    if (!a || !b) throw Error("Check existing pipe endpoints for " + p.id);
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    const existing = Math.min(a.rim - p.us, b.rim - p.ds) - crownHeight(p);
    const action = inspect(p, { id: p.id, a: { x: a.x, y: a.y, z: p.us + p.diameter / 2 },
      b: { x: b.x, y: b.y, z: p.ds + p.diameter / 2 }, radius: outside(p) / 2, joins: [a.id, b.id] },
      existing, projections.get(p.id)?.level);
    if (action === "Reuse") reusedLength += length;
    if (action === "Adjust" || action === "Extend" || action === "Replace" || action === "Divert") {
      const width = outside(p) + 2 * settings.workingSpace;
      const wall = (outside(p) - p.diameter) / 2;
      const depth = (a.rim - p.us + b.rim - p.ds) / 2 + wall + settings.bed;
      newLength += length;
      excavation += length * width * Math.max(0, depth);
    }
  }
  warnings.push("Existing pipe cover assumes a straight surface between rims. Proposed cover uses solved road faces only. Node depths run to invert. Check 25 mm rim tolerance.");
  if (missed) warnings.push(missed + " assets outside road faces. Ground changes unknown.");
  if (partial) warnings.push("Incomplete coverage by road faces for " + partial + " pipe(s).");
  if (network.nodes.some(n => !n.diameter) || network.pipes.some(p => !p.outer))
    warnings.push("Missing sizes use 450 mm gullies, 1.2 m chambers and pipe walls of 7.5% bore or 12 mm minimum. Verify external envelopes.");
  if (allowances) warnings.push("Each intervention allows one structure or the existing pipe length and trench at surveyed depth. Verify diversion and extension quantities.");
  if (excluded) warnings.push(excluded + " removals or abandonments unpriced. Confirm isolation, excavation and disposal.");
  const cost = newLength * rates.pipeCostM + excavation * rates.trenchCostM3 + structures * rates.nodeCost;
  const carbon = newLength * rates.pipeCarbonM + excavation * rates.trenchCarbonM3 + structures * rates.nodeCarbon;
  return { rows, warnings, blocked, cost, carbon, excavation, newLength, reusedLength };
}

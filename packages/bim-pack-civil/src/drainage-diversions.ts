// SPDX-License-Identifier: Apache-2.0
import { separation, type DrainageJob, type DrainageRoad, type GridPoint } from "./drainage-planner";
import { diversionSurface } from "./existing-impact";
import type { ExistingNetwork } from "./existing-types";
import type { DiversionPlan } from "./diversion-types";

type Node = ExistingNetwork["nodes"][number];
type Pipe = ExistingNetwork["pipes"][number];
type Row = DiversionPlan["rows"][number];
type XY = Pick<GridPoint, "x" | "y">;
type Span = { id: string; a: GridPoint; b: GridPoint; radius: number; joins: string[]; trimmed?: [GridPoint, GridPoint] };
type Ground = ReturnType<typeof diversionSurface>;
type Route = {
  links: Pipe[]; chambers: Node[]; spans: Span[]; length: number; shift: number;
  score: number; issues: string[]; minCover?: number;
};
const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (n: XY, z: number) => ({ x: n.x, y: n.y, z });
const outer = (p: Pipe) => p.outer ?? p.diameter + 2 * Math.max(0.012, p.diameter * 0.075);
const radius = (n: Node) => (n.diameter ?? (n.kind === "Gully" ? 0.45 : 1.2)) / 2 + (n.kind === "Gully" ? 0.075 : 0.15);
const epsilon = 1e-7;
function checked<T>(value: T | undefined): T {
  if (value === undefined) throw Error("Missing diversion geometry.");
  return value;
}

function structure(n: Node): Span {
  return { id: n.id, a: point(n, n.rim), b: point(n, n.invert), radius: radius(n), joins: [n.id] };
}
function pipe(p: Pipe, from: Node, to: Node): Span {
  const a = point(from, p.us + p.diameter / 2), b = point(to, p.ds + p.diameter / 2);
  const length = dist(a, b);
  const at = (t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) });
  const trimmed: [GridPoint, GridPoint] | undefined = length > radius(from) + radius(to)
    ? [at(radius(from) / length), at(1 - radius(to) / length)] : undefined;
  return { id: p.id, a, b, radius: outer(p) / 2, joins: [p.from, p.to], trimmed };
}
function fixedWorks(job: DrainageJob, original: ExistingNetwork) {
  const spans: Span[] = [];
  const known = new Set(original.pipes.flatMap(p => [p.id, "Civil-" + p.id]));
  for (const u of job.Utilities) {
    if (known.has(u.Id)) continue;
    for (const [i, b] of u.Points.entries()) {
      const a = u.Points[i - 1];
      if (a) spans.push({ id: u.Id, a, b, radius: u.Diameter / 2, joins: [] });
    }
  }
  const nodes = new Map(job.Nodes.map(n => [n.Id, { x: n.Easting, y: n.Northing }]));
  const tie = job.Assessment?.connection;
  for (const n of job.Nodes) {
    if (tie && n.Type === "Outfall") continue;
    const at = { x: n.Easting, y: n.Northing };
    spans.push({ id: n.Id, a: point(at, n.CoverLevel), b: point(at, n.InvertLevel - n.SumpDepth),
      radius: n.Diameter / 2 + (n.Type === "Gully" ? 0.075 : 0.15), joins: [] });
  }
  for (const p of job.Pipes) {
    const a = nodes.get(p.USNode), b = nodes.get(p.DSNode);
    if (!a || !b) throw Error("Missing proposed drainage endpoint at " + p.Id);
    const joined = tie && job.Nodes.some(n => n.Id === p.DSNode && n.Type === "Outfall");
    spans.push({ id: p.Id, a: point(a, p.USInvert + p.Diameter / 2), b: point(b, p.DSInvert + p.Diameter / 2),
      radius: p.OutsideDiameterM / 2, joins: tie && joined ? [tie] : [] });
  }
  return spans;
}

// The connection exemption belongs to the actual endpoint of each new leg,
// not to the whole source pipe. Later legs can cross earlier ones.
function gapTo(span: Span, obstacles: Span[], limit = Infinity) {
  let gap = limit, other = "";
  const { a, b, radius: r } = span;
  for (const s of obstacles) {
    if (span === s) continue;
    const bound = r + s.radius + gap;
    if (Math.max(a.x, b.x) + bound < Math.min(s.a.x, s.b.x) || Math.min(a.x, b.x) - bound > Math.max(s.a.x, s.b.x) ||
        Math.max(a.y, b.y) + bound < Math.min(s.a.y, s.b.y) || Math.min(a.y, b.y) - bound > Math.max(s.a.y, s.b.y)) continue;
    const joint = s.joins.some(key => span.joins.includes(key));
    if (joint && !(span.trimmed && s.trimmed)) continue;
    const clearance = joint && span.trimmed && s.trimmed
      ? separation(...span.trimmed, ...s.trimmed) : separation(a, b, s.a, s.b);
    const distance = clearance - r - s.radius;
    if (distance < gap) { gap = distance; other = s.id; }
  }
  return { gap, other };
}
function penalty(gap: number, target: number) {
  const short = target - gap;
  return (gap < -epsilon ? 1e6 - 1e6 * gap : 0) + (short > epsilon ? 200 * short + 50000 * short * short : 0);
}
function clearance(row: Row, spans: Span[], all: Span[], target: number) {
  for (const s of spans) {
    const { gap, other } = gapTo(s, all);
    if (!Number.isFinite(gap)) continue;
    row.minGap = Math.min(row.minGap ?? Infinity, gap);
    if (gap < -epsilon) row.issues.push(s.id + " overlaps " + other + " by " + (-gap).toFixed(3) + " m.");
    else if (gap + epsilon < target) row.issues.push(s.id + " clearance to " + other + " is " + gap.toFixed(3) + " m.");
  }
}

// Keep surveyed invert levels. Favour short shifts over moving an inlet to
// a different part of the road and avoid unmodelled ground where possible.
function move(n: Node, obstacles: Span[], ground: Ground, target: number) {
  let best = n, bestCost = Infinity, unknown = false;
  for (const shift of [0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 3]) {
    if (bestCost <= shift) break;
    for (let i = 0; i < 16; i++) {
      const angle = Math.PI * i / 8;
      const q = { ...n, x: n.x + shift * Math.cos(angle), y: n.y + shift * Math.sin(angle) };
      const z = ground(q, q).level;
      q.rim = z ?? n.rim;
      if (q.rim <= q.invert + epsilon) continue;
      const { gap } = gapTo(structure(q), obstacles, target);
      const cost = penalty(gap, target) + shift + Math.abs(q.rim - n.rim) * 5 + (z === undefined ? 10 : 0);
      if (cost < bestCost) { best = q; bestCost = cost; unknown = z === undefined; }
    }
  }
  return { node: best, unknown };
}

function names(original: ExistingNetwork, job: DrainageJob) {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const used = new Set([...original.nodes.map(n => key(n.id)), ...original.pipes.map(p => key(p.id)),
    ...job.Nodes.map(n => key(n.Id)), ...job.Pipes.map(p => key(p.Id))]);
  return (id: string, suffix: string) => {
    const base = "DV-" + (id.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 20) || "SW") + "-" + suffix;
    let next = base;
    for (let i = 2; used.has(key(next)); i++) next = base + "-" + i;
    used.add(key(next));
    return next;
  };
}

type Offset = [fraction: number, offset: number];
function route(p: Pipe, a: Node, b: Node, required: boolean, shifted: boolean, ground: Ground, obstacles: Span[],
  job: DrainageJob, allocate: ReturnType<typeof names>): Route | undefined {
  const length = dist(a, b), fall = p.us - p.ds;
  const { clearance: space, cover, slope, maxDepth } = job.Settings;
  if (!(length > 0 && fall > 0)) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  const chamberSize = Math.max(0.6, p.diameter + 0.45);
  const ids = [1, 2, 3, 4].map(i => allocate(p.id, "P" + i));
  const bends = [1, 2, 3].map(i => allocate(p.id, "MH" + i));
  let best: Route | undefined;
  const levels = new Map<string, number | undefined>();
  function level(q: XY) {
    const key = q.x + "," + q.y;
    if (!levels.has(key)) levels.set(key, ground(q, q).level);
    return levels.get(key);
  }

  function consider(offsets: Offset[], bias = 0) {
    const knots: XY[] = [a];
    let shift = 0;
    for (const [t, d] of offsets) {
      shift = Math.max(shift, Math.abs(d));
      knots.push({ x: a.x + t * dx - d * dy / length, y: a.y + t * dy + d * dx / length });
    }
    knots.push(b);
    const runs = [0];
    let total = 0;
    for (let i = 1; i < knots.length; i++) runs.push(total += dist(checked(knots[i - 1]), checked(knots[i])));
    let score = total + 4 * offsets.length + shift + Math.abs(bias);
    if (best && score >= best.score) return;
    const links: Pipe[] = [], chambers: Node[] = [], spans: Span[] = [], issues: string[] = [];
    let from = a, us = p.us, minimum = Infinity, missing = false;
    for (let i = 1; i < knots.length; i++) {
      const position = checked(knots[i]), t = checked(runs[i]) / total;
      // Reserve the selected minimum gradient on every leg when possible,
      // and try the remaining fall early or late to clear a crossing.
      const spare = Math.max(0, fall - total * slope / 100);
      const steepLeg = bias > 0 ? checked(runs[1]) : total - checked(runs[runs.length - 2]);
      const allowance = Math.min(spare, Math.max(0, steepLeg * (1 / 6 - fall / total)));
      const adjustment = allowance * (bias > 0 ? 1 - t : t) * bias;
      const ds = i === knots.length - 1 ? p.ds : p.us - fall * t - adjustment;
      let to = b;
      if (i < knots.length - 1) {
        const z = level(position);
        if (z === undefined) missing = true;
        to = { ...position, id: checked(bends[i - 1]), kind: "Manhole", diameter: chamberSize, invert: ds,
          rim: z ?? a.rim + (b.rim - a.rim) * t };
        if (to.rim <= ds + p.diameter) return;
        if (to.rim - ds > maxDepth) { score += 100; issues.push("Depth exceeds target at " + to.id + "."); }
        chambers.push(to);
        spans.push(structure(to));
      }
      const run = dist(from, to);
      if (run <= radius(from) + radius(to) + 0.02 || ds >= us) return;
      if ((us - ds) / run + epsilon < slope / 100) {
        score += 500;
        issues.push("Gradient below target on " + ids[i - 1] + ".");
      }
      const link = { ...p, id: checked(ids[i - 1]), from: from.id, to: to.id, us, ds };
      links.push(link);
      spans.push(pipe(link, from, to));
      from = to;
      us = ds;
    }
    for (const s of spans) {
      score += penalty(gapTo(s, obstacles, space).gap, space) + penalty(gapTo(s, spans, space).gap, space);
      if (best && score >= best.score) return;
    }
    for (const [i, leg] of links.entries()) {
      const high = (p.diameter + outer(p)) / 2;
      const profile = ground(checked(knots[i]), checked(knots[i + 1]), leg.us + high, leg.ds + high);
      if (profile.level === undefined || profile.partial) missing = true;
      if (profile.level !== undefined) minimum = Math.min(minimum, profile.level);
    }
    if (missing) score += 120;
    const threshold = Math.min(cover, Math.min(a.rim - p.us, b.rim - p.ds) - (p.diameter + outer(p)) / 2);
    score += 50000 * Math.max(0, threshold - minimum) + 100 * Math.max(0, cover - minimum);
    if (best && score >= best.score) return;
    if (missing) issues.push("Incomplete surface coverage. Verify levels along the diversion.");
    if (minimum + epsilon < cover) issues.push("Minimum outside crown cover below " + cover + " m.");
    best = { links, chambers, spans, length: total, shift, score, issues,
      minCover: Number.isFinite(minimum) ? minimum : undefined };
  }
  if (!required || shifted) consider([]);
  for (const amount of [0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
    for (const d of [amount, -amount]) {
      for (const bias of [0, 0.95, -0.95, -0.5]) {
        for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) consider([[t, d]], bias);
        for (const t of [0.15, 0.33]) consider([[t, d], [1 - t, d]], bias);
        if (amount >= 2) {
          consider([[0.2, d], [1 + 1.5 / length, d]], bias);
          consider([[-1.5 / length, d], [0.8, d]], bias);
        }
      }
    }
  }
  if (!best || best.score > 1700) {
    for (const d of [0.5, -0.5, 0.9, -0.9, 1.75, -1.75, 2.25, -2.25, 3.5, -3.5]) {
      for (const t of [0.15, 0.35, 0.65, 0.85]) {
        for (const bias of [0, -0.95, 0.95]) consider([[t, d]], bias);
      }
    }
  }
  // A carrier with lateral branches may be impossible to cross directly.
  // Explore the far side of a junction only if the best short path overlaps.
  if (!best || best.score >= 1e6) {
    for (const side of [-1, 1]) for (const depth of [2, 2.5, 3, 3.5, 4, 5, 6]) {
      for (const width of [1.5, 2, 2.5, 3, 3.5, 4, 5]) {
        const d = side * depth, end = 1 + width / length;
        for (const t of [-0.1, 0.15, 0.35]) for (const bias of [-1, 0, 1]) {
          consider([[t, d], [end, d]], bias);
          for (const back of [0, -side * 1.5, -side * 3]) consider([[t, d], [end, d], [end, back]], bias);
        }
      }
    }
  }
  return best;
}

/** Review geometry on a fresh copy of the survey. Reconnect every run incident
 * to a relocated node, including runs that did not themselves need diversion. */
export function proposeDiversions(road: DrainageRoad, job: DrainageJob): DiversionPlan {
  const study = job.Settings.existing, report = job.Assessment;
  if (!study || !report) throw Error("Assess the existing network before proposing diversions.");
  const original = study.network;
  const network = { ...original, nodes: original.nodes.map(n => ({ ...n })), pipes: original.pipes.map(p => ({ ...p })) };
  const result: DiversionPlan = { network, nodes: [], pipes: [], rows: [], warnings: [], blocked: [] };
  const { rows, blocked } = result;
  const needed = new Map(report.impact.rows.filter(r => r.action === "Divert").map(r => [r.id, r.reason]));
  if (!needed.size) return result;
  const fixed = new Set(study.decisions.filter(d => d.action !== "Divert").map(d => d.id));
  if (report.connection) fixed.add(report.connection);
  const nodes = new Map(network.nodes.map(q => [q.id, q]));
  const byPipe = new Map(network.pipes.map(p => [p.id, p]));
  const moveIds = new Set<string>();
  for (const id of needed.keys()) {
    const n = nodes.get(id);
    if (fixed.has(id)) blocked.push(id + " is a protected connection or has a conflicting decision.");
    else if (n) {
      const locked = network.pipes.find(p => (p.from === id || p.to === id) && fixed.has(p.id));
      if (locked) blocked.push(id + " cannot move while " + locked.id + " is protected.");
      else moveIds.add(id);
    } else if (!byPipe.has(id)) blocked.push(id + " is absent from the survey.");
  }
  if (blocked.length) return result;
  const allocate = names(original, job);
  const ground = diversionSurface(road);
  const obstacles = fixedWorks(job, original);
  const reroute: Pipe[] = [];
  const changed = new Map<string, Span[]>();
  const target = job.Settings.clearance;
  for (const n of network.nodes) if (!moveIds.has(n.id)) obstacles.push(structure(n));
  for (const p of network.pipes) {
    const a = nodes.get(p.from), b = nodes.get(p.to);
    if (!a || !b) { blocked.push(p.id + " is missing an endpoint."); continue; }
    if (needed.has(p.id) || moveIds.has(p.from) || moveIds.has(p.to)) reroute.push(p);
    else obstacles.push(pipe(p, a, b));
  }
  if (blocked.length) return result;
  const shifts = new Map<string, number>();
  for (const id of moveIds) {
    const n = checked(nodes.get(id));
    const { node, unknown } = move(n, obstacles, ground, target);
    const shift = dist(n, node);
    if (shift <= epsilon) blocked.push(id + " has no viable relocation.");
    shifts.set(id, shift);
    nodes.set(id, node);
    const span = structure(node);
    obstacles.push(span);
    changed.set(id, [span]);
    const issues = unknown ? ["No road level. Verify the assumed rim."] : [];
    if (node.kind === "Gully") issues.push("Check grate position and inlet capture after relocation.");
    rows.push({ id, kind: node.kind, reason: checked(needed.get(id)), required: true, replacements: [id],
      length: 0, shift, issues });
    result.nodes.push(id);
  }
  // Reserve main runs before smaller laterals. Stable ordering gives the
  // same topology when an engineer opens a saved option on another machine.
  reroute.sort((a, b) => b.diameter - a.diameter || Number(needed.has(b.id)) - Number(needed.has(a.id)));
  const replacements = new Map<string, Pipe[]>();
  for (const source of reroute) {
    const { id, from, to } = source;
    const required = needed.has(id);
    const shift = Math.max(shifts.get(from) ?? 0, shifts.get(to) ?? 0);
    const candidate = route(source, checked(nodes.get(from)), checked(nodes.get(to)), required, shift > 0, ground, obstacles, job, allocate);
    if (!candidate) {
      blocked.push(id + " has no continuous falling route between the surveyed inverts.");
      obstacles.push(pipe(source, checked(nodes.get(from)), checked(nodes.get(to))));
      continue;
    }
    for (const n of candidate.chambers) { nodes.set(n.id, n); result.nodes.push(n.id); }
    const ids = candidate.links.map(p => p.id);
    result.pipes.push(...ids);
    replacements.set(id, candidate.links);
    obstacles.push(...candidate.spans);
    changed.set(id, candidate.spans);
    rows.push({ id, kind: "Pipe", reason: needed.get(id) ?? "Reconnect relocated structure.", required,
      replacements: ids, length: candidate.length, shift: Math.max(shift, candidate.shift),
      minCover: candidate.minCover, issues: candidate.issues });
  }
  network.nodes = [...nodes.values()];
  network.pipes = network.pipes.flatMap(p => replacements.get(p.id) ?? [p]);
  for (const row of rows) clearance(row, checked(changed.get(row.id)), obstacles, target);
  result.warnings.push("Review routes preserve surveyed pipe end inverts. Confirm chambers, connections, hydraulic capacity, land and excavation before use.");
  return result;
}

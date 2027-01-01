// SPDX-License-Identifier: Apache-2.0
import type { DiversionPlan } from "./diversion-types";
import type { ExistingStudy, ExistingAssessment } from "./existing-types";
import { z } from "zod";
import type { civilExchange } from "./civil-exchange";
export type DrainageRoad = ReturnType<typeof civilExchange>;
export interface GridPoint {
  x: number;
  y: number;
  z: number;
}
export interface UtilityRoute {
  Id: string;
  Kind: string;
  Diameter: number;
  Points: GridPoint[];
  Source?: string;
}
export interface DrainageLock {
  HostId: string;
  Type: "Gully" | "Manhole";
  Side?: string;
  ChainageM: number;
  InvertLevel: number;
}
export interface DrainageSettings {
  existing?: ExistingStudy;
  rain: number;
  runoff: number;
  cover: number;
  spacing: number;
  slope: number;
  maxDepth: number;
  n: number;
  clearance: number;
  utilisation: number;
  duration: number;
  discharge: number;
  objective: "balanced" | "length" | "chambers";
  material: string;
  bed: number;
  workingSpace: number;
  outlet: GridPoint & { rim: number };
  overrides: DrainageLock[];
  catalogue?: DrainageBore[];
}
export interface DrainageNode {
  Id: string;
  Name: string;
  Type: "Gully" | "Manhole" | "Outfall";
  Easting: number;
  Northing: number;
  CoverLevel: number;
  InvertLevel: number;
  Depth: number;
  Diameter: number;
  Width: number;
  SumpDepth: number;
  HostId?: string;
  Side?: string;
  ChainageM?: number;
  ChannelLevelM?: number;
  Reason?: string;
  AreaM2: number;
  FlowLps: number;
  Locked: boolean;
}
export interface DrainagePipe {
  Id: string;
  Name: string;
  USNode: string;
  DSNode: string;
  USInvert: number;
  DSInvert: number;
  Diameter: number;
  WallM: number;
  OutsideDiameterM: number;
  NominalWall: boolean;
  Length: number;
  Gradient: number;
  Material: string;
  FlowLps: number;
  CapacityLps: number;
  MinCoverM: number;
  MissingCoverSamples: number;
  StockLengthM: number | null;
  StockCountUpperEstimate: number | null;
  GrossTrenchM3: number;
  IllustrativeTrenchWidthM: number;
  BeddingDepthM: number;
  BeddingM3: number;
}
export interface DrainageJob {
  Assessment?: ExistingAssessment;
  Diversions?: DiversionPlan;
  ProjectId: string;
  Revision: number;
  Status: "REVIEW ONLY";
  SourceFingerprint: string;
  Origin: GridPoint;
  CRS: string;
  VerticalDatum: string;
  Units: "m";
  GradientConvention: string;
  Nodes: DrainageNode[];
  Pipes: DrainagePipe[];
  Utilities: UtilityRoute[];
  Settings: DrainageSettings;
  Conflicts: { Asset: string; Other: string; GapM: number; LimitM: number }[];
  Constraints: string[];
  ReviewRequired: string[];
  Search: { Method: string; Trials: number; Feasible: number; Rank: number };
  Summary: {
    pitch: number;
    bias: number;
    extra: number;
    branchInset: number;
    cost: number;
    area: number;
    flow: number;
    length: number;
    excavation: number;
    bedding: number;
    inlets: number;
    chambers: number;
    issues: number;
    missing: number;
    sampled: number;
    maxDepth: number;
    minCover: number;
    maxUsage: number;
    blockStormExcessM3: number;
  };
}
export interface DrainageBore {
  diameter: number;
  suppliedlength?: number;
  outsideDiameter?: number;
}

type Corridor = DrainageRoad["corridors"][number];
type SectionPoint = GridPoint & { offsetM: number };
type Station = GridPoint & { stationM: number };
type Inlet = Station & { host: string; area: number; reason: string; side: string; channelZ: number };
type Triangle = { a: GridPoint; b: GridPoint; d: GridPoint; det: number };
type Span = { id: string; a: GridPoint; b: GridPoint; r: number; owners?: string[] };
type BeamState = { score: number; targets: number[]; loads: Uint16Array };
type Vertex = GridPoint & {
  id: string;
  type: DrainageNode["Type"];
  host?: string;
  stationM?: number;
  side?: string;
  area?: number;
  reason?: string;
  channelZ?: number;
  fixed?: number;
  down?: Vertex;
  inputs: Vertex[];
  flow: number;
  il: number;
  d: number;
  end: number;
};
type Study = ReturnType<typeof collect> & {
  ex: DrainageRoad;
  p: DrainageSettings;
  main: Corridor;
  lib: DrainageBore[];
  services: Span[];
  u: UtilityRoute[];
  locks: DrainageLock[];
};
type Candidate = Omit<DrainageJob, "SourceFingerprint" | "Search">;
type Vector = [number, number, number];

function at<T>(items: readonly T[], index: number): T {
  const item = items.at(index);
  if (item === undefined) throw Error("Missing drainage geometry at index " + index);
  return item;
}
// Gravity drainage concept design. All absolute levels and grid coordinates are in metres.
export const exampleSettings: DrainageSettings = {
  rain: 60,
  runoff: 0.9,
  spacing: 28,
  cover: 0.95,
  slope: 0.5,
  maxDepth: 4.5,
  n: 0.013,
  clearance: 0.3,
  utilisation: 0.85,
  objective: "balanced",
  material: "Generic",
  outlet: { x: 425118, y: 369992, z: 96.65, rim: 99.35 },
  duration: 30,
  discharge: 10,
  bed: 0.15,
  workingSpace: 0.3,
  overrides: [],
};
export const defaultPipes: DrainageBore[] = [0.15, 0.225, 0.3, 0.375, 0.45, 0.525, 0.6, 0.75, 0.9].map((diameter) => ({
  diameter,
}));
export const capacity = (d: number, s: number, n: number) =>
  (((1000 * Math.PI * d * d) / 4) * (d / 4) ** (2 / 3) * Math.sqrt(s)) / n;
export function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
const ok: typeof requireThat = requireThat,
  F = Number.isFinite;
const valid = (q: GridPoint) => q && [q.x, q.y, q.z].every(F);
const len = (a: GridPoint, b: GridPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const dist = (a: GridPoint, b: GridPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp = (a: GridPoint, b: GridPoint, t: number) => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
});
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const cross = (a: GridPoint, b: GridPoint, p: GridPoint) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const code = (name: string, i: number) => name + String(i + 1).padStart(3, "0");
const inRange = (v: number, a: number, b: number) => F(v) && v >= a && v <= b;
const bounded = (v: number, a: number, b: number, key: string) =>
  ok(inRange(v, a, b), "Check " + key + " (" + a + "–" + b + ").");

// Include existing services in both clearance screening and change detection.
// Exclude the owned design so applying it cannot invalidate its own basis.
export function nativeRoutes(ex: DrainageRoad): UtilityRoute[] {
  return (ex.networks ?? [])
    .filter((n) => n.id !== "highway-sw-sys-highway-drainage-review-only")
    .flatMap((n) =>
      n.pipes.map((p) => ({
        Id: "Civil-" + p.id,
        Kind: n.serviceKind || "Utility",
        Diameter: p.diameterM,
        Points: [p.start, p.end],
        Source: "Civil network centreline, nominal diameter only",
      })),
    );
}
// A version guard for accidental stale imports including same-revision geometry edits.
export function sourceFingerprint(ex: DrainageRoad) {
  // Different JS engines produce slightly different trig results for the same arc.
  // Hash solved metre values at the native layout precision (0.001 mm).
  const data = JSON.stringify([
    ex.coordinates,
    ex.corridors.map((c) => [c.id, c.revision, c.levelId, c.junction, c.sections, c.faces, c.offsets]),
    nativeRoutes(ex),
  ], (_key, value: unknown) => typeof value === "number" ? Math.round(value * 1e6) / 1e6 : value);
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, "0");
}
export function checkRoad(ex: DrainageRoad) {
  const f = ex?.coordinates;
  ok(
    ex?.format === "MutinyBIM.Civil" &&
      ex.version?.startsWith("1.") &&
      ex.projectId &&
      Number.isSafeInteger(ex.revision),
    "Select a current Civil Save JSON with solved corridors.",
  );
  ok(
    f?.units === "m" &&
      f.gridScale === 1 &&
      f.rotationDeg === 0 &&
      f.faceIndexBase === 0 &&
      valid(f.origin) &&
      f.axes?.join() === "east,north,up" &&
      f.offsetPositive === "left" &&
      f.crs?.crsCode === "EPSG:27700" &&
      f.crs.verticalDatum,
    "Use an unrotated EPSG:27700 metre grid with a named vertical datum.",
  );
  const cc = ex.corridors;
  ok(Array.isArray(cc) && cc.length > 0 && cc.length <= 10, "Use a through road and up to nine attached branches.");
  const main = cc.filter((c) => !c.junction);
  ok(
    main.length === 1 && new Set(cc.map((c) => c.id)).size === cc.length,
    "Choose a single through road and unique corridor IDs.",
  );
  let count = 0;
  for (const c of cc) {
    const rows = c.sections;
    ok(
      typeof c.id === "string" &&
        c.id &&
        (!c.junction || (c.junction.mainId === at(main, 0).id && F(c.junction.stationM))),
      "Invalid branch or missing parent.",
    );
    ok(
      Array.isArray(rows) &&
        rows.length >= 2 &&
        Array.isArray(c.faces) &&
        c.faces.length > 0 &&
        Array.isArray(c.offsets),
      "Missing sections, edges or triangles.",
    );
    count += rows.length;
    ok(
      count <= 15000 && c.faces.length <= 100000 && at(rows, -1).stationM - at(rows, 0).stationM < 3000,
      "Split the road into smaller drainage studies.",
    );
    const w = at(rows, 0).points?.length;
    ok(
      w >= 3 &&
        w <= 32 &&
        rows.every(
          (r, i) =>
            F(r.stationM) &&
            (!i || r.stationM > at(rows, i - 1).stationM) &&
            r.points?.length === w &&
            r.points.every(
              (q) => valid(q) && F(q.offsetM) && len(q, f.origin) < 10000 && Math.abs(q.z - f.origin.z) < 1000,
            ) &&
            at(r.points, 0).offsetM < 0 &&
            at(r.points, -1).offsetM > 0,
        ),
      "Check right-to-left sections, offsets, grid and chainage on " + c.name,
    );
    ok(
      c.faces.every((t) => [t.a, t.b, t.c].every((i) => Number.isInteger(i) && i >= 0 && i < rows.length * w)),
      "Invalid pavement triangle index.",
    );
  }
  return at(main, 0);
}
const pointSchema = z.looseObject({ x: z.number(), y: z.number(), z: z.number() });
const routeSchema: z.ZodType<UtilityRoute> = z.looseObject({
  Id: z.string(),
  Kind: z.string(),
  Diameter: z.number(),
  Points: z.array(pointSchema).min(2).max(1001),
  Source: z.string().optional(),
});
const boreSchema: z.ZodType<DrainageBore> = z.looseObject({
  diameter: z.number(),
  suppliedlength: z.number().optional(),
  outsideDiameter: z.number().optional(),
});
export function checkUtilities(u: unknown, f: DrainageRoad["coordinates"]): asserts u is UtilityRoute[] {
  const ids = new Set<string>();
  let count = 0;
  const parsed = z.array(routeSchema).max(500).safeParse(u);
  ok(parsed.success, "Provide an array of utility routes with valid IDs, diameters, grid coordinates and levels.");
  for (const t of parsed.data) {
    ok(
      t.Id.trim() &&
        !/^(P-)?(G|MH|OF)\d+$/i.test(t.Id) &&
        !ids.has(t.Id.toLowerCase()) &&
        inRange(t.Diameter, 0.001, 10) &&
        t.Points.every(
          (q, i) =>
            len(q, f.origin) < 10000 &&
            Math.abs(q.z - f.origin.z) < 1000 &&
            (!i || dist(q, at(t.Points, i - 1)) > 1e-5),
        ),
      "Check utility IDs, diameters, grid coordinates and levels.",
    );
    ids.add(t.Id.toLowerCase());
    count += t.Points.length - 1;
  }
  ok(count <= 1000, "Select up to 1,000 service segments.");
}
export function checkLibrary(l: unknown): asserts l is DrainageBore[] {
  const parsed = z.array(boreSchema).min(1).max(128).safeParse(l);
  ok(
    parsed.success &&
      parsed.data.every(
        (t) =>
          inRange(t.diameter, 0.05, 3) &&
          (t.suppliedlength == null || inRange(t.suppliedlength, 0.01, 100)) &&
          (t.outsideDiameter == null || inRange(t.outsideDiameter, t.diameter + 0.001, t.diameter + 1)),
      ) &&
      new Set(parsed.data.map((t) => t.diameter)).size === parsed.data.length,
    "Check catalogue bores, outside diameters and suppliedlength values in metres.",
  );
}
function checkInputs(ex: DrainageRoad, p: DrainageSettings, u: UtilityRoute[], lib: readonly DrainageBore[]) {
  const main = checkRoad(ex);
  checkUtilities(u, ex.coordinates);
  checkLibrary(lib);
  const out = p.outlet;
  ok(
    valid(out) &&
      F(out.rim) &&
      out.z < out.rim &&
      Math.min(...main.sections.map((r) => len(out, at(r.points, 0)))) < 150,
    "Check fixed outfall, ground level and invert near the through road.",
  );
  const limits: [keyof DrainageSettings, number, number][] = [
    ["rain", 1, 500],
    ["runoff", 0.01, 1],
    ["spacing", 5, 100],
    ["cover", 0.1, 5],
    ["slope", 0.05, 10],
    ["maxDepth", 0.5, 15],
    ["clearance", 0, 5],
    ["n", 0.005, 0.1],
    ["utilisation", 0.1, 1],
    ["bed", 0, 2],
    ["workingSpace", 0.05, 5],
    ["duration", 1, 1440],
    ["discharge", 0, 10000],
  ];
  for (const [k, lo, hi] of limits) {
    const v = p[k];
    ok(typeof v === "number", "Check " + k);
    bounded(v, lo, hi, k);
  }
  ok(["balanced", "length", "chambers"].includes(p.objective), "Unknown optimisation objective.");
  ok(Array.isArray(p.overrides) && p.overrides.length <= 250, "Check locked assets.");
  return main;
}
// Minimum separation of two finite 3D segments including parallel and degenerate cases.
export function separation(a: GridPoint, b: GridPoint, c: GridPoint, d: GridPoint) {
  const sub = (x: GridPoint, y: GridPoint): Vector => [x.x - y.x, x.y - y.y, x.z - y.z],
    dot = (x: Vector, y: Vector) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const u = sub(b, a),
    v = sub(d, c),
    w = sub(a, c);
  const A = dot(u, u),
    B = dot(u, v),
    C = dot(v, v),
    D = dot(u, w),
    E = dot(v, w),
    den = A * C - B * B;
  const ends: [number, number][] = [
    [0, C ? clamp(E / C) : 0],
    [1, C ? clamp((B + E) / C) : 0],
    [A ? clamp(-D / A) : 0, 0],
    [A ? clamp((B - D) / A) : 0, 1],
  ];
  if (den > 1e-14 * A * C) {
    const s = (B * E - C * D) / den,
      t = (A * E - B * D) / den;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) ends.push([s, t]);
  }
  let best = Infinity;
  for (const [s, t] of ends)
    best = Math.min(
      best,
      Math.hypot(w[0] + s * u[0] - t * v[0], w[1] + s * u[1] - t * v[1], w[2] + s * u[2] - t * v[2]),
    );
  return best;
}
function section(c: Corridor, s: number): SectionPoint[] {
  const rows = c.sections;
  let lo = 0,
    hi = rows.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (at(rows, m).stationM < s) lo = m + 1;
    else hi = m;
  }
  if (!lo) return at(rows, 0).points;
  const a = at(rows, lo - 1),
    b = at(rows, lo),
    t = clamp((s - a.stationM) / (b.stationM - a.stationM));
  return a.points.map((q, k) => ({
    ...lerp(q, at(b.points, k), t),
    offsetM: mix(q.offsetM, at(b.points, k).offsetM, t),
  }));
}
const axis = (points: SectionPoint[]) => points.reduce((a, b) => (Math.abs(a.offsetM) < Math.abs(b.offsetM) ? a : b));
function channels(c: Corridor, side: string) {
  const rows = c.sections.map((r) => ({ ...at(r.points, side === "Left" ? -1 : 0), stationM: r.stationM }));
  if (c.junction) return [rows];
  const ranges = c.offsets
    .filter(
      (o) =>
        o.kind === "edge" &&
        (("pointControl" in o && o.pointControl === side.toLowerCase()) || o.name?.startsWith(side + " ")),
    )
    .map((o): [number, number] => [o.points[0]?.stationM ?? NaN, o.points.at(-1)?.stationM ?? NaN]);
  ok(ranges.length && ranges.every(([a, b]) => F(a) && b > a), "Cannot resolve " + side + " kerb limits for " + c.name);
  return ranges
    .map(([a, b]) => rows.filter((p) => p.stationM >= a - 0.0001 && p.stationM <= b + 0.0001))
    .filter((a) => a.length >= 2);
}
function inlets(c: Corridor, side: string, run: Station[], spacing: number) {
  let length = 0;
  const line = run.map((q, i) => ({ ...q, l: i ? (length += len(q, at(run, i - 1))) : 0 }));
  ok(length > 0.01 && length < 5000, "Invalid channel run.");
  const anchors = [0],
    local: Inlet[] = [];
  for (let i = 1; i < line.length - 1; i++)
    if (at(line, i).z < at(line, i - 1).z - 1e-8 && at(line, i).z <= at(line, i + 1).z + 1e-8) anchors.push(i);
  anchors.push(line.length - 1);
  const put = (q: Station, reason: string) => {
    const mid = axis(section(c, q.stationM)),
      pos = lerp(q, mid, Math.min(0.45, 0.32 / Math.max(0.001, len(q, mid))));
    local.push({ ...pos, stationM: q.stationM, reason, channelZ: q.z, side, host: c.id, area: 0 });
  };
  anchors.forEach((idx, i) => {
    const a = at(line, idx),
      next = anchors[i + 1],
      b = next === undefined ? undefined : at(line, next);
    put(a, i && b ? "Sag" : "Run end");
    if (!b) return;
    const n = Math.ceil((b.l - a.l) / spacing);
    for (let j = 1; j < n; j++) {
      const l = mix(a.l, b.l, j / n),
        k = line.findIndex((q) => q.l >= l),
        u = at(line, k - 1),
        v = at(line, k),
        t = (l - u.l) / (v.l - u.l);
      put({ ...lerp(u, v, t), stationM: mix(u.stationM, v.stationM, t) }, "Spacing");
    }
  });
  return local;
}

function collect(ex: DrainageRoad, p: DrainageSettings) {
  const sites: Inlet[] = [],
    grid = new Map<string, Triangle[]>(),
    notes: string[] = [];
  let area = 0,
    opening = 0,
    flat = 0;
  for (const c of ex.corridors) {
    const rows = c.sections;
    const sides = ["Left", "Right"].map((side) =>
      channels(c, side).map((run) => {
        const local = inlets(c, side, run, p.spacing).map((q) => {
          let site = sites.find((t) => len(t, q) < 0.95);
          if (!site) {
            site = q;
            sites.push(site);
          } else if (site.reason !== "Sag" && q.reason === "Sag") Object.assign(site, q, { area: site.area });
          return { ...q, site };
        });
        return { start: at(run, 0).stationM, end: at(run, -1).stationM, local };
      }),
    );
    ok(
      sides.every((r) => r.length),
      "Missing kerb runs on " + c.name,
    );
    const V = rows.flatMap((r) => r.points),
      w = at(rows, 0).points.length;
    for (const f of c.faces) {
      const ix = [f.a, f.b, f.c],
        a = at(V, f.a),
        b = at(V, f.b),
        d = at(V, f.c),
        pts = [a, b, d],
        det = cross(a, b, d),
        m = Math.abs(det) / 2;
      if (m < 1e-10) continue;
      const xs = pts.map((t) => Math.floor(t.x / 5)),
        ys = pts.map((t) => Math.floor(t.y / 5));
      ok(Math.max(...xs) - Math.min(...xs) < 25 && Math.max(...ys) - Math.min(...ys) < 25, "Check triangle lengths.");
      for (let x = Math.min(...xs); x <= Math.max(...xs); x++)
        for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
          const key = x + "," + y;
          const cell = grid.get(key) ?? [];
          cell.push({ a, b, d, det });
          grid.set(key, cell);
        }
      const s = ix.reduce((sum, i) => sum + at(rows, Math.floor(i / w)).stationM / 3, 0),
        row = section(c, s);
      const dz = at(row, Math.max(...ix.map((i) => i % w))).z - at(row, Math.min(...ix.map((i) => i % w))).z;
      if (Math.abs(dz) < 1e-7) flat += m;
      const side = at(sides, dz < 0 ? 0 : 1),
        run = side.find((r) => s >= r.start - 0.0001 && s <= r.end + 0.0001);
      let target;
      if (run) {
        let i = run.local.findIndex((q) => q.stationM >= s);
        if (i < 0) i = run.local.length - 1;
        const u = at(run.local, Math.max(i - 1, 0)),
          v = at(run.local, i);
        target = (u.channelZ < v.channelZ ? u : v).site;
      } else {
        opening += m;
        const centre = lerp(lerp(a, b, 0.5), d, 1 / 3);
        target = side.flatMap((r) => r.local).reduce((u, v) => (len(centre, u) < len(centre, v) ? u : v)).site;
      }
      area += m;
      target.area += m;
    }
  }
  if (opening > 0.01)
    notes.push(opening.toFixed(1) + " m² at openings allocated to nearby inlets. Check junction flow paths.");
  if (flat > 0.01) notes.push(flat.toFixed(1) + " m² with flat crossfall. Check flow paths.");
  const terrain = (q: GridPoint) => {
    let z = Infinity;
    for (const { a, b, d, det } of grid.get(Math.floor(q.x / 5) + "," + Math.floor(q.y / 5)) || []) {
      const v = cross(a, q, d) / det,
        w = cross(a, b, q) / det;
      if (v >= -1e-7 && w >= -1e-7 && v + w <= 1.0000001) z = Math.min(z, a.z + v * (b.z - a.z) + w * (d.z - a.z));
    }
    return z;
  };
  const all = sites.filter((q) => q.area > 1e-8 || q.reason === "Sag");
  ok(all.length && all.length <= 200 && area > 0, "Select a study area with 1 to 200 inlets.");
  return { all, terrain, area, notes };
}
export function roadCatchments(ex: DrainageRoad, p: DrainageSettings) {
  checkRoad(ex);
  bounded(p.spacing, 5, 100, "spacing");
  return collect(ex, p).all;
}
function paths(c: Corridor, root: Vertex, inset: number, pitch: number, bias: number) {
  const lo = at(c.sections, 0).stationM,
    hi = at(c.sections, -1).stationM,
    off = Math.min(inset, (hi - lo) / 4);
  const m = Math.max(1, Math.ceil((hi - lo - 2 * off) / pitch));
  const mh = Array.from({ length: m + 1 }, (_, i): Vertex & Station => {
    const stationM = mix(lo + off, hi - off, i / m),
      r = section(c, stationM);
    return {
      ...lerp(axis(r), at(r, bias < 0 ? 0 : -1), Math.abs(bias)),
      stationM,
      host: c.id,
      id: "",
      type: "Manhole",
      inputs: [],
      flow: 0,
      d: 0,
      il: 0,
      end: 0,
    };
  });
  const k = mh.indexOf(mh.reduce((a, b) => (len(a, root) < len(b, root) ? a : b)));
  mh.forEach((a, i) => (a.down = i === k ? root : at(mh, i + (i < k ? 1 : -1))));
  return mh;
}
// Select the trunk connections with a bounded beam search. Keep more than the
// cheapest partial assignment to allow subsequent inlets to share capacity.
function connect(gs: Vertex[], ch: Vertex[], p: DrainageSettings & { extra: number }, services: Span[]) {
  const obstacles = (a: GridPoint, b: GridPoint, r: number) =>
    services.some((t) => separation(a, b, t.a, t.b) - r - t.r < p.clearance);
  const risk = ch.map((a) => (obstacles(a, { ...a, z: a.z - 2.5 }, 0.75) ? 50 : 0));
  let beam: BeamState[] = [{ score: 0, targets: [], loads: new Uint16Array(ch.length) }];
  for (const g of gs) {
    const options = ch
      .map((v, i) => ({ v, i, d: len(g, v) }))
      .filter((o) => o.d > 1.4 && o.d < 55)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    if (!options.length) return;
    const next: BeamState[] = [];
    for (const { v, i, d } of options) {
      const z = g.z - p.cover - 0.145 - p.extra;
      const cost =
        d * (p.objective === "length" ? 2 : 1) +
        at(risk, i) +
        (obstacles({ ...g, z }, { ...v, z: z - (d * p.slope) / 100 }, 0.095) ? 25 : 0);
      for (const state of beam) {
        const loads = state.loads.slice(),
          existing = loads[i] ?? 0,
          penalty = existing ? 1.4 * existing ** 2 : p.objective === "chambers" ? 16 : 3;
        loads[i] = existing + 1;
        next.push({ score: state.score + cost + penalty, targets: [...state.targets, i], loads });
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, 6);
  }
  const used = new Set<Vertex>();
  gs.forEach((g, i) => {
    g.down = at(ch, at(at(beam, 0).targets, i));
    for (let q = g.down; q?.down && !used.has(q); q = q.down) used.add(q);
  });
  return used;
}
function design(ctx: Study, pitch: number, bias: number, extra: number, branchInset: number): Candidate | undefined {
  const { ex, p, main, area, all, notes, lib, services, u, terrain, locks } = ctx;
  const outlet: Vertex = {
    inputs: [],
    flow: 0,
    d: 0,
    end: 0,
    ...p.outlet,
    z: p.outlet.rim,
    il: p.outlet.z,
    id: "OF001",
    type: "Outfall",
  };
  const trunk = paths(main, outlet, 3, pitch, bias),
    ch = [...trunk];
  for (const c of ex.corridors)
    if (c.junction) {
      const s = c.junction.stationM;
      ch.push(
        ...paths(
          c,
          trunk.reduce((a, b) => (Math.abs(a.stationM - s) < Math.abs(b.stationM - s) ? a : b)),
          branchInset,
          pitch,
          bias,
        ),
      );
    }
  ch.forEach((q, i) => {
    q.id = code("MH", i);
    q.type = "Manhole";
  });
  const gs = all.map((a, i): Vertex => ({
    ...a,
    inputs: [],
    flow: 0,
    d: 0,
    il: 0,
    end: 0,
    id: code("G", i),
    type: "Gully",
  }));
  const used = connect(gs, ch, { ...p, extra }, services);
  if (!used) return;
  const members = [...gs, ...used, outlet],
    ordered: Vertex[] = [];
  // An invert lock binds to corridor, side, type and chainage. Reject ambiguous
  // matches so a moved or removed gully never inherits another asset's lock.
  for (const lock of locks) {
    const hit = members.filter(
      (n) =>
        n.type === lock.Type &&
        n.host === lock.HostId &&
        n.side === lock.Side &&
        n.stationM !== undefined &&
        Math.abs(n.stationM - lock.ChainageM) < 0.001,
    );
    if (hit.length !== 1 || at(hit, 0).fixed !== undefined) return;
    at(hit, 0).fixed = lock.InvertLevel;
  }

  for (const n of members) if (n.down) n.down.inputs.push(n);
  function visit(n: Vertex) {
    n.inputs.forEach(visit);
    ordered.push(n);
  }
  visit(outlet);
  const Nodes: DrainageNode[] = [],
    Pipes: DrainagePipe[] = [],
    bodies: (Span & { owners: string[] })[] = [],
    Constraints = [...notes],
    pairs = new Map<string, DrainageJob["Conflicts"][number]>();
  let length = 0,
    excavation = 0,
    bedding = 0,
    missing = 0,
    sampled = 0;
  for (const a of ordered) {
    a.flow = ((a.area || 0) * p.rain * p.runoff) / 3600 + a.inputs.reduce((s, q) => s + q.flow, 0);
    const largest = Math.max(0, ...a.inputs.map((t) => t.d)),
      b = a.down;
    if (b) {
      const L = len(a, b),
        grade = p.slope / 100;
      if (L < 1.4 || L > 170) return;
      const pipe = lib.find(
        (t) =>
          t.diameter >= Math.max(a.type === "Gully" ? 0.15 : 0.225, largest) &&
          capacity(t.diameter, grade, p.n) * p.utilisation >= a.flow,
      );
      if (!pipe) return;
      const d = (a.d = pipe.diameter),
        w = pipe.outsideDiameter ? (pipe.outsideDiameter - d) / 2 : Math.max(0.012, d * 0.075);
      const top = Math.min(a.z - p.cover - d - w, ...a.inputs.map((q) => q.end + q.d - d - 0.02));
      let start = Math.min(top, a.z - p.cover - d - w - extra);
      const samples = Math.ceil(L),
        tin: { t: number; z: number }[] = [];
      let unknown = 0;
      for (let i = 0; i <= samples; i++) {
        const t = i / samples,
          z = terrain(lerp(a, b, t));
        if (!F(z)) {
          missing++;
          unknown++;
          continue;
        }
        sampled++;
        tin.push({ t, z });
        if (b !== outlet) start = Math.min(start, z - p.cover - w - d + t * L * grade);
        else if (t < 1) start = Math.min(start, (z - p.cover - w - d - t * b.il) / (1 - t));
      }
      if (b !== outlet) start = Math.min(start, b.z - p.cover - w - d + L * grade);
      if (a.fixed !== undefined) {
        if (a.fixed > top + 1e-7) return;
        start = a.fixed;
      }
      const end = b === outlet ? b.il : start - L * grade,
        gradient = (start - end) / L;
      if (gradient > 1 / 6 || gradient + 1e-9 < grade || a.z - start > p.maxDepth || b.z - end > p.maxDepth) return;
      const minCover = Math.min(a.z - start, b.z - end, ...tin.map((q) => q.z - mix(start, end, q.t))) - d - w;
      if (minCover + 1e-7 < p.cover) return;
      a.il = start;
      a.end = end;
      const Id = "P-" + a.id,
        tw = d + 2 * w + 2 * p.workingSpace,
        volume = tw * L * ((a.z - start + b.z - end) / 2 + w + p.bed);
      const stock = pipe.suppliedlength,
        sloping = Math.hypot(L, start - end);
      Pipes.push({
        Id,
        Name: Id,
        USNode: a.id,
        DSNode: b.id,
        USInvert: start,
        DSInvert: end,
        Diameter: d,
        WallM: w,
        OutsideDiameterM: d + 2 * w,
        NominalWall: !pipe.outsideDiameter,
        Length: L,
        Gradient: gradient,
        Material: p.material || "Generic",
        FlowLps: a.flow,
        CapacityLps: capacity(d, gradient, p.n),
        MinCoverM: minCover,
        MissingCoverSamples: unknown,
        StockLengthM: stock ?? null,
        StockCountUpperEstimate: stock ? Math.ceil(sloping / stock) : null,
        GrossTrenchM3: volume,
        IllustrativeTrenchWidthM: tw,
        BeddingDepthM: p.bed,
        BeddingM3: tw * L * p.bed,
      });
      length += L;
      excavation += volume;
      bedding += tw * L * p.bed;
      bodies.push({
        id: Id,
        owners: [a.id, b.id],
        a: { ...a, z: start + d / 2 },
        b: { ...b, z: end + d / 2 },
        r: d / 2 + w,
      });
    }
    const g = a.type === "Gully",
      D = g ? 0.45 : a === outlet ? Math.max(0.45, largest) : Math.max(1.2, a.d + 0.6),
      sump = g ? 0.25 : a === outlet ? 0 : 0.1;
    Nodes.push({
      Id: a.id,
      Name: a.id,
      Type: a.type,
      Easting: a.x,
      Northing: a.y,
      CoverLevel: a.z,
      InvertLevel: a.il,
      Depth: a.z - a.il,
      Diameter: D,
      Width: 0,
      SumpDepth: sump,
      HostId: a.host,
      Side: a.side,
      ChainageM: a.stationM,
      ChannelLevelM: a.channelZ,
      Reason: a.reason,
      AreaM2: a.area || 0,
      FlowLps: a.flow,
      Locked: a.fixed !== undefined,
    });
    bodies.push({ id: a.id, owners: [a.id], a, b: { ...a, z: a.il - sump - 0.15 }, r: D / 2 + (g ? 0.075 : 0.15) });
  }
  for (const [i, q] of bodies.entries())
    for (const v of [...services, ...bodies.slice(0, i)]) {
      if (v.owners?.some((n) => q.owners.includes(n))) continue;
      const gap = separation(q.a, q.b, v.a, v.b) - q.r - v.r,
        key = JSON.stringify([q.id, v.id]);
      if (gap + 1e-7 < p.clearance && gap < (pairs.get(key)?.GapM ?? Infinity))
        pairs.set(key, { Asset: q.id, Other: v.id, GapM: gap, LimitM: p.clearance });
    }
  const Conflicts = [...pairs.values()];
  if (missing)
    Constraints.push(missing + " samples have no road surface for a cover check. Supply the surrounding terrain.");
  if (!services.length) Constraints.push("No buried services screened. Load checked utility centrelines.");
  if (Conflicts.length) Constraints.push(Conflicts.length + " asset pairs below the selected separation.");
  if (u.some((t) => t.Source === "Civil network centreline, nominal diameter only"))
    Constraints.push("Native service checks use nominal pipe diameters. Verify outside diameters and structures.");
  if (Pipes.some((q) => q.NominalWall))
    Constraints.push("Nominal walls assumed. Confirm actual bore and outside diameter.");
  const penalty = Conflicts.reduce((s, c) => s + 1000 + (c.GapM < 0 ? 5000 : 0) + 100 * (p.clearance - c.GapM), 0);
  const cost =
    penalty +
    length * (p.objective === "length" ? 4 : 1) +
    excavation * (p.objective === "balanced" ? 0.6 : 0.15) +
    used.size * (p.objective === "chambers" ? 100 : 8);
  const Summary = {
    pitch,
    bias,
    extra,
    branchInset,
    cost,
    area,
    flow: outlet.flow,
    length,
    excavation,
    bedding,
    inlets: gs.length,
    chambers: used.size,
    issues: Conflicts.length,
    missing,
    sampled,
    maxDepth: Math.max(...Nodes.map((a) => a.Depth)),
    minCover: Math.min(...Pipes.map((a) => a.MinCoverM)),
    maxUsage: Math.max(...Pipes.map((a) => a.FlowLps / a.CapacityLps)),
    blockStormExcessM3: (Math.max(0, outlet.flow - p.discharge) * p.duration * 60) / 1000,
  };
  const crs = ex.coordinates.crs;
  ok(crs?.crsCode && crs.verticalDatum, "Check grid and datum.");
  return {
    Nodes,
    Pipes,
    Utilities: u,
    Status: "REVIEW ONLY",
    ProjectId: ex.projectId,
    Revision: ex.revision,
    Origin: ex.coordinates.origin,
    CRS: crs.crsCode,
    VerticalDatum: crs.verticalDatum,
    Units: "m",
    GradientConvention: "positive fall / plan length",
    Constraints,
    Conflicts,
    Summary,
    Settings: p,
    ReviewRequired: [
      "Verify fixed outfall, tailwater, consent and allowable discharge",
      "Confirm design storm, climate allowances, gully spread, capture and bypass",
      "Check dynamic hydraulics, storage, treatment and exceedance",
      "Verify utilities, topography, access, connections and structures",
    ],
  };
}
export function generate(
  ex: DrainageRoad,
  p: DrainageSettings,
  utilities: readonly UtilityRoute[] = [],
  catalogue: readonly DrainageBore[] = p.catalogue ?? defaultPipes,
  retained: ReadonlySet<number> = new Set(),
): DrainageJob[] {
  const u = [...utilities, ...nativeRoutes(ex)];
  const main = checkInputs(ex, p, u, catalogue),
    lib = [...catalogue].sort((a, b) => a.diameter - b.diameter);
  const fingerprint = sourceFingerprint(ex);
  const services = u.flatMap((t) =>
    t.Points.slice(1).map((b, i) => ({ id: t.Id, r: t.Diameter / 2, a: at(t.Points, i), b })),
  );
  const ctx = { ex, p, main, lib, u, services, locks: p.overrides, ...collect(ex, p) };
  if (retained.size) {
    ctx.all = ctx.all.filter((_, i) => !retained.has(i));
    ctx.area = ctx.all.reduce((sum, q) => sum + q.area, 0);
    ok(ctx.all.length > 0, "All inlets assigned to existing drainage. Review the existing system or disable gully reuse.");
  }
  ok(ctx.all.length * services.length <= 35000, "Reduce the size of the utility study.");
  for (const k of p.overrides)
    ok(F(k.InvertLevel) && F(k.ChainageM) && k.HostId && ["Gully", "Manhole"].includes(k.Type), "Invalid invert lock.");
  const jobs: Candidate[] = [];
  let trials = 0;
  for (const pitch of [22, 30, 40, 50])
    for (const bias of [0, -0.38, 0.38])
      for (const extra of [0, 0.3, 0.65])
        for (const inset of ex.corridors.length > 1 ? [3, 9] : [3]) {
          trials++;
          const j = design(ctx, pitch, bias, extra, inset);
          if (j) jobs.push(j);
        }
  ok(
    jobs.length,
    p.overrides.length
      ? "No solution retains every locked invert at its original corridor and chainage. Review locks or adjust the design."
      : "No gravity layout passed sizing and level checks. Review outfall, catalogue, cover, depth and grade.",
  );
  jobs.sort(
    (a, b) =>
      a.Conflicts.filter((c) => c.GapM < 0).length - b.Conflicts.filter((c) => c.GapM < 0).length ||
      a.Conflicts.length - b.Conflicts.length ||
      a.Summary.cost - b.Summary.cost,
  );
  const seen = new Set<string>(),
    choices = jobs.filter((j) => {
      const key = j.Summary.length.toFixed(3) + "/" + j.Summary.maxDepth.toFixed(3) + "/" + j.Summary.extra;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return choices.map((j, i) => ({
    ...j,
    SourceFingerprint: fingerprint,
    Search: { Method: "Beam search, width 6", Trials: trials, Feasible: jobs.length, Rank: i + 1 },
  }));
}

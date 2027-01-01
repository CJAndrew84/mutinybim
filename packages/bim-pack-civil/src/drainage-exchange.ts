// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { civilExchange, finiteJson, readCivilProject } from "./civil-exchange";
import { checkRoad, checkUtilities, requireThat as ok, sourceFingerprint } from "./drainage-planner";
import type { DrainageJob, DrainageNode, DrainagePipe, DrainageRoad, UtilityRoute } from "./drainage-planner";

type GeometryNode = Omit<DrainageNode, "AreaM2" | "FlowLps" | "Locked"> & Partial<DrainageNode>;
type GeometryPipe = Pick<DrainagePipe, "Id" | "Name" | "USNode" | "DSNode" | "Diameter" | "Length" |
  "USInvert" | "DSInvert" | "WallM" | "Material" | "Gradient"> & Partial<DrainagePipe>;

/** A file supplies geometry only. It cannot replace solved runoff, clearances or search results. */
export type ImportedDrainageJob = Omit<DrainageJob, "Nodes" | "Pipes" | "Summary" | "Settings" | "Search"> & {
  Imported: true;
  Nodes: GeometryNode[];
  Pipes: GeometryPipe[];
  Settings?: undefined;
  Summary: Pick<DrainageJob["Summary"], "length" | "inlets" | "chambers"> & Partial<DrainageJob["Summary"]>;
};

export function isImportedJob(job: DrainageJob | ImportedDrainageJob): job is ImportedDrainageJob {
  return "Imported" in job && job.Imported === true;
}

/** Always re-solve the saved Civil model, including its consistency checks. */
export function readCivil(data: unknown): DrainageRoad {
  const model = readCivilProject(typeof data === "string" ? data : finiteJson(data), "drainage road input");
  const road = civilExchange(model);
  checkRoad(road);
  return road;
}

// The interchange accepts only the geometry-bearing subset of a v4 job. Filesystem
// paths and unrecognised attributes never become model data or export properties.
const gravity = {
  Pumped: z.literal(false).optional(), IsPumped: z.literal(false).optional(),
  Pressurised: z.literal(false).optional(), Pressurized: z.literal(false).optional(),
  IsPressure: z.literal(false).optional(), IsRisingMain: z.literal(false).optional(),
  FlowType: z.string().regex(/^gravity$/i).optional(),
};
const id = z.string().min(1).max(127).refine(s => s.trim() === s && !/[\x00-\x1f]/.test(s), "Invalid asset ID");
const asset = { ...gravity, Id: id, Name: z.string().max(255).optional() };
const node = z.looseObject({
  ...asset, Type: z.string(), Easting: z.number(), Northing: z.number(), CoverLevel: z.number(), InvertLevel: z.number(),
  Diameter: z.number().min(0).max(20).default(0), Width: z.number().min(0).max(20).default(0),
  Length: z.number().nonnegative().optional(), SumpDepth: z.number().min(0).max(20).default(0),
});
const pipe = z.looseObject({
  ...asset, Type: z.string().regex(/^gravity$/i).optional(), USNode: id, DSNode: id, Diameter: z.number().positive().max(10),
  USInvert: z.number(), DSInvert: z.number(), Material: z.string().max(255).optional(), WallM: z.number().positive().max(.5).optional(),
});
const file = z.looseObject({
  ...gravity, Nodes: z.array(node).min(2).max(1500), Pipes: z.array(pipe).min(1).max(1500),
  Origin: z.looseObject({ x: z.number(), y: z.number(), z: z.number() }).optional(),
});
function trim(n: GeometryNode, dx: number, dy: number) {
  if (n.Type === "Outfall") return 0;
  const half = (n.Width || n.Diameter) / 2 + (n.Type === "Gully" ? .075 : .15);
  return n.Width ? half / Math.max(Math.abs(dx), Math.abs(dy)) : half;
}

export function readJob(data: unknown, ex: DrainageRoad, utilities: readonly UtilityRoute[] = []): ImportedDrainageJob {
  checkRoad(ex);
  checkUtilities(utilities, ex.coordinates);
  const result = file.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error("Check the v4 gravity job at " + (issue?.path.join(".") || "root") + ". " + issue?.message);
  }
  const raw = result.data, {origin, crs} = ex.coordinates;
  ok(crs?.crsCode === "EPSG:27700" && crs.verticalDatum, "A survey grid and vertical datum are required.");
  const meta = { ProjectId: ex.projectId, Revision: ex.revision, Units: "m" as const, CRS: crs.crsCode,
    VerticalDatum: crs.verticalDatum, SourceFingerprint: sourceFingerprint(ex) };
  for (const [key, value] of Object.entries(meta)) {
    ok(raw[key] === undefined || raw[key] === value, "Mismatched " + key + ". Check the Civil revision and datum.");
  }
  const supplied = raw.Origin;
  if (supplied) ok(Math.hypot(supplied.x-origin.x, supplied.y-origin.y, supplied.z-origin.z) < 1e-6, "Mismatched origin.");
  const ids = new Set(utilities.map(u => u.Id.toLowerCase()));
  function unique(key: string) {
    ok(!ids.has(key.toLowerCase()), "Duplicate asset ID " + key);
    ids.add(key.toLowerCase());
  }
  const types: DrainageNode["Type"][] = ["Gully", "Manhole", "Outfall"];
  const Nodes = raw.Nodes.map<GeometryNode>(n => {
    const {Id, Easting, Northing, CoverLevel, InvertLevel, Diameter, Width, SumpDepth} = n;
    unique(Id);
    const Type = types.find(t => t.toLowerCase() === n.Type.toLowerCase());
    const Depth = CoverLevel - InvertLevel;
    ok(Type, "Use Gully, Manhole or Outfall for " + Id);
    ok(Math.hypot(Easting-origin.x, Northing-origin.y) < 10000 && Math.abs(CoverLevel-origin.z) < 1000 &&
      InvertLevel !== 0 && Depth > .05 && Depth <= 100, "Check grid and levels for " + Id);
    ok((Width > 0) !== (Diameter > 0) && (!Width || !n.Length || n.Length === Width),
      "Check internal diameter or square width for " + Id);
    return { Id, Name:n.Name || Id, Type, Easting, Northing, CoverLevel, InvertLevel, Depth, Diameter, Width, SumpDepth };
  });
  const nodes = new Map(Nodes.map(n => [n.Id,n])), down = new Map<string,number>(), low = new Map<string,number>();
  const Pipes = raw.Pipes.map<GeometryPipe>(p => {
    const {Id, USNode, DSNode, USInvert, DSInvert, Diameter} = p;
    unique(Id);
    const a = nodes.get(USNode), b = nodes.get(DSNode);
    ok(a && b && a !== b && a.Type !== "Outfall" && !down.has(USNode), "Check pipe connections for " + Id);
    ok(USInvert > DSInvert && USInvert !== 0 && DSInvert !== 0 && USInvert+Diameter <= a.CoverLevel &&
      DSInvert+Diameter <= b.CoverLevel && USInvert >= a.InvertLevel-1e-5 && DSInvert >= b.InvertLevel-1e-5,
      "Check gravity pipe inverts for " + Id);
    const dx = b.Easting-a.Easting, dy = b.Northing-a.Northing, Length = Math.hypot(dx,dy);
    ok(Length > .01 && Length > trim(a,dx/Length,dy/Length) + trim(b,dx/Length,dy/Length), "Check chamber spacing for " + Id);
    down.set(USNode,USInvert);
    low.set(DSNode,Math.min(low.get(DSNode) ?? Infinity, DSInvert));
    const WallM = p.WallM ?? Math.max(.012, Diameter*.075);
    return { Id, Name:p.Name || Id, USNode, DSNode, USInvert, DSInvert, Diameter, Length,
      Gradient:(USInvert-DSInvert)/Length, Material:p.Material || "Unspecified", WallM,
      OutsideDiameterM: Diameter+2*WallM, NominalWall:p.WallM === undefined };
  });
  // Each span falls and transfers never step up. Therefore a loop cannot pass.
  for (const n of Nodes) {
    const outlet = down.get(n.Id);
    ok(n.Type === "Outfall" ? low.has(n.Id) : outlet !== undefined && outlet <= (low.get(n.Id) ?? Infinity),
      "Missing downstream path, cycle or uphill step at " + n.Id);
  }
  return { ...meta, Origin:origin, Nodes, Pipes, Utilities:[...utilities], Imported:true, Status:"REVIEW ONLY",
    GradientConvention:"positive fall / plan length", Conflicts:[],
    Constraints:["Imported geometry only. No hydraulic, cover or clash assessment on import."],
    ReviewRequired:["Confirm grid, levels, nominal walls, chamber shapes and pipe connections."],
    Summary:{ length:Pipes.reduce((s,p) => s+p.Length,0), chambers:Nodes.filter(n => n.Type === "Manhole").length,
      inlets:Nodes.filter(n => n.Type === "Gully").length } };
}

// Quote headings too. Preserve actual negative numbers while neutralising text formulas.
export function schedule(rows: readonly object[]): string {
  if (!rows.length) return "";
  const keys = [...new Set(rows.flatMap(Object.keys))];
  function field(value: unknown) {
    let s = typeof value === "number" ? String(+value.toFixed(8)) : String(value ?? "");
    if (typeof value !== "number" && /^[\s\uFEFF]*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"','""') + '"';
  }
  const lines = rows.map(row => {
    const values = new Map<string,unknown>(Object.entries(row));
    return keys.map(k => field(values.get(k))).join(",");
  });
  return [keys.map(field).join(","), ...lines].join("\r\n") + "\r\n";
}
export function utilitySchedule(routes: readonly UtilityRoute[]) {
  return routes.flatMap(r => r.Points.slice(1).map((b,i) => {
    const a = r.Points[i];
    ok(a,"Missing utility start for " + r.Id);
    return { Id:r.Id, Kind:r.Kind, Segment:i+1, OD_m:r.Diameter, StartE:a.x, StartN:a.y, StartZ:a.z,
      EndE:b.x, EndN:b.y, EndZ:b.z, Length_m:Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z), Source:r.Source };
  }));
}
type Review = DrainageJob | ImportedDrainageJob;
export function reviewDiff(last: Review | null | undefined, job: Review) {
  if (!last || last.ProjectId !== job.ProjectId || isImportedJob(last) || isImportedJob(job)) return null;
  const records = (j: DrainageJob) => new Map([...j.Nodes,...j.Pipes].map(n => [n.Id,n]));
  const a = records(last), b = records(job), changes = [];
  for (const Id of new Set([...a.keys(),...b.keys()])) {
    const x = a.get(Id), y = b.get(Id);
    const status = !x ? "Added" : !y ? "Removed" : JSON.stringify(x) !== JSON.stringify(y) ? "Changed" : "";
    if (status) changes.push({Id, Status:status, FromRevision:last.Revision, ToRevision:job.Revision,
      OldChainage:x && "Type" in x ? x.ChainageM : undefined, NewChainage:y && "Type" in y ? y.ChainageM : undefined,
      OldInvert:x && ("Type" in x ? x.InvertLevel : x.USInvert), NewInvert:y && ("Type" in y ? y.InvertLevel : y.USInvert),
      OldDownstream:x && "DSNode" in x ? x.DSNode : undefined, NewDownstream:y && "DSNode" in y ? y.DSNode : undefined,
      OldFlowLps:x?.FlowLps, NewFlowLps:y?.FlowLps});
  }
  return changes;
}

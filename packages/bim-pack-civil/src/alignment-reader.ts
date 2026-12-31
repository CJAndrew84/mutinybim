// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { SiteFrame } from "@permitzip/bim-kernel";
import { gridFrame } from "./landxml-frame";
import { corridorDesignSchema, type CorridorDesign } from "./corridor-types";
import { buildCorridor } from "./corridor-geometry";
import { corridorPieces, pointAlong } from "./corridor-pieces";
import { verticalAt } from "./vertical-design";

const pt = z.looseObject({ X: z.number(), Y: z.number(), Z: z.number().optional() });
const maybe = z.number().nullish();
const stationFields = { StartStation: maybe, EndStation: maybe, Length: maybe };
const entity = z.looseObject({
  EntityType: z.union([z.string(), z.number().int()]), StartPoint: pt, EndPoint: pt,
  ...stationFields, MidPoint: pt.nullish(), CenterPoint: pt.nullish(), PVI: pt.nullish(),
  GradeIn: maybe, GradeOut: maybe, PVIStation: maybe,
  Radius: maybe, SweepAngle: maybe, Clockwise: z.boolean().nullish(), RadiusStart: maybe, RadiusEnd: maybe,
  SpiralDirection: z.string().nullish(), SpiralDefinition: z.string().nullish(),
});
const entities = z.array(entity).min(1).max(1000);
const schema = z.array(z.looseObject({
  Name: z.string().trim().min(1).max(120), ...stationFields, StartStation: z.number(),
  CustomData: z.looseObject({ GridScale: z.number().positive().optional(), CRS: z.string().optional(), Units: z.string().optional(), VerticalDatum: z.string().optional() }).nullish(),
  Entities: entities, Profiles: z.array(z.looseObject({ Name: z.string(), ...stationFields, Entities: entities })).max(50),
})).min(1).max(500);
type Item = z.output<typeof entity>;
type Point = z.output<typeof pt>;
const distance = (p: Point, q: Point) => Math.hypot(p.X - q.X, p.Y - q.Y);
const kind = (e: Item) => typeof e.EntityType === "string" ? e.EntityType :
  ["Arc", "Spiral", "ParabolaSymmetric", "ParabolaAsymmetric", "Tangent"][e.EntityType];
function continuous(items: Item[]) {
  for (const [i, item] of items.entries()) {
    const prev = items[i - 1];
    if (prev && distance(prev.EndPoint, item.StartPoint) > .0005) throw new Error("Discontinuity before element " + (i + 1) + ".");
  }
}

/** CAD distances are grid metres. Station equations are unsupported. */
function checkStations(row: Pick<Item, "StartStation" | "EndStation" | "Length">, start: number, end: number, label: string) {
  if ((row.StartStation != null && Math.abs(row.StartStation - start) > .001) ||
      (row.EndStation != null && Math.abs(row.EndStation - end) > .001))
    throw new Error("Inconsistent station on " + label + ". Check station equations.");
  if (row.Length != null && (row.Length <= 0 || Math.abs(row.Length - (end - start)) > .001))
    throw new Error("Inconsistent length on " + label + ". Check units and chainage.");
}

function outgoing(e: Item, scale: number) {
  switch (kind(e)) {
    case "Tangent": return {};
    case "Arc": {
      if (!e.Radius || e.Clockwise == null) throw new Error("Arc requires radius and hand.");
      const ratio = distance(e.StartPoint, e.EndPoint) / (2 * Math.abs(e.Radius));
      if (ratio > 1.0000001 || ratio < 1e-9) throw new Error("Impossible arc chord or full circle.");
      const angle = 2 * Math.asin(Math.min(1, ratio));
      const major = Math.abs(e.SweepAngle ?? 0) > Math.PI;
      const sweep = major ? 2 * Math.PI - angle : angle;
      if (e.SweepAngle && Math.abs(Math.abs(e.SweepAngle) - sweep) > 1e-5) throw new Error("Arc sweep disagrees with its chord and radius.");
      return { bulge: (e.Clockwise ? -1 : 1) * Math.tan(sweep / 4) };
    }
    case "Spiral": {
      if (e.SpiralDefinition?.toLowerCase() !== "clothoid" || !e.Length || e.RadiusStart == null || e.RadiusEnd == null ||
        !["cw", "ccw"].includes(e.SpiralDirection ?? "")) throw new Error("Use a clothoid with a length, start and end radii and cw or ccw hand.");
      const curvature = (r: number) => r === 0 ? 0 : (e.SpiralDirection === "cw" ? -1 : 1) * scale / Math.abs(r);
      return { transition: { lengthMm: e.Length * 1000 / scale, startCurvaturePerM: curvature(e.RadiusStart), endCurvaturePerM: curvature(e.RadiusEnd) } };
    }
    default: throw new Error("Unsupported horizontal entity " + e.EntityType + ".");
  }
}

function profile(items: Item[], frame: ReturnType<typeof gridFrame>) {
  continuous(items);
  const points: CorridorDesign["profile"][number][] = [];
  const add = (p: Point, length?: number) => points.push({
    stationMm: p.X * 1000 / frame.scale, elevationMm: frame.toLocal({ x: 0, y: 0, z: p.Y }).z,
    ...(length ? { curveLengthMm: length * 1000 / frame.scale } : {}),
  });
  let previousGrade: number | undefined;
  for (const [i, e] of items.entries()) {
    const previous = items[i - 1];
    const length = e.EndPoint.X - e.StartPoint.X;
    if (length <= 0) throw new Error("Vertical entities must increase in chainage.");
    checkStations(e, e.StartPoint.X, e.EndPoint.X, "profile element " + (i + 1));
    let gradeIn = (e.EndPoint.Y - e.StartPoint.Y) / length, gradeOut = gradeIn;
    if (!previous || (kind(previous) === "Tangent" && kind(e) === "Tangent")) add(e.StartPoint);
    if (kind(e) === "ParabolaSymmetric") {
      if (!e.PVI || Math.abs(e.PVI.X - e.StartPoint.X - length / 2) > .0005) throw new Error("A symmetric parabola needs a central PVI.");
      if (e.PVIStation != null && Math.abs(e.PVIStation - e.PVI.X) > .001) throw new Error("Inconsistent PVI station.");
      if (e.MidPoint && Math.abs(e.MidPoint.X - e.PVI.X) > .001) throw new Error("Inconsistent parabola midpoint station.");
      gradeIn = 2 * (e.PVI.Y - e.StartPoint.Y) / length;
      gradeOut = 2 * (e.EndPoint.Y - e.PVI.Y) / length;
      add(e.PVI, length);
    } else if (kind(e) !== "Tangent") throw new Error("Unsupported profile entity " + e.EntityType + ".");
    // Grades are ratios. Match the CAD reader's tolerance and allow tangent-to-tangent grade breaks.
    if ((e.GradeIn != null && Math.abs(e.GradeIn - gradeIn) > 1e-6) ||
        (e.GradeOut != null && Math.abs(e.GradeOut - gradeOut) > 1e-6))
      throw new Error("Inconsistent grade on profile element " + (i + 1) + ". Check grade units.");
    if (previous && previousGrade != null && (kind(previous) !== "Tangent" || kind(e) !== "Tangent") &&
        Math.abs(previousGrade - gradeIn) > 1e-6) throw new Error("Vertical curve does not meet its adjoining grade.");
    previousGrade = gradeOut;
    if (i === items.length - 1) add(e.EndPoint);
  }
  for (const item of items) {
    for (const p of [item.StartPoint, item.EndPoint, kind(item) === "Tangent" ? null : item.MidPoint]) {
      if (!p) continue;
      const s = p.X * 1000 / frame.scale;
      const level = frame.toLocal({ x: 0, y: 0, z: p.Y }).z;
      if (Math.abs(verticalAt(points, s).elevationMm - level) > 1) throw new Error("Profile levels disagree with its PVIs.");
    }
  }
  return points;
}

export interface HorizontalLevels { readonly startLevelMm: number; readonly endLevelMm: number }

export function readAlignmentRecords(text: string, defaults: CorridorDesign, site?: SiteFrame, levels?: HorizontalLevels) {
  if (text.length > 32_000_000) throw new Error("Choose an alignment file below 32 million characters.");
  const parsed = schema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error("Expected an alignment array with profiles. Check " + parsed.error.issues[0]?.path.join("."));
  const f = gridFrame(site);
  const xy = (p: Point) => {
    const v = f.toLocal({ x: p.X, y: p.Y, z: 0 });
    return { xMm: v.x, yMm: v.y };
  };
  return parsed.data.flatMap(a => {
    const data = a.CustomData;
    if (data?.Units && data.Units !== "m") throw new Error("Alignment JSON requires metres.");
    if (data?.GridScale != null && Math.abs(data.GridScale - f.scale) > 1e-10) throw new Error("Grid scale differs from the current site.");
    if ((data?.CRS && data.CRS !== site?.crs?.crsCode) || (data?.VerticalDatum && data.VerticalDatum !== site?.crs?.verticalDatum)) {
      throw new Error("The file and project have different coordinate systems or vertical datums. No reprojection was performed.");
    }
    continuous(a.Entities);
    const last = a.Entities.at(-1);
    if (!last) throw new Error("Missing horizontal entities.");
    const alignment: CorridorDesign["alignment"] = [...a.Entities.map(e => ({ ...xy(e.StartPoint), ...outgoing(e, f.scale) })), xy(last.EndPoint)];
    let lengthMm = 0;
    for (const [i, p] of corridorPieces(alignment).entries()) {
      const e = a.Entities[i];
      if (!e) throw new Error("Missing entity.");
      const from = a.StartStation + lengthMm * f.scale / 1000;
      lengthMm += p.lengthMm;
      const to = a.StartStation + lengthMm * f.scale / 1000;
      checkStations(e, from, to, "alignment element " + (i + 1));
      if (p.kind === "arc" && e.CenterPoint) {
        const centre = xy(e.CenterPoint);
        if (Math.hypot(p.center.x - centre.xMm, p.center.y - centre.yMm) > 1) throw new Error("Arc centre disagrees with the radius and hand.");
      }
      const mid = e.MidPoint;
      if (mid && p.kind !== "line") {
        const v = xy(mid), q = pointAlong(p, p.lengthMm / 2).point;
        if (Math.hypot(q.x - v.xMm, q.y - v.yMm) > 1) throw new Error("Inconsistent curve midpoint at entity " + (i + 1) + ".");
      }
    }
    const endStation = a.StartStation + lengthMm * f.scale / 1000;
    checkStations(a, a.StartStation, endStation, a.Name);
    const startStationMm = a.StartStation * 1000 / f.scale;
    function draft(profileName: string, vertical: CorridorDesign["profile"]) {
      const { depthMm, template, intervalMm } = defaults;
      const design = corridorDesignSchema.parse({ name: a.Name, startStationMm,
        alignment, profile: vertical, depthMm, template: template.map(({ offsetMm, deltaMm }) => ({ offsetMm, deltaMm })), intervalMm });
      buildCorridor(design);
      return { design, profileName, declaredGrid: !!data?.CRS };
    }
    if (a.Profiles.length) return a.Profiles.map(v => {
      checkStations(v, a.StartStation, endStation, v.Name);
      return draft(v.Name, profile(v.Entities, f));
    });
    if (!levels) throw new Error("Missing design profile on " + a.Name + ". Supply local start and end levels for horizontal-only alignments.");
    return [draft("User-supplied end levels", [
      { stationMm: startStationMm, elevationMm: levels.startLevelMm },
      { stationMm: startStationMm + lengthMm, elevationMm: levels.endLevelMm },
    ])];
  });
}

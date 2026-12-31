// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { asElementId, isLiveElement, lengthText, recordSlots, recordsOfKinds, triangulateProfileLoops, type BimElement, type ElementId, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { offsetPoint, pathHeadingAt, profileStations, roadPath, roadStationAt, roadStations, type RoadPath, type StripSection } from "./road-geometry";
import { alignmentPath, pathOfStrip, roadPathWords, roadStrips, ROAD_STRIP_USES, type RoadStrip, type RoadStripUse } from "./road-strips";
import { civilStationText } from "./stationing";
import { junctionPlan, openingsOverlap } from "./junction-plan";
import { kerbReturnDesignSchema, type KerbReturnDesign } from "./kerb-return";

/**
 * Where a side road ends on a through road. The junction names the two roads and a radius for each corner; everything else is
 * worked out from the roads as they are now. The through road's own lanes run on untouched. Its curb and sidewalk open for the
 * side road, the side road stops at its mouth, and the mouth's paving and the corner strips fill exactly what is between.
 */

export const ROAD_JUNCTION_KIND = "civil.road_junction";
export const ROAD_CORNER_KIND = "civil.road_corner_strip";

/** Strips that belong to the part vehicles use. Everything from the first other strip outward turns the corner. */
const CARRIAGEWAY: ReadonlySet<RoadStripUse> = new Set(["lane", "shoulder", "parking", "cycle_lane", "median"]);
/** Roads meeting flatter than this put the corner far from the junction. Not a road standard. */
export const JUNCTION_MIN_ANGLE_DEG = 15;
/** A side road's centreline may stop this far past the through road's, from rounding. */
const END_TOLERANCE_MM = 10;

const id = z.string().trim().min(1).max(120);
const mm = z.number().finite();
const values = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional();
const storedJunction = z.looseObject({
  kind: z.literal(ROAD_JUNCTION_KIND), id: z.string(), name: id, levelId: id, throughRoadId: id, sideRoadId: id,
  sideEnd: z.enum(["start", "end"]),
  /** Radius of the through road's lane edge as it turns into the side road, on each side looking from the side road to the through road. */
  leftRadiusMm: mm.positive().max(1_000_000), rightRadiusMm: mm.positive().max(1_000_000),
  leftReturn: kerbReturnDesignSchema.optional(), rightReturn: kerbReturnDesignSchema.optional(),
  depthMm: mm.min(1).max(10_000).optional(), values,
});
export type RoadJunction = z.output<typeof storedJunction>;
const storedCorner = z.looseObject({
  kind: z.literal(ROAD_CORNER_KIND), id: z.string(), name: id, levelId: id, junctionId: id, corner: z.enum(["left", "right"]), use: z.enum(ROAD_STRIP_USES),
  /** From the lane edge outward, and heights above that edge. */
  innerMm: mm.min(0).max(200_000), widthMm: mm.min(10).max(50_000), innerRiseMm: mm.min(-20_000).max(20_000), riseMm: mm.min(-20_000).max(20_000),
  depthMm: mm.min(1).max(10_000).optional(), values,
});
export type RoadCornerStrip = z.output<typeof storedCorner>;
export type JunctionCorner = RoadCornerStrip["corner"];

export function readRoadJunction(record: object | undefined): RoadJunction | null {
  const read = storedJunction.safeParse(record);
  return read.success ? read.data : null;
}
export function readRoadCorner(record: object | undefined): RoadCornerStrip | null {
  const read = storedCorner.safeParse(record);
  return read.success ? read.data : null;
}

/** The two roads and the corner radii: what a junction is worked out from. */
export type JunctionInput = Pick<RoadJunction, "throughRoadId" | "sideRoadId" | "sideEnd" | "leftRadiusMm" | "rightRadiusMm" | "leftReturn" | "rightReturn">;

interface Point3 extends Vec2 { readonly z: number }
export interface SolvedCorner {
  readonly design?: KerbReturnDesign;
  readonly turn: number;
  readonly radiusMm: number;
  /** The lane edge round the corner, from the through road to the side road. */
  readonly path: RoadPath;
  /** Which side of that line is away from the lanes: +1 left, -1 right. */
  readonly out: 1 | -1;
  readonly throughStationMm: number;
  readonly sideStationMm: number;
}
/** Strips outside the lanes, in the corner's own offsets. */
export interface OuterStrip { readonly strip: RoadStrip; readonly innerMm: number; readonly innerRiseMm: number }
export interface SolvedJunction {
  readonly at: Vec2;
  readonly throughStationMm: number;
  readonly throughSide: "left" | "right";
  readonly opening: { readonly fromMm: number; readonly toMm: number };
  /** The side road's station where its lanes stop. */
  readonly mouthStationMm: number;
  /** Between the two centrelines, 90 when square. */
  readonly angleDeg: number;
  readonly corners: Readonly<Record<JunctionCorner, SolvedCorner>>;
  readonly outer: readonly OuterStrip[];
  readonly mouth: { readonly outline: readonly Point3[]; readonly triangles: readonly number[]; readonly areaMm2: number };
  /** Station ranges each strip gives up to the junction, by strip id. */
  readonly cuts: ReadonlyMap<string, { readonly fromMm: number; readonly toMm: number }>;
  /** Slope from the through road's lane edge up (+) or down (-) to the side road's mouth, %, along the side road's centreline. */
  readonly mouthGradePct: number;
}

type Elements = Readonly<Record<string, BimElement>>;
const add = (p: Vec2, d: Vec2, by: number): Vec2 => ({ x: p.x + d.x * by, y: p.y + d.y * by });
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
/** Where p + t·d meets q + u·e. The two aren't parallel. */
const meet = (p: Vec2, d: Vec2, q: Vec2, e: Vec2): Vec2 => add(p, d, cross({ x: q.x - p.x, y: q.y - p.y }, e) / cross(d, e));

interface ReadRoad { readonly name: string; readonly strips: readonly RoadStrip[]; readonly path: RoadPath }

function readRoad(elements: Elements, roadId: string, units: UnitSystem): ReadRoad | { readonly refused: string } {
  const strips = roadStrips(elements, roadId);
  const first = strips[0];
  if (!first) return { refused: `there's no road ${roadId}` };
  if (strips.some((s) => s.alignmentId !== first.alignmentId || s.fromStationMm !== first.fromStationMm || s.toStationMm !== first.toStationMm)) return { refused: `the strips of ${first.roadName} don't all follow the same stations` };
  const path = pathOfStrip(elements, first);
  if (!path || "problem" in path) return { refused: `${first.roadName} can't be drawn: ${roadPathWords(path, first.alignmentId, units)}` };
  return { name: first.roadName, strips, path };
}

/** One side of a road split at the edge of its lanes. */
export function splitRoadEdge(road: Pick<ReadRoad, "strips">, side: "left" | "right"): { readonly lanes: readonly RoadStrip[]; readonly outer: readonly OuterStrip[]; readonly edgeMm: number; readonly edgeRiseMm: number } {
  const all = road.strips.filter((s) => s.side === side).sort((a, b) => a.innerMm - b.innerMm);
  const at = all.findIndex((s) => !CARRIAGEWAY.has(s.use));
  const lanes = at < 0 ? all : all.slice(0, at), last = lanes.at(-1);
  const edgeMm = last ? last.innerMm + last.widthMm : 0, edgeRiseMm = last ? last.innerRiseMm + last.riseMm : 0;
  return { lanes, edgeMm, edgeRiseMm, outer: (at < 0 ? [] : all.slice(at)).map((strip) => ({ strip, innerMm: strip.innerMm - edgeMm, innerRiseMm: strip.innerRiseMm - edgeRiseMm })) };
}

const stripWords = (o: OuterStrip | undefined, units: UnitSystem): string => (o ? `${o.strip.use.replace("_", " ")} ${lengthText(o.strip.widthMm, units)} wide` : "nothing");
/** The first strip two edges don't share, in words, or null when they match. */
function mismatch(a: readonly OuterStrip[], b: readonly OuterStrip[], units: UnitSystem): string | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const p = a[i], q = b[i];
    if (!p || !q || p.strip.use !== q.strip.use || Math.abs(p.strip.widthMm - q.strip.widthMm) > 1 || Math.abs(p.innerMm - q.innerMm) > 1) return `${stripWords(p, units)} against ${stripWords(q, units)}`;
    if (Math.abs(p.innerRiseMm - q.innerRiseMm) > 1 || Math.abs(p.strip.riseMm - q.strip.riseMm) > 1) return `${stripWords(p, units)}, at a different height or fall`;
  }
  return null;
}

/** Everything about a junction that its roads decide, or why it can't be worked out, in words that finish "because …". */
export function solveJunction(elements: Elements, input: JunctionInput, units: UnitSystem): SolvedJunction | { readonly refused: string } {
  if (input.throughRoadId === input.sideRoadId) return { refused: "a road can't end on itself" };
  const through = readRoad(elements, input.throughRoadId, units);
  if ("refused" in through) return through;
  const side = readRoad(elements, input.sideRoadId, units);
  if ("refused" in side) return side;
  const atEnd = input.sideEnd === "end";
  const endMm = atEnd ? side.path.toMm : side.path.fromMm;
  const sidePiece = atEnd ? side.path.pieces.at(-1) : side.path.pieces[0];
  const end = roadStationAt(side.path, endMm);
  if (!sidePiece || !end) return { refused: `${side.name} has no length` };
  if (sidePiece.curvature !== 0) return { refused: `${side.name} ends on a curve. Only a straight end is supported` };
  const heading = pathHeadingAt(sidePiece.piece, 0) + (atEnd ? 0 : Math.PI);
  /** Along the side road toward the through road, and its left. */
  const u: Vec2 = { x: Math.cos(heading), y: Math.sin(heading) }, uLeft: Vec2 = { x: -u.y, y: u.x };

  let found: { readonly at: Vec2; readonly stationMm: number; readonly t: Vec2; readonly fromMm: number; readonly toMm: number; readonly past: number } | null = null;
  for (const p of through.path.pieces) {
    if (p.curvature !== 0) continue;
    if (p.piece.kind !== "line") continue;
    const from = add(p.piece.from, { x: Math.cos(pathHeadingAt(p.piece, 0)), y: Math.sin(pathHeadingAt(p.piece, 0)) }, p.fromMm);
    const h = pathHeadingAt(p.piece, 0), t = { x: Math.cos(h), y: Math.sin(h) };
    if (Math.abs(cross(u, t)) < 1e-9) continue;
    const at = meet(end.point, u, from, t);
    const along = dot({ x: at.x - from.x, y: at.y - from.y }, t);
    if (along < -0.5 || along > p.lengthMm + 0.5) continue;
    const past = -dot({ x: at.x - end.point.x, y: at.y - end.point.y }, u);
    if (!found || Math.abs(past) < Math.abs(found.past)) found = { at, stationMm: p.startMm + along, t, fromMm: p.startMm, toMm: p.startMm + p.lengthMm, past };
  }
  if (!found) return { refused: `${side.name} doesn't point at a straight stretch of ${through.name}. A junction on a curve isn't supported` };
  const { at, t, past } = found, tLeft: Vec2 = { x: -t.y, y: t.x };
  const sin = Math.abs(cross(u, t)), angleDeg = (Math.asin(Math.min(1, sin)) * 180) / Math.PI;
  if (angleDeg < JUNCTION_MIN_ANGLE_DEG) return { refused: `the roads meet at ${angleDeg.toFixed(1)} degrees. Under ${JUNCTION_MIN_ANGLE_DEG} degrees isn't supported` };
  const throughSide = dot(u, tLeft) < 0 ? "left" as const : "right" as const;
  const out: Vec2 = throughSide === "left" ? tLeft : { x: -tLeft.x, y: -tLeft.y };
  const edge = splitRoadEdge(through, throughSide);
  if (edge.edgeMm <= 0) return { refused: `${through.name} has no lane on that side for ${side.name} to open onto` };
  const short = -past * sin;
  if (short < -END_TOLERANCE_MM) return { refused: `${side.name} runs ${lengthText(-short, units)} past the centreline of ${through.name}. For a crossroads, end one road there and join a second side road from the other side` };
  if (short > edge.edgeMm) return { refused: `${side.name} stops ${lengthText(short - edge.edgeMm, units)} short of the lanes of ${through.name}. Run its centreline on to the other centreline` };

  const throughLine = add(at, out, edge.edgeMm);
  const solved: Partial<Record<JunctionCorner, SolvedCorner>> = {};
  const edges: Record<JunctionCorner, ReturnType<typeof splitRoadEdge>> = { left: splitRoadEdge(side, atEnd ? "left" : "right"), right: splitRoadEdge(side, atEnd ? "right" : "left") };
  const zOf = (path: RoadPath, stationMm: number): number => roadStationAt(path, stationMm)?.z ?? 0;
  const plan = junctionPlan({
    stationMm: found.stationMm, throughSide, throughWidthMm: edge.edgeMm, sin, cos: dot(t, u),
    left: { widthMm: edges.left.edgeMm, radiusMm: input.leftRadiusMm, design: input.leftReturn },
    right: { widthMm: edges.right.edgeMm, radiusMm: input.rightRadiusMm, design: input.rightReturn },
  });
  // The end can stop short of the axis intersection. Both distances start there.
  const sideStation = (distanceMm: number): number => endMm + (past + distanceMm) * (atEnd ? -1 : 1);
  for (const corner of ["left", "right"] as const) {
    const s = edges[corner], sign = corner === "left" ? 1 : -1;
    if (s.edgeMm <= 0) return { refused: `${side.name} has no lane on the ${corner} side of its end` };
    const differ = mismatch(edge.outer, s.outer, units);
    if (differ) return { refused: `the strips outside the lanes don't match at the ${corner} corner (${through.name} has ${differ} on ${side.name}). Corners between different edges aren't supported` };
    const radiusMm = corner === "left" ? input.leftRadiusMm : input.rightRadiusMm;
    const widest = edge.outer.at(-1), needs = widest ? widest.innerMm + widest.strip.widthMm : 0;
    const design = corner === "left" ? input.leftReturn : input.rightReturn;
    const tightest = Math.min(radiusMm, design?.exitRadiusMm ?? radiusMm);
    if (tightest <= needs) return { refused: `the ${corner} corner's radius of ${lengthText(tightest, units)} has no room for the ${lengthText(needs, units)} of curb and sidewalk inside it` };
    const depth = design?.depthMm;
    if (depth !== undefined) {
      const kerbs = edge.outer.filter(o => o.strip.use === "curb");
      if (!kerbs.length) return { refused: `the ${corner} return has no kerb to deepen` };
      if (kerbs.some(o => depth < Math.max(0, o.innerRiseMm + o.strip.riseMm)))
        return { refused: `the ${corner} kerb depth must cover its upstand` };
    }
    const { throughStationMm, throughOffsetMm, sideDistanceMm, turn, curve } = plan[corner];
    const p0 = add(throughLine, t, throughOffsetMm), p1 = add(add(at, uLeft, sign * s.edgeMm), u, -sideDistanceMm);
    const sideStationMm = sideStation(sideDistanceMm);
    if (throughStationMm < found.fromMm - 0.5 || throughStationMm > found.toMm + 0.5) return { refused: `the ${corner} corner reaches ${civilStationText(throughStationMm, units)}, off the straight stretch of ${through.name}. Use a smaller radius` };
    if (sideStationMm < sidePiece.startMm + 0.5 || sideStationMm > sidePiece.startMm + sidePiece.lengthMm - 0.5) return { refused: `the ${corner} corner reaches ${civilStationText(sideStationMm, units)}, off the straight end of ${side.name}. Use a smaller radius` };
    const way = corner === "left" ? -1 : 1;
    const z0 = zOf(through.path, throughStationMm) + edge.edgeRiseMm, z1 = zOf(side.path, sideStationMm) + s.edgeRiseMm;
    // From the through tangent towards the side road. Pin the last vertex to
    // its parent edge and keep the common tangent as an exact arc joint.
    const forward = throughSide === "left" ? -sign : sign;
    const segments = curve.arcs.map((arc, i) => ({
      kind: "arc" as const, bulge: way * Math.tan(arc.turn / 4),
      to: i === curve.arcs.length - 1 ? p1 : add(add(p0, t, forward * arc.x), out, arc.y),
    }));
    // For a full parabolic curve the PVI departs twice as far from the
    // chord as the finished level at mid-chainage. Both ends remain tied.
    const lift = design?.liftMm ?? 0, length = curve.lengthMm;
    const path = roadPath({
      kind: "path", levelId: asElementId("corner"), start: p0, segments, offsetMm: 0, lateral: "center",
      profile: [{ stationMm: 0, elevationMm: z0 },
        ...(lift ? [{ stationMm: length / 2, elevationMm: (z0 + z1) / 2 + 2 * lift, curveLengthMm: length }] : []),
        { stationMm: length, elevationMm: z1 }],
    }, 0);
    if ("problem" in path || path.pieces.length !== segments.length || Math.abs(path.toMm - length) > 0.001)
      return { refused: `the ${corner} return cannot fit its tangents` };
    solved[corner] = { radiusMm, design, turn, path, out: way, throughStationMm, sideStationMm };
  }
  const { left, right } = solved;
  if (!left || !right) return { refused: "a corner is missing" };

  const mouthStationMm = sideStation(plan.mouthDistanceMm);
  const cuts = new Map<string, { fromMm: number; toMm: number }>();
  const { opening } = plan;
  for (const o of edge.outer) cuts.set(o.strip.id, opening);
  const toEnd = (from: number) => (atEnd ? { fromMm: from, toMm: endMm } : { fromMm: endMm, toMm: from });
  for (const s of side.strips) cuts.set(s.id, toEnd(mouthStationMm));
  for (const corner of ["left", "right"] as const) for (const o of edges[corner].outer) cuts.set(o.strip.id, toEnd((corner === "left" ? left : right).sideStationMm));

  const outline: Point3[] = [];
  const push = (p: Vec2, z: number): void => {
    const last = outline.at(-1);
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 0.01) outline.push({ x: p.x, y: p.y, z });
  };
  const arc = (c: SolvedCorner): Point3[] => (roadStations(c.path) ?? []).map((s) => ({ ...offsetPoint(s, 0), z: s.z }));
  /** Include curve samples and extrema so the mouth shares its edges with the connected strips. */
  const edgePoints = (path: RoadPath, offsetMm: number, riseMm: number, from: number, to: number): Point3[] => {
    const breaks = (profileStations(path.path) ?? []).filter((s) => s > Math.min(from, to) + 1 && s < Math.max(from, to) - 1).sort((a, b) => (from < to ? a - b : b - a));
    return [from, ...breaks, to].flatMap((s) => { const f = roadStationAt(path, s); return f ? [{ ...offsetPoint(f, offsetMm), z: f.z + riseMm }] : []; });
  };
  const sideSign = (corner: JunctionCorner): number => ((corner === "left") === atEnd ? 1 : -1);
  for (const p of arc(left)) push(p, p.z);
  for (const p of edgePoints(side.path, sideSign("left") * edges.left.edgeMm, edges.left.edgeRiseMm, left.sideStationMm, mouthStationMm)) push(p, p.z);
  const mouthAt = roadStationAt(side.path, mouthStationMm);
  if (!mouthAt) return { refused: `${side.name} is too short for these corners` };
  for (const corner of ["left", "right"] as const) {
    const across = edges[corner].lanes.flatMap((s) => [{ offsetMm: s.innerMm, riseMm: s.innerRiseMm }, { offsetMm: s.innerMm + s.widthMm, riseMm: s.innerRiseMm + s.riseMm }]);
    for (const p of corner === "left" ? across.reverse() : across) push(offsetPoint(mouthAt, sideSign(corner) * p.offsetMm), mouthAt.z + p.riseMm);
  }
  for (const p of edgePoints(side.path, sideSign("right") * edges.right.edgeMm, edges.right.edgeRiseMm, mouthStationMm, right.sideStationMm)) push(p, p.z);
  for (const p of arc(right).reverse()) push(p, p.z);
  for (const p of edgePoints(through.path, (throughSide === "left" ? 1 : -1) * edge.edgeMm, edge.edgeRiseMm, right.throughStationMm, left.throughStationMm).slice(0, -1)) push(p, p.z);
  let twice = 0;
  for (const [i, p] of outline.entries()) twice += cross(p, outline[(i + 1) % outline.length] ?? p);
  if (twice < 0) outline.reverse();
  const triangles = triangulateProfileLoops(outline.map((p, i) => ({ x: p.x, y: p.y, id: i })), []);
  if (!triangles) return { refused: "the paving at its mouth can't be drawn" };
  // The corners are drawn by chords, inside the arcs' own curve. Take off the slivers between, so the area is the arcs' own.
  const slivers = [left, right].reduce((sum, c) => {
    const stations = roadStations(c.path) ?? [];
    return sum + stations.slice(1).reduce((all, s, i) => {
      const previous = stations[i]?.stationMm ?? 0;
      // roadStations includes every arc joint, so each interval has one radius.
      const piece = c.path.pieces.find(p => p.startMm + p.lengthMm > (s.stationMm + previous) / 2);
      const radius = piece?.piece.kind === "arc" ? piece.piece.radiusMm : c.radiusMm;
      const a = (s.stationMm - previous) / radius;
      return all + (radius ** 2 * (a - Math.sin(a))) / 2;
    }, 0);
  }, 0);
  const onEdge = zOf(through.path, found.stationMm) + edge.edgeRiseMm, runMm = Math.abs(plan.mouthDistanceMm) - edge.edgeMm / sin;
  return {
    at, throughStationMm: found.stationMm, throughSide, opening, mouthStationMm, angleDeg, corners: { left, right }, outer: edge.outer,
    mouth: { outline, triangles, areaMm2: Math.abs(twice) / 2 - slivers }, cuts, mouthGradePct: runMm > 1 ? ((mouthAt.z - onEdge) / runMm) * 100 : 0,
  };
}

/** Live junctions, by id. */
export function roadJunctions(elements: Elements): RoadJunction[] {
  return recordsOfKinds(elements, [ROAD_JUNCTION_KIND]).flatMap((el) => { const j = isLiveElement(el) ? readRoadJunction(el) : null; return j ? [j] : []; }).sort((a, b) => a.id.localeCompare(b.id));
}
/** An explicit id lookup must follow the same deletion rule as the network scan. */
export function liveJunction(elements: Elements, id: string): RoadJunction | null {
  const row = elements[asElementId(id)];
  return isLiveElement(row) ? readRoadJunction(row) : null;
}

export function roadCorners(elements: Elements, junctionId?: string): RoadCornerStrip[] {
  return recordsOfKinds(elements, [ROAD_CORNER_KIND]).flatMap((el) => { const c = isLiveElement(el) ? readRoadCorner(el) : null; return c && (junctionId === undefined || c.junctionId === junctionId) ? [c] : []; }).sort((a, b) => a.id.localeCompare(b.id));
}

/** What a corner strip stores: the through road's strip, measured from the lane edge. */
export function cornerStripSection({ strip, innerMm, innerRiseMm }: OuterStrip, design?: KerbReturnDesign) {
  const depthMm = strip.use === "curb" ? design?.depthMm ?? strip.depthMm : strip.depthMm;
  const round = (n: number): number => Math.round(n * 1000) / 1000 + 0;
  return {
    use: strip.use, innerMm: round(innerMm), widthMm: strip.widthMm, innerRiseMm: round(innerRiseMm), riseMm: strip.riseMm,
    ...(depthMm !== undefined ? { depthMm } : {}),
  };
}

/** Layout, lint and editing compare the same stored quantities. */
export function cornersMatch(elements: Elements, junctionId: string, solved: SolvedJunction): boolean {
  const stored = roadCorners(elements, junctionId), source = liveJunction(elements, junctionId);
  if (!source || stored.length !== solved.outer.length * 2) return false;
  return (["left", "right"] as const).every((corner) => solved.outer.every((o) => {
    const want = cornerStripSection(o, corner === "left" ? source.leftReturn : source.rightReturn);
    return stored.some((c) => c.corner === corner && c.use === want.use && (["innerMm", "widthMm", "innerRiseMm", "riseMm"] as const).every((k) => Math.abs(c[k] - want[k]) <= 1) && c.depthMm === want.depthMm);
  }));
}

type Solved = ReadonlyMap<string, SolvedJunction | { readonly refused: string }>;
type Owner = Pick<RoadJunction, "id" | "name" | "throughRoadId">;
type Claim = SolvedJunction["opening"] & { readonly owner: Owner };

/** Check every live cut and lane-edge opening together. A proposed replacement
 * takes its old record's place, even when that record already has a conflict. */
function checkJunctions(elements: Elements, units: UnitSystem, proposal?: Owner & { solved: SolvedJunction }) {
  const results = new Map<string, SolvedJunction | { readonly refused: string }>();
  const claims = new Map<string, Claim[]>();
  const claim = (key: string, owner: Owner, range: SolvedJunction["opening"]) => {
    const rows = claims.get(key) ?? [];
    rows.push({ owner, ...range });
    claims.set(key, rows);
  };
  const reserve = (owner: Owner, solved: SolvedJunction) => {
    // No curb or sidewalk means no through-road strip to cut. The lane
    // edge still belongs to one mouth, independently on each side.
    claim(`edge:${solved.throughSide}:${owner.throughRoadId}`, owner, solved.opening);
    for (const [strip, cut] of solved.cuts) claim(`strip:${strip}`, owner, cut);
  };
  for (const j of roadJunctions(elements)) {
    if (j.id === proposal?.id) continue;
    const solution = solveJunction(elements, j, units);
    results.set(j.id, solution);
    if (!("refused" in solution)) reserve(j, solution);
  }
  if (proposal) reserve(proposal, proposal.solved);
  // Keep every claim until the end, including one that already conflicts.
  // The furthest end also catches mouths nested inside a longer opening.
  const overlaps = new Map<string, Owner>();
  for (const rows of claims.values()) {
    let furthest: Claim | undefined;
    for (const row of rows.sort((a, b) => a.fromMm - b.fromMm)) {
      if (furthest && openingsOverlap(row, furthest, 1)) {
        overlaps.set(row.owner.id, furthest.owner);
        overlaps.set(furthest.owner.id, row.owner);
      }
      if (!furthest || row.toMm > furthest.toMm) furthest = row;
    }
  }
  for (const [id, other] of overlaps) results.set(id, { refused: `its paving or strips overlap ${other.name}. Move them apart or use smaller radii` });
  return { results, overlaps };
}

/** The other junction that would share a cut or a mouth with this proposal. */
export function junctionConflict(elements: Elements, proposal: Owner & { solved: SolvedJunction }): Owner | undefined {
  return checkJunctions(elements, "metric", proposal).overlaps.get(proposal.id);
}

const solvedJunctions = new WeakMap<Elements, Map<UnitSystem, Solved>>();
/** Every junction worked out once for one state of the model. A draft still being written is never remembered. */
export function junctionsSolved(elements: Elements, units: UnitSystem = "metric"): Solved {
  const cache = solvedJunctions.get(elements);
  const kept = cache?.get(units);
  if (kept) return kept;
  const { results } = checkJunctions(elements, units);
  if (recordSlots(elements)) solvedJunctions.set(elements, (cache ?? new Map<UnitSystem, Solved>()).set(units, results));
  return results;
}

/** Station ranges junctions take from a strip, in order. */
export function stripCuts(elements: Elements, strip: Pick<RoadStrip, "id">, solved = junctionsSolved(elements)): { readonly fromMm: number; readonly toMm: number }[] {
  return [...solved.values()].flatMap((j) => { const c = "refused" in j ? undefined : j.cuts.get(strip.id); return c ? [c] : []; }).sort((a, b) => a.fromMm - b.fromMm);
}

/** The parts of a strip that are left once junctions have taken theirs, in station order. */
export function stripPieces(elements: Elements, strip: RoadStrip, path: RoadPath): RoadPath[] {
  const cuts = stripCuts(elements, strip);
  if (cuts.length === 0) return [path];
  const found = alignmentPath(elements, strip.alignmentId);
  if (!found) return [];
  const out: RoadPath[] = [];
  let at = path.fromMm;
  for (const c of [...cuts, { fromMm: path.toMm, toMm: path.toMm }]) {
    if (c.fromMm - at > 1) {
      const piece = roadPath(found.path, found.levelMm, { fromMm: at, toMm: Math.min(c.fromMm, path.toMm) });
      if (!("problem" in piece)) out.push(piece);
    }
    at = Math.max(at, c.toMm);
  }
  return out;
}

export function cornerSection(corner: RoadCornerStrip, solved: SolvedCorner): StripSection {
  return { innerOffsetMm: corner.innerMm === 0 ? 0 : solved.out * corner.innerMm, outerOffsetMm: solved.out * (corner.innerMm + corner.widthMm), innerRiseMm: corner.innerRiseMm, outerRiseMm: corner.innerRiseMm + corner.riseMm };
}

/** What a corner strip is drawn along, or null when its junction isn't there or can't be worked out. */
export function cornerOf(elements: Elements, corner: RoadCornerStrip): SolvedCorner | null {
  const j = junctionsSolved(elements).get(corner.junctionId);
  return j && !("refused" in j) ? j.corners[corner.corner] : null;
}

/** Either arm of another junction on these roads can move its opening
 * into ours. Include those alignments in sheet, quantity and grading reads. */
export function junctionReads(elements: Elements, j: Pick<RoadJunction, "throughRoadId" | "sideRoadId"> & { readonly id?: string; readonly junctionId?: string }): ElementId[] {
  const shares = (id: string) => id === j.throughRoadId || id === j.sideRoadId;
  const neighbours = roadJunctions(elements).filter(other => other.id !== (j.junctionId ?? j.id) && (shares(other.throughRoadId) || shares(other.sideRoadId)));
  const roads = new Set([j.throughRoadId, j.sideRoadId, ...neighbours.flatMap(other => [other.throughRoadId, other.sideRoadId])]);
  const strips = [...roads].flatMap(id => roadStrips(elements, id));
  const lines = [...new Set(strips.map((s) => s.alignmentId))];
  return [...neighbours.map(other => other.id), ...strips.map((s) => s.id), ...lines, ...lines.flatMap((l) => { const at = alignmentPath(elements, l)?.path.levelId; return at ? [at] : []; })].map(asElementId);
}

/** Either alignment and either set of strips can change a side road's grading limit. */
export function gradingJunctionReads(elements: Elements, roadId: string): ElementId[] {
  return roadJunctions(elements).flatMap(j => j.sideRoadId === roadId ? [asElementId(j.id), ...junctionReads(elements, j)] : []);
}

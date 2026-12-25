// SPDX-License-Identifier: Apache-2.0
import { areaRingsProblem, asElementId } from "@permitzip/bim-kernel";
import { pathLength, pathPieces, pointAtStation, type PathPlacement, type PathSegment } from "@permitzip/bim-pack/runtime";
import type { CorridorDesign, CorridorGeometry, CorridorSection } from "./corridor-types";
import { MAX_TIN_FACES } from "./landxml";
import { DEGENERATE_AREA_MM2 } from "./surfaces";

const MAX_SECTIONS = 2000;
const EPS_MM = 1e-5;
const DEG = Math.PI / 180;

function limit(): never {
  throw new Error("Corridor exceeds 2,000 sections or 8,000 triangles. Increase the interval, simplify the template or split the alignment.");
}

function item<T>(points: readonly T[], index: number): T {
  const p = points[index];
  if (p === undefined) throw new Error("Incomplete corridor geometry.");
  return p;
}

/** Shared geometry for chainage, sections and exchange. Bulge belongs to the outgoing segment. */
export function corridorPath(alignment: CorridorDesign["alignment"]): Pick<PathPlacement, "start" | "segments"> {
  if (alignment.length < 2) throw new Error("An alignment needs at least two points.");
  if (alignment.length > MAX_SECTIONS) limit();
  if (item(alignment, alignment.length - 1).bulge) throw new Error("The last alignment point has no outgoing arc.");
  const first = item(alignment, 0);
  const segments = alignment.slice(1).map((p, i): PathSegment => {
    const prev = item(alignment, i);
    const to = { x: p.xMm, y: p.yMm };
    return prev.bulge ? { kind: "arc", to, bulge: prev.bulge } : { kind: "line", to };
  });
  return { start: { x: first.xMm, y: first.yMm }, segments };
}

export function corridorLengthMm(alignment: CorridorDesign["alignment"]): number {
  return pathLength(corridorPath(alignment));
}

/** One path per piece keeps successive kernel station queries independent of the full alignment length. */
function piecesOf(alignment: CorridorDesign["alignment"]) {
  const plan = corridorPath(alignment);
  let start = 0;
  return pathPieces(plan).map((piece, i) => {
    const path: PathPlacement = {
      kind: "path", levelId: asElementId("corridor-datum"), lateral: "center", offsetMm: 0,
      start: piece.from, segments: [item(plan.segments, i)],
    };
    if (!Number.isFinite(piece.lengthMm) || piece.lengthMm <= EPS_MM) throw new Error(`Alignment segment ${i + 1} has no usable length.`);
    const result = { path, piece, start, end: start + piece.lengthMm };
    start = result.end;
    return result;
  });
}

type Piece = ReturnType<typeof piecesOf>[number];

function position({ path, start, piece }: Piece, distance: number) {
  const at = pointAtStation(path, Math.max(0, Math.min(piece.lengthMm, distance - start)));
  if (!at) throw new Error("Section lies outside the alignment.");
  // Retain the supplied endpoint coordinates exactly, even for very shallow arcs.
  if (distance <= start) return { ...at, point: piece.from };
  if (distance >= start + piece.lengthMm) return { ...at, point: piece.to };
  return at;
}

interface Join {
  readonly angle: number;
  readonly multiplier: number;
  readonly setback: number;
}

/** At a tangent discontinuity, intersect the two offset tangents on the angle bisector. */
function joint(before: Piece, after: Piece, left: number, right: number): Join {
  const incoming = position(before, before.end).directionDeg * DEG;
  const outgoing = position(after, after.start).directionDeg * DEG;
  const turn = Math.atan2(Math.sin(outgoing - incoming), Math.cos(outgoing - incoming));
  const multiplier = 1 / Math.cos(turn / 2);
  if (multiplier > 4) throw new Error("Alignment reverses too sharply for a mitre. Insert a curve or soften the bend.");
  return {
    angle: incoming + turn / 2,
    multiplier,
    setback: Math.abs(Math.tan(turn / 2)) * (turn > 0 ? left : right),
  };
}

function verticalProfile(design: CorridorDesign, length: number, events: number[]) {
  const { profile, startStationMm } = design;
  if (profile.length < 2) throw new Error("A profile needs at least two points.");
  if (profile.length > MAX_SECTIONS) limit();
  const last = profile.length - 1;
  const points = profile.map((p, i) => {
    let distance = p.stationMm - startStationMm;
    const curve = p.curveLengthMm ?? 0;
    if (i === 0 || i === last) {
      const expected = i === 0 ? 0 : length;
      if (Math.abs(distance - expected) > 1) {
        throw new Error(`Profile must span stations (mm) ${startStationMm} to ${(startStationMm + length).toFixed(3)} within ±1 mm.`);
      }
      if (curve !== 0) throw new Error("Only interior profile points can have vertical curves.");
      distance = expected;
    }
    if (curve < 0) throw new Error("Vertical curve lengths cannot be negative.");
    return { distance, z: p.elevationMm, curve };
  });
  const slopes = points.slice(1).map((b, i) => {
    const a = item(points, i);
    const run = b.distance - a.distance;
    if (!(run > EPS_MM)) throw new Error("Profile stations must increase strictly along the alignment.");
    if ((a.curve + b.curve) / 2 > run + EPS_MM) throw new Error("Vertical curves overlap or extend beyond the alignment.");
    return (b.z - a.z) / run;
  });
  const curves = points.map(({ distance, z, curve }, i) => {
    const grade = slopes[i - 1] ?? item(slopes, 0);
    const outgoing = slopes[i] ?? grade;
    const begin = distance - curve / 2, end = distance + curve / 2;
    events.push(distance);
    if (curve > 0) {
      // Constant grade change per unit run. Chord error = |dg/ds| * span² / 8.
      const rate = (outgoing - grade) / curve;
      const parts = Math.max(1, Math.ceil(Math.sqrt(Math.abs(rate) / (8 * 5)) * curve));
      if (parts > MAX_SECTIONS || events.length + parts > 5 * MAX_SECTIONS) limit();
      for (let j = 0; j <= parts; j++) events.push(begin + curve * j / parts);
      if (grade * outgoing < 0) events.push(begin - grade / rate);
    }
    return { begin, end, z, distance, grade, outgoing };
  });
  // Sections are sampled in ascending order. Each profile point is visited once.
  let i = 0;
  return (s: number) => {
    while (i < last && s >= item(curves, i + 1).begin) i++;
    const p = item(curves, i);
    if (s < p.end) {
      const x = s - p.begin;
      const change = (p.outgoing - p.grade) * x / (p.end - p.begin);
      return { z: p.z + p.grade * (s - p.distance) + change * x / 2, gradePct: (p.grade + change) * 100 };
    }
    return { z: p.z + p.outgoing * (s - p.distance), gradePct: p.outgoing * 100 };
  };
}

function widthProfile(design: CorridorDesign, length: number, events: number[], left: number, right: number) {
  const { widths, startStationMm } = design;
  if (!widths) return { at: () => ({ left, right }), controls: [] };
  if (!widths.length || widths.length > 500) throw new Error("Supply between 1 and 500 width controls.");
  if (left <= 0 || right <= 0) throw new Error("Width controls need template offsets on both sides of the centreline.");
  let previous = -Infinity;
  const controls = widths.map(({ stationMm, leftMm, rightMm }) => {
    const s = stationMm - startStationMm;
    if (!(s >= 0 && s <= length + 1)) throw new Error("Width stations must lie on the alignment.");
    const distance = Math.min(s, length);
    if (!(distance > previous + EPS_MM)) throw new Error("Width stations must increase strictly.");
    if (!(leftMm > 0 && rightMm > 0)) throw new Error("Widths must be positive on both sides.");
    events.push(distance);
    previous = distance;
    return { distance, left: leftMm, right: rightMm };
  });
  function at(s: number) {
    const i = controls.findIndex(p => p.distance >= s);
    if (i < 0) return item(controls, controls.length - 1);
    const b = item(controls, i);
    if (i === 0 || s === b.distance) return b;
    const a = item(controls, i - 1);
    const t = (s - a.distance) / (b.distance - a.distance);
    return { left: a.left + (b.left - a.left) * t, right: a.right + (b.right - a.right) * t };
  }
  return { at, controls };
}

function sampleSections(design: CorridorDesign, pieces: readonly Piece[], length: number): CorridorSection[] {
  const { template, intervalMm } = design;
  if (!(intervalMm > 0) || !Number.isFinite(intervalMm)) throw new Error("Section interval must be positive.");
  if (length / intervalMm >= MAX_SECTIONS) limit();
  if (template.length < 3 || !template.some((t) => t.offsetMm === 0 && t.deltaMm === 0)) {
    throw new Error("Include the centreline at zero offset and zero height, and at least two other template points.");
  }
  for (let i = 1; i < template.length; i++) {
    if (!(item(template, i).offsetMm > item(template, i - 1).offsetMm)) throw new Error("Template offsets must increase strictly from right to left.");
  }
  const right = -item(template, 0).offsetMm, left = item(template, template.length - 1).offsetMm;
  const joins = new Map<number, Join>();
  const events = [0, length];
  const elevation = verticalProfile(design, length, events);
  const widths = widthProfile(design, length, events, left, right);
  const fixed = design.sectionDirectionDeg === undefined ? undefined : (design.sectionDirectionDeg - 90) * DEG;
  for (const [i, part] of pieces.entries()) {
    const { start, piece } = part;
    const previous = pieces[i - 1];
    const width = widths.at(start);
    if (fixed !== undefined) {
      // Both ends and the entire angular sweep must stay on the left side of the tangent.
      const turn = position(part, start).directionDeg * DEG - fixed;
      const from = Math.atan2(Math.sin(turn), Math.cos(turn));
      const to = from + (piece.kind === "arc" ? piece.sweep : 0);
      if (!(Math.max(Math.abs(from), Math.abs(to)) < Math.PI / 2 - 1e-10)) {
        throw new Error("Fixed section direction must point left of the alignment along its entire length.");
      }
    } else if (previous) joins.set(start, joint(previous, part, width.left, width.right));
    events.push(start);
    if (piece.kind === "arc") {
      const spans = [width, widths.at(part.end), ...widths.controls.filter(c => c.distance > start && c.distance < part.end)];
      const inside = Math.max(...spans.map(w => piece.sweep > 0 ? w.left : w.right));
      if (fixed === undefined && piece.radiusMm <= inside) throw new Error("Inside offset reaches the arc centre. Increase the radius or narrow the template.");
      // Limit the outer chord error to 10 mm and the angular step to 5 degrees.
      const outer = piece.radiusMm + Math.max(...spans.map(w => piece.sweep > 0 ? w.right : w.left));
      const maxAngle = Math.min(5 * DEG, Math.sqrt(8 * 10 / outer));
      const parts = Math.ceil(Math.abs(piece.sweep) / maxAngle);
      if (parts > MAX_SECTIONS || events.length + parts > 7 * MAX_SECTIONS) limit();
      for (let j = 1; j < parts; j++) events.push(start + piece.lengthMm * j / parts);
    }
  }
  // Suppress optional grid samples that would extend through the inside of a mitre.
  // Retain required geometry events: an actual fold there must fail the mesh checks.
  let i = 0;
  for (let j = 1; j * intervalMm < length; j++) {
    const s = j * intervalMm;
    while (s > item(pieces, i).end) i++;
    const p = item(pieces, i);
    if (s - p.start > (joins.get(p.start)?.setback ?? 0) + EPS_MM &&
        p.end - s > (joins.get(p.end)?.setback ?? 0) + EPS_MM) events.push(s);
  }
  events.sort((a, b) => a - b);
  const stations: number[] = [];
  for (const event of events) {
    const s = Math.max(0, Math.min(event, length));
    const prev = stations.at(-1);
    if (prev === undefined || s - prev > EPS_MM) stations.push(s);
    else if (joins.has(s) || s === length) stations[stations.length - 1] = s;
  }
  if (stations.length > MAX_SECTIONS || (stations.length - 1) * (template.length - 1) * 2 > MAX_TIN_FACES) limit();
  i = 0;
  return stations.map((s) => {
    while (i < pieces.length - 1 && s > item(pieces, i).end) i++;
    const { point, directionDeg } = position(item(pieces, i), s);
    const join = joins.get(s);
    const angle = join?.angle ?? directionDeg * DEG;
    const section = fixed ?? angle;
    const width = widths.at(s);
    const scale = join?.multiplier ?? 1;
    const { z, gradePct } = elevation(s);
    const points = template.map(({ offsetMm, deltaMm }) => {
      const original = offsetMm > 0 ? left : right;
      const target = offsetMm > 0 ? width.left : width.right;
      const factor = offsetMm === 0 ? 1 : target / original;
      // Preserve control widths exactly at the edges.
      const offset = (Math.abs(offsetMm) === original ? Math.sign(offsetMm) * target : offsetMm * factor) * scale;
      return {
        x: point.x - Math.sin(section) * offset,
        y: point.y + Math.cos(section) * offset,
        z: z + deltaMm * factor,
        offsetMm: offset,
      };
    });
    return { stationMm: design.startStationMm + s, directionDeg: Math.atan2(Math.sin(angle), Math.cos(angle)) / DEG, gradePct, points };
  });
}

/** One triangulation for drawing, terrain queries and takeoff. Thickness is vertical. */
export function buildCorridor(design: CorridorDesign): CorridorGeometry {
  if (!(design.depthMm > 0) || !Number.isFinite(design.depthMm)) throw new Error("Corridor depth must be positive.");
  const pieces = piecesOf(design.alignment);
  const lengthMm = item(pieces, pieces.length - 1).end;
  const sections = sampleSections(design, pieces, lengthMm);
  const width = design.template.length;
  const vertices = sections.flatMap((s) => s.points);
  const faces: { a: number; b: number; c: number }[] = [];
  let planAreaM2 = 0, surfaceAreaM2 = 0;
  function add(a: number, b: number, c: number): void {
    const p = item(vertices, a), q = item(vertices, b), r = item(vertices, c);
    const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z;
    const vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z;
    const nz = ux * vy - uy * vx;
    if (!(nz > 0)) throw new Error("Corridor folds or collapses at a section. Widen the bend or narrow the template.");
    if (nz <= DEGENERATE_AREA_MM2) throw new Error("Tiny corridor triangle. Separate nearly coincident stations or offsets.");
    planAreaM2 += nz / 2e6;
    surfaceAreaM2 += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) / 2e6;
    faces.push({ a, b, c });
  }
  for (let i = 1; i < sections.length; i++) {
    for (let j = 0; j < width - 1; j++) {
      const a = (i - 1) * width + j;
      add(a, a + width, a + width + 1);
      add(a, a + width + 1, a + 1);
    }
  }
  // Locally positive triangles alone cannot rule out overlap with a distant reach.
  const ring = [...sections.map((s) => item(s.points, 0)), ...sections.map((s) => item(s.points, width - 1)).reverse()];
  const problem = areaRingsProblem(ring);
  if (problem) throw new Error(`Invalid corridor footprint: ${problem}`);
  return { lengthMm, planAreaM2, surfaceAreaM2, volumeM3: planAreaM2 * design.depthMm / 1000, sections, faces };
}

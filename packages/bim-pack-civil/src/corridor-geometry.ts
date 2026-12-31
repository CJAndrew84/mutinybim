// SPDX-License-Identifier: Apache-2.0
import { areaRingsProblem } from "@permitzip/bim-kernel";
import { corridorLengthMm, corridorPieces, pointAlong } from "./corridor-pieces";
import { mitreStretch, offsetPoint, pathTurn, roadFrame } from "./road-geometry";
export { corridorLengthMm, corridorPath, corridorPieces, corridorHit, pointAlong, type CorridorPiece } from "./corridor-pieces";
import type { CorridorDesign, CorridorGeometry, CorridorSection } from "./corridor-types";
import { addAssemblyEvents } from "./assembly-types";
import { assemblyGeometry } from "./assembly-geometry";
import { sampleSuperelevation } from "./superelevation";
import { addJunctionEvents, addReturnSamples, closeOpeningSeams, flareSections, openingSamples } from "./junction-section";
import { projectRoadAssets, type RoadAssetInstance } from "./road-assets-projection";
import { validateOffsetRuns } from "./offset-alignments";
import { sampleVertical } from "./vertical-design";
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

function piecesOf(alignment: CorridorDesign["alignment"]) {
  let start = 0;
  return corridorPieces(alignment).map((piece, i) => {
    if (!Number.isFinite(piece.lengthMm) || piece.lengthMm <= EPS_MM) throw new Error(`Alignment segment ${i + 1} has no usable length.`);
    const result = { piece, start, end: start + piece.lengthMm };
    start = result.end;
    return result;
  });
}

type Piece = ReturnType<typeof piecesOf>[number];

function position({ start, piece }: Piece, distance: number) {
  return pointAlong(piece, distance - start);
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
  const turn = pathTurn(incoming, outgoing);
  const multiplier = mitreStretch(turn);
  if (multiplier > 4) throw new Error("Alignment reverses too sharply for a mitre. Insert a curve or soften the bend.");
  return {
    angle: incoming + turn / 2,
    multiplier,
    setback: Math.abs(Math.tan(turn / 2)) * (turn > 0 ? left : right),
  };
}

export function widthProfile(design: CorridorDesign, length: number, events: number[], left: number, right: number) {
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

/** Width controls are measured before any corner mitre, so inserting a control preserves the design. */
export function corridorWidthsAt(design: CorridorDesign, stationMm: number) {
  const length = corridorLengthMm(design.alignment);
  const s = stationMm - design.startStationMm;
  if (!(s >= -EPS_MM && s <= length + EPS_MM)) throw new Error("Chainage is outside this alignment.");
  const left = item(design.template, design.template.length - 1).offsetMm;
  const right = -item(design.template, 0).offsetMm;
  const widths = widthProfile(design, length, [], left, right).at(Math.min(length, Math.max(0, s)));
  return { stationMm, leftMm: widths.left, rightMm: widths.right };
}

function sampleSections(design: CorridorDesign, pieces: readonly Piece[], length: number, query?: readonly number[]): CorridorSection[] {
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
  const returns = addJunctionEvents(design, events, length);
  addAssemblyEvents(design, events, length);
  const elevation = sampleVertical(design, length, events, MAX_SECTIONS, limit);
  const widths = widthProfile(design, length, events, left, right);
  const rotation = sampleSuperelevation(design, length, events, widths.at, MAX_SECTIONS, limit);
  const fixed = design.sectionDirectionDeg === undefined ? undefined : (design.sectionDirectionDeg - 90) * DEG;
  for (const [i, part] of pieces.entries()) {
    const { start, piece } = part;
    const previous = pieces[i - 1];
    const width = widths.at(start);
    if (fixed !== undefined) {
      // Both ends and the entire angular sweep must stay on the left side of the tangent.
      const from = pathTurn(fixed, position(part, start).directionDeg * DEG);
      const to = from + (piece.kind === "line" ? 0 : piece.sweep);
      if (!(Math.max(Math.abs(from), Math.abs(to)) < Math.PI / 2 - 1e-10)) {
        throw new Error("Fixed section direction must point left of the alignment along its entire length.");
      }
    } else if (previous) joins.set(start, joint(previous, part, width.left, width.right));
    events.push(start);
    if (piece.kind !== "line") {
      const spans = [width, widths.at(part.end), ...widths.controls.filter(c => c.distance > start && c.distance < part.end)];
      const inside = Math.max(...spans.map(w => piece.sweep > 0 ? w.left : w.right));
      if (fixed === undefined && piece.radiusMm <= inside) throw new Error("Inside offset reaches the arc centre. Increase the radius or narrow the template.");
      // Limit the outer chord error to 10 mm and the angular step to 5 degrees.
      const outer = piece.radiusMm + Math.max(...spans.map(w => piece.sweep > 0 ? w.right : w.left));
      const maxAngle = Math.min(5 * DEG, Math.sqrt(8 * 10 / outer));
      // Use maximum curvature throughout the spiral. The offset also accelerates with the curvature rate.
      const rate = piece.kind === "spiral"
        ? Math.abs(piece.transition.endCurvaturePerM - piece.transition.startCurvaturePerM) / (1000 * piece.lengthMm) : 0;
      const offsetAcceleration = (outer - piece.radiusMm) * rate;
      const parts = Math.ceil(Math.max(piece.lengthMm / piece.radiusMm / maxAngle,
        piece.lengthMm * Math.sqrt((outer / (piece.radiusMm ** 2) + offsetAcceleration) / 80)));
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
  addReturnSamples(events, returns);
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
  const samples = !query ? stations : [...new Set([...query.flatMap(q => openingSamples(design, q)), ...returns?.endpoints ?? []])].sort((a, b) => a - b);
  const rows: CorridorSection[] = samples.map((s) => {
    while (i < pieces.length - 1 && s > item(pieces, i).end) i++;
    const { point, directionDeg } = position(item(pieces, i), s);
    const join = joins.get(s);
    const angle = join?.angle ?? directionDeg * DEG;
    const section = fixed ?? angle;
    const width = widths.at(s);
    const tilt = rotation(s);
    const { z, gradePct } = elevation(s);
    const frame = roadFrame(design.startStationMm + s, point, z, section, join?.multiplier);
    const points = template.map(({ offsetMm, deltaMm }) => {
      const original = offsetMm > 0 ? left : right;
      const target = offsetMm > 0 ? width.left : width.right;
      const factor = offsetMm === 0 ? 1 : target / original;
      // Preserve control widths exactly at the edges.
      const offset = Math.abs(offsetMm) === original ? Math.sign(offsetMm) * target : offsetMm * factor;
      return {
        ...offsetPoint(frame, offset),
        z: frame.z + deltaMm * factor + Math.abs(offsetMm) * factor * (offsetMm > 0 ? tilt.left : tilt.right),
        offsetMm: offset * frame.stretch,
      };
    });
    return { stationMm: frame.stationMm, directionDeg: Math.atan2(Math.sin(angle), Math.cos(angle)) / DEG, gradePct, points };
  });
  flareSections(design, rows, returns);
  closeOpeningSeams(design, rows);
  if (!query) return rows;
  const indices = new Map(samples.map((s, idx) => [s, idx]));
  return query.map(q => item(rows, indices.get(q) ?? -1));
}

/** Evaluate a section directly on the design without inserting a mesh vertex or changing quantities. */
export function corridorSectionAt(design: CorridorDesign, stationMm: number): CorridorSection {
  const pieces = piecesOf(design.alignment);
  const length = item(pieces, pieces.length - 1).end;
  const distance = stationMm - design.startStationMm;
  if (!(distance >= -EPS_MM && distance <= length + EPS_MM)) throw new Error("Chainage is outside this alignment.");
  const atJoin = pieces.find(p => Math.abs(p.start - distance) < EPS_MM);
  const query = atJoin?.start ?? Math.min(length, Math.max(0, distance));
  return item(sampleSections(design, pieces, length, [query]), 0);
}

/** One triangulation for drawing, terrain queries and takeoff. Thickness is vertical. */
export function buildCorridor(design: CorridorDesign): CorridorGeometry {
  if (!(design.depthMm > 0) || !Number.isFinite(design.depthMm)) throw new Error("Corridor depth must be positive.");
  const pieces = piecesOf(design.alignment);
  const lengthMm = item(pieces, pieces.length - 1).end;
  const sections = sampleSections(design, pieces, lengthMm)
    .filter(s => s.stationMm >= design.startStationMm + (design.tie?.setbackMm ?? 0) - EPS_MM);
  validateOffsetRuns(design, sections);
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
  const result = { lengthMm, planAreaM2, surfaceAreaM2, volumeM3: planAreaM2 * design.depthMm / 1000, sections, faces };
  if (design.assemblies?.length) assemblyGeometry(design, result);
  if (design.assets?.length) {
    const rows = projectRoadAssets(design, sections, q => sampleSections(design, pieces, lengthMm, q));
    placementCache.set(sections, { design, rows });
  }
  return result;
}

const placementCache = new WeakMap<CorridorGeometry["sections"], { design: CorridorDesign; rows: RoadAssetInstance[] }>();

/** Reuse the validated corridor surface. Extra placement stations leave the triangulation and quantities untouched. */
export function roadAssetSchedule(design: CorridorDesign, geometry?: CorridorGeometry): readonly RoadAssetInstance[] {
  if (!design.assets?.length) return [];
  const found = geometry && placementCache.get(geometry.sections);
  if (found?.design === design) return found.rows;
  const result = placementCache.get(buildCorridor(design).sections);
  if (!result) throw new Error("Could not project the road assets.");
  return result.rows;
}

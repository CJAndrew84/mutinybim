// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { pathPieces } from "@permitzip/bim-pack/runtime";
import { corridorPath } from "./corridor-geometry";
import type { CorridorDesign } from "./corridor-types";

type Alignment = CorridorDesign["alignment"];
type Vertex = Alignment[number];
const rad = Math.PI / 180;
const limit = 1e10;
const epsilon = 1e-5;

const index = z.number().int().min(0).max(499);
const radiusMm = z.number().positive();
const lengthMm = z.number().positive();
const bearingDeg = z.number().min(0).max(360);
const turn = z.enum(["left", "right"]);
const coordinate = z.number().min(-limit).max(limit);
export const horizontalEditSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), index, xMm: coordinate, yMm: coordinate }),
  z.strictObject({ kind: z.literal("remove"), index }),
  z.strictObject({ kind: z.literal("split"), index, distanceMm: z.number().positive() }),
  z.strictObject({ kind: z.literal("fillet"), index, radiusMm }),
  z.strictObject({ kind: z.literal("line"), index }),
  z.strictObject({ kind: z.literal("arc"), index, radiusMm, turn, major: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("set"), index, bearingDeg, lengthMm }),
  z.strictObject({ kind: z.literal("append"), bearingDeg, lengthMm }),
  z.strictObject({ kind: z.literal("extendArc"), radiusMm, turn, lengthMm }),
]);
export type HorizontalEdit = z.output<typeof horizontalEditSchema>;

export interface HorizontalElement {
  readonly index: number;
  readonly startStationMm: number;
  readonly endStationMm: number;
  readonly lengthMm: number;
  /** Grid bearings clockwise from north. */
  readonly startBearingDeg: number;
  readonly endBearingDeg: number;
  /** Join angle at the beginning and change of bearing within this piece. Right positive. */
  readonly deflectionDeg: number;
  readonly sweepDeg: number;
  /** Zero for a tangent. */
  readonly radiusMm: number;
}

function compass(angle: number) {
  return ((angle % 360) + 360) % 360;
}

/** One row per native line or circular arc. The axis uses the same pieces as corridor sampling. */
export function horizontalElements(alignment: Alignment, startStationMm = 0): HorizontalElement[] {
  if (alignment.length > 500) throw new Error("An alignment can have up to 500 points.");
  let station = startStationMm;
  let previous: number | undefined;
  return pathPieces(corridorPath(alignment)).map((piece, i) => {
    const { from, to, lengthMm } = piece;
    if (!(lengthMm > epsilon) || !Number.isFinite(lengthMm)) throw new Error("Check the length of element " + (i + 1) + ".");
    const sweepDeg = piece.kind === "arc" ? -piece.sweep / rad : 0;
    const chord = Math.atan2(to.x - from.x, to.y - from.y) / rad;
    const startBearingDeg = compass(chord - sweepDeg / 2);
    const endBearingDeg = compass(chord + sweepDeg / 2);
    const deflectionDeg = previous === undefined ? 0 : compass(startBearingDeg - previous + 180) - 180;
    const start = station;
    previous = endBearingDeg;
    station += lengthMm;
    return {
      index: i, startStationMm: start, endStationMm: station, lengthMm, startBearingDeg, endBearingDeg,
      deflectionDeg, sweepDeg, radiusMm: piece.kind === "arc" ? piece.radiusMm : 0,
    };
  });
}

function get<T>(items: readonly T[], i: number): T {
  const value = items[i];
  if (!value) throw new Error("Choose an existing alignment point or element.");
  return value;
}

function shifted(from: Vertex, bearing: number, distance: number) {
  return { xMm: from.xMm + distance * Math.sin(bearing * rad), yMm: from.yMm + distance * Math.cos(bearing * rad) };
}

function outgoing(start: Vertex, sweep: number): Vertex {
  if (Math.abs(sweep) > 4 * Math.atan(10) + 1e-14) throw new Error("Arc sweep exceeds the model limit. Use two shorter arcs.");
  const bulge = Math.tan(-sweep / 4);
  if (sweep && Math.abs(bulge) < 1e-9) throw new Error("Arc is too shallow. Reduce the radius or use a tangent.");
  const { xMm, yMm } = start;
  return bulge ? { xMm, yMm, bulge: Math.max(-10, Math.min(10, bulge)) } : { xMm, yMm };
}

/** End coordinates from the tangent direction at the start, not from the chord bearing. */
function traverse(from: Vertex, bearing: number, length: number, sweep: number) {
  const half = sweep / 2;
  return shifted(from, bearing + half / rad, half === 0 ? length : length * Math.sin(half) / half);
}

/** A minor circular curve with continuous line tangents at both ends can recover its PI. */
export function canRefitHorizontal(elements: readonly HorizontalElement[], i: number): boolean {
  const a = elements[i - 1], arc = elements[i], b = elements[i + 1];
  if (!a || !arc || !b || a.radiusMm || b.radiusMm || !arc.radiusMm) return false;
  const angle = Math.abs(arc.sweepDeg);
  return angle > 1e-5 && angle < 180 - 1e-5 &&
    Math.abs(arc.deflectionDeg) < 1e-6 && Math.abs(b.deflectionDeg) < 1e-6;
}

/** Intersect the surrounding lines in local coordinates to keep the original tangents fixed. */
function recoverPI(points: Vertex[], elements: HorizontalElement[], i: number) {
  if (!canRefitHorizontal(elements, i)) throw new Error("Refitting needs a minor arc tangent to a straight at each end.");
  const pc = get(points, i), pt = get(points, i + 1);
  const incoming = get(elements, i - 1).endBearingDeg, outgoing = get(elements, i + 1).startBearingDeg;
  const cross = (pt.xMm - pc.xMm) * Math.cos(outgoing * rad) - (pt.yMm - pc.yMm) * Math.sin(outgoing * rad);
  const setback = cross / Math.sin((incoming - outgoing) * rad);
  if (!(setback > 0)) throw new Error("The tangent rays do not intersect ahead of the curve.");
  points.splice(i, 2, shifted(pc, incoming, setback));
}

function addFillet(points: Vertex[], elements: HorizontalElement[], i: number, radius: number) {
  const before = get(elements, i - 1), after = get(elements, i);
  if (before.radiusMm || after.radiusMm) throw new Error("Select the intersection of two straight tangents.");
  const delta = after.deflectionDeg * rad;
  if (Math.abs(delta) < 1e-8) throw new Error("These tangents are collinear. Move the intersection to make a turn.");
  if (Math.PI - Math.abs(delta) < 1e-8) throw new Error("Tangents cannot reverse at the intersection.");
  const tangent = Math.abs(Math.tan(delta / 2));
  const maximum = Math.min(before.lengthMm, after.lengthMm) - epsilon;
  const setback = radius * tangent;
  if (setback >= maximum) throw new Error("Curve does not fit. Use a radius below " + (maximum / tangent / 1000).toFixed(3) + " m.");
  const pi = get(points, i);
  const pc = shifted(pi, before.endBearingDeg, -setback);
  const pt = shifted(pi, after.startBearingDeg, setback);
  points.splice(i, 1, outgoing(pc, delta), pt);
}

function reshape(points: Vertex[], op: HorizontalEdit) {
  const i = "index" in op ? op.index : points.length - 1;
  const from = get(points, i);
  if (op.kind === "move") {
    points[i] = { ...from, xMm: op.xMm, yMm: op.yMm };
    return;
  }
  if (op.kind === "remove") {
    if (points.length <= 2) throw new Error("Keep at least two alignment points.");
    points.splice(i, 1);
    // Deleting an interior vertex replaces both adjoining pieces with their chord.
    if (i > 0) points[i - 1] = outgoing(get(points, i - 1), 0);
    return;
  }
  if (op.kind === "append") {
    points.push(shifted(from, op.bearingDeg, op.lengthMm));
    return;
  }
  const elements = horizontalElements(points);
  if (op.kind === "extendArc") {
    const sweep = op.lengthMm / op.radiusMm * (op.turn === "right" ? 1 : -1);
    points[i] = outgoing(from, sweep);
    points.push(traverse(from, get(elements, i - 1).endBearingDeg, op.lengthMm, sweep));
    return;
  }
  const to = get(points, i + 1);
  const part = get(elements, i);
  switch (op.kind) {
    case "fillet":
      if (part.radiusMm) recoverPI(points, elements, i);
      addFillet(points, part.radiusMm ? horizontalElements(points) : elements, i, op.radiusMm);
      return;
    case "line":
      points[i] = outgoing(from, 0);
      return;
    case "arc": {
      const half = Math.hypot(to.xMm - from.xMm, to.yMm - from.yMm) / 2;
      if (half > op.radiusMm + 1e-9) throw new Error("Arc diameter must span the chord. Minimum radius " + (half / 1000).toFixed(4) + " m.");
      const angle = 2 * Math.asin(Math.min(1, half / op.radiusMm));
      points[i] = outgoing(from, (op.turn === "right" ? 1 : -1) * (op.major ? 2 * Math.PI - angle : angle));
      return;
    }
    case "split": {
      if (op.distanceMm <= epsilon || op.distanceMm >= part.lengthMm - epsilon) throw new Error("Choose a chainage inside the selected element.");
      const total = part.sweepDeg * rad;
      const sweep = total * op.distanceMm / part.lengthMm;
      const middle = traverse(from, part.startBearingDeg, op.distanceMm, sweep);
      points.splice(i, 1, outgoing(from, sweep), outgoing(middle, total - sweep));
      return;
    }
    case "set": {
      const sweep = part.radiusMm ? Math.sign(part.sweepDeg) * op.lengthMm / part.radiusMm : 0;
      points[i] = outgoing(from, sweep);
      points[i + 1] = { ...to, ...traverse(from, op.bearingDeg, op.lengthMm, sweep) };
      return;
    }
  }
}

/** Immutable plan edit. End chainage and profile checks belong to the enclosing design. */
export function editHorizontal(alignment: Alignment, op: HorizontalEdit): Alignment {
  const parsed = horizontalEditSchema.safeParse(op);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error("Invalid horizontal edit " + issue?.path.join(".") + ". " + issue?.message);
  }
  const points = [...alignment];
  reshape(points, parsed.data);
  if (!points.every(p => Math.abs(p.xMm) <= limit && Math.abs(p.yMm) <= limit)) throw new Error("Point lies outside the project coordinate range.");
  horizontalElements(points);
  return points;
}

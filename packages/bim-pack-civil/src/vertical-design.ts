// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { parabolicProfileAt } from "@permitzip/bim-kernel";
import type { CorridorDesign } from "./corridor-types";

type Profile = CorridorDesign["profile"];
type Point = Profile[number];

const EPS_MM = 1e-5;
function item<T>(points: readonly T[], index: number): T {
  const p = points[index];
  if (p === undefined) throw new Error("Select an existing profile point.");
  return p;
}

/** All horizontal distances and levels are local millimetres. */
function coefficients(profile: Profile, startStationMm: number, length: number) {
  if (profile.length < 2) throw new Error("A profile needs at least two points.");
  if (profile.length > 500) throw new Error("Use at most 500 profile points.");
  const last = profile.length - 1;
  const points = profile.map((p, i) => {
    let distance = p.stationMm - startStationMm;
    const curve = p.curveLengthMm ?? 0;
    if (!(Math.abs(p.stationMm) <= 1e10 && Math.abs(p.elevationMm) <= 1e10 && Math.abs(curve) <= 1e8)) {
      throw new Error("Profile coordinates or curve length outside the supported range.");
    }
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
  return points.map(({ distance, z, curve }, i) => {
    const grade = slopes[i - 1] ?? item(slopes, 0);
    const outgoing = slopes[i] ?? grade;
    const begin = distance - curve / 2, end = distance + curve / 2;
    return { begin, end, z, distance, grade, outgoing, curve };
  });
}

type Segment = ReturnType<typeof coefficients>[number];

function evaluate(p: Segment, s: number) {
  if (s < p.end && p.curve > 0) {
    const { elevationMm, gradePct } = parabolicProfileAt(p.z, p.grade, p.outgoing, p.curve, s - p.distance);
    return { z: elevationMm, gradePct };
  }
  return { z: p.z + p.outgoing * (s - p.distance), gradePct: p.outgoing * 100 };
}

/** Feed corridor meshing with the same parabolas used by point queries and the long section. */
export function sampleVertical(design: CorridorDesign, length: number, events: number[], max: number, limit: () => never) {
  const curves = coefficients(design.profile, design.startStationMm, length);
  for (const { begin, distance, curve, grade, outgoing } of curves) {
    events.push(distance);
    if (curve > 0) {
      // Constant grade change per unit run. Chord error = |dg/ds| * span² / 8.
      const rate = (outgoing - grade) / curve;
      const parts = Math.max(1, Math.ceil(Math.sqrt(Math.abs(rate) / (8 * 5)) * curve));
      if (parts > max || events.length + parts > 5 * max) limit();
      for (let j = 0; j <= parts; j++) events.push(begin + curve * j / parts);
      if (grade * outgoing < 0) events.push(begin - grade / rate);
    }
  }
  // Sections are sampled in ascending order. Each profile point is visited once.
  let i = 0;
  return (s: number) => {
    while (i < curves.length - 1 && s >= item(curves, i + 1).begin) i++;
    return evaluate(item(curves, i), s);
  };
}

export interface VerticalElement {
  readonly stationMm: number;
  readonly elevationMm: number;
  readonly kind: "start" | "end" | "crest" | "sag" | "break" | "tangent";
  readonly inGradePct: number | null;
  readonly outGradePct: number | null;
  readonly lengthMm: number;
  /** Metres per percentage point of algebraic grade change. */
  readonly k: number | null;
  readonly beginMm: number;
  readonly endMm: number;
  readonly beginLevelMm: number;
  readonly endLevelMm: number;
  readonly turningStationMm: number | null;
  readonly turningLevelMm: number | null;
}

function segments(profile: Profile) {
  const start = item(profile, 0).stationMm;
  return coefficients(profile, start, item(profile, profile.length - 1).stationMm - start);
}

/** A crest or sag has a finite turning point only when its grade passes through zero. */
export function verticalElements(profile: Profile): readonly VerticalElement[] {
  const start = item(profile, 0).stationMm;
  return segments(profile).map((p, i) => {
    const delta = p.outgoing - p.grade;
    const flat = Math.abs(delta) < 1e-12;
    const turning = p.curve > 0 && !flat && p.grade * p.outgoing < 0 ? p.begin - p.grade * p.curve / delta : null;
    const last = i === profile.length - 1;
    return {
      stationMm: item(profile, i).stationMm, elevationMm: p.z,
      kind: i === 0 ? "start" : last ? "end" : flat ? "tangent" : p.curve === 0 ? "break" : delta > 0 ? "sag" : "crest",
      inGradePct: i === 0 ? null : p.grade * 100, outGradePct: last ? null : p.outgoing * 100,
      lengthMm: p.curve, k: p.curve === 0 || flat ? null : p.curve / (100000 * Math.abs(delta)),
      beginMm: start + p.begin, endMm: start + p.end,
      beginLevelMm: p.z - p.grade * p.curve / 2, endLevelMm: p.z + p.outgoing * p.curve / 2,
      turningStationMm: turning == null ? null : start + turning,
      turningLevelMm: turning == null ? null : evaluate(p, turning).z,
    };
  });
}

/** Exact finished level and slope at an absolute station, outgoing at a grade break. */
export function verticalAt(profile: Profile, stationMm: number): { elevationMm: number; gradePct: number } {
  const distance = stationMm - item(profile, 0).stationMm;
  const pieces = segments(profile);
  if (!(distance >= 0 && distance <= item(pieces, pieces.length - 1).distance)) throw new Error("Chainage outside the profile.");
  let i = 0;
  while (i + 1 < pieces.length && distance >= item(pieces, i + 1).begin) i++;
  const { z, gradePct } = evaluate(item(pieces, i), distance);
  return { elevationMm: z, gradePct };
}

export const verticalEditSchema = z.strictObject({
  stationMm: z.number().optional(), elevationMm: z.number().optional(),
  inGradePct: z.number().optional(), outGradePct: z.number().optional(),
  curveLengthMm: z.number().min(0).optional(), k: z.number().positive().optional(),
});
export type VerticalEdit = z.infer<typeof verticalEditSchema>;

/** Hold the selected point while setting a grade. The adjacent point changes elevation. */
export function editVertical(profile: Profile, index: number, patch: VerticalEdit): Profile {
  const change = verticalEditSchema.parse(patch);
  const point = item(profile, index);
  const before = profile[index - 1], after = profile[index + 1];
  const stationMm = change.stationMm ?? point.stationMm, elevationMm = change.elevationMm ?? point.elevationMm;
  if ((!before || !after) && stationMm !== point.stationMm) throw new Error("Endpoint chainages follow the horizontal alignment.");
  if (change.k !== undefined && change.curveLengthMm !== undefined) throw new Error("Set either K or the vertical curve length.");
  const result = [...profile];
  if (change.inGradePct !== undefined) {
    if (!before) throw new Error("The first point has no incoming grade.");
    result[index - 1] = { ...before, elevationMm: elevationMm - (stationMm - before.stationMm) * change.inGradePct / 100 };
  }
  if (change.outGradePct !== undefined) {
    if (!after) throw new Error("The last point has no outgoing grade.");
    result[index + 1] = { ...after, elevationMm: elevationMm + (after.stationMm - stationMm) * change.outGradePct / 100 };
  }
  let length = change.curveLengthMm ?? point.curveLengthMm;
  if (change.k !== undefined) {
    if (!before || !after) throw new Error("Only interior points can have K values.");
    const delta = (item(result, index + 1).elevationMm - elevationMm) / (after.stationMm - stationMm)
      - (elevationMm - item(result, index - 1).elevationMm) / (stationMm - before.stationMm);
    if (Math.abs(delta) < 1e-12) throw new Error("Set different incoming and outgoing gradients before setting K.");
    length = Math.abs(delta) * change.k * 100000;
  }
  result[index] = { stationMm, elevationMm, ...(length ? { curveLengthMm: length } : {}) };
  segments(result);
  return result;
}

/** Insert on a grade tangent. Existing curve lengths and grade intersections are retained. */
export function insertVertical(profile: Profile, stationMm: number, elevationMm?: number): Profile {
  const point: Point = { stationMm, elevationMm: elevationMm ?? verticalAt(profile, stationMm).elevationMm };
  const index = profile.findIndex(p => p.stationMm > stationMm);
  if (index <= 0 || stationMm <= item(profile, index - 1).stationMm) throw new Error("Pick a chainage between two profile points.");
  const result = [...profile.slice(0, index), point, ...profile.slice(index)];
  segments(result);
  return result;
}

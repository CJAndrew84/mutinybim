// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

const transition = z.number().finite().min(1).max(99);
const assembly = z.strictObject({
  inPct: transition, outPct: transition,
  kerbWidthMm: z.number().finite().min(10).max(2000).optional(),
  upstandMm: z.number().finite().min(0).max(2000).optional(),
  depthMm: z.number().finite().min(1).max(10_000).optional(),
  footwayWidthMm: z.number().finite().min(10).max(50_000).optional(),
}).refine(a => a.inPct + a.outPct <= 100, "The two transitions must fit within 100% of the return.")
  .refine(a => a.depthMm === undefined || a.upstandMm === undefined || a.depthMm > a.upstandMm,
    "The return depth must exceed its upstand.");

/** Optional controls on one return. The first radius and the road identities stay
 * on their parent junction. Lengths are millimetres. Split is a share of turn. */
export const kerbReturnDesignSchema = z.strictObject({
  exitRadiusMm: z.number().finite().min(100).max(1_000_000).optional(),
  splitPct: z.number().finite().min(1).max(99).optional(),
  liftMm: z.number().finite().min(-10_000).max(10_000).optional(),
  depthMm: z.number().finite().min(1).max(10_000).optional(),
  assembly: assembly.optional(),
}).refine(d => d.depthMm === undefined || !d.assembly, "Choose either a constant depth or a transition.")
  .refine(d => d.exitRadiusMm !== undefined || d.splitPct === undefined, "Choose an exit radius before splitting a kerb return.");
export type KerbReturnDesign = z.output<typeof kerbReturnDesignSchema>;

export interface KerbAssemblySection {
  readonly kerbWidthMm: number;
  readonly upstandMm: number;
  readonly depthMm: number;
  readonly footwayWidthMm?: number;
}

/** Chainage fractions, measured along the edge from the through-road tie.
 * Unspecified dimensions interpolate directly between the two parents. */
export function kerbAssemblyAt(design: KerbReturnDesign | undefined, fraction: number,
  entry: KerbAssemblySection, exit: KerbAssemblySection = entry): KerbAssemblySection {
  const a = design?.assembly;
  if (!a) return { ...entry, depthMm: design?.depthMm ?? entry.depthMm };
  const t = Math.min(1, Math.max(0, fraction));
  const into = Math.min(1, 100 * t / a.inPct), out = Math.min(1, 100 * (1 - t) / a.outPct);
  const at = (first: number, target: number | undefined, last: number) => {
    if (t === 0) return first;
    if (t === 1) return last;
    if (target === undefined) return first + (last - first) * t;
    return target + (first - target) * (1 - into) + (last - target) * (1 - out);
  };
  return {
    kerbWidthMm: at(entry.kerbWidthMm, a.kerbWidthMm, exit.kerbWidthMm),
    upstandMm: at(entry.upstandMm, a.upstandMm, exit.upstandMm),
    depthMm: at(entry.depthMm, a.depthMm, exit.depthMm),
    ...(entry.footwayWidthMm !== undefined && exit.footwayWidthMm !== undefined
      ? { footwayWidthMm: at(entry.footwayWidthMm, a.footwayWidthMm, exit.footwayWidthMm) } : {}),
  };
}

export function assemblyFractions(design: KerbReturnDesign) {
  const a = design.assembly;
  return a ? [0, a.inPct / 100, (100 - a.outPct) / 100, 1] : [0, 1];
}

/** Rise above the chord at a fraction of local arc length. The road edges
 * supply both levels. A signed middle ordinate defines a unique parabola. */
export function kerbLiftAt(design: KerbReturnDesign | undefined, fraction: number) {
  const t = Math.min(1, Math.max(0, fraction));
  return (design?.liftMm ?? 0) * 4 * t * (1 - t);
}

/** The entry tangent points along +x, the turn is towards +y. Mirror for a
 * right turn. Each arc starts on the exact end tangent of the preceding arc.
 * Resolving the end displacement into entry/exit directions gives the two
 * independent distances to the tangent intersection, also on skew junctions. */
export function kerbReturnPlan(radiusMm: number, turn: number, design?: KerbReturnDesign) {
  if (!Number.isFinite(radiusMm) || !(radiusMm > 0) || !(turn > 0 && turn < Math.PI))
    throw new Error("Enter a positive kerb radius and turn through less than 180 degrees.");
  const exit = design?.exitRadiusMm;
  const f = (design?.splitPct ?? 50) / 100;
  if (exit !== undefined && (!(exit > 0) || !Number.isFinite(exit) || !(f > 0 && f < 1)))
    throw new Error("Enter a positive exit radius and split the turn between the tangents.");
  const first = exit === undefined ? turn : turn * f;
  const advance = (x: number, y: number, heading: number, radius: number, delta: number) => {
    const chord = 2 * radius * Math.sin(delta / 2);
    return { x: x + chord * Math.cos(heading + delta / 2), y: y + chord * Math.sin(heading + delta / 2), heading: heading + delta };
  };
  const start = { x: 0, y: 0, heading: 0 };
  const a = { ...advance(0, 0, 0, radiusMm, first), radiusMm, turn: first, fromMm: 0, toMm: radiusMm * first, start };
  const b = exit === undefined ? undefined : {
    ...advance(a.x, a.y, first, exit, turn - first), radiusMm: exit, turn: turn - first,
    fromMm: a.toMm, toMm: a.toMm + exit * (turn - first), start: { x: a.x, y: a.y, heading: first },
  };
  const end = b ?? a;
  const square = turn === Math.PI / 2;
  const exitMm = !b && square ? radiusMm : end.y / Math.sin(turn);
  const entryMm = b ? end.x - exitMm * (square ? 0 : Math.cos(turn)) : exitMm;
  const pointAt = (s: number) => {
    const arc = b && s > a.toMm ? b : a;
    const p = arc.start;
    return advance(p.x, p.y, p.heading, arc.radiusMm, (Math.min(end.toMm, Math.max(0, s)) - arc.fromMm) / arc.radiusMm);
  };
  /** Inverse for the perpendicular corridor's flared cross-sections. On skew
   * junctions ordinate alone need not identify a side-road chainage. */
  const atRun = (runMm: number) => {
    if (!square) throw new Error("A return run requires perpendicular tangents.");
    if (runMm <= 0) return { ...start, stationMm: 0 };
    if (runMm >= end.y - 1e-9) return { x: entryMm, y: exitMm, heading: turn, stationMm: end.toMm };
    const arc = b && runMm > a.y ? b : a;
    const p = arc.start;
    // Compute the first arc by half angle to retain precision at the mouth.
    const heading = arc === a ? 2 * Math.asin(Math.sqrt(runMm / (2 * radiusMm))) :
      Math.acos(Math.max(0, Math.min(1, Math.cos(p.heading) - (runMm - p.y) / arc.radiusMm)));
    const stationMm = arc.fromMm + (heading - p.heading) * arc.radiusMm;
    return { ...pointAt(stationMm), stationMm };
  };
  return { entryMm, exitMm, lengthMm: end.toMm, arcs: b ? [a, b] : [a], pointAt, atRun };
}

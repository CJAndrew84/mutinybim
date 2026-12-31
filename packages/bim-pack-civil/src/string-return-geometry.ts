// SPDX-License-Identifier: Apache-2.0
import { pathPieces } from "@permitzip/bim-kernel";
import { z } from "zod";
import { civilLoft } from "./assembly-loft";
import type { CorridorSection } from "./corridor-types";
import { kerbAssemblyAt, kerbReturnDesignSchema, kerbReturnPlan } from "./kerb-return";
import { solveTangentReturn } from "./kerb-tangent";
import { offsetPoint, pathHeadingAt, pathPointAt, pathTurn, roadStationAt, roadStations } from "./road-geometry";

const coord = z.number().finite().min(-1e10).max(1e10);
const label = z.string().trim().min(1).max(120).refine(s => !/[\r\n\t]/.test(s), "Use a single line for the name.");
const vertex = z.strictObject({
  x: coord, y: coord, z: coord, bulge: z.number().min(-1).max(1).optional(),
});
const stringSchema = z.strictObject({
  name: label, points: z.array(vertex).min(2).max(500), segment: z.number().int().nonnegative(),
  offsetMm: z.number().min(-1e6).max(1e6), reverse: z.boolean(),
}).superRefine((s, ctx) => {
  if (s.segment >= s.points.length - 1) ctx.addIssue({ code: "custom", message: "Choose a segment between two vertices." });
  if (s.points.at(-1)?.bulge) ctx.addIssue({ code: "custom", message: "Put bulge on the start of an arc, not on the final point." });
  for (const [i, p] of s.points.entries()) {
    const prev = s.points[i - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 1)
      ctx.addIssue({ code: "custom", path: ["points", i], message: "Separate consecutive points by at least 1 mm in plan." });
  }
});
export const stringReturnDesignSchema = z.strictObject({
  name: label, entry: stringSchema, exit: stringSchema, radiusMm: z.number().min(100).max(1e6),
  design: kerbReturnDesignSchema.optional(), kerbWidthMm: z.number().min(10).max(50000),
  upstandMm: z.number().min(0).max(10000), depthMm: z.number().min(1).max(10000),
  footwayWidthMm: z.number().min(0).max(50000),
});
export type ConstructionString = z.output<typeof stringSchema>;
export type StringReturnDesign = z.output<typeof stringReturnDesignSchema>;

/** Parent chainage belongs to the full authored string. Reversing travel
 * never reverses chainage or changes which side a positive offset means. */
function parent(s: ConstructionString) {
  const from = s.points[s.segment], to = s.points[s.segment + 1], start = s.points[0];
  if (!start || !from || !to) throw new Error("Choose an entry and exit segment.");
  const pieces = pathPieces({ start, segments: s.points.slice(1).map((point, i) => {
    const bulge = s.points[i]?.bulge;
    return bulge ? { kind: "arc" as const, bulge, to: point } : { kind: "line" as const, to: point };
  }) });
  const piece = pieces[s.segment];
  if (!piece) throw new Error("Choose an existing segment.");
  const fromMm = pieces.slice(0, s.segment).reduce((a, p) => a + p.lengthMm, 0);
  const toMm = fromMm + piece.lengthMm;
  const speed = piece.kind === "arc" ? 1 - s.offsetMm * Math.sign(piece.sweep) / piece.radiusMm : 1;
  if (speed <= 1e-8) throw new Error("The offset crosses the centre of " + s.name + ". Reduce its magnitude.");
  const at = (stationMm: number) => {
    const distance = Math.max(0, Math.min(piece.lengthMm, stationMm - fromMm));
    const p = pathPointAt(piece, distance), az = pathHeadingAt(piece, distance);
    const point = { x: p.x - Math.sin(az) * s.offsetMm, y: p.y + Math.cos(az) * s.offsetMm };
    return { point, heading: az + (s.reverse ? Math.PI : 0), z: from.z + (to.z - from.z) * distance / piece.lengthMm };
  };
  const station = (t: number) => fromMm + piece.lengthMm * (s.reverse ? 1 - t : t);
  return { fromMm, toMm, station, at, speed: s.reverse ? -speed : speed, piece };
}

/** Sample only the selected, signed offset in the chosen direction. */
export function stringPoints(input: ConstructionString) {
  const parsed = stringSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the string.");
  const p = parent(parsed.data);
  const count = p.piece.kind === "arc" ? Math.max(2, Math.ceil(Math.abs(p.piece.sweep) /
    Math.min(Math.PI / 36, 2 * Math.acos(Math.max(-1, 1 - 5 / (p.piece.radiusMm * Math.abs(p.speed))))))) : 1;
  if (!(count < 20000)) throw new Error("Split the string into shorter arcs.");
  return Array.from({ length: count + 1 }, (_, i) => {
    const stationMm = p.station(i / count), frame = p.at(stationMm);
    return { ...frame.point, z: frame.z, stationMm };
  });
}

/** Seed the common tangent solver at the intersection of the two local
 * tangent lines. Prefer a solution near the exit of the first segment
 * and start of the second. Both contacts must lie on the selected spans. */
function fit(d: StringReturnDesign) {
  const entry = parent(d.entry), exit = parent(d.exit);
  const fractions = entry.piece.kind === "line" && exit.piece.kind === "line" ? [0] : [0, .5, 1];
  for (const i of fractions) for (const j of fractions) {
    const a = entry.station(1 - i), b = exit.station(j);
    const u = entry.at(a), v = exit.at(b);
    const turn = pathTurn(u.heading, v.heading), sine = Math.sin(turn);
    if (Math.abs(sine) < 1e-7) continue;
    const direction = turn > 0 ? 1 : -1;
    const plan = kerbReturnPlan(d.radiusMm, Math.abs(turn), d.design);
    const x = v.point.x - u.point.x, y = v.point.y - u.point.y;
    const run = (az: number) => (x * Math.sin(az) - y * Math.cos(az)) / sine;
    const guess = (s: typeof entry, value: number) => Math.min(s.toMm, Math.max(s.fromMm, value));
    const solved = solveTangentReturn({
      entry: { ...entry, guessMm: guess(entry, a + (run(v.heading) - plan.entryMm) / entry.speed) },
      exit: { ...exit, guessMm: guess(exit, b + (run(u.heading) + plan.exitMm) / exit.speed) },
      direction, radiusMm: d.radiusMm, design: d.design,
    });
    if (!("refused" in solved)) return { ...solved, direction } as const;
  }
  throw new Error("No tangent return fits the selected segments. Check travel directions, offsets and radii.");
}

export function buildStringReturn(input: StringReturnDesign) {
  const parsed = stringReturnDesignSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error("Check " + issue?.path.join(".") + ". " + issue?.message);
  }
  const d = parsed.data;
  const { path, entryMm, exitMm, turn, direction } = fit(d);
  const lengthMm = path.toMm;
  const assembly = d.design?.assembly;
  if (assembly?.footwayWidthMm !== undefined && !d.footwayWidthMm)
    throw new Error("Set a footway width at the ties before changing it on the return.");
  const samples = roadStations(path);
  if (!samples) throw new Error("The return is too long to sample.");
  const events = [lengthMm / 2, ...(assembly ? [lengthMm * assembly.inPct / 100, lengthMm * (1 - assembly.outPct / 100)] : [])];
  const chainages = [...samples.map(s => s.stationMm), ...events].sort((a, b) => a - b);
  const points: { x: number; y: number; z: number; stationMm: number }[] = [];
  const sections: CorridorSection[] = [];
  const bottomMm: number[] = [];
  const base = { kerbWidthMm: d.kerbWidthMm, upstandMm: d.upstandMm, depthMm: d.design?.depthMm ?? d.depthMm, footwayWidthMm: d.footwayWidthMm };
  const minimumRadius = Math.min(d.radiusMm, d.design?.exitRadiusMm ?? d.radiusMm);
  for (const stationMm of chainages) {
    if (stationMm - (points.at(-1)?.stationMm ?? -1) < .001) continue;
    const frame = roadStationAt(path, stationMm);
    if (!frame) throw new Error("Cannot sample the return at this station.");
    const section = kerbAssemblyAt(d.design, stationMm / lengthMm, base);
    const outer = section.kerbWidthMm + (section.footwayWidthMm ?? 0);
    if (outer >= minimumRadius) throw new Error("Increase the radius to fit the kerb and footway inside the turn.");
    if (section.depthMm < section.upstandMm) throw new Error("The total depth must cover the kerb upstand.");
    const z = frame.z + section.upstandMm;
    const widths = [0, section.kerbWidthMm, ...(d.footwayWidthMm ? [outer] : [])];
    if (direction === -1) widths.reverse();
    const row = widths.map(width => {
      const offsetMm = width * direction;
      bottomMm.push(z - section.depthMm);
      return { ...offsetPoint(frame, offsetMm), offsetMm, z };
    });
    points.push({ ...frame.point, stationMm, z: frame.z });
    sections.push({ stationMm, directionDeg: Math.atan2(-frame.left.x, frame.left.y) * 180 / Math.PI, gradePct: 0, points: row });
  }
  const loft = civilLoft(sections, bottomMm, d.name, direction === 1 ? 0 : sections[0]?.points.length === 3 ? 2 : 1);
  return { points, entryMm, exitMm, lengthMm, direction, turnDeg: turn * 180 / Math.PI,
    areaMm2: loft.geometry.planAreaM2 * 1e6, volumeMm3: loft.geometry.volumeM3 * 1e9, loft };
}

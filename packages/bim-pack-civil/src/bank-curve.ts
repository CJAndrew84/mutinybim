// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CorridorDesign } from "./corridor-types";
import { horizontalElements } from "./horizontal-design";
import { superelevationAt } from "./superelevation";

export const bankSchema = z.strictObject({
  index: z.number().int().min(0).max(498),
  ratePct: z.number().positive().max(100),
  runInMm: z.number().nonnegative(),
  runOutMm: z.number().nonnegative(),
});
export type BankOptions = z.output<typeof bankSchema>;

/** Set full bank on the circular arc, blend linearly to the existing falls on
 * both sides and retain every control outside the specified chainage range. */
export function bankCurve(design: CorridorDesign, options: BankOptions): NonNullable<CorridorDesign["superelevation"]> {
  const { index, ratePct, runInMm, runOutMm } = bankSchema.parse(options);
  const elements = horizontalElements(design.alignment, design.startStationMm);
  const arc = elements[index];
  if (!arc?.radiusMm || !design.alignment[index]?.bulge) throw new Error("Choose a circular arc for full bank.");
  const a = arc.startStationMm, b = arc.endStationMm;
  const start = design.startStationMm, end = elements.at(-1)?.endStationMm ?? b;
  const before = a - runInMm, after = b + runOutMm;
  if (before < start - 1e-5 || after > end + 1e-5) throw new Error("Runoff extends beyond the alignment. Shorten the run.");
  if ((runInMm < 0.001 && a > start + 1e-5) || (runOutMm < 0.001 && b < end - 1e-5)) {
    throw new Error("Supply a positive run length wherever the arc has room before or after it.");
  }
  const controls = (design.superelevation ?? []).filter(p => p.stationMm < before - 1e-5 || p.stationMm > after + 1e-5);
  if (runInMm > 1e-5) controls.push(superelevationAt(design, Math.max(start, before)));
  const leftPct = arc.sweepDeg > 0 ? ratePct : -ratePct;
  controls.push({ stationMm: a, leftPct, rightPct: -leftPct }, { stationMm: b, leftPct, rightPct: -leftPct });
  if (runOutMm > 1e-5) controls.push(superelevationAt(design, Math.min(end, after)));
  if (controls.length > 500) throw new Error("A road can have up to 500 superelevation controls.");
  return controls.sort((p, q) => p.stationMm - q.stationMm);
}

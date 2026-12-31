// SPDX-License-Identifier: Apache-2.0
import { widthProfile } from "./corridor-geometry";
import type { CorridorDesign } from "./corridor-types";
import { horizontalElements } from "./horizontal-design";
import { superelevationAt, transverseStations } from "./superelevation";
import { verticalElements } from "./vertical-design";

export interface DesignFinding {
  readonly kind: string;
  readonly stationMm: number;
  readonly actual: number;
  readonly limit: number;
  readonly unit: string;
  readonly message: string;
}

/** Compare model controls directly with the project's limits, independent of mesh spacing. */
export function designChecks(design: CorridorDesign): DesignFinding[] {
  const { criteria, startStationMm: start } = design;
  if (!criteria) return [];
  const findings: DesignFinding[] = [];
  const check = (kind: string, stationMm: number, actual: number, limit: number, unit: string, message: string, min = false) => {
    if ((min ? limit - actual : actual - limit) > 1e-8) findings.push({ kind, stationMm, actual, limit, unit, message });
  };
  const elements = horizontalElements(design.alignment, start);
  for (const e of elements) {
    const spiral = design.alignment[e.index]?.transition;
    const tight = spiral && Math.abs(spiral.endCurvaturePerM) > Math.abs(spiral.startCurvaturePerM) ? e.endStationMm : e.startStationMm;
    if (e.radiusMm > 0) check("radius", tight, e.radiusMm / 1000, criteria.minRadiusMm / 1000, "m", "Minimum plan radius", true);
    check("kink", e.startStationMm, Math.abs(e.deflectionDeg), criteria.maxKinkDeg, "°", "Maximum tangent discontinuity");
  }
  for (const p of verticalElements(design.profile)) {
    if (p.outGradePct !== null) check("grade", p.endMm, Math.abs(p.outGradePct), criteria.maxGradePct, "%", "Maximum gradient");
    if (p.kind !== "sag" && p.kind !== "crest" && p.kind !== "break") continue;
    const crest = (p.inGradePct ?? 0) > (p.outGradePct ?? 0);
    check(crest ? "crestK" : "sagK", p.stationMm, p.k ?? 0, crest ? criteria.minCrestK : criteria.minSagK, "m/%",
      (crest ? "Minimum crest K" : "Minimum sag K") + (p.kind === "break" ? " · grade break" : ""), true);
  }
  const length = (elements.at(-1)?.endStationMm ?? start) - start;
  const left = design.template.at(-1)?.offsetMm ?? 0, right = -(design.template[0]?.offsetMm ?? 0);
  const { at } = widthProfile(design, length, [], left, right);
  // The return arcs start at the edge of the mainline, in side-road chainage.
  if (design.junction && criteria.minReturnRadiusMm !== undefined) {
    const s = start + (design.tie?.setbackMm ?? 0), minimum = criteria.minReturnRadiusMm / 1000;
    const { leftRadiusMm, rightRadiusMm, leftReturn, rightReturn } = design.junction;
    check("returnRadius", s, Math.min(leftRadiusMm, leftReturn?.exitRadiusMm ?? Infinity) / 1000, minimum, "m", "Minimum left kerb return radius", true);
    check("returnRadius", s, Math.min(rightRadiusMm, rightReturn?.exitRadiusMm ?? Infinity) / 1000, minimum, "m", "Minimum right kerb return radius", true);
  }
  // Test each authored taper once, independent of intermediate crossfall controls.
  const widths = design.widths ?? [];
  for (const [i, b] of widths.entries()) {
    const a = widths[i - 1];
    if (!a) continue;
    const scale = 100 / (b.stationMm - a.stationMm);
    if (criteria.maxLeftTaperPct !== undefined)
      check("leftTaper", a.stationMm, Math.abs(b.leftMm - a.leftMm) * scale, criteria.maxLeftTaperPct, "%", "Maximum left taper");
    if (criteria.maxRightTaperPct !== undefined)
      check("rightTaper", a.stationMm, Math.abs(b.rightMm - a.rightMm) * scale, criteria.maxRightTaperPct, "%", "Maximum right taper");
  }
  const rows = transverseStations(design, length).map(s => ({ ...superelevationAt(design, s), ...at(s - start) }));
  for (const [i, b] of rows.entries()) {
    const a = rows[i - 1];
    for (const side of ["left", "right"] as const) {
      const label = side === "left" ? "Left" : "Right";
      const fall = side === "left" ? "leftPct" : "rightPct";
      const value = Math.abs(b[fall]);
      if (!a || value !== Math.abs(a[fall])) check("crossfall", b.stationMm, value, criteria.maxCrossfallPct, "%", label + " edge crossfall");
      if (!a || b.stationMm - a.stationMm < 1e-5) continue;
      // Relative edge gradient = d(width * fall)/ds. Its maximum absolute
      // value occurs at one of the interval ends, including inside a taper.
      const dw = b[side] - a[side], dc = b[fall] - a[fall];
      const grad = (p: typeof b) => Math.abs((dw * p[fall] + dc * p[side]) / (b.stationMm - a.stationMm));
      const g0 = grad(a), g1 = grad(b);
      check("runoff", g0 >= g1 ? a.stationMm : b.stationMm, Math.max(g0, g1), criteria.maxRunoffPct, "%", label + " relative edge gradient");
    }
  }
  return findings.sort((a, b) => a.stationMm - b.stationMm);
}

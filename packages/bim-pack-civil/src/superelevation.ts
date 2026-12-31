// SPDX-License-Identifier: Apache-2.0
import { boundSide } from "./target-links";
import type { CorridorDesign } from "./corridor-types";

type Cant = NonNullable<CorridorDesign["superelevation"]>[number];
const EPS = 1e-5;

export function templateFalls(design: CorridorDesign) {
  const right = design.template[0], left = design.template.at(-1);
  const leftPct = left && left.offsetMm > 0 ? 100 * left.deltaMm / left.offsetMm : 0;
  const rightPct = right && right.offsetMm < 0 ? -100 * right.deltaMm / right.offsetMm : 0;
  return { leftPct, rightPct };
}

/** Signed percentage from pivot to outer edge. Hold the first and last controls. */
export function superelevationAt(design: CorridorDesign, stationMm: number): Cant {
  const rows = design.superelevation;
  if (!rows?.length) return { stationMm, ...templateFalls(design) };
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) {
    const i = (lo + hi) >>> 1;
    if ((rows[i]?.stationMm ?? Infinity) < stationMm) lo = i + 1;
    else hi = i;
  }
  const a = rows[lo - 1], b = rows[lo];
  if (!b) throw new Error("Missing superelevation control.");
  if (!a || stationMm >= b.stationMm) return { ...b, stationMm };
  const t = (stationMm - a.stationMm) / (b.stationMm - a.stationMm);
  return { stationMm, leftPct: a.leftPct + t * (b.leftPct - a.leftPct), rightPct: a.rightPct + t * (b.rightPct - a.rightPct) };
}

/** Common knots for the product of linearly varying crossfall and width. */
export function transverseStations(design: CorridorDesign, length: number) {
  const start = design.startStationMm, end = start + length;
  const stations = [start, end];
  const bound = design.offsets?.filter(o => boundSide(design, o)) ?? [];
  for (const rows of [bound.length < 2 ? design.widths : undefined, ...bound.map(o => o.controls), design.superelevation]) {
    for (const r of rows ?? []) stations.push(Math.max(start, Math.min(end, r.stationMm)));
  }
  return [...new Set(stations)].sort((a, b) => a - b);
}

/**
 * Rotate each half of the template about the axis. Adding one slope difference to
 * every segment on a side preserves changes in slope at shoulders and verges.
 * Width changes apply in the section plane before any join-mitre extension.
 */
export function sampleSuperelevation(design: CorridorDesign, length: number, events: number[],
    widthAt: (s: number) => { left: number; right: number }, max: number, limit: () => never) {
  const { superelevation, startStationMm: start } = design;
  if (!superelevation) return () => ({ left: 0, right: 0 });
  if (!superelevation.length || superelevation.length > 500) throw new Error("Supply between 1 and 500 superelevation controls.");
  const nominal = widthAt(0);
  if (!(nominal.left > 0 && nominal.right > 0)) throw new Error("Superelevation requires template offsets on both sides of the axis.");
  let previous = -Infinity;
  for (const { stationMm, leftPct, rightPct } of superelevation) {
    if (!(stationMm >= start - EPS && stationMm <= start + length + EPS)) throw new Error("Superelevation chainage outside the alignment.");
    if (!(stationMm > previous + EPS)) throw new Error("Superelevation controls must increase strictly.");
    if (!(Math.max(Math.abs(leftPct), Math.abs(rightPct)) <= 100)) throw new Error("Superelevation must lie between −100% and 100%.");
    previous = stationMm;
    events.push(stationMm - start);
  }
  const stations = transverseStations(design, length);
  for (const [i, station] of stations.entries()) {
    const prev = stations[i - 1];
    if (prev === undefined) continue;
    const a = superelevationAt(design, prev), b = superelevationAt(design, station);
    const wa = widthAt(prev - start), wb = widthAt(station - start);
    // Extra sections on twisted strips target 5 mm vertical interpolation error.
    // Bound both the width × fall product and the diagonal through the ruled surface.
    const subdivisions = (w0: number, w1: number, c0: number, c1: number) => {
      if (c0 * c1 < 0) events.push(prev - start + (station - prev) * c0 / (c0 - c1));
      return Math.ceil((Math.max(w0, w1) + Math.abs(w1 - w0)) * Math.abs(c1 - c0) / (400 * 5));
    };
    const n = Math.max(subdivisions(wa.left, wb.left, a.leftPct, b.leftPct),
      subdivisions(wa.right, wb.right, a.rightPct, b.rightPct));
    if (n > max || n + events.length > max * 7) limit();
    for (let j = 1; j < n; j++) events.push(prev - start + (station - prev) * j / n);
  }
  const base = templateFalls(design);
  return (s: number) => {
    const at = superelevationAt(design, start + s);
    return { left: (at.leftPct - base.leftPct) / 100, right: (at.rightPct - base.rightPct) / 100 };
  };
}

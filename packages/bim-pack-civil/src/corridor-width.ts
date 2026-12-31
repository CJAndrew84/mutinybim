// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign } from "./corridor-types";
import { corridorLengthMm } from "./corridor-pieces";

const EPS_MM = 1e-5;

function item<T>(points: readonly T[], index: number): T {
  const p = points[index];
  if (p === undefined) throw new Error("Incomplete corridor geometry.");
  return p;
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

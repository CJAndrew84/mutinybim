// SPDX-License-Identifier: Apache-2.0
import { linkedOffset } from "./target-sampling";
import { boundSide, edgeTarget } from "./target-links";
import type { CorridorDesign } from "./corridor-types";
import { corridorLengthMm } from "./corridor-pieces";

const EPS_MM = 1e-5;
type Side = "left" | "right";
type Knot = { distance: number; width: number };

function item<T>(points: readonly T[], index: number): T {
  const p = points[index];
  if (p === undefined) throw new Error("Incomplete corridor geometry.");
  return p;
}

/** Build two independent width functions before applying any return widening.
 * Keep manual widths intact, so releasing a horizontal target restores that side. */
function edgeKnots(design: CorridorDesign, length: number) {
  const { offsets, widths, startStationMm } = design;
  const sides: Record<Side, Knot[]> = { left: [], right: [] };
  if (widths && (!widths.length || widths.length > 500)) throw new Error("Supply between 1 and 500 width controls.");
  let previous = -Infinity;
  for (const { stationMm, leftMm, rightMm } of widths ?? []) {
    const s = stationMm - startStationMm;
    if (!(s >= 0 && s <= length + 1)) throw new Error("Width stations must lie on the alignment.");
    const distance = Math.min(s, length);
    if (!(distance > previous + EPS_MM)) throw new Error("Width stations must increase strictly.");
    if (!(leftMm > 0 && rightMm > 0)) throw new Error("Widths must be positive on both sides.");
    sides.left.push({ distance, width: leftMm });
    sides.right.push({ distance, width: rightMm });
    previous = distance;
  }
  for (const side of ["left", "right"] as const) {
    const name = design.template.at(side === "left" ? -1 : 0)?.target?.horizontal;
    if (!name) continue;
    const source = edgeTarget(design, side);
    if (!source) throw new Error("Missing horizontal target " + name + " for the " + side + " edge.");
    if (boundSide(design, source) !== side || source.pointControl)
      throw new Error("Choose only one horizontal target for each edge.");
  }
  const bound = new Set<Side>();
  for (const path of offsets ?? []) {
    const side = boundSide(design, path);
    if (!side) continue;
    if (bound.has(side)) throw new Error("Choose only one horizontal target for the " + side + " edge.");
    bound.add(side);
    const name = path.name.trim().toLowerCase();
    const names = new Set([name]);
    const openings = design.openings?.filter(o => o.side === side).length ?? 0;
    if (openings) for (let i = 1; i <= openings + 1; i++) names.add(name + " " + i);
    if (!name || /[\r\n\t]/.test(name) || /^(left|right) (edge( \d+)?|kerb return)$/.test(name) ||
        offsets?.some(o => o !== path && names.has(o.name.trim().toLowerCase())))
      throw new Error("Give the " + side + " target a unique name distinct from generated edges and returns.");
    if (!path.controls.length || path.controls.length > 500) throw new Error("Supply between 1 and 500 offset controls.");
    previous = -Infinity;
    const atAxis = design.template.at(side === "left" ? -1 : 0)?.offsetMm === 0;
    sides[side] = path.controls.map(({ stationMm, offsetMm }) => {
      // Grid conversion can round either end of the axis by a few nanometres.
      const distance = Math.max(0, Math.min(length, stationMm - startStationMm));
      if (stationMm < startStationMm - EPS_MM || stationMm > startStationMm + length + EPS_MM || !(distance > previous + EPS_MM))
        throw new Error("Use increasing offset stations within this alignment.");
      const width = side === "left" ? offsetMm : -offsetMm;
      if (atAxis && width === 0) return { distance, width: 0 };
      if (!(width >= 1 && width <= 1e6)) throw new Error(path.name + " needs " + (side === "left" ? "positive" : "negative") +
        " offsets of 0.001 to 1,000 m magnitude for the " + side + " edge.");
      previous = distance;
      return { distance, width };
    });
  }
  const links: Partial<Record<Side, (s: number) => number>> = {};
  for (const side of ["left", "right"] as const) {
    const vertex = design.template.at(side === "left" ? -1 : 0);
    const link = vertex?.target?.horizontalSource;
    if (!link) continue;
    if (bound.has(side) || vertex?.target?.horizontal)
      throw new Error("Choose only one horizontal target for the " + side + " edge.");
    const events = [0, length];
    const path = linkedOffset(design, link, events);
    const at = (s: number) => {
      const w = (side === "left" ? 1 : -1) * path.at(s);
      if (vertex?.offsetMm === 0 && Math.abs(w) < EPS_MM) return 0;
      if (!(w >= 1 && w <= 1e6)) throw new Error("The " + side +
        " target must stay on its side of the alignment, 0.001 to 1,000 m from the axis.");
      return w;
    };
    links[side] = at;
    sides[side] = events.sort((a, b) => a - b).filter((s, i, list) => s - (list[i - 1] ?? -Infinity) > EPS_MM)
      .map(distance => ({ distance, width: at(distance) }));
  }
  return { knots: sides, links };
}

function interpolate(points: Knot[], base: number, s: number) {
  if (!points.length) return base;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (item(points, mid).distance < s) lo = mid + 1;
    else hi = mid;
  }
  const b = item(points, lo);
  if (!lo || s >= b.distance) return b.width;
  const a = item(points, lo - 1);
  return a.width + (b.width - a.width) * ((s - a.distance) / (b.distance - a.distance));
}

export function widthProfile(design: CorridorDesign, length: number, events: number[], left: number, right: number) {
  const { knots, links } = edgeKnots(design, length);
  if ((design.widths || design.offsets?.some(o => o.pointControl)) && (left <= 0 || right <= 0))
    throw new Error("Width controls need template offsets on both sides of the centreline.");
  const at = (s: number) => ({
    left: links.left?.(s) ?? interpolate(knots.left, left, s),
    right: links.right?.(s) ?? interpolate(knots.right, right, s),
  });
  const distances = new Set([...knots.left, ...knots.right].map(p => p.distance));
  const controls = [...distances].sort((a, b) => a - b).map(distance => ({ distance, ...at(distance) }));
  for (const p of controls) events.push(p.distance);
  return { at, controls, knots };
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

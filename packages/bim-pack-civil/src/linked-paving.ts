// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { civilLoft } from "./assembly-loft";
import { DEGENERATE_AREA_MM2 } from "./surfaces";
import { corridorReturnPlan } from "./corridor-return";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { kerbStrips } from "./kerb-solids";

const distance = z.number().min(0).max(1e9);
export const pavingSchema = z.strictObject({
  kind: z.enum(["course", "tactile"]),
  side: z.enum(["left", "right"]),
  zone: z.enum(["through", "before", "after", "return", "approach"]),
  // Distances from the road start. Return limits follow the solved tangencies.
  fromMm: distance.optional(), toMm: distance.optional(),
  widthMm: z.number().positive().max(50000), depthMm: z.number().positive().max(2000),
  coverMm: z.number().min(-50).max(5000), crossfall: z.number().min(-1).max(1),
  insetMm: z.number().min(0).max(10000).optional(),
  // Keep a crossing clear of a widening opening on both sides of the road.
  crossing: z.strictObject({ bound: z.enum(["before", "after", "exit"]), originalMm: distance }).optional(),
});
export type LinkedPaving = z.output<typeof pavingSchema>;

const EPS = .0001;
const runs = new WeakMap<CorridorGeometry, ReturnType<typeof kerbStrips>>();
function pavingRuns(d: CorridorDesign, g: CorridorGeometry) {
  const cached = runs.get(g);
  if (cached) return cached;
  const strips = kerbStrips(d, g);
  runs.set(g, strips);
  return strips;
}
function exit(d: CorridorDesign, side: LinkedPaving["side"]) {
  return d.junction && d.tie ? d.tie.setbackMm + corridorReturnPlan(d.junction, side, d).exitMm : 0;
}

function interval(p: LinkedPaving, d: CorridorDesign, g: CorridorGeometry) {
  const start = d.startStationMm;
  const opening = d.openings?.[0];
  const before = opening ? opening.fromMm - start : undefined;
  const after = opening ? opening.toMm - start : undefined;
  const tangent = exit(d, p.side);
  const crossing = p.crossing;
  let move = 0;
  if (crossing?.bound === "before" && before !== undefined) move = Math.min(0, before - crossing.originalMm);
  if (crossing?.bound === "after" && after !== undefined) move = Math.max(0, after - crossing.originalMm);
  if (crossing?.bound === "exit") move = Math.max(0, Math.max(exit(d, "left"), exit(d, "right")) - crossing.originalMm);
  let from = (p.fromMm ?? 0) + move, to = (p.toMm ?? g.lengthMm) + move;
  if (p.zone === "before") to = Math.min(to, before ?? g.lengthMm / 2);
  if (p.zone === "after") from = Math.max(from, after ?? g.lengthMm / 2);
  if (p.zone === "return") to = Math.min(to, tangent);
  if (p.zone === "approach") from = Math.max(from, tangent);
  return [start + from, start + to] as const;
}

type XYZ = { x: number; y: number; z: number };
function lerp(a: XYZ, b: XYZ, f: number) {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

/** Rebuild each course from the very same back-of-kerb vertices as the main solid.
 * Clip the loft at both limits, even if the interval does not land on a sampled section.
 * This also handles split return assemblies, tapers and variable kerb widths. */
export function linkedPaving(p: LinkedPaving, d: CorridorDesign, g: CorridorGeometry) {
  const [from, to] = interval(p, d, g);
  const left = p.side === "left";
  return pavingRuns(d, g).flatMap(strip => {
    if (strip.side !== p.side) return [];
    const first = strip.sections[0], last = strip.sections.at(-1);
    if (!first || !last || Math.min(to, last.stationMm) - Math.max(from, first.stationMm) <= EPS) return [];
    const rows = strip.sections.map(row => {
      const front = row.points[left ? 0 : 1], back = row.points[left ? 1 : 0];
      if (!front || !back) throw new Error("Missing kerb face.");
      const width = Math.abs(back.offsetMm);
      const at = (distance: number) => ({
        x: back.x + distance * (back.x - front.x) / width, y: back.y + distance * (back.y - front.y) / width,
        z: back.z + distance * p.crossfall - p.coverMm,
      });
      return { s: row.stationMm, a: at(p.insetMm ?? 0), b: at((p.insetMm ?? 0) + p.widthMm) };
    });
    const clipped: typeof rows = [];
    for (const [i, row] of rows.entries()) {
      const prev = rows[i - 1];
      if (prev) for (const cut of [from, to]) {
        if (cut <= prev.s + EPS || cut >= row.s - EPS) continue;
        const f = (cut - prev.s) / (row.s - prev.s);
        clipped.push({ s: cut, a: lerp(prev.a, row.a, f), b: lerp(prev.b, row.b, f) });
      }
      if (row.s >= from - EPS && row.s <= to + EPS) clipped.push(row);
    }
    if (clipped.length < 2) return [];
    const sections = clipped.map(({ s, a, b }) => ({
      stationMm: s, directionDeg: 0, gradePct: 0,
      points: (left ? [a, b] : [b, a]).map((point, i) => ({ ...point, offsetMm: i * p.widthMm })),
    }));
    // A width break can be only a few millimetres from a regular sample.
    // The wider footway's mitre can extend beyond that sample even when
    // the narrow kerb remains valid. Trim only the redundant nearby
    // interior sample, keeping the exact interval ends and break sections.
    const area = (a: XYZ, b: XYZ, c: XYZ) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const valid = (a: typeof sections[number], b: typeof sections[number]) => {
      const [first, second] = a.points, [third, fourth] = b.points;
      if (!first || !second || !third || !fourth) throw new Error("Incomplete paving section.");
      return area(first, third, fourth) > DEGENERATE_AREA_MM2 &&
        area(first, fourth, second) > DEGENERATE_AREA_MM2;
    };
    const breaks = new Set([...(d.widths ?? []).map(w => w.stationMm),
      ...(d.offsets ?? []).flatMap(o => o.controls.map(c => c.stationMm))]);
    const close = Math.min(50, p.widthMm * .02);
    for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1], b = sections[i];
      if (!a || !b) throw new Error("Incomplete paving run.");
      if (valid(a, b) || b.stationMm - a.stationMm > close) continue;
      const before = sections[i - 2], after = sections[i + 1];
      if (before && !breaks.has(a.stationMm) && valid(before, b)) {
        sections.splice(i - 1, 1); i--;
      } else if (after && !breaks.has(b.stationMm) && valid(a, after)) {
        sections.splice(i, 1); i--;
      }
    }
    const bottom = sections.flatMap(row => row.points.map(point => point.z - p.depthMm));
    return [civilLoft(sections, bottom, "Linked paving", left ? 0 : 1)];
  });
}

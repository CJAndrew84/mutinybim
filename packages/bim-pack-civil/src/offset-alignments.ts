// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorGeometry, CorridorSection } from "./corridor-types";

export interface OffsetPoint {
  readonly x: number; readonly y: number; readonly z: number; readonly stationMm: number; readonly bulge?: number;
}
export interface OffsetAlignment {
  readonly name: string; readonly kind: "edge" | "return" | "offset";
  readonly points: readonly OffsetPoint[];
}

type Side = "left" | "right";
type Offset = NonNullable<CorridorDesign["offsets"]>[number];
const title = { left: "Left", right: "Right" };
const end = (r: CorridorSection, side: Side) => side === "left" ? r.points.at(-1) : r.points[0];

export function kerbRuns(d: CorridorDesign, g: CorridorGeometry, side: Side) {
  const result: OffsetPoint[][] = [];
  let run: OffsetPoint[] = [];
  let previous = -Infinity;
  for (const row of g.sections) {
    const stationMm = row.stationMm;
    const p = end(row, side);
    if (!p) continue;
    if (d.openings?.some(o => o.side === side && previous >= o.fromMm - .0001 && stationMm <= o.toMm + .0001)) {
      if (run.length > 1) result.push(run);
      run = [];
    }
    run.push({ x: p.x, y: p.y, z: p.z, stationMm });
    previous = stationMm;
  }
  if (run.length > 1) result.push(run);
  return result;
}

function offsetAt(path: Offset, row: CorridorSection): OffsetPoint {
  const { stationMm, points } = row;
  const next = path.controls.findIndex(c => c.stationMm > stationMm);
  const a = next < 0 ? path.controls.at(-1) : path.controls[Math.max(0, next - 1)];
  const b = path.controls[next];
  if (!a) throw new Error("Missing offset controls.");
  const offset = !b || a === b ? a.offsetMm : a.offsetMm + (b.offsetMm - a.offsetMm) * (stationMm - a.stationMm) / (b.stationMm - a.stationMm);
  const i = points.findIndex(p => p.offsetMm >= offset);
  const j = i < 0 ? points.length - 1 : Math.max(1, i);
  const left = points[j], right = points[j - 1];
  if (!left || !right) throw new Error("Offset needs a valid section.");
  const f = (offset - right.offsetMm) / (left.offsetMm - right.offsetMm);
  return { x: right.x + f * (left.x - right.x), y: right.y + f * (left.y - right.y),
    z: right.z + f * (left.z - right.z), stationMm };
}

/** Edges retain parent chainage, returns use their own arc length and exact outgoing bulge. */
export function offsetAlignments(d: CorridorDesign, g: CorridorGeometry): OffsetAlignment[] {
  const out: OffsetAlignment[] = [];
  for (const side of ["left", "right"] as const) {
    const radius = side === "left" ? d.junction?.leftRadiusMm : d.junction?.rightRadiusMm;
    const runs = kerbRuns(d, g, side);
    for (const [i, path] of runs.entries()) {
      let points = path;
      const start = path[0];
      if (start && radius && d.tie && i === 0) {
        const at = path.findIndex(p => p.stationMm >= start.stationMm + radius - .0001);
        const finish = path[at];
        if (!finish) throw new Error("Incomplete kerb return.");
        out.push({ name: title[side] + " kerb return", kind: "return", points: [
          { ...start, stationMm: 0, bulge: (side === "left" ? 1 : -1) * Math.tan(Math.PI / 8) },
          { ...finish, stationMm: Math.PI * radius / 2 },
        ] });
        points = path.slice(at);
      }
      if (points.length >= 2) out.push({ name: title[side] + " edge" + (runs.length > 1 ? " " + (i + 1) : ""), kind: "edge", points });
    }
  }
  for (const path of d.offsets ?? []) out.push({ name: path.name, kind: "offset", points: g.sections.map(r => offsetAt(path, r)) });
  return out;
}

/** A projected string must travel forward between each pair of sections. At or
 * inside the centre of a tight bend an extrapolated offset collapses or reverses. */
export function validateOffsetRuns(d: CorridorDesign, rows: readonly CorridorSection[]) {
  if (!d.offsets?.length) return;
  const axis = d.template.findIndex(p => p.offsetMm === 0);
  for (const path of d.offsets) {
    let prior: OffsetPoint | undefined;
    for (const [i, row] of rows.entries()) {
      const p = offsetAt(path, row);
      const a = rows[i - 1]?.points[axis], b = row.points[axis];
      if (prior && a && b) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const forward = (p.x - prior.x) * dx + (p.y - prior.y) * dy;
        if (!(forward > 1e-5 * Math.hypot(dx, dy))) {
          throw new Error(path.name + " offset folds or collapses at chainage " + (p.stationMm / 1000).toFixed(3) +
            " m. Reduce the offset or increase the bend radius.");
        }
      }
      prior = p;
    }
  }
}

// SPDX-License-Identifier: Apache-2.0
import type { KindSolidShape } from "@permitzip/bim-kernel";
import { z } from "zod";
import { corridorReturnPlan } from "./corridor-return";
import type { CorridorDesign, CorridorGeometry, CorridorSection } from "./corridor-types";
import { project } from "./road-assets-projection";

const distance = z.number().min(0).max(1e9);
const corner = z.number().int().min(0).max(2047);

/** Surveyed top facets in road coordinates, independent of host restationing.
 * Use a signed fraction of the pavement on that side. At a curved mouth the
 * section is already flared and includes any template and profile targets. */
export const markingSchema = z.strictObject({
  colour: z.enum(["white", "yellow"]),
  points: z.array(z.tuple([distance, z.number().min(-1).max(1)])).min(3).max(2048),
  faces: z.array(z.tuple([corner, corner, corner])).min(1).max(4096),
  anchor: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.enum(["before", "after", "opening"]), centre: distance, from: distance, to: distance })
      .refine(r => r.from < r.centre && r.to > r.centre, "Invalid opening extents."),
    z.strictObject({ kind: z.enum(["exit", "return"]), setback: distance, left: distance.positive(), right: distance.positive() }),
  ]).optional(),
}).refine(m => m.faces.every(([a, b, c]) => a !== b && b !== c && a !== c && Math.max(a, b, c) < m.points.length),
  "Check the marking triangle indices.");

export type LinkedMarking = z.infer<typeof markingSchema>;

function locate(marking: LinkedMarking, d: CorridorDesign) {
  const a = marking.anchor;
  const plain = (s: number) => s;
  if (!a) return plain;
  if ("setback" in a) {
    if (!d.junction || !d.tie) return plain;
    const start = d.tie.setbackMm;
    const left = corridorReturnPlan(d.junction, "left", d).exitMm;
    const right = corridorReturnPlan(d.junction, "right", d).exitMm;
    if (a.kind === "exit") {
      const change = Math.max(0, start + Math.max(left, right) - (a.setback + Math.max(a.left, a.right)));
      return (s: number) => s + change;
    }
    return (s: number, f: number) => {
      const before = f < 0 ? a.right : a.left, after = f < 0 ? right : left;
      const run = s - a.setback;
      return start + (run < before ? run * after / before : after + run - before);
    };
  }
  const o = d.openings?.length === 1 ? d.openings[0] :
    d.openings?.find(item => item.stationMm !== undefined && Math.abs(item.stationMm - d.startStationMm - a.centre) < 1);
  if (!o) return plain;
  const from = o.fromMm - d.startStationMm, to = o.toMm - d.startStationMm;
  if (a.kind === "before") return (s: number) => s + Math.min(0, from - a.from);
  if (a.kind === "after") return (s: number) => s + Math.max(0, to - a.to);
  // The two sides of the mouth can move independently. Leave the far edge alone.
  return (s: number, f: number) => {
    if ((o.side === "left" ? f : -f) <= 0) return s;
    const edge = s < a.centre ? a.from : a.to, next = s < a.centre ? from : to;
    const factor = Math.min(1, Math.abs(s - a.centre) / Math.abs(edge - a.centre));
    const shift = o.stationMm === undefined ? 0 : o.stationMm - d.startStationMm - a.centre;
    return s + shift * (1 - factor) + (next - edge) * factor;
  };
}

function sample(rows: readonly CorridorSection[], station: number, fraction: number) {
  let i = 0, j = rows.length - 1;
  while (i + 1 < j) {
    const mid = (i + j) >> 1;
    if ((rows[mid]?.stationMm ?? Infinity) < station) i = mid;
    else j = mid;
  }
  const a = rows[i], b = rows[j];
  if (!a || !b || b.stationMm <= a.stationMm || station < a.stationMm - .01 || station > b.stationMm + .01) return;
  const at = (row: CorridorSection) => {
    const edge = row.points.at(fraction < 0 ? 0 : -1);
    if (!edge) throw new Error("Missing pavement edge.");
    return project(row, fraction * Math.abs(edge.offsetMm));
  };
  const p = at(a), q = at(b);
  const t = Math.max(0, Math.min(1, (station - a.stationMm) / (b.stationMm - a.stationMm)));
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t };
}

/** Close the top skin with a 3 mm paint layer, sharing vertices at internal edges. */
export function markingBody(marking: LinkedMarking, design: CorridorDesign, geometry: CorridorGeometry): Extract<KindSolidShape, { form: "mesh" }> | null {
  const map = locate(marking, design);
  const points = marking.points.map(([s, f]) => sample(geometry.sections, design.startStationMm + map(s, f), f));
  const positionsMm: number[] = [], indices: number[] = [], lookup = new Map<number, number>();
  const edges = new Map<number, [number, number]>();
  function vertex(id: number) {
    const found = lookup.get(id);
    if (found !== undefined) return found;
    const p = points[id];
    if (!p) throw new Error("Missing marking vertex.");
    const index = positionsMm.length / 3;
    positionsMm.push(p.x, p.y, p.z, p.x, p.y, p.z + 3);
    lookup.set(id, index);
    return index;
  }
  function edge(a: number, b: number) {
    if (!edges.delete(b * 4096 + a)) edges.set(a * 4096 + b, [a, b]);
  }
  for (const [ia, ib, ic] of marking.faces) {
    const p = points[ia], q = points[ib], r = points[ic];
    if (!p || !q || !r) continue;
    const area = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (area <= 1e-6) continue;
    const a = vertex(ia), b = vertex(ib), c = vertex(ic);
    indices.push(a, c, b, a + 1, b + 1, c + 1);
    edge(a, b); edge(b, c); edge(c, a);
  }
  if (!indices.length) return null;
  for (const [a, b] of edges.values()) indices.push(a, b, b + 1, a, b + 1, a + 1);
  return { form: "mesh", positionsMm, indices, role: "architecture", category: "structure", materialId: "civil.marking_" + marking.colour };
}

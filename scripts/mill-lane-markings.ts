// SPDX-License-Identifier: Apache-2.0
import { buildCorridor } from "../packages/bim-pack-civil/src/corridor-geometry";
import { corridorReturnPlan } from "../packages/bim-pack-civil/src/corridor-return";
import type { CorridorDesign } from "../packages/bim-pack-civil/src/corridor-types";
import { markingSchema, type LinkedMarking } from "../packages/bim-pack-civil/src/linked-markings";
import { project } from "../packages/bim-pack-civil/src/road-assets-projection";

type Host = "r08-mill" | "r08-dale";
type XY = { x: number; y: number };

// A single source product can straddle both roads. Split facets at the exact
// interface so the two halves can be evaluated by their own corridor.
function clip(input: XY[], y: number, north: boolean) {
  const out: XY[] = [];
  let prev = input.at(-1);
  if (!prev) return out;
  for (const p of input) {
    if ((prev.y >= y) !== (p.y >= y)) out.push({ x: prev.x + (p.x - prev.x) * (y - prev.y) / (p.y - prev.y), y });
    if ((p.y >= y) === north) out.push(p);
    prev = p;
  }
  return out;
}

/** The R08 source sections run north on Dale and west on Mill, including
 * the bend. Invert their longitudinal coordinates on the sampled mesh. */
export function millLaneMarking(tag: string, vertices: number[][], triangles: number[][], dale: CorridorDesign,
    mill: CorridorDesign, selected?: Host): { host: Host; marking: LinkedMarking } {
  const host = selected ?? (/^RM-(MS-|PCN-|DY-M|GW)/.test(tag) ? "r08-mill" : "r08-dale");
  const side = host === "r08-mill", design = side ? mill : dale;
  const { sections } = buildCorridor(design);
  const rows = sections.map(row => {
    const p = project(row, 0);
    return { at: side ? p.y : p.x, middle: side ? p.x : p.y, distance: row.stationMm - design.startStationMm,
      left: row.points.at(-1)?.offsetMm ?? 0, right: -(row.points[0]?.offsetMm ?? 0) };
  });
  const points: LinkedMarking["points"] = [], faces: LinkedMarking["faces"] = [];
  const keys = new Map<string, number>();
  // A generated side facet can have a non-zero plan area after float rounding.
  // Retain only the uppermost occurrence at each plan coordinate.
  const top = new Map<string, number>();
  for (const [x, y, z] of vertices) if (z !== undefined) {
    const key = x + "/" + y;
    top.set(key, Math.max(z, top.get(key) ?? -Infinity));
  }
  function index(p: XY, shell: number) {
    const key = shell + "/" + Math.round(1000 * p.x) + "/" + Math.round(1000 * p.y);
    const found = keys.get(key);
    if (found !== undefined) return found;
    const at = side ? p.y : p.x;
    const j = rows.findIndex(row => row.at >= at);
    const end = j < 0 ? rows.length - 1 : Math.max(1, j);
    const a = rows[end - 1], b = rows[end];
    if (!a || !b || b.at <= a.at) throw new Error("Invalid R08 section order for " + tag);
    const mix = (lo: number, hi: number) => lo + (hi - lo) * Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at)));
    const middle = mix(a.middle, b.middle), offset = side ? middle - p.x : p.y - middle;
    const width = offset < 0 ? mix(a.right, b.right) : mix(a.left, b.left);
    const fraction = Math.max(-1, Math.min(1, offset / width));
    const id = points.length;
    points.push([Math.round(mix(a.distance, b.distance) * 1000) / 1000, Math.round(fraction * 1e8) / 1e8]);
    keys.set(key, id);
    return id;
  }
  function point(id: number): XY {
    const [x, y] = vertices[id] ?? [];
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Invalid vertex in " + tag);
    return { x, y };
  }
  const split = tag === "RM-DY-J" || tag === "RM-STOP-J";
  const setback = mill.tie?.setbackMm;
  for (const tri of triangles) {
    if (tri.some(id => {
      const [x, y, z] = vertices[id] ?? [];
      return z !== top.get(x + "/" + y);
    })) continue;
    const [p, q, r] = tri.map(point);
    if (!p || !q || !r || (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < .001) continue;
    const poly = split && setback !== undefined ? clip([p, q, r], setback, side) : [p, q, r];
    // The two short hatch tips meet only at a point. Keep their shells separate.
    const shell = tag === "RM-HW-W" || tag === "RM-HE-E" ? Math.sign(p.y + q.y + r.y) : 0;
    const [a, ...rest] = poly.map(v => index(v, shell));
    if (a === undefined) continue;
    for (let i = 1; i < rest.length; i++) {
      const b = rest[i - 1], c = rest[i];
      if (b !== undefined && c !== undefined && a !== b && a !== c && b !== c) faces.push([a, b, c]);
    }
  }
  let anchor: LinkedMarking["anchor"];
  if (side && mill.junction && setback !== undefined && ["RM-PCN-J", "RM-DY-J", "RM-DY-M"].includes(tag)) {
    anchor = { kind: tag === "RM-PCN-J" ? "exit" : "return", setback,
      left: corridorReturnPlan(mill.junction, "left", mill).exitMm,
      right: corridorReturnPlan(mill.junction, "right", mill).exitMm };
  }
  const o = dale.openings?.[0];
  if (!side && o?.stationMm !== undefined && ["RM-PCW-J", "RM-PCE-J", "RM-DY-J"].includes(tag)) {
    anchor = { kind: tag === "RM-PCW-J" ? "before" : tag === "RM-PCE-J" ? "after" : "opening",
      centre: o.stationMm - dale.startStationMm, from: o.fromMm - dale.startStationMm, to: o.toMm - dale.startStationMm };
  }
  const colour = /^RM-(DY|BC|BT)-/.test(tag) ? "yellow" : "white";
  return { host, marking: markingSchema.parse({ colour, points, faces, ...(anchor ? { anchor } : {}) }) };
}

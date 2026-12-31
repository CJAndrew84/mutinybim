// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from "@permitzip/bim-kernel";
import { linkedHeight, linkedOffset } from "./target-sampling";
import type { CorridorDesign, CorridorSection } from "./corridor-types";
import { offsetPoint, type RoadStation } from "./road-geometry";

type Station = { readonly stationMm: number };
type Evaluate = (stationMm: number) => number;
const EPS = .00001;

/** Interpolate in absolute corridor chainage. A single station is a constant. */
function series<T extends Station>(rows: readonly T[], value: (p: T) => number): Evaluate {
  return station => {
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) {
      const i = (lo + hi) >>> 1;
      if ((rows[i]?.stationMm ?? Infinity) < station) lo = i + 1;
      else hi = i;
    }
    const a = rows[lo - 1], b = rows[lo];
    if (!b) throw new Error("Empty template target.");
    if (!a || station >= b.stationMm) return value(b);
    return value(a) + (value(b) - value(a)) * (station - a.stationMm) / (b.stationMm - a.stationMm);
  };
}

function source(d: CorridorDesign, name: string) {
  const path = d.offsets?.find(o => o.name === name);
  if (!path) throw new Error("Missing horizontal target " + name + ". Select a named offset on this alignment.");
  if (!name.trim() || /[\r\n\t]/.test(name) || /^(left|right) (edge( \d+)?|kerb return)$/i.test(name.trim()) ||
      d.offsets?.some(o => o !== path && o.name.trim().toLowerCase() === name.trim().toLowerCase()))
    throw new Error("Give each horizontal target a unique name distinct from generated edges and returns.");
  if (!path.controls.length || path.controls.length > 500 ||
      path.controls.some(p => !(Math.abs(p.offsetMm) <= 1e6) || !Number.isFinite(p.stationMm)))
    throw new Error("Supply 1 to 500 valid offset stations for " + name + ".");
  return path;
}

/** Resolve once per corridor build, including the events for direct section queries.
 * Edge offsets are included by widthProfile before bends and returns are solved.
 * The junction uses the actual edge elevations at both tangencies. */
export function templateTargets(d: CorridorDesign, length: number, events: number[], extra?: Set<number>) {
  if (!d.template.some(t => t.target)) return;
  const names = new Set<string>();
  const last = d.template.length - 1;
  const heights = new Set<number>();
  const values = d.template.map(({ target }, i) => {
    if (!target) return;
    const { horizontal, vertical, horizontalSource, verticalSource } = target;
    if ((horizontalSource && horizontal) || (verticalSource && vertical)) throw new Error("Choose only one target in each direction.");
    if (horizontal === undefined && !vertical && !horizontalSource && !verticalSource) throw new Error("Select a horizontal or vertical template target.");
    let offset: ((f: RoadStation) => number) | undefined;
    if (horizontalSource && i > 0 && i < last) offset = linkedOffset(d, horizontalSource, events).offset;
    if (horizontal !== undefined) {
      const path = source(d, horizontal);
      if (names.has(path.name) || path.pointControl)
        throw new Error("Use a separate horizontal target at each template vertex.");
      names.add(path.name);
      const at = series(path.controls, p => p.offsetMm);
      offset = f => at(f.stationMm);
    }
    if (verticalSource) return { offset, height: linkedHeight(d, verticalSource, events, extra) };
    if (!vertical) return { offset };
    const { mode, controls } = vertical;
    if ((mode !== "relative" && mode !== "absolute") || !controls.length || controls.length > 500)
      throw new Error("Use 1 to 500 stations and a valid vertical target mode.");
    let previous = -Infinity;
    for (const p of controls) {
      const s = p.stationMm - d.startStationMm;
      if (!(s >= -EPS && s <= length + EPS && s > previous + EPS))
        throw new Error("Use increasing vertical target stations within the alignment at vertex " + (i + 1) + ".");
      if (!(Math.abs(p.levelMm) <= 1e10)) throw new Error("Invalid vertical target level.");
      heights.add(s);
      previous = s;
    }
    const at = series(controls, p => p.levelMm);
    return { offset, height: (f: RoadStation) => at(f.stationMm) + (mode === "relative" ? f.z : 0) };
  });
  for (const s of heights) events.push(s);
  const frames: RoadStation[] = [];
  return {
    register(f: RoadStation) { frames.push(f); },
    edgeHeight(f: RoadStation, i: number, z: number, xy: Vec2) {
      return i === 0 || i === last ? values[i]?.height?.(f, xy) ?? z : z;
    },
    /** Keep the actual alignment as the reference even when the nominal crown
     * moves. At a junction keep the complete mouth on the solved mainline
     * seam, then blend to the independent targets by the first exit. */
    finish(rows: CorridorSection[], reach: number) {
      for (const [index, row] of rows.entries()) {
        const f = frames[index];
        if (!f) throw new Error("Missing target section frame.");
        const run = f.stationMm - d.startStationMm - (d.tie?.setbackMm ?? 0);
        const u = reach && run >= -EPS ? Math.min(1, Math.max(0, run / reach)) : 1;
        const t = u * u * (3 - 2 * u);
        const points = row.points.map((p, i) => {
          const v = values[i];
          if (!v || !i || i === last || t === 0) return p;
          const offset = v.offset?.(f);
          const x = offset === undefined ? undefined : t === 1 ? offset : t * offset + (1 - t) * p.offsetMm / f.stretch;
          const xy = x === undefined ? p : { ...offsetPoint(f, x), offsetMm: x * f.stretch };
          const target = v.height?.(f, xy);
          const z = target === undefined ? p.z : t === 1 ? target : p.z + t * (target - p.z);
          return { ...xy, z };
        });
        for (const [i, p] of points.entries()) {
          const prior = points[i - 1];
          if (prior && !(p.offsetMm > prior.offsetMm + EPS))
            throw new Error("Template vertices " + i + " and " + (i + 1) + " cross or coincide at Ch " +
              (row.stationMm / 1000).toFixed(3) + " m. Keep target offsets in order from right to left.");
        }
        rows[index] = { ...row, axis: { ...f.point, z: f.z }, points };
      }
    },
  };
}

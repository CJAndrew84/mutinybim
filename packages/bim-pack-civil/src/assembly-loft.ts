// SPDX-License-Identifier: Apache-2.0
import { areaRingsProblem } from "@permitzip/bim-kernel";
import type { AssemblyPlacement, CivilComponent } from "./assembly-types";
import type { CorridorGeometry, CorridorSection } from "./corridor-types";
import { DEGENERATE_AREA_MM2 } from "./surfaces";

export const STATION_EPS_MM = .00002;

/** Ramp lengths are inside the placed interval. The same interpolation drives
 * the native kerb, assembly apron, section viewer and measured quantities. */
export function rampLevel(p: AssemblyPlacement, c: CivilComponent, stationMm: number, endLevel: number) {
  if (!c.taperMm) return c.levelMm;
  const relative = stationMm - p.stationMm;
  const distance = Math.min(relative - c.fromMm, c.toMm - relative);
  if (distance < STATION_EPS_MM) return endLevel;
  if (distance >= c.taperMm - STATION_EPS_MM) return c.levelMm;
  return endLevel + (c.levelMm - endLevel) * distance / c.taperMm;
}

export function loftBoundary(g: CorridorGeometry): number[] {
  const width = g.sections[0]?.points.length ?? 0;
  const last = (g.sections.length - 1) * width;
  const indices = g.sections.map((_, i) => i * width);
  for (let j = 1; j < width; j++) indices.push(last + j);
  for (let i = last - 1; i >= width - 1; i -= width) indices.push(i);
  for (let j = width - 2; j > 0; j--) indices.push(j);
  return indices;
}

export function loftFootprint(g: CorridorGeometry) {
  const points = g.sections.flatMap(s => s.points);
  return loftBoundary(g).flatMap(i => points[i] ? [points[i]] : []);
}

/** Keep the same diagonal as the pavement, notably for full-width paint over a crown.
 * Both surfaces are planar per triangle. Integrating their vertical separation
 * gives plan area times mean depth, even with a varying kerb upstand. */
export function civilLoft(sections: readonly CorridorSection[], bottomMm: readonly number[], name: string, lengthIndex: number) {
  const width = sections[0]?.points.length ?? 0;
  const points = sections.flatMap(r => r.points);
  if (sections.length < 2 || width < 2 || points.length !== bottomMm.length ||
      sections.some(row => row.points.length !== width)) throw new Error(name + " needs complete sections.");
  const depths = points.map((p, i) => {
    const bottom = bottomMm[i];
    if (bottom === undefined || !(p.z > bottom)) throw new Error(name + " needs positive thickness.");
    return p.z - bottom;
  });
  const faces: { a: number; b: number; c: number }[] = [];
  let planAreaM2 = 0, surfaceAreaM2 = 0, volumeM3 = 0, lengthMm = 0;
  function triangle(i: number, j: number, k: number) {
    const a = points[i], b = points[j], c = points[k];
    const da = depths[i], db = depths[j], dc = depths[k];
    if (!a || !b || !c || da === undefined || db === undefined || dc === undefined) throw new Error("Incomplete loft.");
    const u = b.x - a.x, v = b.y - a.y, w = b.z - a.z, x = c.x - a.x, y = c.y - a.y, z = c.z - a.z;
    const area = u * y - v * x;
    if (!(area > DEGENERATE_AREA_MM2)) {
      throw new Error(name + " folds or collapses. Separate close stations, reduce width or offset, or increase the bend radius.");
    }
    faces.push({ a: i, b: j, c: k });
    planAreaM2 += area / 2e6;
    surfaceAreaM2 += Math.hypot(v * z - w * y, w * x - u * z, area) / 2e6;
    volumeM3 += area * (da + db + dc) / 6e9;
  }
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1]?.points[lengthIndex], b = sections[i]?.points[lengthIndex];
    if (!a || !b) throw new Error("Missing reference edge.");
    lengthMm += Math.hypot(b.x - a.x, b.y - a.y);
    for (let j = 0; j < width - 1; j++) {
      const k = (i - 1) * width + j;
      triangle(k, k + width, k + width + 1);
      triangle(k, k + width + 1, k + 1);
    }
  }
  const geometry = { lengthMm, sections, faces, planAreaM2, surfaceAreaM2, volumeM3 };
  const outline = loftFootprint(geometry);
  const problem = areaRingsProblem(outline);
  if (problem) throw new Error(name + " has an invalid footprint. " + problem);
  return { geometry, bottomMm, outline };
}

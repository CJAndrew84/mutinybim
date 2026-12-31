// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorSection } from "./corridor-types";
import { corridorPieces, corridorSectionAt, corridorWidthsAt } from "./corridor-geometry";
import { junctionPlan, openingsOverlap } from "./junction-plan";
import { validateRoadSignals } from "./road-assets-rules";
import { verticalAt } from "./vertical-design";

type Road = { id: string; design: CorridorDesign };
type Opening = NonNullable<CorridorDesign["openings"]>[number];
const DEG = Math.PI / 180;
const angle = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
const axisOf = (s: CorridorSection) => {
  const a = s.points.find(p => !p.offsetMm);
  if (!a) throw new Error("Include the centreline in both templates.");
  return a;
};

/** Solve against the uncut through road so stale openings cannot change the
 * three tie levels during an edit or a read-only network check. */
export function solveCorridorConnection(through: CorridorDesign, d: CorridorDesign) {
  const { openings: _previous, ...main } = through;
  const j = d.junction;
  if (!j) throw new Error("Choose a reference alignment.");
  if (main.junction) throw new Error("Choose an independent through road for the mainline.");
  const { stationMm, leftRadiusMm, rightRadiusMm } = j;
  const first = d.alignment[0], second = d.alignment[1];
  if (!first || !second || first.bulge || first.transition) throw new Error("The side road needs a straight first tangent.");
  const at = corridorSectionAt(main, stationMm);
  const axis = axisOf(at), sign = j.side === "left" ? 1 : -1;
  const edge = (s: CorridorSection) => sign > 0 ? s.points.at(-1) : s.points[0];
  const p = edge(at);
  if (!p || Math.abs(p.offsetMm) < 1) throw new Error("Choose an edge with positive width.");
  const setbackMm = Math.abs(p.offsetMm);
  const heading = at.directionDeg * DEG + sign * Math.PI / 2;
  if (Math.hypot(axis.x + Math.cos(heading) * setbackMm - p.x, axis.y + Math.sin(heading) * setbackMm - p.y) > .001)
    throw new Error("Use normal sections at the mainline opening.");
  const widths = corridorWidthsAt(d, d.startStationMm + setbackMm);
  // Corridors start on the main axis and run OUT, reversing the incoming corner names.
  const { opening: { fromMm, toMm }, mouthDistanceMm: finish } = junctionPlan({
    stationMm, throughSide: j.side, throughWidthMm: setbackMm, sin: 1, cos: 0,
    left: { widthMm: widths.rightMm, radiusMm: rightRadiusMm, design: j.rightReturn },
    right: { widthMm: widths.leftMm, radiusMm: leftRadiusMm, design: j.leftReturn },
  });
  if (Math.hypot(second.xMm - first.xMm, second.yMm - first.yMm) <= finish)
    throw new Error("Lengthen the initial tangent or reduce the kerb radii.");
  for (const s of [finish, ...(d.widths ?? []).map(w => w.stationMm - d.startStationMm).filter(v => v > setbackMm && v < finish)]) {
    const w = corridorWidthsAt(d, d.startStationMm + s);
    if (Math.abs(w.leftMm - widths.leftMm) > .001 || Math.abs(w.rightMm - widths.rightMm) > .001)
      throw new Error("Place side-road tapers beyond the kerb tangency points.");
  }
  // Endpoints alone can conceal a reversing curve or a shallow broken tangent inside the mouth.
  let start = main.startStationMm;
  for (const piece of corridorPieces(main.alignment)) {
    const end = start + piece.lengthMm;
    if (end > fromMm + 1e-5 && start < toMm - 1e-5) {
      const bearing = Math.atan2(piece.to.y - piece.from.y, piece.to.x - piece.from.x);
      if (piece.kind !== "line" || Math.abs(angle(bearing - at.directionDeg * DEG)) > 1e-8)
        throw new Error("Keep the mainline straight between the two kerb tangencies. Move the bend outside the junction.");
    }
    start = end;
  }
  const grade = (s: number) => {
    const row = corridorSectionAt(main, s), q = edge(row);
    const dx = (s - stationMm) * Math.cos(at.directionDeg * DEG), dy = (s - stationMm) * Math.sin(at.directionDeg * DEG);
    if (!q || Math.hypot(q.x - p.x - dx, q.y - p.y - dy) > .001 || Math.abs(angle((row.directionDeg - at.directionDeg) * DEG)) > 1e-7)
      throw new Error("Keep a straight, constant-width mainline edge across the junction. Move tapers outside the returns.");
    return (q.z - p.z) / (s - stationMm);
  };
  const backGrade = grade(fromMm), aheadGrade = grade(toMm);
  for (const w of main.widths ?? []) if (w.stationMm > fromMm && w.stationMm < toMm && w.stationMm !== stationMm) grade(w.stationMm);
  // Preserve the side road's bends by transforming all points with one rigid motion.
  const rotation = angle(heading - Math.atan2(second.yMm - first.yMm, second.xMm - first.xMm));
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const alignment = d.alignment.map(pt => {
    const dx = pt.xMm - first.xMm, dy = pt.yMm - first.yMm;
    return { ...pt, xMm: axis.x + dx * c - dy * s, yMm: axis.y + dx * s + dy * c };
  });
  const profile = [...d.profile];
  const secondPvi = profile[1];
  if (!secondPvi) throw new Error("Add a side road profile.");
  const edgeStation = d.startStationMm + setbackMm;
  profile[0] = { stationMm: d.startStationMm, elevationMm: axis.z };
  const slope = (p.z - axis.z) / setbackMm;
  const begin = secondPvi.stationMm - (secondPvi.curveLengthMm ?? 0) / 2;
  if (begin < edgeStation - .001 && !secondPvi.curveLengthMm && d.tie &&
      Math.abs(secondPvi.stationMm - d.startStationMm - d.tie.setbackMm) < .001) {
    profile[1] = { stationMm: edgeStation, elevationMm: p.z };
  } else if (begin < edgeStation - .001) throw new Error("Keep the first grade tangent clear of the main road.");
  else if (Math.abs(begin - edgeStation) < .001) {
    profile[1] = { ...secondPvi, elevationMm: axis.z + slope * (secondPvi.stationMm - d.startStationMm) };
  } else if (Math.abs(verticalAt(profile, edgeStation).elevationMm - p.z) > .00001) {
    profile.splice(1, 0, { stationMm: edgeStation, elevationMm: p.z });
  }
  const tie = { setbackMm, grade: (backGrade + aheadGrade) / 2, backGrade, aheadGrade, levelMm: p.z };
  const design = { ...d, alignment, profile, tie, ...(d.sectionDirectionDeg === undefined ? {} :
    { sectionDirectionDeg: (heading / DEG + 450) % 360 }) };
  return { design, opening: { side: j.side, fromMm, toMm, stationMm } };
}

/** Solve the affected family together. Rebuild openings even when a side road is detached or reparented. */
export function resolveJunctions(roads: readonly Road[], id: string, draft: CorridorDesign): Map<string, CorridorDesign> {
  const all = new Map(roads.map(r => [r.id, r.design]));
  const previous = all.get(id);
  const { openings: _openings, tie: _tie, ...clean } = draft;
  all.set(id, draft.junction ? draft : clean);
  validateRoadSignals(all.values());
  const changed = new Map<string, CorridorDesign>([[id, clean]]);
  const parents = new Set([previous?.junction?.mainId, draft.junction?.mainId, id]);
  for (const key of parents) {
    if (!key) continue;
    const main = all.get(key);
    if (!main) throw new Error("The referenced mainline is missing.");
    const openings: Opening[] = [];
    for (const [child, side] of all) if (side.junction?.mainId === key) {
      if (child === key || main.junction) throw new Error("A junction needs two distinct roads and an independent mainline.");
      const result = solveCorridorConnection(main, side);
      if (openings.some(o => o.side === result.opening.side && openingsOverlap(o, result.opening, 0)))
        throw new Error("The kerb returns overlap another junction.");
      openings.push(result.opening);
      changed.set(child, result.design);
    }
    if (!main.junction && (openings.length || main.openings)) {
      const { openings: _old, ...base } = main;
      changed.set(key, openings.length ? { ...base, openings } : base);
    }
  }
  return changed;
}

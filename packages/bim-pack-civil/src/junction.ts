// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorSection } from "./corridor-types";
import { corridorPieces, corridorSectionAt, corridorWidthsAt, widthProfile } from "./corridor-geometry";
import { corridorReturnPlan } from "./corridor-return";
import { openingsOverlap } from "./junction-plan";
import { validateRoadSignals } from "./road-assets-rules";
import { verticalAt } from "./vertical-design";

type Road = { id: string; design: CorridorDesign; levelId?: string };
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
  const { stationMm } = j;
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
  // Follow the side-road offsets at their true chainages, even when the
  // return ends on the first bend or a width taper before or on that bend.
  const left = widths.leftMm + corridorReturnPlan(j, "left", d, setbackMm).entryMm;
  const right = widths.rightMm + corridorReturnPlan(j, "right", d, setbackMm).entryMm;
  const fromMm = stationMm - (j.side === "left" ? left : right);
  const toMm = stationMm + (j.side === "left" ? right : left);
  // A connected approach can carry further junctions only on the built road
  // beyond its own flared sections, where both edges follow their usual controls.
  if (main.junction && main.tie) {
    const end = main.startStationMm + main.tie.setbackMm + Math.max(
      corridorReturnPlan(main.junction, "left", main).exitMm,
      corridorReturnPlan(main.junction, "right", main).exitMm);
    if (fromMm <= end + .00001) throw new Error("Keep the new opening clear of both existing kerb returns.");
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
  // A short taper can start and finish between the three tie samples.
  // Use effective edge controls, including the bound offsets on either side.
  const profileWidths = widthProfile(main, start - main.startStationMm, [],
    main.template.at(-1)?.offsetMm ?? 0, -(main.template[0]?.offsetMm ?? 0));
  for (const w of profileWidths.controls) {
    const station = main.startStationMm + w.distance;
    if (station > fromMm && station < toMm && station !== stationMm) grade(station);
  }
  // Preserve the side road's bends by transforming all points with one rigid motion.
  const rotation = angle(heading - Math.atan2(second.yMm - first.yMm, second.xMm - first.xMm));
  const c = Math.cos(rotation), s = Math.sin(rotation);
  // Re-solving the same pose must not introduce round-off drift in descendants.
  const unchanged = first.xMm === axis.x && first.yMm === axis.y && Math.abs(rotation) < 1e-13;
  const alignment = unchanged ? d.alignment : d.alignment.map(pt => {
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
  // An interior tangent PVI at the previous tie follows the edge in both
  // directions. Leaving it behind on narrowing introduces a false grade break.
  if (profile.length > 2 && !secondPvi.curveLengthMm && d.tie &&
      Math.abs(secondPvi.stationMm - d.startStationMm - d.tie.setbackMm) < .001 &&
      Math.abs(secondPvi.elevationMm - d.tie.levelMm) < .001) {
    profile[1] = { ...secondPvi, stationMm: edgeStation, elevationMm: p.z };
  } else if (begin < edgeStation - .001) throw new Error("Keep the first grade tangent clear of the main road.");
  else if (Math.abs(begin - edgeStation) < .001) {
    profile[1] = { ...secondPvi, elevationMm: axis.z + slope * (secondPvi.stationMm - d.startStationMm) };
  } else if (Math.abs(verticalAt(profile, edgeStation).elevationMm - p.z) > .00001) {
    profile.splice(1, 0, { stationMm: edgeStation, elevationMm: p.z });
  }
  const tapered = j.leftReturn?.assembly || j.rightReturn?.assembly;
  if (tapered && (!d.kerb || !main.kerb)) throw new Error("A kerb transition needs kerbs on both connected roads.");
  const tie = { setbackMm, grade: (backGrade + aheadGrade) / 2, backGrade, aheadGrade, levelMm: p.z,
    ...(tapered && main.kerb ? { mainKerb: main.kerb } : {}) };
  const design = { ...d, alignment, profile, tie, ...(d.sectionDirectionDeg === undefined ? {} :
    { sectionDirectionDeg: (heading / DEG + 450) % 360 }) };
  return { design, opening: { side: j.side, fromMm, toMm, stationMm } };
}

/** Find each affected root before solving. Following parent IDs iteratively
 * also catches indirect cycles without recursion over user-supplied links. */
function rootOf(roads: ReadonlyMap<string, CorridorDesign>, key: string) {
  const seen = new Set<string>();
  for (;;) {
    const current = roads.get(key);
    if (!current) throw new Error("The referenced mainline is missing.");
    if (seen.has(key)) throw new Error("A junction needs distinct roads. The proposed connection creates a dependency cycle.");
    if (!current.junction) return key;
    seen.add(key);
    key = current.junction.mainId;
  }
}

/** Rebuild parent first, then descendants in one preview or model edit. A
 * reparent or detach must also heal the opening on the former parent. */
export function resolveJunctions(roads: readonly Road[], id: string, draft: CorridorDesign): Map<string, CorridorDesign> {
  const all = new Map(roads.map(r => [r.id, r.design]));
  const levels = new Map(roads.map(r => [r.id, r.levelId]));
  const previous = all.get(id);
  // Never accept caller-supplied cuts or an old cached level as a new constraint.
  const { openings: _openings, tie: _tie, ...clean } = draft;
  all.set(id, draft.junction && previous?.tie ? { ...clean, tie: previous.tie } : clean);
  // A new chainage datum changes labels, not the physical tie positions.
  // Only direct children reference chainages on the edited alignment.
  const delta = previous ? draft.startStationMm - previous.startStationMm : 0;
  if (delta) for (const [key, road] of all) {
    const j = road.junction;
    if (j?.mainId === id) all.set(key, { ...road, junction: { ...j, stationMm: j.stationMm + delta } });
  }
  validateRoadSignals(all.values());
  const children = new Map<string, string[]>();
  for (const [key, road] of all) {
    const parent = road.junction?.mainId;
    if (!parent) continue;
    const list = children.get(parent) ?? [];
    list.push(key);
    children.set(parent, list);
  }
  const pending = new Set([rootOf(all, id)]);
  if (previous?.junction) pending.add(rootOf(all, previous.junction.mainId));
  const changed = new Map<string, CorridorDesign>();
  for (const key of pending) {
    const main = all.get(key);
    if (!main) throw new Error("The referenced mainline is missing.");
    const openings: Opening[] = [];
    for (const child of children.get(key) ?? []) {
      const side = all.get(child);
      if (!side) throw new Error("The connected side road is missing.");
      if (levels.get(key) && levels.get(child) && levels.get(key) !== levels.get(child))
        throw new Error("Join roads on the same site level.");
      const result = solveCorridorConnection(main, side);
      if (openings.some(o => o.side === result.opening.side && openingsOverlap(o, result.opening, 0)))
        throw new Error("The kerb returns overlap another junction.");
      openings.push(result.opening);
      all.set(child, result.design);
      pending.add(child);
    }
    const { openings: _old, ...base } = main;
    changed.set(key, openings.length ? { ...base, openings } : base);
  }
  return changed;
}

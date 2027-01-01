// SPDX-License-Identifier: Apache-2.0
import { finishRoadEdit } from "./storm-design";
import { rebuildTargetConsumers } from "./corridor-model";
import { z } from "zod";
import {
  asElementId, draftElements, executeCommand, guard, pathPieces, refuse, TrackedReader, unitSystemOf,
  type ExecuteResult, type ModelState, type PackCommand, type PathPlacement, type Vec2,
} from "@permitzip/bim-kernel";
import { pathLength, type PackCommandDef } from "@permitzip/bim-pack/runtime";
import { pathHeadingAt, roadPath, roadStationAt, roadStations, selfCrossing, ROAD_TOLERANCE_MM } from "./road-geometry";
import { junctionsSolved, roadJunctions, type RoadJunction, type SolvedJunction } from "./road-junction-solve";
import { alignmentPath, pathOfStrip, roadPathWords, roadStrips, stripProblem, type RoadStrip } from "./road-strips";
import { checkedNativeProfile, checkRoadConnections, createAlignmentSchema, filletedPath } from "./roads";
import { civilStationText } from "./stationing";

export const EDIT_ALIGNMENT = "civil.edit_alignment";
export const editAlignmentSchema = z.strictObject({
  type: z.literal(EDIT_ALIGNMENT),
  alignmentId: createAlignmentSchema.shape.id,
  expectedRevision: z.number().int().nonnegative(),
  name: createAlignmentSchema.shape.name,
  startStationMm: z.number().finite(),
  /** Start, tangent intersections with optional radii and transition pairs, end. Local model mm. */
  points: createAlignmentSchema.shape.points,
  /** PVI heights above the existing level, with optional parabola lengths. An empty array uses the path's offset. */
  profile: z.array(createAlignmentSchema.shape.profile.unwrap().element).max(5000),
});

export type EditAlignmentCommand = z.output<typeof editAlignmentSchema>;
export type NativeAlignmentEdit = Omit<EditAlignmentCommand, "type">;
declare module "@permitzip/bim-kernel/commands" {
  interface PackCommandTypes { "civil.edit_alignment": EditAlignmentCommand }
}

export interface NativeAlignmentReport {
  lengthMm: number;
  startStationMm: number;
  endStationMm: number;
  levelMm: number;
  points: (Vec2 & { stationMm: number; elevationMm: number })[];
  profile: NativeAlignmentEdit["profile"];
  roadIds: string[];
  junctionIds: string[];
}

type Elements = ModelState["elements"];
const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) <= ROAD_TOLERANCE_MM;
const unsupported = "This path cannot be reproduced by tangent intersections, circular radii and symmetric transition pairs. Its geometry was left unchanged.";

/** Reverse the native fillet, then prove that the same writer would reproduce every segment. */
function intersections(path: PathPlacement): NativeAlignmentEdit["points"] {
  const pieces = pathPieces(path);
  const points: NativeAlignmentEdit["points"] = [{ x: path.start.x, y: path.start.y }];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p) refuse("invalid_value", unsupported);
    if (p.kind === "spiral") {
      const arc = pieces[i + 1], exit = pieces[i + 2];
      if (arc?.kind !== "arc" || exit?.kind !== "spiral" || !p.transition.endCurvaturePerM) refuse("invalid_value", unsupported);
      const turn = p.sweep + arc.sweep + exit.sweep;
      if (Math.abs(turn) >= Math.PI - 0.02) refuse("invalid_value", unsupported);
      // Symmetry places the PI on the perpendicular bisector of TS–ST.
      // The full reconstruction below rejects non-tangent or unequal transitions.
      const dx = exit.to.x - p.from.x, dy = exit.to.y - p.from.y;
      const t = Math.tan(turn / 2);
      points.push({
        x: p.from.x + (dx + t * dy) / 2, y: p.from.y + (dy - t * dx) / 2,
        radiusMm: 1000 / Math.abs(p.transition.endCurvaturePerM), transitionLengthMm: p.lengthMm,
      });
      i += 2;
      continue;
    }
    if (p.kind === "arc") {
      if (Math.abs(p.sweep) >= Math.PI - 0.02) refuse("invalid_value", unsupported);
      const run = p.radiusMm * Math.tan(Math.abs(p.sweep) / 2);
      const direction = pathHeadingAt(p, 0);
      points.push({ x: p.from.x + run * Math.cos(direction), y: p.from.y + run * Math.sin(direction), radiusMm: p.radiusMm });
    }
    // A tangent point is not a further PI. Keep intermediate straight vertices.
    if (i === pieces.length - 1 || (p.kind === "line" && pieces[i + 1]?.kind === "line")) points.push({ x: p.to.x, y: p.to.y });
  }
  const rebuilt = filletedPath(points);
  if (points.length > 2000 || "refused" in rebuilt || rebuilt.segments.length !== path.segments.length
    || path.segments.some((seg, i) => {
      const copy = rebuilt.segments[i];
      return !copy || copy.kind !== seg.kind || !near(seg.to, copy.to)
        || (seg.kind === "arc" && copy.kind === "arc" && Math.abs(seg.bulge - copy.bulge) > 1e-12)
        || (seg.kind === "spiral" && copy.kind === "spiral" && (
          seg.transition.lengthMm !== copy.transition.lengthMm
          || Math.abs(seg.transition.startCurvaturePerM - copy.transition.startCurvaturePerM) > 1e-12
          || Math.abs(seg.transition.endCurvaturePerM - copy.transition.endCurvaturePerM) > 1e-12));
    })) refuse("invalid_value", unsupported);
  return points;
}

export function readNativeAlignmentEdit(model: ModelState, alignmentId: string): NativeAlignmentEdit {
  const axis = alignmentPath(model.elements, alignmentId);
  if (!axis) refuse("invalid_value", "Choose a live native centreline on an existing level.");
  return {
    alignmentId, expectedRevision: model.revision, name: axis.element.typeName, startStationMm: axis.path.startStationMm ?? 0,
    points: intersections(axis.path), profile: (axis.path.profile ?? []).map(({ stationMm, elevationMm, curveLengthMm }) =>
      ({ stationMm, elevationMm, ...(curveLengthMm ? { curveLengthMm } : {}) })),
  };
}

function samePlan(a: NativeAlignmentEdit, b: NativeAlignmentEdit): boolean {
  return a.points.length === b.points.length && a.points.every((p, i) => {
    const q = b.points[i];
    return q && q.x === p.x && q.y === p.y && q.radiusMm === p.radiusMm
      && (q.transitionLengthMm ?? 0) === (p.transitionLengthMm ?? 0);
  });
}

function sameProfile(a: NativeAlignmentEdit, b: NativeAlignmentEdit): boolean {
  return a.profile.length === b.profile.length && a.profile.every((p, i) =>
    p.stationMm === b.profile[i]?.stationMm && p.elevationMm === b.profile[i]?.elevationMm
    && (p.curveLengthMm ?? 0) === (b.profile[i]?.curveLengthMm ?? 0));
}

function sameAxis(a: NativeAlignmentEdit, b: NativeAlignmentEdit): boolean {
  return a.name === b.name && a.startStationMm === b.startStationMm && samePlan(a, b) && sameProfile(a, b);
}

/** Preserve authored chainages. Shift an untouched series with its datum, and keep an anchored last point at the new end. */
function revisePath(path: PathPlacement, before: NativeAlignmentEdit, data: NativeAlignmentEdit): PathPlacement {
  const original = samePlan(before, data);
  const drawn = original ? path : filletedPath(data.points);
  if ("refused" in drawn) refuse("invalid_value", drawn.refused);
  const { startStationMm } = data;
  const shift = startStationMm - before.startStationMm;
  if (original && shift === 0 && sameProfile(before, data)) return path;
  const length = pathLength(drawn), end = startStationMm + length;
  if (!(length > 1) || !Number.isFinite(end)) refuse("invalid_value", "Check the length and chainage of the centreline.");
  const oldLength = pathLength(path), oldEnd = before.startStationMm + oldLength;
  const untouched = before.profile.length === data.profile.length && before.profile.every((p, i) => p.stationMm === data.profile[i]?.stationMm);
  const profile = checkedNativeProfile(data.profile.map((p, i) => {
    const s = untouched ? p.stationMm + shift : p.stationMm;
    // The native exchange rounds profile stations to one millionth of a millimetre.
    const anchor = !original && oldLength !== length && i === data.profile.length - 1
      && Math.abs((before.profile.at(-1)?.stationMm ?? Infinity) - oldEnd) <= ROAD_TOLERANCE_MM
      && Math.abs(s - (startStationMm + oldLength)) <= ROAD_TOLERANCE_MM;
    const stationMm = anchor ? end : s;
    if (stationMm < startStationMm - ROAD_TOLERANCE_MM || stationMm > end + ROAD_TOLERANCE_MM)
      refuse("invalid_value", `Profile point ${i + 1} is outside the edited centreline. Check its chainage.`);
    return { ...p, stationMm };
  }), startStationMm, length);
  const { profile: _profile, ...kept } = path;
  const revised: PathPlacement = { ...kept, start: drawn.start, segments: drawn.segments,
    ...(shift !== 0 ? { startStationMm } : {}), ...(profile.length ? { profile } : {}) };
  // The writer can suppress sub-millimetre tangent stubs. Reject a result we could not reopen.
  if (!original) intersections(revised);
  return revised;
}

function tieGaps(elements: Elements, junction: RoadJunction, solved: SolvedJunction) {
  const arm = (roadId: string) => {
    const strip = roadStrips(elements, roadId)[0], path = strip && pathOfStrip(elements, strip);
    if (!path || "problem" in path) refuse("invalid_value", "Check the connected road extents.");
    return path;
  };
  const side = arm(junction.sideRoadId), through = arm(junction.throughRoadId);
  const end = roadStationAt(side, junction.sideEnd === "start" ? side.fromMm : side.toMm);
  const at = roadStationAt(through, solved.throughStationMm);
  if (!end || !at) refuse("invalid_value", "The junction is outside a connected road.");
  return { plan: Math.hypot(end.point.x - at.point.x, end.point.y - at.point.y), level: Math.abs(end.z - at.z) };
}

/** Native junctions can stop at a lane edge. Where the axes already meet, retain that stronger tie in plan and level. */
function checkArms(reader: TrackedReader, working: Elements, alignmentId: string) {
  const model = reader.model, units = unitSystemOf(model);
  const groups = new Map<string, RoadStrip[]>();
  for (const strip of roadStrips(model.elements)) {
    if (strip.alignmentId !== alignmentId) continue;
    reader.get(asElementId(strip.id));
    const problem = stripProblem(working, strip, units);
    if (problem) refuse("invalid_value", `${strip.roadName}, ${strip.name}: ${problem}.`, [asElementId(strip.id)]);
    const rows = groups.get(strip.roadId);
    if (rows) rows.push(strip);
    else groups.set(strip.roadId, [strip]);
  }
  for (const strips of groups.values()) {
    const first = strips[0];
    if (!first) continue;
    const path = pathOfStrip(working, first);
    if (!path || "problem" in path) refuse("invalid_value", roadPathWords(path, alignmentId, units));
    const edge = (side: RoadStrip["side"]) => Math.max(0, ...strips.filter(s => s.side === side).map(s => s.innerMm + s.widthMm));
    const crossing = selfCrossing(path, -edge("right"), edge("left"));
    if (crossing !== null) refuse("invalid_value", `${first.roadName} runs over itself near ${civilStationText(crossing, units)}.`);
  }
  checkRoadConnections(reader, working, new Set(groups.keys()), (junction, solved) => {
    const was = junctionsSolved(model.elements, units).get(junction.id);
    if (!was || "refused" in was) return;
    const before = tieGaps(model.elements, junction, was);
    if (before.plan > 0.5) return;
    const after = tieGaps(working, junction, solved);
    if (after.plan > 0.5) refuse("invalid_value", `${junction.name} would lose its centreline tie. Keep the side-road end on the through road.`);
    if (before.level <= 0.5 && after.level > 0.5)
      refuse("invalid_value", `${junction.name} would lose its level tie. Keep the connected profiles at the same height.`);
  });
}

function editAlignment(model: ModelState, command: PackCommand): ExecuteResult {
  const parsed = editAlignmentSchema.safeParse(command);
  if (!parsed.success) refuse("invalid_value", `Check the alignment. ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  const data = parsed.data;
  if (data.expectedRevision !== model.revision) refuse("invalid_value", "The model has changed. Reopen the native alignment before applying.");
  const reader = new TrackedReader(model), id = asElementId(data.alignmentId);
  reader.get(id);
  const axis = alignmentPath(model.elements, data.alignmentId);
  if (!axis) refuse("invalid_value", "Choose an existing native alignment.");
  reader.get(axis.path.levelId);
  const before = readNativeAlignmentEdit(model, data.alignmentId);
  if (sameAxis(before, data)) refuse("invalid_value", "No alignment changes to apply.");
  const placement = revisePath(axis.path, before, data);
  const check = roadPath(placement, axis.levelMm);
  if ("problem" in check) refuse("invalid_value", roadPathWords(check, data.alignmentId, unitSystemOf(model)));
  if (!roadStations(check)) refuse("invalid_value", "The alignment needs too many sections. Shorten it or simplify the profile.");
  const working = draftElements(model.elements);
  working[id] = { ...axis.element, typeName: data.name, placement, position: placement.start };
  checkArms(reader, working, data.alignmentId);
  const related = rebuildTargetConsumers(reader, working, id);
  return finishRoadEdit(reader, working, [id, ...related], `Edited centreline ${data.name}.`);
}

export const EDIT_ALIGNMENT_COMMAND: PackCommandDef = {
  type: EDIT_ALIGNMENT, schema: editAlignmentSchema, execute: (model, command) => guard(() => editAlignment(model, command)),
};

function alignmentReport(model: ModelState, alignmentId: string): NativeAlignmentReport {
  const axis = alignmentPath(model.elements, alignmentId);
  if (!axis) throw new Error("The alignment could not be read.");
  const path = roadPath(axis.path, axis.levelMm);
  if ("problem" in path) throw new Error(roadPathWords(path, alignmentId, unitSystemOf(model)));
  const stations = roadStations(path);
  if (!stations) throw new Error("The alignment needs too many sections.");
  const roads = new Set(roadStrips(model.elements).filter(s => s.alignmentId === alignmentId).map(s => s.roadId));
  return {
    startStationMm: path.fromMm, endStationMm: path.toMm, lengthMm: pathLength(axis.path), levelMm: axis.levelMm,
    points: stations.map(s => ({ x: s.point.x, y: s.point.y, stationMm: s.stationMm, elevationMm: s.z - axis.levelMm })),
    profile: (axis.path.profile ?? []).map(p => ({ ...p })), roadIds: [...roads],
    junctionIds: roadJunctions(model.elements).filter(j => roads.has(j.throughRoadId) || roads.has(j.sideRoadId)).map(j => j.id),
  };
}

/** A pristine preview is a read. Only a real change is eligible for submission. */
export function previewNativeAlignmentEdit(model: ModelState, draft: NativeAlignmentEdit) {
  const command: EditAlignmentCommand = { ...draft, type: EDIT_ALIGNMENT };
  const changed = draft.expectedRevision !== model.revision || !sameAxis(readNativeAlignmentEdit(model, draft.alignmentId), draft);
  if (changed) {
    const result = executeCommand(model, command);
    if (!result.ok) throw new Error(result.error.message);
    model = result.model;
  }
  return { command, model, changed, report: alignmentReport(model, draft.alignmentId) };
}

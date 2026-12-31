/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { asElementId, DEFAULT_SETTINGS, pathLength, pathPieces, pointAtStation, profileElevationAt, type ModelState } from "@permitzip/bim-kernel";
import { bindModelPacks } from "@permitzip/bim-pack";
import { previewNativeJunctionEdit, readNativeJunctionEdit } from "../src/native-junction-edit";
import { EDIT_ALIGNMENT, previewNativeAlignmentEdit, readNativeAlignmentEdit } from "../src/native-alignment-edit";
import { alignmentToPathPlacement, exportLandXmlPipeNetworks, parseLandXmlAlignments } from "../src/landxml-networks";
import { editHorizontal, horizontalElements } from "../src/horizontal-design";
import { verticalAt } from "../src/vertical-design";
import { alignmentPath } from "../src/road-strips";
import { CIVIL_SET, commit } from "./fixtures/synthetic-site";

const draw = { type: "civil.create_alignment", levelId: "datum" };
const lane = [{ use: "lane", widthMm: 3400, fallPct: 2.5, depthMm: 475 }];
const road = { type: "civil.layout_road", left: lane, right: lane };
const mill = [{ x: 0, y: 0 }, { x: 0, y: 52000, radiusMm: 170000 }, { x: 5280, y: 76000 }];
const profile = [{ stationMm: 0, elevationMm: 0 }, { stationMm: 5000, elevationMm: -125 }, { stationMm: 76429.398242, elevationMm: 1647.5937525 }];
function fixture(id: string) {
  bindModelPacks(id, CIVIL_SET);
  const base: ModelState = { modelId: id, revision: 0 as ModelState["revision"], elements: {}, connections: [], settings: { ...DEFAULT_SETTINGS, unitSystem: "metric" } };
  return commit(base, { type: "create_level", levelId: "datum", name: "Site", elevationMm: 10000 });
}

function junction(id: string) {
  const dale = commit(fixture(id), { ...draw, id: "dale", name: "Dale", startStationMm: 1080000,
    points: [{ x: -120000, y: 0 }, { x: 120000, y: 0 }] });
  const main = commit(dale, { ...road, alignmentId: "dale", roadId: "through", name: "Dale Road" });
  const axis = commit(main, { ...draw, id: "mill", name: "Mill", points: mill, profile });
  const side = commit(axis, { ...road, alignmentId: "mill", roadId: "approach", name: "Mill Lane" });
  return commit(side, { type: "civil.layout_junction", name: "Dale / Mill", junctionId: "tee",
    throughRoadId: "through", sideRoadId: "approach", sideEnd: "start", leftRadiusMm: 6200, rightRadiusMm: 6200 });
}

it("refits the Mill Lane PI in both directions and keeps the rounded profile end on its axis", () => {
  const initial = junction("native-axis-mill");
  let model = initial;
  for (const radiusMm of [180000, 170000, 160000, 170000]) {
    const draft = readNativeAlignmentEdit(model, "mill");
    expect(draft.points).toHaveLength(3);
    expect(draft.points[1]?.x).toBeCloseTo(0, 7);
    expect(draft.points[1]?.y).toBeCloseTo(52000, 7);
    draft.points = draft.points.map((point, i) => i === 1 ? { ...point, radiusMm } : point);
    draft.profile = draft.profile.map((point, i) => i === 2 ? { ...point, elevationMm: 1900 } : point);
    const { changed, command, report } = previewNativeAlignmentEdit(model, draft);
    expect(changed).toBe(true);
    expect(command).toMatchObject({ type: EDIT_ALIGNMENT, expectedRevision: model.revision });
    // Original tangents less two setbacks plus the circular arc.
    const delta = Math.atan2(5280, 24000);
    const length = 52000 + Math.hypot(5280, 24000) + radiusMm * (delta - 2 * Math.tan(delta / 2));
    expect(report.lengthMm).toBeCloseTo(length, 6);
    expect(report.roadIds).toEqual(["approach"]);
    expect(report.junctionIds).toEqual(["tee"]);
    expect(report.points.at(-1)?.elevationMm).toBeCloseTo(1900, 7);
    expect(report.levelMm).toBe(10000);
    model = commit(model, command);
    const saved = readNativeAlignmentEdit(model, "mill");
    expect(saved.points[1]?.radiusMm).toBeCloseTo(radiusMm, 6);
    expect(saved.profile.slice(0, 2)).toEqual(profile.slice(0, 2));
    expect(saved.profile.at(-1)?.stationMm).toBeCloseTo(length, 6);
    expect(saved.profile.at(-1)?.elevationMm).toBe(1900);
    expect(Object.keys(model.elements).sort()).toEqual(Object.keys(initial.elements).sort());
    for (const key of ["tee", "approach-l1", "approach-r1", "dale", "through-l1"]) expect(model.elements[key]).toEqual(initial.elements[key]);
    expect(() => commit(model, command)).toThrow(/model has changed/);
  }
});

it("keeps the exact arc definition on profile-only edits and applies a changed chainage datum once", () => {
  const m = junction("native-axis-grade");
  const draft = readNativeAlignmentEdit(m, "mill");
  const added = [...draft.profile.slice(0, 2), { stationMm: 25000, elevationMm: 300 }, ...draft.profile.slice(2)];
  const vertical = commit(m, previewNativeAlignmentEdit(m, { ...draft, profile: added }).command);
  expect(alignmentPath(vertical.elements, "mill")?.path.segments).toEqual(alignmentPath(m.elements, "mill")?.path.segments);
  const current = readNativeAlignmentEdit(vertical, "mill");
  const shifted = current.profile.map(p => ({ ...p, stationMm: p.stationMm + 30000 }));
  for (const points of [current.profile, shifted]) {
    const after = previewNativeAlignmentEdit(vertical, { ...current, profile: points, startStationMm: 30000 });
    expect(after.report.profile).toEqual(shifted);
    expect(after.report.startStationMm).toBe(30000);
  }
});

it("previews a blank profile without writing or inventing a grade break", () => {
  const m = junction("native-axis-flat");
  const axis = readNativeAlignmentEdit(m, "dale");
  expect(axis.profile).toEqual([]);
  const preview = previewNativeAlignmentEdit(m, axis);
  expect(preview.changed).toBe(false);
  expect(preview.model).toBe(m);
  expect(preview.report.points.every(p => p.elevationMm === 0)).toBe(true);
  expect(() => commit(m, preview.command)).toThrow(/No alignment changes/);
  const updated = commit(m, { ...preview.command, name: "Dale axis" });
  expect(alignmentPath(updated.elements, "dale")?.path).toEqual(alignmentPath(m.elements, "dale")?.path);
  expect(alignmentPath(updated.elements, "dale")?.path).not.toHaveProperty("profile");
});

it("refuses malformed profiles, ties lost by either arm and impossible tangent radii", () => {
  const m = junction("native-axis-refusals");
  const axis = readNativeAlignmentEdit(m, "mill");
  const edit = { ...axis, type: EDIT_ALIGNMENT };
  expect(() => commit(m, { ...edit, profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 0.25, elevationMm: 5 }] })).toThrow(/increasing chainage/);
  expect(() => commit(m, { ...edit, profile: [{ stationMm: 80000, elevationMm: 0 }] })).toThrow(/outside/);
  expect(() => commit(m, { ...edit, points: mill.map((p, i) => i === 1 ? { ...p, radiusMm: 500000 } : p) })).toThrow(/smaller radius/);
  expect(() => commit(m, { ...edit, points: mill.map((p, i) => i === 0 ? { ...p, y: 1500 } : p) })).toThrow(/centreline tie/);
  expect(() => commit(m, { ...edit, profile: [{ stationMm: 0, elevationMm: 250 }] })).toThrow(/level tie/);
  const main = readNativeAlignmentEdit(m, "dale");
  expect(() => previewNativeAlignmentEdit(m, { ...main, profile: [{ stationMm: 1200000, elevationMm: 50 }] })).toThrow(/level tie/);
});

it("checks clipped extents on a second road sharing the same centreline", () => {
  const m = commit(junction("native-axis-extents"), { ...road, alignmentId: "dale", roadId: "clip", name: "Clipped", fromStationMm: 1300000, toStationMm: 1320000 });
  const main = readNativeAlignmentEdit(m, "dale");
  const points = [{ x: -120000, y: 0 }, { x: 116000, y: 0 }];
  expect(() => previewNativeAlignmentEdit(m, { ...main, points })).toThrow(/Clipped.*past the end/);
  expect(readNativeAlignmentEdit(m, "dale")).toEqual(main);
});

it("refuses a path which cannot be reproduced exactly by the tangent editor", () => {
  const m = junction("native-axis-unsupported");
  const axis = alignmentPath(m.elements, "mill");
  if (!axis) throw new Error("Missing Mill Lane");
  const segments = axis.path.segments.map(s => s.kind === "arc" ? { ...s, bulge: s.bulge * 0.9 } : s);
  const copy = { ...m, elements: { ...m.elements, mill: { ...axis.element, placement: { ...axis.path, segments } } } };
  expect(pathPieces({ start: axis.path.start, segments })[1]?.kind).toBe("arc");
  expect(() => readNativeAlignmentEdit(copy, "mill")).toThrow(/cannot be reproduced/);
});

it("does not commit a nearly full fillet if the lost tangent would prevent reopening", () => {
  const axis = commit(fixture("native-axis-short-stub"), { ...draw, id: "short", name: "Corner",
    points: [{ x: 0, y: 0 }, { x: 10000, y: 0, radiusMm: 9000 }, { x: 10000, y: 30000 }] });
  const draft = readNativeAlignmentEdit(axis, "short");
  // A 0.2 mm stub at the start would be suppressed and the arc would lose tangency.
  const points = [{ x: 0, y: 0 }, { x: 10000, y: 0, radiusMm: 9999.8 }, { x: 10000, y: 30000 }];
  expect(() => commit(axis, { ...draft, points, type: EDIT_ALIGNMENT })).toThrow(/cannot be reproduced/);
  expect(readNativeAlignmentEdit(axis, "short")).toEqual(draft);
});

const sag = [{ stationMm: 0, elevationMm: 0 }, { stationMm: 8000, elevationMm: -200, curveLengthMm: 6000 },
  { stationMm: 76429.398242, elevationMm: 1647.5937525 }];
const withTransitions = (transitionLengthMm: number) =>
  mill.map((p, i) => i === 1 ? { ...p, transitionLengthMm } : p);

it("applies the Mill Lane transition pair and sag to the same native path and reopens both controls", () => {
  const m = junction("mill-transition-sag");
  const trial = { ...readNativeAlignmentEdit(m, "mill"), points: withTransitions(8000), profile: sag };
  const { report, command } = previewNativeAlignmentEdit(m, trial);
  const after = commit(m, command);
  const path = alignmentPath(after.elements, "mill")?.path;
  if (!path) throw new Error("Missing Mill Lane");
  expect(path.segments.map(s => s.kind)).toEqual(["line", "spiral", "arc", "spiral", "line"]);
  // Independent power series integration of cos(s²/2RL), sin(s²/2RL) on an 8 m ramp to R170 m.
  const ts = 29519.323239399197;
  expect(path.segments[0]?.to.y).toBeCloseTo(ts, 6);
  const middle = pointAtStation(path, ts + 4000);
  expect(middle?.point.x).toBeCloseTo(7.843117870006706, 7);
  expect(middle?.point.y).toBeCloseTo(33519.30939859092, 7);
  expect(path.segments[1]?.to.x).toBeCloseTo(62.74261681359998, 6);
  expect(path.segments[1]?.to.y).toBeCloseTo(37518.88034417687, 6);
  expect(report.lengthMm).toBeCloseTo(76426.13573818037, 6);
  expect(report.profile.at(-1)?.stationMm).toBeCloseTo(report.lengthMm, 7);
  expect(report.points.find(p => p.stationMm === 8000)?.elevationMm).toBeCloseTo(-160.99903449645177, 7);
  expect(profileElevationAt(path, 5000)).toBeCloseTo(-125, 7);
  for (const s of [5000, 7250, 8000, 8250, 11000]) {
    expect(profileElevationAt(path, s)).toBeCloseTo(verticalAt([...sag.slice(0, 2), { stationMm: report.lengthMm, elevationMm: 1647.5937525 }], s).elevationMm, 7);
  }
  expect(report.points.some(p => p.stationMm > 7800 && p.stationMm < 8000 && p.elevationMm < -161)).toBe(true);
  const loaded = readNativeAlignmentEdit(after, "mill");
  expect(loaded.points[1]).toMatchObject({ transitionLengthMm: 8000 });
  expect(loaded.points[1]?.radiusMm).toBeCloseTo(170000, 6);
  expect(loaded.points[1]?.y).toBeCloseTo(52000, 6);
  expect(loaded.profile[1]).toEqual(sag[1]);
  expect(previewNativeAlignmentEdit(after, loaded).changed).toBe(false);
  expect(after.elements.tee).toEqual(m.elements.tee);
  expect(after.elements["approach-l1"]).toEqual(m.elements["approach-l1"]);
  const clearGrade = loaded.profile.map(p => ({ ...p, curveLengthMm: 0 }));
  const noCurve = commit(after, { ...loaded, type: EDIT_ALIGNMENT, profile: clearGrade });
  expect(alignmentPath(noCurve.elements, "mill")?.path.segments).toEqual(path.segments);
  expect(readNativeAlignmentEdit(noCurve, "mill").profile[1]).not.toHaveProperty("curveLengthMm");
  const plain = commit(noCurve, { ...readNativeAlignmentEdit(noCurve, "mill"), type: EDIT_ALIGNMENT, points: withTransitions(0) });
  expect(alignmentPath(plain.elements, "mill")?.path.segments.map(s => s.kind)).toEqual(["line", "arc", "line"]);
});

it.each([-1, 1])("creates and refits a native alignment with the same pieces as a corridor, turn %i", sign => {
  const points = [{ x: 0, y: 0 }, { x: 100000, y: 0, radiusMm: 50000, transitionLengthMm: 20000 }, { x: 100000, y: sign * 100000 }];
  const m = commit(fixture("native-bend-" + sign), { ...draw, id: "curve", name: "Curve", points, profile: sag });
  const path = alignmentPath(m.elements, "curve")?.path;
  if (!path) throw new Error("Missing curve");
  const edit = readNativeAlignmentEdit(m, "curve");
  const plan = editHorizontal(points.map(p => ({ xMm: p.x, yMm: p.y })), { kind: "spiral", index: 1, radiusMm: 50000, lengthMm: 20000 });
  const table = horizontalElements(plan);
  for (const [i, piece] of pathPieces(path).entries()) {
    expect(piece.lengthMm).toBeCloseTo(table[i]?.lengthMm ?? NaN, 6);
    expect(piece.to.x).toBeCloseTo(plan[i + 1]?.xMm ?? NaN, 6);
    expect(piece.to.y).toBeCloseTo(plan[i + 1]?.yMm ?? NaN, 6);
  }
  expect(edit.profile).toEqual(sag);
  const changed = edit.points.map((p, i) => i === 1 ? { ...p, transitionLengthMm: 14000 } : p);
  const model = commit(m, { ...edit, type: EDIT_ALIGNMENT, points: changed });
  expect(readNativeAlignmentEdit(model, "curve").points[1]?.transitionLengthMm).toBe(14000);
  expect(readNativeAlignmentEdit(model, "curve").profile).toEqual(sag);
});

it("blocks transition pairs and vertical curves that cannot fit before modifying an alignment", () => {
  const m = junction("mill-reject-curves");
  const edit = readNativeAlignmentEdit(m, "mill");
  const invalid = (patch: Partial<typeof edit>) => () => commit(m, { ...edit, type: EDIT_ALIGNMENT, ...patch });
  expect(invalid({ points: withTransitions(40000) })).toThrow(/consume/);
  expect(invalid({ points: withTransitions(15000) })).toThrow(/do not fit/);
  expect(invalid({ points: withTransitions(-5000) })).toThrow(/transitionLengthMm/);
  expect(invalid({ points: mill.map(p => ({ ...p, transitionLengthMm: 3000 })) })).toThrow(/interior PI/);
  const noRadius = mill.map((p, i) => i === 1 ? { x: p.x, y: p.y, transitionLengthMm: 2000 } : p);
  expect(invalid({ points: noRadius })).toThrow(/radius/);
  const crossing = [...sag.slice(0, 2), { stationMm: 12000, elevationMm: 0, curveLengthMm: 4000 }, ...sag.slice(-1)];
  expect(invalid({ profile: crossing })).toThrow(/overlap/);
  expect(() => commit(m, { ...draw, id: "new", name: "New", points: mill, profile: crossing })).toThrow(/overlap/);
  expect(invalid({ profile: sag.map(p => ({ ...p, curveLengthMm: 200 })) })).toThrow(/interior/);
  expect(readNativeAlignmentEdit(m, "mill")).toEqual(edit);
});

it.each(["meter", "foot"] as const)("round-trips Mill Lane as editable LandXML transitions and a parabola in %s", linearUnit => {
  const startStationMm = 1000000;
  const controls = [...sag.slice(0, 2), { stationMm: 70000, elevationMm: 1474 }];
  const m = commit(fixture("mill-landxml-" + linearUnit), { ...draw, id: "mill", name: "Mill Lane", startStationMm,
    points: withTransitions(8000), profile: controls.map(p => ({ ...p, stationMm: p.stationMm + startStationMm })) });
  const axis = alignmentPath(m.elements, "mill");
  if (!axis) throw new Error("Missing Mill Lane");
  const { xml } = exportLandXmlPipeNetworks(m.elements, { linearUnit });
  expect(xml.match(/<Spiral /g)).toHaveLength(2);
  expect(xml.match(/<ParaCurve /g)).toHaveLength(1);
  expect(xml.match(/<PVI>/g)).toHaveLength(2);
  const parsed = parseLandXmlAlignments(xml);
  expect(parsed.problems).toEqual([]);
  const alignment = parsed.alignments[0];
  if (!alignment) throw new Error("No exported alignment");
  const path = alignmentToPathPlacement(alignment, asElementId("datum"));
  if (!path) throw new Error("Missing imported path");
  expect(path.segments.map(s => s.kind)).toEqual(["line", "spiral", "arc", "spiral", "line"]);
  expect(pathLength(path)).toBeCloseTo(76426.13573818037, 5);
  expect(profileElevationAt(path, startStationMm + 8000)).toBeCloseTo(-161, 5);
  const reopened = readNativeAlignmentEdit({ ...m, elements: { ...m.elements, mill: { ...axis.element, placement: path } } }, "mill");
  expect(reopened.startStationMm).toBeCloseTo(startStationMm, 5);
  expect(reopened.points).toHaveLength(3);
  expect(reopened.points[1]?.radiusMm).toBeCloseTo(170000, 5);
  expect(reopened.points[1]?.transitionLengthMm).toBeCloseTo(8000, 5);
  expect(reopened.profile[1]?.curveLengthMm).toBeCloseTo(6000, 5);
  expect(reopened.profile[1]?.elevationMm).toBeCloseTo(-200, 5);
});

it("ties a compound return to Mill Lane's clothoid, then recomputes on its circular arc", () => {
  const model = junction("mill-kerb-transition");
  const axis = { ...readNativeAlignmentEdit(model, "mill"), points: withTransitions(8000), profile: sag };
  const curved = commit(model, previewNativeAlignmentEdit(model, axis).command);
  const leftReturn = { splitPct: 50, exitRadiusMm: 31000, liftMm: 60 };
  const edit = previewNativeJunctionEdit(curved, { ...readNativeJunctionEdit(curved, "tee"), leftRadiusMm: 27000, leftReturn });
  const { left } = edit.returns;
  // From TS the turn on an Euler spiral is s² / (2RL). The east edge
  // is 3.4 m inside Mill Lane's right hand bend.
  const d = left.sideStationMm - 29519.323239399197;
  expect(d).toBeGreaterThan(0);
  expect(d).toBeLessThan(8000);
  const delta = d ** 2 / (2 * 170000 * 8000), turn = Math.PI / 2 + delta;
  expect(left.turnDeg).toBeCloseTo(turn * 180 / Math.PI, 8);
  expect(left.lengthMm).toBeCloseTo(29000 * turn, 5);
  const end = left.points.at(-1);
  // Independent series for the first two terms of the integrated spiral.
  expect(end?.x).toBeCloseTo(d * (delta / 3 - delta ** 3 / 42) + 3400 * Math.cos(delta), 4);
  expect(end?.y).toBeCloseTo(29519.323239399197 + d * (1 - delta ** 2 / 10) - 3400 * Math.sin(delta), 4);
  const saved = commit(curved, edit.command);
  const bigger = previewNativeJunctionEdit(saved, { ...readNativeJunctionEdit(saved, "tee"),
    leftRadiusMm: 30000, leftReturn: { ...leftReturn, exitRadiusMm: 40000 } });
  const s = bigger.returns.left.sideStationMm - 37519.323239399197;
  expect(s).toBeGreaterThan(0);
  expect(bigger.returns.left.turnDeg).toBeCloseTo(90 + (4000 + s) * 180 / (170000 * Math.PI), 8);
  expect(bigger.returns.right).toEqual(edit.returns.right);
  expect(bigger.model.elements.mill).toEqual(saved.elements.mill);
});

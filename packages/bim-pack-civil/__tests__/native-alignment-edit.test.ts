/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SETTINGS, pathPieces, type ModelState } from "@permitzip/bim-kernel";
import { bindModelPacks } from "@permitzip/bim-pack";
import { EDIT_ALIGNMENT, previewNativeAlignmentEdit, readNativeAlignmentEdit } from "../src/native-alignment-edit";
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

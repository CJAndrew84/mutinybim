/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SETTINGS, type ModelState } from "@permitzip/bim-kernel";
import { bindModelPacks } from "@permitzip/bim-pack";
import { nativeReturnEdges, newNativeJunctionEdit, previewNativeJunctionEdit, readNativeJunctionEdit } from "../src/native-junction-edit";
import { previewNativeRoadEdit, readNativeRoadEdit } from "../src/native-road-edit";
import { roadStrips } from "../src/road-strips";
import { CIVIL_SET, commit } from "./fixtures/synthetic-site";

const lane = { use: "lane", widthMm: 3500, fallPct: 2, depthMm: 200, materialId: "civil.asphalt_paving" };
const curb = { use: "curb", widthMm: 150, stepMm: 125, depthMm: 450, materialId: "civil.concrete_sidewalk" };
const path = { type: "civil.create_alignment", levelId: "site" };
const through = { type: "civil.layout_road", roadId: "dale", name: "Dale Road", alignmentId: "axis", left: [lane, curb], right: [lane, curb] };
function fixture(id: string) {
  bindModelPacks(id, CIVIL_SET);
  const m: ModelState = { modelId: id, revision: 0 as ModelState["revision"], elements: {}, connections: [], settings: { ...DEFAULT_SETTINGS, unitSystem: "metric" } };
  const base = commit(m, { type: "create_level", levelId: "site", name: "Site", elevationMm: 10000 });
  const axis = commit(base, { ...path, id: "axis", name: "Dale centreline", startStationMm: 1150000,
    points: [{ x: -50000, y: 0 }, { x: 50000, y: 0 }],
    profile: [{ stationMm: 1150000, elevationMm: 0 }, { stationMm: 1250000, elevationMm: 2000 }] });
  return commit(axis, through);
}

function unjoined(model: ModelState, id = "mill", x = 0, paved = true) {
  const axis = commit(model, { ...path, id: id + "-axis", name: "Approach", points: [{ x, y: -40000 }, { x, y: 0 }],
    profile: [{ stationMm: 0, elevationMm: 1000 }, { stationMm: 40000, elevationMm: 1000 }] });
  const side = [{ ...(paved ? lane : { use: "lane", fallPct: 2 }), widthMm: 3000 }, curb];
  return commit(axis, { type: "civil.layout_road", roadId: id, name: id, alignmentId: id + "-axis", left: side, right: side });
}

function tee(model: ModelState, id = "mill", x = 0, paved = true) {
  const branch = unjoined(model, id, x, paved);
  return commit(branch, { type: "civil.layout_junction", name: id + " junction", junctionId: id + "-join",
    throughRoadId: "dale", sideRoadId: id, leftRadiusMm: 6000, rightRadiusMm: 6000 });
}

it("round-trips a clipped asymmetric road in native strip order, retaining precise rises and names", () => {
  const m = commit(fixture("road-rename"), { ...through, replace: true, fromStationMm: 1165000, toStationMm: 1230000,
    left: [{ ...lane, widthMm: 3000.123, fallPct: 25, name: "Bus lane" }, curb, { use: "sidewalk", widthMm: 1400, fallPct: -2.1234, stepMm: -5 }],
    right: [{ ...lane, widthMm: 3125, fallPct: -1.2 }] });
  const draft = readNativeRoadEdit(m, "dale");
  expect(draft.left.map(s => s.name)).toEqual(["Bus lane", "Curb, left", "Sidewalk, left"]);
  expect(draft.left[1]?.stepMm).toBe(125);
  expect(draft.left[2]?.stepMm).toBe(-5);
  expect(draft.left[2]?.depthMm).toBeUndefined();
  const saved = commit(m, previewNativeRoadEdit(m, { ...draft, name: "Dale Road East" }).command);
  const shape = (model: ModelState) => roadStrips(model.elements, "dale").map(s =>
    [s.id, s.name, s.alignmentId, s.levelId, s.side, s.use, s.innerMm, s.widthMm, s.innerRiseMm, s.riseMm, s.depthMm, s.values, s.fromStationMm, s.toStationMm]);
  expect(shape(saved)).toEqual(shape(m));
  expect(readNativeRoadEdit(saved, "dale").name).toBe("Dale Road East");
});

it("projects the native command and reports the exact section and quantities later saved", () => {
  const m = fixture("road-section");
  const draft = readNativeRoadEdit(m, "dale");
  expect(draft.fromStationMm).toBeUndefined();
  draft.left = draft.left.map(s => s.use === "lane" ? { ...s, widthMm: 4000, fallPct: 2.5, depthMm: 250 } : { ...s, stepMm: 150 });
  draft.fromStationMm = 1160000;
  draft.toStationMm = 1240000;
  const { command, report, model } = previewNativeRoadEdit(m, draft, 1200000);
  expect(command).toMatchObject({ type: "civil.layout_road", replace: true, expectedRevision: m.revision });
  expect(report.strips.find(s => s.elementId === "dale-l1")).toMatchObject({ areaM2: 320, volumeM3: 80, materialId: lane.materialId });
  expect(report.sections[0]?.points[0]).toMatchObject({ offsetMm: 4150, elevationMm: 11050 });
  expect(readNativeRoadEdit(m, "dale").left[0]?.widthMm).toBe(3500);
  const saved = commit(m, command);
  expect(saved.elements.axis).toEqual(m.elements.axis);
  expect(Object.keys(saved.elements).sort()).toEqual(Object.keys(m.elements).sort());
  expect(readNativeRoadEdit(saved, "dale")).toEqual({ ...readNativeRoadEdit(model, "dale"), expectedRevision: saved.revision });
  expect(() => commit(saved, command)).toThrow(/changed/);
  expect(() => commit(m, { ...command, left: [] })).toThrow(/original road strips/);
  expect(() => commit(m, { ...command, left: [...command.left].reverse() })).toThrow(/original side/);
  expect(() => previewNativeRoadEdit(m, { ...draft, toStationMm: 1300000 })).toThrow(/past the end/);
  expect(() => previewNativeRoadEdit(m, { ...draft, left: draft.left.map(s => ({ ...s, widthMm: -1 })) })).toThrow(/widthMm/);
});

it("recomputes live mouth cuts after widening and rejects damaged corners inside the command", () => {
  const m = tee(fixture("road-connected"));
  const draft = readNativeRoadEdit(m, "dale");
  const wide = draft.right.map(s => s.use === "lane" ? { ...s, widthMm: 4000 } : s);
  const { command, report } = previewNativeRoadEdit(m, { ...draft, right: wide });
  // The curb loses the 18 m opening. The lane continues for 100 m.
  expect(report.strips.find(s => s.elementId === "dale-r2")?.lengthM).toBeCloseTo(82);
  expect(report.strips.find(s => s.elementId === "dale-r1")?.areaM2).toBe(400);
  const after = commit(m, command);
  const side = previewNativeRoadEdit(after, readNativeRoadEdit(after, "mill")).report;
  expect(side.strips.find(s => s.elementId === "mill-l1")?.lengthM).toBeCloseTo(30);
  expect(() => commit(m, { ...command, right: wide.map(s => s.use === "curb" ? { ...s, widthMm: 170 } : s) })).toThrow(/don't match/);
  expect(() => commit(m, { ...command, right: wide.map(s => s.use === "curb" ? { ...s, depthMm: 375 } : s) })).toThrow(/matching corner strips/);
  expect(() => commit(m, { ...command, toStationMm: 1190000 })).toThrow(/no longer fit/);
});

it("refuses overlapping adjacent junctions before either opening disappears", () => {
  const m = tee(tee(fixture("road-overlap")), "next", 19000);
  const draft = readNativeRoadEdit(m, "mill");
  const change = draft.right.map(s => s.use === "lane" ? { ...s, widthMm: 5000 } : s);
  expect(() => previewNativeRoadEdit(m, { ...draft, right: change })).toThrow(/overlap/);
});

it("edits a native return without changing the arms, material, other radius or junction id", () => {
  const m = tee(fixture("native-corner"));
  const draft = readNativeJunctionEdit(m, "mill-join");
  const { command, report } = previewNativeJunctionEdit(m, { ...draft, leftRadiusMm: 7200 });
  expect(report.corners.map(row => row.radiusMm)).toEqual([7200, 6000]);
  expect(report.parts[0]).toMatchObject({ materialId: lane.materialId, depthMm: 200 });
  expect(report.throughStationMm).toBeCloseTo(1200000, 6);
  const saved = commit(m, command);
  expect(saved.elements.axis).toEqual(m.elements.axis);
  expect(saved.elements["mill-axis"]).toEqual(m.elements["mill-axis"]);
  expect(Object.keys(saved.elements).sort()).toEqual(Object.keys(m.elements).sort());
  expect(readNativeJunctionEdit(saved, draft.junctionId).leftRadiusMm).toBe(7200);
  expect(() => commit(saved, command)).toThrow(/changed/);
  expect(() => previewNativeJunctionEdit(m, { ...draft, leftRadiusMm: 80000 })).toThrow();
});

it("preserves unset junction paving and corner records after the approach gains a specification", () => {
  const m = tee(fixture("junction-paving"), "mill", 0, false);
  const approach = readNativeRoadEdit(m, "mill");
  const left = approach.left.map(s => s.use === "lane" ? { ...s, depthMm: 200, materialId: lane.materialId } : s);
  const paved = commit(m, previewNativeRoadEdit(m, { ...approach, left }).command);
  const draft = readNativeJunctionEdit(paved, "mill-join");
  const { command, report } = previewNativeJunctionEdit(paved, { ...draft, name: "Mill Lane at Dale Road" });
  expect(report.parts[0]).toMatchObject({ depthMm: null, materialId: null, volumeM3: null });
  const saved = commit(paved, command);
  expect(saved.elements["mill-join"]).toMatchObject({ name: "Mill Lane at Dale Road" });
  expect(saved.elements["mill-join"]).not.toHaveProperty("depthMm");
  for (const id of ["mill-join-l1", "mill-join-r1"]) expect(saved.elements[id]).toEqual(paved.elements[id]);
  expect(() => commit(paved, { ...command, depthMm: 200 })).toThrow(/existing junction arms and paving/);
});

it("creates a compound return on two lane edges, preserving both levels and measuring the two sectors", () => {
  const model = unjoined(fixture("native-compound"));
  const edges = nativeReturnEdges(model);
  expect(edges).toHaveLength(4);
  expect(edges.find(e => e.roadId === "dale" && e.side === "right")?.points[0]).toMatchObject({ x: -50000, y: -3500, z: 9930, stationMm: 1150000 });
  const draft = newNativeJunctionEdit(model, "dale", "mill");
  expect(draft.create?.sideEnd).toBe("end");
  expect(() => previewNativeJunctionEdit(model, draft, [])).toThrow(/older version/);
  const leftReturn = { exitRadiusMm: 8000, splitPct: 50, liftMm: 50, depthMm: 500 };
  const { command, report, returns } = previewNativeJunctionEdit(model, { ...draft, leftReturn });
  expect(report.problems).toEqual([]);
  // Two 45° arcs of radii 6 and 8 m. Resolve the chord of each onto the two parents.
  const entry = 8000 - 2000 * Math.SQRT1_2, exit = 6000 + 2000 * Math.SQRT1_2;
  const { left, right } = returns;
  expect(left.throughStationMm).toBeCloseTo(1200000 - 3000 - entry, 6);
  expect(left.sideStationMm).toBeCloseTo(40000 - 3500 - exit, 6);
  expect(left.lengthMm).toBeCloseTo(14000 * Math.PI / 4, 6);
  expect(left.points[0]?.z).toBeCloseTo(11000 - (3000 + entry) * .02 - 70, 6);
  expect(left.points.at(-1)?.z).toBeCloseTo(10940, 6);
  expect(left.points.find(p => Math.abs(p.stationMm - left.lengthMm / 2) < .001)?.z)
    .toBeCloseTo((11000 - (3000 + entry) * .02 - 70 + 10940) / 2 + 50, 6);
  expect(right.lengthMm).toBeCloseTo(6000 * Math.PI / 2, 6);
  expect(left.strips[0]?.depthMm).toBe(500);
  expect(right.strips[0]?.depthMm).toBe(450);
  const part = report.parts.find(p => p.corner === "left");
  expect(part?.areaM2).toBeCloseTo(.15 * (6 + 8 - .15) * Math.PI / 4, 6);
  expect(part?.volumeM3).toBeCloseTo(.5 * (part?.areaM2 ?? 0), 6);
  const saved = commit(model, command);
  expect(() => commit(saved, command)).toThrow(/changed/);
  expect(() => previewNativeJunctionEdit(saved, newNativeJunctionEdit(saved, "dale", "mill"))).toThrow(/already takes/);
  const reopened = readNativeJunctionEdit(saved, draft.junctionId);
  expect(reopened.leftReturn).toEqual(leftReturn);
  const restored = commit(saved, previewNativeJunctionEdit(saved, { ...reopened, leftReturn: undefined }).command);
  expect(restored.elements[draft.junctionId + "-l1"]).toMatchObject({ depthMm: 450 });
  expect(restored.elements[draft.junctionId + "-r1"]).toEqual(saved.elements[draft.junctionId + "-r1"]);
  expect(readNativeJunctionEdit(restored, draft.junctionId).leftReturn).toBeUndefined();
});

it("refuses an unsupported return without changing the saved road", () => {
  const m = tee(fixture("bad-compound"));
  const input = readNativeJunctionEdit(m, "mill-join");
  for (const leftReturn of [{ depthMm: 50 }, { exitRadiusMm: 100 }, { splitPct: 55 }, { exitRadiusMm: 90000 }, { liftMm: Infinity }]) {
    expect(() => previewNativeJunctionEdit(m, { ...input, leftReturn })).toThrow();
  }
  expect(readNativeJunctionEdit(m, "mill-join")).toEqual(input);
});

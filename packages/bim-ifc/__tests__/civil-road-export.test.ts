/**
 * @jest-environment node
 *
 * A road's strips leave as their own IFC elements, each with a body: lanes and sidewalks as pavements, curbs as kerbs,
 * a verge as a named geographic element.
 */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { commandSchema, evaluateHorizontal2d, evaluateVertical, withUpgradePolicy } from "@permitzip/bim-kernel";
import { stationedAlignment } from "../src/alignment-export";
import { num, ofType, text } from "./a13a-ifc-support";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import { danglingReferences, entityCounts, exportIfc, readStep } from "../src";

installFirstPartyAddOns();

it("writes each strip of a road as its own element", () => {
  const m = twoLevels("ifc-civil-road");
  withUpgradePolicy(() => true, () => {
    m.ok(commandSchema.parse({ type: "civil.create_alignment", id: "cl", name: "Mill Lane", levelId: "L1", points: [{ x: 0, y: 0 }, { x: 60_000, y: 0, radiusMm: 30_000 }, { x: 60_000, y: 50_000 }] }));
    const lane = { use: "lane", widthMm: 3500, depthMm: 200 };
    m.ok(commandSchema.parse({ type: "civil.layout_road", roadId: "mill", name: "Mill Lane", alignmentId: "cl", left: [lane, { use: "curb", widthMm: 150, stepMm: 150, depthMm: 400 }, { use: "verge", widthMm: 1000, depthMm: 100 }], right: [lane] }));
  });
  const { text } = exportIfc({ model: m.head, project: { id: "4a7c9e21-8b3d-4f6a-9c12-7e5f8a2b4c6e", name: "Road" }, timeStamp: "2026-12-28T00:00:00Z" });
  const file = readStep(text);
  expect(danglingReferences(file)).toEqual([]);
  expect(entityCounts(file)).toMatchObject({ IFCALIGNMENT: 1, IFCALIGNMENTHORIZONTAL: 1, IFCALIGNMENTVERTICAL: 1, IFCPAVEMENT: 2, IFCKERB: 1, IFCGEOGRAPHICELEMENT: 1 });
  expect(text).toMatch(/=IFCKERB\('[^']+',[^,]*,'Curb, left'/);
  expect(text).not.toContain("IFCFURNISHINGELEMENT(");
  expect(text).toMatch(/=IFCALIGNMENT\([^;]*,#\d+,#\d+[,)]/);
  // Every strip has a placed shape.
  expect([...text.matchAll(/=IFC(?:PAVEMENT|KERB|GEOGRAPHICELEMENT)\(([^;]*)\);/g)].map((e) => /#\d+,#\d+/.test(e[1] ?? ""))).toEqual([true, true, true, true]);
});

it("writes a junction's paving and corners, and opens the curb for them", () => {
  const m = twoLevels("ifc-civil-junction");
  withUpgradePolicy(() => true, () => {
    for (const [id, a, b] of [["main", { x: 0, y: 0 }, { x: 100_000, y: 0 }], ["side", { x: 50_000, y: -40_000 }, { x: 50_000, y: 0 }]] as const) m.ok(commandSchema.parse({ type: "civil.create_alignment", id, name: id, levelId: "L1", points: [a, b] }));
    const strips = [{ use: "lane", widthMm: 3500, depthMm: 200 }, { use: "curb", widthMm: 150, stepMm: 150, depthMm: 400 }];
    for (const id of ["main", "side"]) m.ok(commandSchema.parse({ type: "civil.layout_road", roadId: `${id}-road`, name: id, alignmentId: id, left: strips, right: strips }));
    m.ok(commandSchema.parse({ type: "civil.layout_junction", junctionId: "tee", name: "Main at Side", throughRoadId: "main-road", sideRoadId: "side-road", leftRadiusMm: 6000, rightRadiusMm: 6000 }));
  });
  const { text } = exportIfc({ model: m.head, project: { id: "4a7c9e21-8b3d-4f6a-9c12-7e5f8a2b4c6f", name: "Junction" }, timeStamp: "2026-12-28T00:00:00Z" });
  const file = readStep(text);
  expect(danglingReferences(file)).toEqual([]);
  // Four lanes and the mouth. Four curbs and two corners.
  expect(entityCounts(file)).toMatchObject({ IFCPAVEMENT: 5, IFCKERB: 6 });
  expect(text).toMatch(/=IFCPAVEMENT\('[^']+',[^,]*,'Main at Side'/);
  expect(text).toMatch(/=IFCKERB\('[^']+',[^,]*,'Curb, left corner'/);
  expect([...text.matchAll(/=IFC(?:PAVEMENT|KERB)\(([^;]*)\);/g)].every((e) => /#\d+,#\d+/.test(e[1] ?? ""))).toBe(true);
});

it("exports a native Mill Lane alignment as signed clothoids and a parabolic sag with local distances", () => {
  const m = twoLevels("ifc-mill-native-curves");
  withUpgradePolicy(() => true, () => {
    m.ok(commandSchema.parse({
      type: "civil.create_alignment", id: "cl", name: "Mill Lane", levelId: "L2", startStationMm: 1000000,
      points: [{ x: 0, y: 0 }, { x: 0, y: 52000, radiusMm: 170000, transitionLengthMm: 8000 }, { x: 5280, y: 76000 }],
      profile: [{ stationMm: 1000000, elevationMm: 0 }, { stationMm: 1008000, elevationMm: -200, curveLengthMm: 6000 },
        { stationMm: 1070000, elevationMm: 1474 }],
    }));
  });
  const axis = m.head.elements.cl;
  if (axis?.kind !== "component" || axis.placement?.kind !== "path") throw new Error("Missing native alignment");
  const path = axis.placement, spec = stationedAlignment(path, 4000);
  if (!spec) throw new Error("No alignment projection");
  expect(spec.startStationMm).toBe(1000000);
  expect(spec.horizontal.map(s => s.kind)).toEqual(["line", "clothoid", "circular_arc", "clothoid", "line"]);
  expect(spec.horizontal[1]).toMatchObject({ startRadiusMm: 0, endRadiusMm: -170000, lengthMm: 8000 });
  expect(spec.horizontal[3]).toMatchObject({ startRadiusMm: -170000, endRadiusMm: 0, lengthMm: 8000 });
  const ramp = evaluateHorizontal2d(spec.horizontal, 33519.3232393992);
  expect(ramp.x).toBeCloseTo(7.84311787, 5);
  expect(ramp.y).toBeCloseTo(33519.30939859, 5);
  expect(spec.vertical?.[1]).toMatchObject({ kind: "parabolic_arc", startDistMm: 5000,
    horizontalLengthMm: 6000, startHeightMm: 3875, startGradient: -.025, endGradient: expect.closeTo(.027, 10) });
  expect(evaluateVertical(spec.vertical, 8000).elevationMm).toBeCloseTo(3839, 7);
  expect(evaluateVertical(spec.vertical, 74000).elevationMm).toBeCloseTo(5474, 7);

  // A path beginning and ending inside a parabola must retain only the clipped span and its endpoint slopes.
  const clip = stationedAlignment({ ...path, startStationMm: 1006000, segments: [{ kind: "line", to: { x: 0, y: 4000 } }] }, 4000);
  expect(clip?.vertical).toHaveLength(1);
  expect(clip?.vertical?.[0]).toMatchObject({ startDistMm: 0, horizontalLengthMm: 4000, kind: "parabolic_arc",
    startGradient: expect.closeTo(-.025 + .052 / 6, 10), endGradient: expect.closeTo(-.025 + 5 * .052 / 6, 10) });
  expect(evaluateVertical(clip?.vertical, 2000).elevationMm).toBeCloseTo(3839, 7);

  const out = exportIfc({ model: m.head, project: { id: "4a7c9e21-8b3d-4f6a-9c12-7e5f8a2b4c6e", name: "Mill Lane" }, timeStamp: "2026-12-31T00:00:00Z" });
  const file = readStep(out.text);
  expect(danglingReferences(file)).toEqual([]);
  expect(entityCounts(file)).toMatchObject({ IFCALIGNMENT: 1, IFCCLOTHOID: 2, IFCPOLYNOMIALCURVE: 1 });
  const h = ofType(file, "IFCALIGNMENTHORIZONTALSEGMENT");
  expect(h.filter(p => text(p, 8) === "CLOTHOID").map(p => [num(p, 4), num(p, 5), num(p, 6)]))
    .toEqual([[0, -170000, 8000], [-170000, 0, 8000]]);
  const v = ofType(file, "IFCALIGNMENTVERTICALSEGMENT").find(p => text(p, 8) === "PARABOLICARC");
  expect([2, 3, 4, 5, 6].map(i => num(v, i))).toEqual([5000, 6000, -125, -.025, .027]);
});

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SITE, readModelSnapshot, siteOf } from "@permitzip/bim-kernel";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { civilExchange, civilProjectJson, finiteJson, readCivilProject } from "../src/civil-exchange";
import { alignmentRecords } from "../src/alignment-exchange";
import { readAlignmentRecords } from "../src/alignment-reader";
import { corridorCommand } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import { corridorLengthMm } from "../src/corridor-geometry";
import { editHorizontal } from "../src/horizontal-design";
import { verticalAt } from "../src/vertical-design";
import { civilDxf, civilFieldCsv } from "../src/field-export";
import { roadTracking } from "../src/road-review";

const d: CorridorDesign = {
  name: "Test road", startStationMm: 200000, depthMm: 250, intervalMm: 2000,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 60000, yMm: 0 }],
  profile: [{ stationMm: 200000, elevationMm: 0 }, { stationMm: 230000, elevationMm: 300, curveLengthMm: 20000 },
    { stationMm: 260000, elevationMm: 0 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: offsetMm ? -Math.abs(offsetMm) / 50 : 0 })),
  assets: [{ kind: "lighting", id: "SL01", stage: "proposed", stationMm: 210000, endStationMm: 251000, offsetMm: 4200,
    heightMm: 8000, armMm: 500, spacingMm: 20000, powerW: 50, foundation: { widthMm: 500, lengthMm: 600, depthMm: 1200 } }],
};
function model(design = d) {
  const base = commit(syntheticSiteModel("exchange"), { type: "set_true_north", angleDeg: 90 });
  return commit(base, corridorCommand("axis", "lvl-site", design));
}
test("the authoring file remains a valid legacy snapshot and round trips without duplicating the view", () => {
  const original = model();
  const json = civilProjectJson(original);
  expect(readModelSnapshot(json, "legacy").elements.axis).toEqual(original.elements.axis);
  const next = readCivilProject(json, "new");
  expect(next).not.toHaveProperty("civilExchange");
  expect(JSON.parse(civilProjectJson(next))).toEqual(JSON.parse(json));
  expect(readCivilProject(JSON.stringify(original), "old").modelId).toEqual(original.modelId);
  const view = civilExchange(next);
  expect(view.networks[0]?.pipes.length).toBe(3);
  const road = view.corridors[0];
  expect(road?.assets).toHaveLength(3);
  expect(new Set(road?.assets.map(a => a.AssetId)).size).toBe(3);
  expect(road?.assets[0]?.foundationM3).toBeCloseTo(.36);
  expect(road?.assets[0]?.Parameters).toMatchObject({ heightM: 8, offsetM: 4.2, stationM: 210 });
  const axis = road?.alignment.Entities[0];
  expect(axis?.EndPoint.X).toBeCloseTo(view.coordinates.origin.x);
  expect(axis?.EndPoint.Y).toBeCloseTo(view.coordinates.origin.y + 60);
  expect(road?.alignment.Profiles[0]?.Entities[1]?.MidPoint?.Y).toBeCloseTo(view.coordinates.origin.z + .25);
  expect(civilFieldCsv(view)).toContain('"lighting","axis"');
  expect(civilDxf(view)).toContain("3DFACE");
});
test("stale, damaged or incompatible views cannot override saved geometry", () => {
  const json = civilProjectJson(model());
  expect(() => readCivilProject(json.replace('"format":"MutinyBIM.Civil"', '"format":"x"'), "bad")).toThrow(/version/);
  expect(() => readCivilProject(json.replace('"stationM":210', '"stationM":211'), "conflict")).toThrow(/disagrees/);
  expect(() => readCivilProject("{", "bad")).toThrow();
  expect(() => finiteJson({ x: NaN })).toThrow(/Non-finite/);
});
test("alignment adapter inverts rotation and preserves spirals, circular hand and PVIs", () => {
  const alignment = editHorizontal([...d.alignment, { xMm: 60000, yMm: 60000 }],
    { kind: "spiral", index: 1, lengthMm: 10000, radiusMm: 20000 });
  const end = d.startStationMm + corridorLengthMm(alignment);
  const source = model({ ...d, alignment, profile: [...d.profile.slice(0, 2), { stationMm: end, elevationMm: -100 }] });
  const rows = alignmentRecords(source);
  expect(rows[0]?.Entities.map(e => e.EntityType)).toEqual(["Tangent", "Spiral", "Arc", "Spiral", "Tangent"]);
  const result = readAlignmentRecords(finiteJson(rows), d, siteOf(source))[0]?.design;
  expect(result?.assets).toBeUndefined();
  expect(result?.profile[1]?.curveLengthMm).toBeCloseTo(20000);
  expect(result?.alignment[1]?.transition?.endCurvaturePerM).toBeCloseTo(.05);
  expect(result?.alignment[2]?.bulge).toBeCloseTo(alignment[2]?.bulge ?? 0, 8);
  expect(result?.alignment.at(-1)?.yMm).toBeCloseTo(60000, 5);
  expect(() => readAlignmentRecords(finiteJson(rows).replace('"Clothoid"', '"Cosine"'), d, siteOf(source))).toThrow(/clothoid/);
  expect(() => readAlignmentRecords(finiteJson(rows).replace('"Units":"m"', '"Units":"ft"'), d, siteOf(source))).toThrow(/metres/);
  const first = rows[0]?.Entities[0];
  if (first) first.EndPoint.X += .01;
  expect(() => readAlignmentRecords(finiteJson(rows), d, siteOf(source))).toThrow(/Discontinuity/);
});
test("one solver follows both traffic directions and checks a turn into a side road", () => {
  const options = { vehicle: "car", offsetMm: 1500, clearanceMm: 300, reverseRoute: false, turnRadiusMm: 8000 } as const;
  const side = { ...d, alignment: [{ xMm: 30000, yMm: 0 }, { xMm: 30000, yMm: 60000 }],
    junction: { mainId: "axis", side: "left", leftRadiusMm: 6000, rightRadiusMm: 6000, stationMm: 230000 } } as const;
  for (const reverseRoute of [true, false]) {
    const run = roadTracking(d, { ...options, reverseRoute }, undefined, side);
    expect(run.centerlineMm[0]?.y).toBeCloseTo(reverseRoute ? -1500 : 1500);
    expect(run.centerlineMm.at(-1)?.x).toBeCloseTo(28500);
    expect(run.poses.length).toBeGreaterThan(100);
    expect(run.steerSaturated).toBe(false);
  }
  expect(() => roadTracking(d, { ...options, turnRadiusMm: 50000 }, undefined, side)).toThrow(/longer straight/);
});

test("CAD horizontal-only records require explicit local levels and honour nonzero stationing", () => {
  const source = model();
  const rows = alignmentRecords(source).map(r => ({ ...r, Profiles: [] }));
  const site = siteOf(source);
  const levels = { startLevelMm: 2250, endLevelMm: 3100 };
  expect(() => readAlignmentRecords(finiteJson(rows), d, site)).toThrow(/Missing design profile/);
  const road = readAlignmentRecords(finiteJson(rows), d, site, levels)[0];
  expect(road?.design.profile).toEqual([{ stationMm: 200000, elevationMm: 2250 }, { stationMm: 260000, elevationMm: 3100 }]);
  expect(() => readAlignmentRecords(finiteJson(rows).replace('"GridScale":1', '"GridScale":2'), d, site, levels)).toThrow(/Grid scale/);
  const first = rows[0]?.Entities[0];
  if (first) first.StartStation += 1;
  expect(() => readAlignmentRecords(finiteJson(rows), d, site, levels)).toThrow(/station/);
});

test("Mill Lane CAD exchange preserves both profile levels and grades at the design PVIs", () => {
  const file = readFileSync(join(__dirname, "../../../tools/civil-json/Check/MillLane.json"), "utf8");
  const site = { ...DEFAULT_SITE, crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 },
    basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } };
  const [dale, mill] = readAlignmentRecords(file, d, site);
  if (!dale || !mill) throw new Error("Expected both Dale Road and Mill Lane.");
  // Midpoint of a symmetric parabola has ordinate (start + 2 × PVI + end) / 4.
  const a = verticalAt(dale.design.profile, 1200000);
  expect(a.elevationMm).toBeCloseTo(0, 6);
  expect(a.gradePct).toBeCloseTo(-.7, 6);
  const b = verticalAt(mill.design.profile, 8000);
  expect(b.elevationMm).toBeCloseTo(-161, 6);
  expect(b.gradePct).toBeCloseTo(.1, 6);
});

test("rejects CAD station, length and grade declarations that contradict the geometry", () => {
  const source = model();
  const axis = alignmentRecords(source)[0], profile = axis?.Profiles[0];
  const curve = profile?.Entities[1];
  if (!axis || !profile || !curve) throw new Error("Expected one road with a vertical curve.");
  const read = (row: unknown) => readAlignmentRecords(finiteJson([row]), d, siteOf(source));
  for (const [fields, error] of [
    [{ StartStation: 225 }, /station/], [{ EndStation: 239 }, /station/],
    [{ Length: 21 }, /length/], [{ PVIStation: 229 }, /station/],
    [{ GradeIn: -.01 }, /grade/], [{ GradeOut: .01 }, /grade/],
    [{ MidPoint: { X: 223, Y: .25 } }, /midpoint station/],
    [{ PVI: { X: 230, Y: .3001 }, GradeIn: undefined, GradeOut: undefined }, /adjoining grade/],
  ] as const) {
    const Entities = profile.Entities.map(e => e === curve ? { ...e, ...fields } : e);
    expect(() => read({ ...axis, Profiles: [{ ...profile, Entities }] })).toThrow(error);
  }
  expect(() => read({ ...axis, Length: 0 })).toThrow(/length/);
  expect(() => read({ ...axis, Entities: axis.Entities.map(e => ({ ...e, Length: 0 })) })).toThrow(/length/);
  expect(() => read({ ...axis, Profiles: [{ ...profile, EndStation: 265 }] })).toThrow(/station/);
  expect(read(axis)).toHaveLength(1);
});

test("keeps tangent grade breaks and optional metadata in CAD profiles", () => {
  const tangent = (x: number, y: number, to: number, level: number) =>
    ({ EntityType: "Tangent", StartPoint: { X: x, Y: y }, EndPoint: { X: to, Y: level } });
  const file = finiteJson([{ Name: "Ramp", StartStation: 100, Entities: [tangent(0, 0, 50, 0)],
    Profiles: [{ Name: "Ramp levels", Entities: [tangent(100, 0, 130, .3), tangent(130, .3, 150, 0)] }] }]);
  const result = readAlignmentRecords(file, d)[0];
  if (!result) throw new Error("Expected one road.");
  expect(verticalAt(result.design.profile, 129000).gradePct).toBeCloseTo(1, 6);
  expect(verticalAt(result.design.profile, 130000).gradePct).toBeCloseTo(-1.5, 6);
});

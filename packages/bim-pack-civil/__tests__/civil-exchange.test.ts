/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { readModelSnapshot, siteOf } from "@permitzip/bim-kernel";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { civilExchange, civilProjectJson, finiteJson, readCivilProject } from "../src/civil-exchange";
import { alignmentRecords } from "../src/alignment-exchange";
import { readAlignmentRecords } from "../src/alignment-reader";
import { corridorCommand } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import { corridorLengthMm } from "../src/corridor-geometry";
import { editHorizontal } from "../src/horizontal-design";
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

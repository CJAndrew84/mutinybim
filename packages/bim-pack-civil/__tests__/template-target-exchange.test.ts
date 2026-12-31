/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SITE, type SiteFrame } from "@permitzip/bim-kernel";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { corridorSectionAt } from "../src/corridor-geometry";
import { corridorFromLandXml, corridorLandXml } from "../src/corridor-landxml";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import { designsFromLandXml, designsLandXml } from "../src/project-landxml";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const site: SiteFrame = {
  ...DEFAULT_SITE, trueNorthDeg: 31, crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: .9996 },
  basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
};
const plain: CorridorDesign = {
  name: "Lane", startStationMm: 10000, intervalMm: 2500, depthMm: 400,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 20000, yMm: 0 }],
  profile: [{ stationMm: 10000, elevationMm: 400 }, { stationMm: 30000, elevationMm: 600 }],
  template: [{ offsetMm: -3000, deltaMm: -75 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: -75 }],
};
const lane: CorridorDesign = {
  ...plain,
  template: [
    { offsetMm: -3000, deltaMm: -75, target: { horizontal: "East" } },
    { offsetMm: -1500, deltaMm: -35, target: { vertical: { mode: "absolute", controls: [
      { stationMm: 10000, levelMm: 360 }, { stationMm: 22000, levelMm: 525 },
    ] } } },
    { offsetMm: 0, deltaMm: 0, target: { horizontal: "Crown & ridge", vertical: { mode: "relative", controls: [
      { stationMm: 18000, levelMm: 20 }, { stationMm: 26000, levelMm: 40 },
    ] } } },
    { offsetMm: 3000, deltaMm: -75 },
  ],
  offsets: [
    { name: "East", controls: [{ stationMm: 10000, offsetMm: -3500 }] },
    { name: "Crown & ridge", controls: [{ stationMm: 10000, offsetMm: 50 }, { stationMm: 30000, offsetMm: 250 }] },
    { name: "Guide", controls: [{ stationMm: 11000, offsetMm: 2200 }] },
  ],
};

test("preserves separate horizontal and vertical sources, guides and original axis on both LandXML grids", () => {
  const xml = designsLandXml([lane], { site, includeOffsets: false });
  expect(xml).toContain('name="Lane - Crown"');
  expect(xml).toContain('<CrossSectPnt dataFormat="Offset Elevation">-0.169932 100.54978</CrossSectPnt>');
  const shared = designsFromLandXml(xml, plain, { site }).choices[0]?.design;
  const local = corridorFromLandXml(corridorLandXml(lane), plain);
  for (const d of [local, shared]) {
    if (!d) throw new Error("No imported lane.");
    expect(d.offsets?.map(o => o.name)).toEqual(["East", "Crown & ridge", "Guide"]);
    expect(d.template[1]?.target?.vertical?.controls[1]?.levelMm).toBeCloseTo(525, 7);
    expect(d.template[2]?.target?.vertical?.controls[0]?.levelMm).toBeCloseTo(20, 7);
    expect(d.template[2]?.target?.horizontal).toBe("Crown & ridge");
    const row = corridorSectionAt(d, 22000);
    expect(row.axis?.z).toBeCloseTo(520, 6);
    expect(row.points[0]?.offsetMm).toBeCloseTo(-3500, 6);
    expect(row.points[1]?.z).toBeCloseTo(525, 6);
    expect(row.points[2]?.offsetMm).toBeCloseTo(170, 6);
    expect(row.points[2]?.z).toBeCloseTo(550, 6);
  }
});

test("keeps vertical-only targets on a single local axis and drops stale targets on unrelated imports", () => {
  const only: CorridorDesign = { ...plain, template: plain.template.map((t, index) => index !== 1 ? t :
    { ...t, target: { vertical: { mode: "relative", controls: [{ stationMm: 18000, levelMm: 25 }] } } }) };
  expect(corridorFromLandXml(corridorLandXml(only), plain).template).toEqual(only.template);
  const unrelated = corridorFromLandXml(corridorLandXml(plain), lane);
  expect(unrelated.template.every(v => !v.target)).toBe(true);
  expect(unrelated.offsets).toBeUndefined();
});

test("opens previous edge-only metadata and refuses a detached named target", () => {
  const old = corridorLandXml({ ...plain, offsets: [
    { name: "West", pointControl: "left", controls: [{ stationMm: 10000, offsetMm: 3400 }] },
  ] }).replace("&quot;offsets&quot;", "&quot;pointControls&quot;");
  expect(corridorFromLandXml(old, plain).offsets?.[0]).toMatchObject({ name: "West", pointControl: "left" });
  const orphan = corridorLandXml(lane).replace('horizontal&quot;:&quot;East', 'horizontal&quot;:&quot;Missing');
  expect(() => corridorFromLandXml(orphan, plain)).toThrow(/target/i);
});

test("exports independent target sources, validates the derived view and reopens the editable design", () => {
  const base = commit(syntheticSiteModel("template-exchange"), {
    type: "set_project_origin", mode: "relocate_project", shared: site.basePointShared,
  });
  const model = commit(base, corridorCommand("lane", "lvl-site", lane));
  const json = civilProjectJson(model);
  const restored = readCivilProject(json, "Lane.json");
  const design = readCorridor(restored.elements.lane).design;
  expect(design.template).toEqual(lane.template);
  const row = civilExchange(restored).corridors[0];
  expect(row?.horizontalTargets?.map(t => t.name)).toEqual(["East", "Crown & ridge"]);
  expect(row?.template[2]?.target?.vertical?.controls[0]?.levelM).toBeCloseTo(.02);
  expect(row?.template[1]?.target?.vertical?.controls[1]?.levelM).toBeCloseTo(100.525);
  expect(row?.widths?.[0]?.rightM).toBeCloseTo(3.5);
  const section = row?.sections.find(s => s.stationM === 22);
  expect(section?.axis?.z).toBeCloseTo(100.52);
  expect(section?.points[2]?.z).toBeCloseTo(100.55);
  expect(row?.alignment.SampleLines.find(s => s.Station === 22)?.CenterPoint.Z).toBeCloseTo(100.52);
  expect(() => readCivilProject(json.replace('"levelM":0.02', '"levelM":0.04'), "edited.json")).toThrow(/disagrees/);
});

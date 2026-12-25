/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { designAlignment, updateAlignment } from "../src/alignment-design";
import { bankCurve } from "../src/bank-curve";
import { buildCorridor, corridorSectionAt } from "../src/corridor-geometry";
import { corridorFromLandXml, corridorLandXml } from "../src/corridor-landxml";
import type { CorridorDesign } from "../src/corridor-types";
import { designChecks } from "../src/design-checks";
import { superelevationAt } from "../src/superelevation";

const road: CorridorDesign = {
  name: "A test approach", startStationMm: 100000, intervalMm: 60000, depthMm: 400,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 60000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 160000, elevationMm: 0 }],
  template: [{ offsetMm: -3000, deltaMm: -75 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: -75 }],
};
const criteria = { minRadiusMm: 35000, maxGradePct: 3, minCrestK: 10, minSagK: 5, maxCrossfallPct: 4, maxRunoffPct: 1, maxKinkDeg: .001 };
const full = { stationMm: 140000, leftPct: 6, rightPct: -6 };
const rotating = {
  ...road, superelevation: [{ stationMm: 110000, leftPct: -2, rightPct: -2 }, full],
  widths: [{ stationMm: 110000, leftMm: 3000, rightMm: 3000 }, { stationMm: 140000, leftMm: 6000, rightMm: 3000 }],
};

it("interpolates slope and width independently, samples adverse crossfall reversal, holds the outer controls", () => {
  const cut = (s: number) => corridorSectionAt(rotating, s).points.map(p => Math.round(p.z));
  expect(cut(100000)).toEqual([-60, 0, -60]);
  expect(cut(125000)).toEqual([-120, 0, 90]);
  expect(cut(160000)).toEqual([-180, 0, 360]);
  const mesh = buildCorridor(rotating);
  expect(mesh.sections.map(p => p.stationMm)).toEqual(expect.arrayContaining([110000, 117500, 140000]));
  expect(mesh.sections.length).toBeGreaterThan(10);
  expect(mesh.surfaceAreaM2).toBeGreaterThan(mesh.planAreaM2);
  expect(mesh.volumeM3).toBeCloseTo(mesh.planAreaM2 * 0.4);
  const shifted = updateAlignment(rotating, { startStationMm: 10000 });
  expect(shifted.superelevation?.map(r => r.stationMm)).toEqual([20000, 50000]);
  expect(superelevationAt(shifted, 35000)).toMatchObject({ leftPct: 2, rightPct: -4 });
});

it("preserves the difference in slope at the verge while rotating about the axis", () => {
  const template = [...road.template, { offsetMm: 4000, deltaMm: -125 }];
  const section = corridorSectionAt({ ...road, template, superelevation: [full] }, 110000);
  const lane = section.points[2]?.z ?? NaN, verge = section.points[3]?.z ?? NaN;
  expect(verge).toBeCloseTo(240, 8);
  expect((verge - lane) / 1000 - lane / 3000).toBeCloseTo(-.025, 9);
});

it("rejects duplicate, out of range, empty and out-of-order stations and excessive slopes", () => {
  for (const superelevation of [[], [full, full], [{ ...full, stationMm: 160001 }], [full, { ...full, stationMm: 120000 }], [{ ...full, leftPct: 101 }]]) {
    expect(() => buildCorridor({ ...road, superelevation })).toThrow(/superelevation/i);
  }
});

it("sets inward fall on both arc directions and retains controls outside the transition range through the same script read", () => {
  for (const side of [-1, 1]) {
    const arc = updateAlignment(road, { alignment: [{ xMm: 0, yMm: 0 },
      { xMm: 20000, yMm: 0, bulge: side * Math.tan(Math.PI / 8) },
      { xMm: 50000, yMm: side * 30000 }, { xMm: 50000, yMm: side * 50000 }] });
    const start = { stationMm: 100000, leftPct: -2, rightPct: -2 };
    const design = { ...arc, criteria, superelevation: [start] };
    const bank = { index: 1, ratePct: 5, runInMm: 11000, runOutMm: 15000 };
    const calculated = designAlignment({ design, options: { bank } });
    const rows = calculated.design.superelevation;
    expect(rows?.[0]).toEqual(start);
    expect(rows?.[1]).toEqual({ ...start, stationMm: 109000 });
    expect(rows?.[2]).toEqual({ stationMm: 120000, leftPct: -side * 5, rightPct: side * 5 });
    expect(rows?.[3]?.stationMm).toBeCloseTo(120000 + 15000 * Math.PI);
    expect(rows?.[4]?.leftPct).toBe(-2);
    expect(calculated.checks).toContainEqual(expect.objectContaining({ kind: "radius", limit: 35, stationMm: 120000 }));
    expect(() => bankCurve(arc, { ...bank, runInMm: 25000 })).toThrow(/beyond/);
    expect(() => bankCurve(arc, { ...bank, index: 0 })).toThrow(/arc/);
  }
});

it("compares the analytic edge gradient including simultaneous widening and reports exact chainage", () => {
  // At Ch. 140 the left edge relative slope is (3000*6 + 6000*8)/30000 = 2.2%.
  expect(designChecks(rotating)).toEqual([]);
  const checks = designChecks({ ...rotating, criteria });
  expect(checks).toContainEqual(expect.objectContaining({ kind: "runoff", stationMm: 140000, actual: 2.2 }));
  expect(checks.filter(r => r.kind === "crossfall")).toHaveLength(2);
  expect(designChecks({ ...rotating, criteria: { ...criteria, maxCrossfallPct: 6, maxRunoffPct: 2.2 } })).toEqual([]);
});

it("identifies kink, grade, crest and abrupt sag with project limits", () => {
  const alignment = [{ xMm: 0, yMm: 0 }, { xMm: 30000, yMm: 0 }, { xMm: 30000, yMm: 30000 }];
  const profile = [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 120000, elevationMm: 1000, curveLengthMm: 10000 },
    { stationMm: 140000, elevationMm: 0 }, { stationMm: 160000, elevationMm: 0 }];
  const checks = designChecks({ ...road, alignment, profile, criteria });
  for (const item of [{ kind: "kink", stationMm: 130000, actual: 90 }, { kind: "grade", stationMm: 100000, actual: 5 },
    { kind: "crestK", stationMm: 120000, actual: 1 }, { kind: "sagK", stationMm: 140000, actual: 0 }]) {
    expect(checks).toContainEqual(expect.objectContaining(item));
  }
});

it("keeps editable controls through a LandXML feature, checks their shape and clears unrelated parent links", () => {
  const xml = corridorLandXml(rotating);
  const imported = corridorFromLandXml(xml, { ...road, offsets: [{ name: "Old edge", controls: [] }] });
  expect(imported.superelevation).toEqual(rotating.superelevation);
  expect(imported.offsets).toBeUndefined();
  expect(corridorFromLandXml(corridorLandXml(road), rotating).superelevation).toBeUndefined();
  expect(() => corridorFromLandXml(xml.replace('leftPct&quot;:-2', 'leftPct&quot;:-202'), road)).toThrow(/superelevation/);
  expect(() => corridorFromLandXml(xml.replace('controls-mm-pct','other'), road)).toThrow(/superelevation/);
});

it("compares both side-road return radii at the opening, independently from the plan radius", () => {
  const design = { ...road,
    junction: { stationMm: 325000, side: "left" as const, leftRadiusMm: 5000, rightRadiusMm: 7000, mainId: "through" },
    tie: { setbackMm: 3500, grade: 0, levelMm: 0 },
  };
  expect(designChecks({ ...design, criteria })).toEqual([]);
  const limits = { ...criteria, minReturnRadiusMm: 7000 };
  const result = designAlignment({ design: { ...design, criteria: limits }, options: {} });
  expect(result.checks).toEqual([expect.objectContaining({ kind: "returnRadius", stationMm: 103500, actual: 5, limit: 7 })]);
  expect(designChecks({ ...design, criteria: { ...criteria, minReturnRadiusMm: 8000 } }).map(r => r.actual)).toEqual([5, 7]);
});

it("checks left widening and right narrowing once per taper, with separate limits and valid equality", () => {
  const design = { ...rotating, widths: [
    { stationMm: 110000, leftMm: 3000, rightMm: 3000 }, { stationMm: 150000, leftMm: 5000, rightMm: 2000 },
  ] };
  const tapers = (limits: Partial<NonNullable<CorridorDesign["criteria"]>>) =>
    designChecks({ ...design, criteria: { ...criteria, ...limits } }).filter(r => r.kind.endsWith("Taper"));
  expect(tapers({})).toEqual([]);
  expect(tapers({ maxLeftTaperPct: 4, maxRightTaperPct: 2.5 })).toEqual([
    expect.objectContaining({ kind: "leftTaper", stationMm: 110000, actual: 5, limit: 4 }),
  ]);
  expect(tapers({ maxLeftTaperPct: 5, maxRightTaperPct: 2 })).toEqual([
    expect.objectContaining({ kind: "rightTaper", stationMm: 110000, actual: 2.5, limit: 2 }),
  ]);
});

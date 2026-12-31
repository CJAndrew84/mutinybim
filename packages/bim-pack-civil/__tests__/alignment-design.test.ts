/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { designAlignment, updateAlignment } from "../src/alignment-design";
import { buildCorridor, corridorHit, corridorSectionAt } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";

const pt = (xMm: number, yMm: number, bulge = 0) => ({ xMm, yMm, bulge });
const pvi = (stationMm: number, elevationMm: number, curveLengthMm = 0) => ({ stationMm, elevationMm, curveLengthMm });
const road: CorridorDesign = {
  name: "Connecting road", startStationMm: 120000, depthMm: 350, intervalMm: 4000,
  profile: [pvi(120000, 0), pvi(170000, 1000, 30000), pvi(220000, 500)],
  alignment: [pt(0, 0), pt(100000, 0)],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) * .025 })),
};
const taper: CorridorDesign = {
  ...road, sectionDirectionDeg: 90, widths: [
    { stationMm: 135000, leftMm: 3000, rightMm: 3000 },
    { stationMm: 220000, leftMm: 4200, rightMm: 3300 },
  ],
};

it("uses the actual offset bisector and grade at a 90 degree join and the tangent immediately afterwards", () => {
  const alignment = [pt(0, 0), pt(50000, 0), pt(50000, 50000)];
  // The original parabola requires additional sections inside the mitre. That mesh would fold.
  expect(() => designAlignment({ design: { ...road, alignment }, options: { stationMm: 170000 } })).toThrow(/folds/);
  const rightAngle = { ...road, alignment, profile: [pvi(120000, 0), pvi(220000, 500)] };
  const join = corridorSectionAt(rightAngle, 170000);
  expect(join).toEqual(buildCorridor(rightAngle).sections.find(s => s.stationMm === 170000));
  expect(join.directionDeg).toBeCloseTo(45, 9);
  expect(join.points[2]?.offsetMm).toBeCloseTo(3000 * Math.SQRT2, 8);
  expect(join.points[2]?.x).toBeCloseTo(47000, 8);
  expect(join.points[2]?.y).toBeCloseTo(3000, 8);
  expect(join.points[1]?.z).toBeCloseTo(250);
  expect(join.gradePct).toBeCloseTo(.5);
  expect(corridorSectionAt(rightAngle, 170001).directionDeg).toBeCloseTo(90);
});

it("queries an unsampled station on a circular arc and a parabola analytically, preserving the mesh", () => {
  const end = 120000 + 30000 * Math.PI;
  const curved = {
    ...road, alignment: [pt(0, 0, Math.tan(Math.PI / 8)), pt(60000, 60000)],
    profile: [pvi(120000, 0), pvi(170000, 1000, 30000), pvi(end, 1000 - (end - 170000) * .01)],
  };
  const stationMm = 167654, theta = (stationMm - 120000) / 60000, u = stationMm - 155000;
  const mesh = buildCorridor(curved);
  expect(mesh.sections.some(s => s.stationMm === stationMm)).toBe(false);
  const result = designAlignment({ design: curved, options: { stationMm } });
  const cut = result.section;
  expect(cut).toEqual(corridorSectionAt(curved, stationMm));
  expect(cut?.stationMm).toBe(stationMm);
  expect(cut?.directionDeg).toBeCloseTo(theta * 180 / Math.PI, 8);
  expect(cut?.points[1]?.x).toBeCloseTo(Math.sin(theta) * 60000, 8);
  expect(cut?.points[1]?.y).toBeCloseTo((1 - Math.cos(theta)) * 60000, 8);
  expect(cut?.points[1]?.z).toBeCloseTo(700 + .02 * u - .03 * u * u / 60000, 8);
  expect(cut?.gradePct).toBeCloseTo(2 - 3 * u / 30000, 8);
  expect(buildCorridor(result.design)).toEqual(mesh);
});

it("shifts absolute control chainages, keeps the end width at the extended endpoint and applies subsequent vertical edits", () => {
  const result = designAlignment({ design: taper, options: {
    startStationMm: -20000, horizontal: [{ kind: "append", bearingDeg: 90, lengthMm: 20000 }],
    vertical: [{ kind: "insert", stationMm: 70000 }, { kind: "edit", index: 2, patch: { elevationMm: 600 } }],
    stationMm: 100000,
  } });
  expect(result.horizontal.map(s => [s.startStationMm, s.endStationMm])).toEqual([[-20000, 80000], [80000, 100000]]);
  expect(result.vertical.map(v => v.stationMm)).toEqual([-20000, 30000, 70000, 100000]);
  expect(result.vertical[2]?.elevationMm).toBe(600);
  expect(result.design.widths?.map(w => w.stationMm)).toEqual([-5000, 100000]);
  expect(result.section?.points.map(p => p.offsetMm)).toEqual([-3300, 0, 4200]);
  expect(taper.widths?.map(w => w.stationMm)).toEqual([135000, 220000]);
  const restored = designAlignment({ design: result.design, options: { vertical: [{ kind: "remove", index: 2 }] } });
  expect(restored.design.profile.map(p => p.stationMm)).toEqual([-20000, 30000, 100000]);
  expect(restored.section).toBeUndefined();
});

it("honours an explicit width reset on redraw and keeps replacement chainages absolute", () => {
  const redrawn = updateAlignment(taper, {
    alignment: [pt(0, 0), pt(0, 40000)], startStationMm: 70000, widths: undefined, sectionDirectionDeg: undefined,
    profile: [pvi(0, 1000), pvi(90000, 800), pvi(40000, 1000)],
  });
  expect(redrawn.widths).toBeUndefined();
  expect(redrawn.sectionDirectionDeg).toBeUndefined();
  expect(redrawn.profile.map(p => p.stationMm)).toEqual([70000, 90000, 110000]);
  expect(buildCorridor(redrawn).planAreaM2).toBeCloseTo(240);
});

it("rejects out-of-bounds stations, shortened alignments, invalid operations and stale references to removed PVIs", () => {
  for (const station of [119999, 220001, NaN]) expect(() => corridorSectionAt(road, station)).toThrow(/outside/);
  expect(() => updateAlignment(road, { alignment: [pt(0, 0), pt(55000, 0)] })).toThrow(/overlap/);
  for (const options of [
    { stationMm: 230000 }, { horizontal: [{ kind: "line", index: 21 }] },
    { vertical: [{ kind: "remove", index: 0 }] }, { vertical: [{ kind: "remove", index: 2 }] },
    { vertical: [{ kind: "edit", index: 1, patch: { radius: 23 } }] },
    { vertical: [{ kind: "remove", index: 1 }, { kind: "edit", index: 2, patch: { elevationMm: 20 } }] },
  ]) expect(() => designAlignment({ design: road, options })).toThrow();
});

it("keeps snapped and tabulated end chainages usable at a large station datum", () => {
  // Each three spans advance 3001 mm. The X coordinate is the exact run from the origin.
  const alignment = Array.from({ length: 401 }, (_, i) => pt(i * 3001 / 3, 0));
  const startStationMm = 1_000_000_000, run = 400 * 3001 / 3, end = startStationMm + run;
  const design = { ...road, alignment, startStationMm, intervalMm: 500000,
    profile: [pvi(startStationMm, 0), pvi(end, 2000)] };
  const row = designAlignment({ design, options: {} }).horizontal.at(-1);
  const snap = corridorHit(alignment, { x: run, y: 250 }, startStationMm);
  expect(row?.endStationMm).toBe(end);
  expect(snap.stationMm).toBe(end);
  expect(snap.offsetMm).toBeCloseTo(250, 8);
  const axis = corridorSectionAt(design, snap.stationMm).points[1];
  expect(axis?.x).toBeCloseTo(run, 6);
  expect(axis?.z).toBeCloseTo(2000, 6);
  expect(() => corridorSectionAt(design, end + 1)).toThrow(/outside/);
});

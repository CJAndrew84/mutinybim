// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { asElementId, profileElevationAt, spiralVector, type PathPlacement } from "@permitzip/bim-kernel";
import { foldStation, offsetLengthMm, roadPath, roadStations, stripAreaMm2, stripBody } from "../src/road-geometry";

const transition = { lengthMm: 20000, startCurvaturePerM: 0, endCurvaturePerM: 0.02 };
const path: PathPlacement = {
  levelId: asElementId("datum"), kind: "path", offsetMm: 0, lateral: "center", start: { x: 0, y: 0 },
  segments: [{ kind: "spiral", transition, to: spiralVector(transition, 20000) }], startStationMm: 400000,
  profile: [
    { stationMm: 400000, elevationMm: 0 }, { stationMm: 410000, elevationMm: -200, curveLengthMm: 10000 },
    { stationMm: 420000, elevationMm: 100 },
  ],
};

it("measures a partial transition using integrated curvature, with local folding checked at the tight end", () => {
  const road = roadPath(path, 0, { fromMm: 405000, toMm: 415000 });
  if ("problem" in road) throw new Error(road.problem);
  // Between 5 m and 15 m the heading turns (15² - 5²) / (2 × 20 × 50) = 0.1 rad.
  expect(offsetLengthMm(road, 3000)).toBeCloseTo(9700, 8);
  expect(stripAreaMm2(road, { innerOffsetMm: -5000, outerOffsetMm: -1000 })).toBeCloseTo(41200000, 5);
  expect(foldStation(road, 60000)).toBeNull();
  expect(foldStation(road, 70000)).toBe(405000);
});

it("meshes the true low point, curve limits and actual PVI level on a spiral with a nonzero datum", () => {
  const road = roadPath(path, 33000);
  if ("problem" in road) throw new Error(road.problem);
  const rows = roadStations(road) ?? [];
  expect(rows.map(r => r.stationMm)).toEqual(expect.arrayContaining([405000, 409000, 410000, 415000]));
  expect(rows.find(r => r.stationMm === 409000)?.z).toBeCloseTo(32860, 7);
  expect(rows.find(r => r.stationMm === 410000)?.z).toBeCloseTo(32862.5, 7);
  const mesh = stripBody(road, { innerOffsetMm: 0, outerOffsetMm: 3000, innerRiseMm: 0, outerRiseMm: -75 }, 250);
  expect(mesh?.positionsMm.length).toBe(rows.length * 12);
  for (const [i, row] of rows.entries()) {
    expect(mesh?.positionsMm[i * 12 + 2]).toBeCloseTo(row.z, 7);
    const b = rows[i + 1];
    if (b) {
      const mid = (row.stationMm + b.stationMm) / 2;
      const dz = (row.z + b.z) / 2 - 33000 - profileElevationAt(path, mid);
      expect(Math.abs(dz)).toBeLessThanOrEqual(5);
    }
  }
});

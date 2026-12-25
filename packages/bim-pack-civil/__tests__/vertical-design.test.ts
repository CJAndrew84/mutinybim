/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { editVertical, insertVertical, verticalAt, verticalElements } from "../src/vertical-design";
import { buildCorridor } from "../src/corridor-geometry";

const p = (stationMm: number, elevationMm: number, curveLengthMm = 0) => ({ stationMm, elevationMm, curveLengthMm });
const profile = [p(60000, 0), p(110000, 1000, 30000), p(160000, 500)];

it("computes a crest K, tangent points and actual level at a PVI on absolute chainages", () => {
  expect(verticalElements(profile)[1]).toMatchObject({
    stationMm: 110000, kind: "crest", k: 10, lengthMm: 30000, inGradePct: 2, outGradePct: -1,
    beginMm: 95000, endMm: 125000, beginLevelMm: 700, endLevelMm: 850, turningStationMm: 115000, turningLevelMm: 900,
  });
  expect(verticalAt(profile, 110000).elevationMm).toBeCloseTo(887.5);
  expect(verticalAt(profile, 115000).gradePct).toBeCloseTo(0);
  expect(verticalAt(profile, 100000).gradePct).toBeCloseTo(1.5);
  expect(verticalAt(profile, 125000)).toEqual({ elevationMm: 850, gradePct: -1 });
});

it("matches every meshed section across a sag and a grade break on a nonzero datum", () => {
  const updated = editVertical(profile, 1, { inGradePct: -2, outGradePct: 3, k: 8 });
  expect(updated.map(pt => pt.elevationMm)).toEqual([2000, 1000, 2500]);
  expect(verticalElements(updated)[1]).toMatchObject({ kind: "sag", k: 8, lengthMm: 40000, turningStationMm: 106000 });
  const modified = insertVertical(updated, 145000, 1800);
  const g = buildCorridor({
    name: "Vertical curve test", startStationMm: 60000, profile: modified,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }],
    template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: 0 })), depthMm: 350, intervalMm: 7600,
  });
  expect(verticalElements(modified)[2]?.kind).toBe("break");
  for (const s of g.sections) {
    const at = verticalAt(modified, s.stationMm);
    expect(at.elevationMm).toBeCloseTo(s.points[1]?.z ?? NaN, 8);
    expect(at.gradePct).toBeCloseTo(s.gradePct, 8);
  }
});

it("inserts on the tangent without changing a curve, and distinguishes an uphill crest without a peak", () => {
  const next = insertVertical(profile, 80000);
  expect(next[1]).toEqual({ stationMm: 80000, elevationMm: 400 });
  expect(verticalElements(next)[2]).toEqual(verticalElements(profile)[1]);
  const rising = editVertical(next, 2, { outGradePct: 1 });
  expect(verticalElements(rising)[2]).toMatchObject({ kind: "crest", turningStationMm: null, turningLevelMm: null });
  expect(profile[2]?.elevationMm).toBe(500);
});

it("rejects overlap, invalid end controls, ambiguous edits, non-finite values and off-axis queries", () => {
  expect(() => editVertical(profile, 1, { curveLengthMm: 101000 })).toThrow(/overlap/);
  expect(() => editVertical(profile, 1, { stationMm: 60000 })).toThrow(/increase/);
  expect(() => editVertical(profile, 1, { curveLengthMm: 5000, k: 1 })).toThrow(/either K/);
  expect(() => editVertical(profile, 0, { stationMm: 0 })).toThrow(/Endpoint/);
  expect(() => editVertical(profile, 0, { inGradePct: 1 })).toThrow(/incoming/);
  expect(() => editVertical(profile, 2, { outGradePct: 1 })).toThrow(/outgoing/);
  expect(() => editVertical(profile, 1, { inGradePct: 2, outGradePct: 2, k: 2 })).toThrow(/different/);
  expect(() => editVertical(profile, 1, { elevationMm: Infinity })).toThrow();
  expect(() => insertVertical(profile, 92000 + 4000)).toThrow(/overlap/);
  expect(() => insertVertical(profile, 110000)).toThrow(/between/);
  expect(() => verticalAt(profile, 163000)).toThrow(/outside/);
});

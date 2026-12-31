/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { resolveJunctions, solveCorridorConnection } from "../src/junction";
import { buildCorridor, corridorLengthMm, corridorSectionAt } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";
import { offsetAlignments } from "../src/offset-alignments";

const axis: CorridorDesign = {
  name: "Mainline", startStationMm: 1000000, intervalMm: 1234, depthMm: 300,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }],
  profile: [{ stationMm: 1000000, elevationMm: 900 },
    { stationMm: 1050000, elevationMm: 2500, curveLengthMm: 60000 }, { stationMm: 1100000, elevationMm: 500 }],
  template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -.025 * Math.abs(offsetMm) })),
};

const sideRoad: CorridorDesign = {
  ...axis, name: "Side", startStationMm: 0, intervalMm: 1400,
  alignment: [{ xMm: 300, yMm: 900 }, { xMm: 300, yMm: 40900 }],
  profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 40000, elevationMm: 1500 }],
  junction: { mainId: "m", side: "left", stationMm: 1050123, leftRadiusMm: 7500, rightRadiusMm: 6100 },
};

it.each(["left", "right"] as const)("joins the %s edge at every section on a crest and preserves the centreline", side => {
  if (!sideRoad.junction) throw new Error("Bad test fixture.");
  const family = resolveJunctions([{ id: "m", design: axis }], "s", { ...sideRoad, junction: { ...sideRoad.junction, side } });
  const main = family.get("m"), secondary = family.get("s");
  const o = main?.openings?.[0];
  if (!main || !secondary || !o?.stationMm) throw new Error("Missing junction.");
  const rows = buildCorridor(main).sections.filter(r => r.stationMm >= o.fromMm && r.stationMm <= o.toMm);
  expect(rows.some(r => r.stationMm === o.stationMm)).toBe(true);
  expect(rows.length).toBeGreaterThan(10);
  const mouth = buildCorridor(secondary).sections[0]?.points;
  if (!mouth) throw new Error("No first section.");
  const [a, b, c] = [...mouth].sort((p, q) => p.x - q.x);
  if (!a || !b || !c) throw new Error("Empty opening.");
  const index = side === "left" ? 2 : 0;
  const before = axis.startStationMm;
  expect(a.x).toBeCloseTo(o.fromMm - before, 6);
  expect(c.x).toBeCloseTo(o.toMm - before, 6);
  for (const row of [...rows, corridorSectionAt(main, o.stationMm + 2712)]) {
    const x = row.stationMm - before;
    const other = x < b.x ? a : c;
    const level = b.z + (other.z - b.z) * (x - b.x) / (other.x - b.x);
    expect(row.points[index]?.z).toBeCloseTo(level, 7);
    expect(row.points[1]?.z).toBeCloseTo(corridorSectionAt(axis, row.stationMm).points[1]?.z ?? NaN, 7);
    expect(corridorSectionAt(main, row.stationMm).points[index]?.z).toBeCloseTo(level, 7);
  }
  // Re-solving the same two roads must not progressively alter the crossing levels.
  const solved = resolveJunctions([{ id: "m", design: main }, { id: "s", design: secondary }], "s", secondary);
  expect(solved.get("s")?.tie).toEqual(secondary.tie);
});

it("recomputes the uncut through edge when checking a stale opening and tie", () => {
  const solved = solveCorridorConnection(axis, sideRoad);
  if (!solved.design.tie) throw new Error("Missing tie.");
  const stale = { ...solved.opening, fromMm: solved.opening.fromMm - 2000, toMm: solved.opening.toMm + 1000 };
  const side = { ...solved.design, tie: { ...solved.design.tie, levelMm: 12345 } };
  const checked = solveCorridorConnection({ ...axis, openings: [stale] }, side);
  expect(checked.opening).toEqual(solved.opening);
  expect(checked.design.tie).toEqual(solved.design.tie);
  expect(side.tie.levelMm).toBe(12345);
});

it("rejects a shallow dogleg hidden between otherwise collinear tangency and junction stations", () => {
  const main = { ...axis, alignment: [{ xMm: 0, yMm: 0 }, { xMm: 40000, yMm: 0 }, { xMm: 42000, yMm: .25 },
    { xMm: 44000, yMm: 0 }, { xMm: 100000, yMm: 0 }] };
  expect(() => resolveJunctions([{ id: "m", design: main }], "s", sideRoad)).toThrow(/straight between/);
});

it("rejects coincident controls and offsets that run backwards around a curve outside the template", () => {
  const alignment = [{ xMm: 0, yMm: 0, bulge: Math.tan(Math.PI / 8) }, { xMm: 10000, yMm: 10000 }];
  const profile = [0, corridorLengthMm(alignment)].map(stationMm => ({ stationMm, elevationMm: 0 }));
  const road = { ...axis, startStationMm: 0, profile, alignment };
  const withOffset = (offsetMm: number) => ({ ...road, offsets: [{ name: "Verge", controls: [{ stationMm: 0, offsetMm }] }] });
  expect(() => buildCorridor(withOffset(12000))).toThrow(/folds or collapses/);
  expect(() => buildCorridor(withOffset(10000))).toThrow(/folds or collapses/);
  expect(() => buildCorridor({ ...road, offsets: [{ name: "Verge", controls: [
    { stationMm: 3000, offsetMm: 1000 }, { stationMm: 3000.000001, offsetMm: 2000 },
  ] }] })).toThrow(/increasing offset/);
  const ok = withOffset(-12000);
  expect(offsetAlignments(ok, buildCorridor(ok)).at(-1)?.points[0]?.y).toBeCloseTo(-12000);
});

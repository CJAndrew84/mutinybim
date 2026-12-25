/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { editHorizontal, horizontalElements } from "../src/horizontal-design";
import { corridorLengthMm } from "../src/corridor-geometry";

const grid = { xMm: 425000000, yMm: 370000000 };
const north = [grid, { ...grid, yMm: grid.yMm + 80000 }];

it.each(["left", "right"] as const)("fits a %s PI with tangent joins at both ends on a translated survey grid", turn => {
  const sign = turn === "left" ? -1 : 1;
  const pi = [...north, { xMm: grid.xMm + sign * 80000, yMm: grid.yMm + 80000 }];
  const fitted = editHorizontal(pi, { kind: "fillet", index: 1, radiusMm: 30000 });
  const elements = horizontalElements(fitted, 920000);
  expect(elements).toHaveLength(3);
  expect(elements[0]?.lengthMm).toBeCloseTo(50000, 6);
  expect(elements[1]?.radiusMm).toBeCloseTo(30000, 6);
  expect(elements[1]?.sweepDeg).toBeCloseTo(sign * 90, 6);
  expect(elements[1]?.startStationMm).toBeCloseTo(970000, 6);
  expect(elements[1]?.endStationMm).toBeCloseTo(970000 + 15000 * Math.PI, 6);
  expect(elements[1]?.endBearingDeg).toBeCloseTo(turn === "left" ? 270 : 90, 6);
  for (const part of elements) expect(part.deflectionDeg).toBeCloseTo(0, 6);
  expect(fitted[2]?.xMm).toBeCloseTo(grid.xMm + sign * 30000, 6);
  expect(pi).toHaveLength(3);
});

it("builds a tangent arc and a straight from a grid bearing, then reshapes its length at constant radius", () => {
  const arc = editHorizontal(north, { kind: "extendArc", radiusMm: 40000, turn: "right", lengthMm: Math.PI * 20000 });
  const extended = editHorizontal(arc, { kind: "append", bearingDeg: 90, lengthMm: 5000 });
  expect(extended[3]?.xMm).toBeCloseTo(grid.xMm + 45000, 5);
  expect(extended[3]?.yMm).toBeCloseTo(grid.yMm + 120000, 5);
  const revised = editHorizontal(extended, { kind: "set", index: 1, bearingDeg: 30, lengthMm: Math.PI * 10000 });
  expect(horizontalElements(revised)[1]?.endBearingDeg).toBeCloseTo(75, 6);
  expect(horizontalElements(revised)[1]?.radiusMm).toBeCloseTo(40000, 6);
  expect(revised[3]).toEqual(extended[3]);
});

it.each([false, true])("splits an arc at an arbitrary chainage with identical geometry (major %s)", major => {
  const arc = editHorizontal(north, { kind: "arc", index: 0, radiusMm: 80000, turn: "left", major });
  const length = Math.PI * 80000 * (major ? 5 : 1) / 3;
  expect(corridorLengthMm(arc)).toBeCloseTo(length, 6);
  const split = editHorizontal(arc, { kind: "split", index: 0, distanceMm: length / 3 });
  expect(corridorLengthMm(split)).toBeCloseTo(length, 5);
  const parts = horizontalElements(split);
  expect(parts[0]?.lengthMm).toBeCloseTo(length / 3, 5);
  expect(parts[1]?.deflectionDeg).toBeCloseTo(0, 6);
  expect(parts[0]?.radiusMm).toBeCloseTo(80000, 4);
  expect(parts[1]?.radiusMm).toBeCloseTo(80000, 4);
  expect(editHorizontal(arc, { kind: "line", index: 0 })).toEqual(north);
});

it("reports and revises the shallow Mill Lane arc without displacing its ends", () => {
  const bend = [{ xMm: 0, yMm: 33520.9544913, bulge: -0.016895411030987576 }, { xMm: 387.9971399, yMm: 45000 }];
  expect(horizontalElements(bend)[0]?.radiusMm).toBeCloseTo(170000, 3);
  const result = editHorizontal(bend, { kind: "arc", index: 0, radiusMm: 160000, turn: "right" });
  expect(horizontalElements(result)[0]?.radiusMm).toBeCloseTo(160000, 7);
  expect(result[1]).toEqual(bend[1]);
  expect(result[0]?.yMm).toBe(bend[0]?.yMm);
});

it("refuses impossible radii, reversals, exterior splits and degenerate edits", () => {
  const pi = [...north, { xMm: grid.xMm + 10000, yMm: grid.yMm + 80000 }];
  expect(() => editHorizontal(pi, { kind: "fillet", index: 1, radiusMm: 10000 })).toThrow(/fit/);
  expect(() => editHorizontal([...north, grid], { kind: "fillet", index: 1, radiusMm: 5000 })).toThrow(/reverse/);
  expect(() => editHorizontal(north, { kind: "arc", index: 0, turn: "left", radiusMm: 39999 })).toThrow(/diameter/);
  expect(() => editHorizontal(north, { kind: "extendArc", radiusMm: 5000, turn: "right", lengthMm: 35000 })).toThrow(/sweep/);
  expect(() => editHorizontal(north, { kind: "split", index: 0, distanceMm: 80000 })).toThrow(/inside/);
  expect(() => editHorizontal(north, { kind: "move", index: 1, ...grid })).toThrow(/length/);
  expect(() => editHorizontal(north, { kind: "remove", index: 1 })).toThrow(/two/);
  expect(() => editHorizontal(north, { kind: "append", bearingDeg: NaN, lengthMm: 100 })).toThrow(/bearing/i);
});

it("recovers the intersection to refit an oblique tangent pair and refuses an oversized or broken fit", () => {
  const start = { xMm: grid.xMm - 60000, yMm: grid.yMm - 80000 };
  const end = { xMm: grid.xMm + 80000, yMm: grid.yMm - 60000 };
  const source = editHorizontal([start, grid, end], { kind: "fillet", index: 1, radiusMm: 15000 });
  const refit = editHorizontal(source, { kind: "fillet", index: 1, radiusMm: 30000 });
  const rows = horizontalElements(refit);
  expect(rows[0]?.lengthMm).toBeCloseTo(70000, 5);
  expect(rows[1]?.radiusMm).toBeCloseTo(30000, 5);
  expect(rows[2]?.lengthMm).toBeCloseTo(70000, 5);
  for (const element of rows) expect(element.deflectionDeg).toBeCloseTo(0, 6);
  expect(refit[0]).toEqual(start);
  expect(refit[3]).toEqual(end);
  expect(() => editHorizontal(source, { kind: "fillet", index: 1, radiusMm: 100000 })).toThrow(/fit/);
  const disconnected = editHorizontal(source, { kind: "arc", index: 1, radiusMm: 30000, turn: "right" });
  expect(() => editHorizontal(disconnected, { kind: "fillet", index: 1, radiusMm: 50000 })).toThrow(/tangent/);
});

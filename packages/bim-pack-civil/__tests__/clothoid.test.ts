/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { asElementId } from "@permitzip/bim-kernel";
import { alignmentToPathPlacement, parseLandXmlAlignments } from "../src/landxml-networks";
import { buildCorridor, corridorHit, corridorLengthMm, corridorPieces, corridorSectionAt, pointAlong } from "../src/corridor-geometry";
import { canRefitSpiral, editHorizontal, horizontalElements } from "../src/horizontal-design";
import { corridorFromLandXml, corridorLandXml } from "../src/corridor-landxml";
import type { CorridorDesign } from "../src/corridor-types";

const pi = [{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }, { xMm: 100000, yMm: 100000 }];
const axis = editHorizontal(pi, { kind: "spiral", index: 1, radiusMm: 50000, lengthMm: 20000 });
const design = (alignment: CorridorDesign["alignment"]): CorridorDesign => ({
  alignment, name: "Approach", startStationMm: 35000, intervalMm: 10000, depthMm: 350,
  template: [-2500, 0, 2500].map(offsetMm => ({ offsetMm, deltaMm: 0 })),
  profile: [35000, 35000 + corridorLengthMm(alignment)].map(stationMm => ({ stationMm, elevationMm: 500 })),
});

it.each(["left", "right"] as const)("evaluates a %s clothoid at the Fresnel-series coordinates and projects signed offsets", turn => {
  const sign = turn === "left" ? 1 : -1;
  const alignment = editHorizontal(pi.slice(0, 2), { kind: "extendSpiral", radiusMm: 50000, turn, lengthMm: 20000 });
  const [,, end] = alignment;
  // Values evaluated independently by the Fresnel power series, heading s² / (2 R L).
  expect(end?.xMm).toBeCloseTo(119920.14801147068, 7);
  expect(end?.yMm).toBeCloseTo(sign * 1329.528654623899, 7);
  const road = design(alignment);
  expect(buildCorridor(road).lengthMm).toBeCloseTo(120000);
  const section = corridorSectionAt(road, 145000);
  expect(section.directionDeg).toBeCloseTo(sign * .05 * 180 / Math.PI, 8);
  expect(section.points[1]?.x).toBeCloseTo(109997.50028933516, 7);
  expect(section.points[1]?.y).toBeCloseTo(sign * 166.63690712922565, 7);
  const left = section.points[2];
  if (!left) throw new Error("No edge.");
  const hit = corridorHit(alignment, left, road.startStationMm);
  expect(hit.stationMm).toBeCloseTo(145000, 6);
  expect(hit.offsetMm).toBeCloseTo(2500, 6);
});

it("inserts and refits a spiral pair on a tangent arc with continuous bearing and curvature", () => {
  const circular = editHorizontal(pi, { kind: "fillet", index: 1, radiusMm: 50000 });
  const fitted = editHorizontal(circular, { kind: "spiral", index: 1, radiusMm: 50000, lengthMm: 20000 });
  const rows = horizontalElements(fitted);
  expect(canRefitSpiral(rows, 2)).toBe(true);
  for (const e of rows) expect(e.deflectionDeg).toBeCloseTo(0, 7);
  expect(rows[1]?.transition?.endCurvaturePerM).toBeCloseTo(.02);
  expect(rows[2]?.radiusMm).toBeCloseTo(50000);
  expect(rows[3]?.transition?.startCurvaturePerM).toBeCloseTo(.02);
  const updated = editHorizontal(fitted, { kind: "spiral", index: 2, radiusMm: 35000, lengthMm: 15000 });
  const again = horizontalElements(updated);
  expect(again[2]?.radiusMm).toBeCloseTo(35000);
  expect(canRefitSpiral(again, 2)).toBe(true);
  expect(editHorizontal(updated, { kind: "fillet", index: 2, radiusMm: 35000 })).toHaveLength(4);
  expect(() => editHorizontal(pi, { kind: "spiral", index: 1, radiusMm: 20000, lengthMm: 50000 })).toThrow(/consume/);
});

it("splits without changing the measured curve or shifting downstream chainages", () => {
  const split = editHorizontal(axis, { kind: "split", index: 1, distanceMm: 5123 });
  expect(corridorLengthMm(split)).toBeCloseTo(corridorLengthMm(axis), 8);
  const before = corridorPieces(axis)[1], after = corridorPieces(split)[2];
  if (!before || !after) throw new Error("No spiral pieces.");
  const a = pointAlong(before, 12000), b = pointAlong(after, 12000 - 5123);
  expect(a.point.x).toBeCloseTo(b.point.x, 6);
  expect(a.point.y).toBeCloseTo(b.point.y, 6);
  expect(a.directionDeg).toBeCloseTo(b.directionDeg, 7);
  expect(horizontalElements(split)[2]?.deflectionDeg).toBeCloseTo(0, 7);
});

it("exchanges actual spirals including a non-zero entry radius, and refuses malformed transitions", () => {
  const road = design(editHorizontal(axis, { kind: "split", index: 1, distanceMm: 6500 }));
  const xml = corridorLandXml(road);
  expect(xml).toContain('radiusStart="INF"');
  expect(xml.match(/<Spiral /g)).toHaveLength(3);
  const parsed = parseLandXmlAlignments(xml).alignments[0];
  if (!parsed) throw new Error("No alignment.");
  const preview = alignmentToPathPlacement(parsed, asElementId("site"));
  expect(preview?.segments.map(s => s.kind)).toEqual(["line", "spiral", "spiral", "arc", "spiral", "line"]);
  const imported = corridorFromLandXml(xml, road);
  expect(buildCorridor(imported).volumeM3).toBeCloseTo(buildCorridor(road).volumeM3, 5);
  expect(imported.alignment[2]?.transition?.startCurvaturePerM).toBeCloseTo(.0065, 10);
  expect(() => corridorFromLandXml(xml.replace('radiusStart="INF"', 'radiusStart="oops"'), road)).toThrow(/spiral/i);
  expect(() => corridorFromLandXml(xml.replace('spiType="clothoid"', 'spiType="bloss"'), road)).toThrow(/clothoid/);
  expect(() => corridorFromLandXml(xml.replace('<PI>', '<PI>123'), road)).toThrow(/Spiral PI/i);
  expect(() => editHorizontal(axis, { kind: "setSpiral", index: 1, startCurvaturePerM: -.01, endCurvaturePerM: .02 })).toThrow(/reversals/);
});

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";
import { markingBody, markingSchema, type LinkedMarking } from "../src/linked-markings";

const road: CorridorDesign = {
  name: "Main", startStationMm: 100000, intervalMm: 1000, depthMm: 300,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 60000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 160000, elevationMm: 600 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) * .02 })),
};
const paint: LinkedMarking = {
  colour: "white", points: [[15250, .5], [15500, .5], [15500, .6], [15250, .6]],
  faces: [[0, 1, 2], [0, 2, 3]],
};

function shape(d: CorridorDesign, anchor?: LinkedMarking["anchor"]) {
  const body = markingBody(markingSchema.parse({ ...paint, anchor }), d, buildCorridor(d));
  if (!body) throw new Error("Missing paint");
  return body;
}

test("closed marking uses the solved offset, level and relocated alignment between sections", () => {
  const original = shape(road);
  expect(original.materialId).toBe("civil.marking_white");
  expect(original.indices.length).toBe(36);
  expect(Array.from(original.positionsMm).slice(0, 6)).toEqual([15250, 1500, 122.5, 15250, 1500, 125.5]);
  const updated = shape({ ...road,
    widths: [{ stationMm: 100000, leftMm: 4000, rightMm: 3000 }],
    alignment: road.alignment.map(p => ({ ...p, yMm: 710 })),
    profile: road.profile.map(p => ({ ...p, elevationMm: p.elevationMm + 250 })),
  });
  expect(Array.from(updated.positionsMm).slice(0, 6)).toEqual([15250, 2710, 362.5, 15250, 2710, 365.5]);
});

test("crossing studs move outwards only, each side independently of the other", () => {
  const anchor = { centre: 30000, from: 21500, to: 38500 };
  const changed: CorridorDesign = { ...road, openings: [{ side: "left", stationMm: 130000, fromMm: 120000, toMm: 139500 }] };
  expect(shape(changed, { ...anchor, kind: "before" }).positionsMm[0]).toBe(13750);
  expect(shape(changed, { ...anchor, kind: "after" }).positionsMm[0]).toBe(16250);
  expect(shape(changed, { ...anchor, from: 19500, kind: "before" }).positionsMm[0]).toBe(15250);
  expect(shape(changed).positionsMm[0]).toBe(15250);
});

test("a longer return moves the side crossing and edge lines by their own exit distances", () => {
  const d: CorridorDesign = { ...road, tie: { setbackMm: 3000, levelMm: 0, grade: 0 },
    junction: { mainId: "through", stationMm: 35000, side: "left", leftRadiusMm: 6000, rightRadiusMm: 8000 } };
  const anchor = { setback: 3000, left: 5000, right: 5000 };
  expect(shape(d, { ...anchor, kind: "exit" }).positionsMm[0]).toBe(18250);
  expect(shape(d, { ...anchor, kind: "return" }).positionsMm[0]).toBe(16250);
  expect(shape(d, { ...anchor, right: 9500, kind: "exit" }).positionsMm[0]).toBe(15250);
});

test("invalid indices and off-road fractions are rejected, and a shortened road leaves no stale triangles", () => {
  expect(markingSchema.safeParse({ ...paint, faces: [[0, 1, 4]] }).success).toBe(false);
  expect(markingSchema.safeParse({ ...paint, points: [[0, 1.1], ...paint.points] }).success).toBe(false);
  const outside: LinkedMarking = { ...paint, points: paint.points.map(([s, f]) => [s + 55000, f]) };
  expect(markingBody(outside, road, buildCorridor(road))).toBeNull();
});

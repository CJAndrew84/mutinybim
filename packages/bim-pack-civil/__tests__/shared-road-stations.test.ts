/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asElementId, DEFAULT_SITE, pointAtStation, type PathPlacement } from "@permitzip/bim-kernel";
import { readAlignmentRecords } from "../src/alignment-reader";
import { corridorLengthMm, corridorPath, corridorSectionAt } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";
import { horizontalElements } from "../src/horizontal-design";
import { offsetPoint, roadPath, roadStationAt, roadStations } from "../src/road-geometry";

function fixture(alignment: CorridorDesign["alignment"], startStationMm = 120000) {
  const end = startStationMm + corridorLengthMm(alignment);
  const profile = [{ stationMm: startStationMm, elevationMm: -500 }, { stationMm: end, elevationMm: 500 }];
  const design: CorridorDesign = {
    name: "Test alignment", alignment, startStationMm, profile, depthMm: 350, intervalMm: 10000,
    template: [-2400, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: 0 })),
  };
  const path: PathPlacement = {
    kind: "path", levelId: asElementId("L1"), lateral: "center", offsetMm: 0,
    ...corridorPath(alignment), startStationMm, profile,
  };
  return { path, design, end };
}

it.each([1, -1])("places shoulders, levels and bearings along a trimmed quarter circle (turn %i)", sign => {
  const { design, path, end } = fixture([
    { xMm: 0, yMm: 0 }, { xMm: 10000, yMm: 0, bulge: sign * Math.tan(Math.PI / 8) },
    { xMm: 40000, yMm: sign * 30000 },
  ]);
  const road = roadPath(path, 0, { fromMm: 135000, toMm: end - 1000 });
  if ("problem" in road) throw new Error(road.problem);
  const curve = horizontalElements(design.alignment, design.startStationMm)[1];
  expect(curve?.startBearingDeg).toBeCloseTo(90, 8);
  expect(curve?.endBearingDeg).toBeCloseTo(90 - sign * 90, 8);
  for (const s of [road.fromMm, 130000 + 7500 * Math.PI, road.toMm]) {
    const native = roadStationAt(road, s);
    if (!native) throw new Error("Missing road station");
    const section = corridorSectionAt(design, s);
    expect(section.directionDeg).toBeCloseTo(sign * (s - 130000) / 30000 * 180 / Math.PI, 8);
    const kernel = pointAtStation(path, s);
    expect(kernel?.point.x).toBeCloseTo(native.point.x, 8);
    expect(kernel?.point.y).toBeCloseTo(native.point.y, 8);
    for (const p of section.points) {
      const edge = offsetPoint(native, p.offsetMm);
      expect(p.x).toBeCloseTo(edge.x, 8);
      expect(p.y).toBeCloseTo(edge.y, 8);
      expect(p.z).toBeCloseTo(native.z, 8);
    }
  }
});

it("shares the bisector across the heading wrap while retaining the native bend limit", () => {
  const { path, design } = fixture([{ xMm: 10000, yMm: -300 }, { xMm: 0, yMm: 0 }, { xMm: -10000, yMm: -300 }]);
  const road = roadPath(path, 0);
  if ("problem" in road) throw new Error(road.problem);
  const s = design.startStationMm + Math.hypot(10000, 300);
  const native = roadStationAt(road, s);
  if (!native) throw new Error("Missing joint");
  const left = corridorSectionAt(design, s).points.at(-1);
  expect(left?.offsetMm).toBeCloseTo(3000 * Math.hypot(1, 0.03), 8);
  expect(left?.y).toBeCloseTo(offsetPoint(native, 3000).y, 8);
  const corner = fixture([{ xMm: 0, yMm: 0 }, { xMm: 10000, yMm: 0 }, { xMm: 10000, yMm: 10000 }]);
  expect(roadPath(corner.path, 0)).toMatchObject({ problem: "sharp_corner" });
  expect(corridorSectionAt(corner.design, 130000).directionDeg).toBeCloseTo(45, 8);
});

it("matches the alignment table and Civil sections after 400 fractional runs at a large datum", () => {
  const alignment = Array.from({ length: 401 }, (_, i) => ({ xMm: i * 3001 / 3, yMm: 0 }));
  const { path, design, end } = fixture(alignment, 1_000_000_000);
  const road = roadPath(path, 0);
  if ("problem" in road) throw new Error(road.problem);
  const stations = roadStations(road);
  const table = horizontalElements(alignment, design.startStationMm);
  expect(stations?.slice(1).map(row => row.stationMm)).toEqual(table.map(row => row.endStationMm));
  expect(roadStationAt(road, end)?.point.x).toBeCloseTo(400 * 3001 / 3, 6);
  expect(corridorSectionAt(design, end).points[1]?.x).toBeCloseTo(400 * 3001 / 3, 6);
  expect(roadStationAt(road, NaN)).toBeNull();
});

it("matches the Mill Lane CAD arc midpoint in plan and retains Civil vertical curvature", () => {
  const source = readFileSync(join(__dirname, "../../../tools/civil-json/Check/MillLane.json"), "utf8");
  const site = { ...DEFAULT_SITE, crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 },
    basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } };
  const defaults = fixture([{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }]);
  const mill = readAlignmentRecords(source, defaults.design, site).find(row => row.design.name === "Mill Lane")?.design;
  if (!mill) throw new Error("Missing Mill Lane alignment");
  const road = roadPath(fixture(mill.alignment, mill.startStationMm).path, 0);
  if ("problem" in road) throw new Error(road.problem);
  const mid = (33520.9544913 + 70334.50633726095) / 2;
  const native = roadStationAt(road, mid);
  const centre = corridorSectionAt(mill, mid).points[1];
  for (const point of [native?.point, centre]) {
    expect(point?.x).toBeCloseTo(995.52507733, 4);
    expect(point?.y).toBeCloseTo(51891.7861576, 4);
  }
  expect(corridorSectionAt(mill, 8000).points[1]?.z).toBeCloseTo(-161, 6);
});

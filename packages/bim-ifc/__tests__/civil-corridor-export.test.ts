/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { signedPolygonArea } from "@permitzip/bim-kernel";
import { corridorCommand } from "@permitzip/bim-pack-civil";
import { danglingReferences, exportIfc, GeometryReader, readStep } from "../src";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import { ofType, PROJECT, text } from "./a13a-ifc-support";

it("exports one named civil corridor with its crown, longitudinal grade and vertical pavement depth in project coordinates", () => {
  const model = twoLevels("corridor-export");
  // Level 2 is 4 m above project zero. Profile levels are absolute, even on that level.
  model.ok(corridorCommand("access-road", "L2", {
    name: "Access road", startStationMm: 100000, intervalMm: 2500, depthMm: 250,
    alignment: [{ xMm: 1000, yMm: 10000 }, { xMm: 11000, yMm: 10000 }],
    profile: [{ stationMm: 100000, elevationMm: 5200 }, { stationMm: 110000, elevationMm: 5400 }],
    template: [{ offsetMm: -3000, deltaMm: -75 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: -75 }],
  }));
  const out = exportIfc({ model: model.head, project: PROJECT, timeStamp: "2026-12-25T00:00:00" });
  const file = readStep(out.text);
  expect(danglingReferences(file)).toEqual([]);
  expect(out.report.warnings.filter(w => w.includes("access-road"))).toEqual([]);
  const products = ofType(file, "IFCGEOGRAPHICELEMENT");
  expect(products).toHaveLength(1);
  const product = products[0]!;
  expect(text(product, 0)).toBe(out.report.globalIds["access-road"]);
  expect(text(product, 2)).toBe("Access road");
  expect(text(product, 4)).toBe("CIVIL_CORRIDOR");
  expect(text(product, 8)).toBe("USERDEFINED");

  const reader = new GeometryReader(file, 1);
  const body = reader.readShape(product.args[6], reader.placement(product.args[5]));
  expect(body.unread).toBeNull();
  const corners = new Set<string>();
  let volumeM3 = 0;
  for (const { base, along } of body.extrusions) {
    expect(along.x).toBeCloseTo(0, 2);
    expect(along.y).toBeCloseTo(0, 2);
    expect(along.z).toBeCloseTo(250, 2);
    volumeM3 += Math.abs(signedPolygonArea(base)) * along.z / 1e9;
    for (const p of base) {
      const atCrown = 5200 + (p.x - 1000) * 0.02;
      const surface = atCrown - Math.abs(p.y - 10000) * 0.025;
      expect(p.z + along.z).toBeCloseTo(surface, 1);
      corners.add(Math.round(p.x) + "," + Math.round(p.y));
    }
  }
  // All six end points, even when coplanar strips are combined into a single extrusion.
  for (const x of [1000, 11000]) {
    for (const y of [7000, 10000, 13000]) expect(corners.has(x + "," + y)).toBe(true);
  }
  expect(volumeM3).toBeCloseTo(10 * 6 * 0.25, 3);
});

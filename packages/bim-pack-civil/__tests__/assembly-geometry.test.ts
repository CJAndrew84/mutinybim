/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { assemblyGeometry, assemblySection } from "../src/assembly-geometry";
import type { AssemblyPlacement, CivilComponent } from "../src/assembly-types";
import { buildCorridor, corridorSectionAt } from "../src/corridor-geometry";
import { CORRIDOR_KIND_ROW } from "../src/corridor-graphics";
import { corridorCommand } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import { kerbStrips } from "../src/kerb-solids";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const drop: CivilComponent = {
  id: "drop", name: "Flush kerb", kind: "kerb", material: "Concrete", side: "near", anchor: "edge",
  fromMm: -3000, toMm: 3000, taperMm: 1000, offsetMm: 0, widthMm: 150, heightMm: 200, levelMm: 0,
};
const apron: CivilComponent = {
  ...drop, id: "apron", name: "Apron", kind: "slab", anchor: "back", widthMm: 2000, heightMm: 100, outerLevelMm: 125,
};
const paint: CivilComponent = {
  ...drop, id: "paint", name: "Crossing stripe", kind: "marking", anchor: "span", fromMm: -250, toMm: 250,
  taperMm: 0, heightMm: 3, levelMm: 3,
};
const placement: AssemblyPlacement = {
  id: "pair", stationMm: 120000, side: "right",
  definition: { id: "access", name: "Crossing", description: "", revision: 1, category: "Highways",
    components: [drop, apron, { ...drop, id: "other", side: "far" }, paint] },
};
const road: CorridorDesign = {
  name: "Two way", startStationMm: 100000, intervalMm: 10000, depthMm: 250, kerb: { widthMm: 150, upstandMm: 125 },
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 40000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 140000, elevationMm: 1400 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -.02 * Math.abs(offsetMm) })),
  assemblies: [placement],
};

test("drop transitions alter the native kerb once, retain embedment and meet the ramp at intermediate chainages", () => {
  const g = buildCorridor(road), kerbs = kerbStrips(road, g);
  expect(kerbs).toHaveLength(2);
  for (const k of kerbs) {
    expect(k.volumeM3).toBeCloseTo(.15 * (40 * .285 - 5 * .125), 9);
    const index = k.sections.findIndex(row => row.stationMm === 120000);
    expect(k.sections[index]?.points.map(p => p.z)).toEqual([1140, 1140]);
    expect(k.bottomMm[index * 2]).toBe(980);
    expect(k.sections.find(row => row.stationMm === 117000)?.points[0]?.z).toBe(1235);
  }
  const [right, slab, left, stripe] = assemblyGeometry(road, g);
  expect(right?.side).toBe("right");
  expect(left?.side).toBe("left");
  expect(right?.geometry.volumeM3).toBeCloseTo(.15 * (6 * .285 - 5 * .125), 9);
  expect(slab?.geometry.volumeM3).toBeCloseTo(1.2, 9);
  expect(stripe?.geometry.planAreaM2).toBeCloseTo(3, 9);
  expect(stripe?.geometry.sections[1]?.points.map(p => p.z)).toEqual([1143, 1203, 1143]);
  const section = assemblySection(road, corridorSectionAt(road, 117500));
  expect(section[0]?.points[0]).toMatchObject({ offsetMm: -3150, z: 1177.5 });
  expect(section[1]?.points).toMatchObject([{ offsetMm: -5150, z: 1240 }, { offsetMm: -3150, z: 1177.5 }]);
  expect(section[2]?.points[1]).toMatchObject({ offsetMm: 3150, z: 1177.5 });
  expect(section).toHaveLength(3);
  expect(assemblySection(road, corridorSectionAt(road, 130000))).toHaveLength(0);
});

test("the actual mitre at every sample is shared by back of kerb and apron on a widening curve", () => {
  const d = {
    ...road, kerb: { widthMm: 200, upstandMm: 100 },
    alignment: [{ xMm: 0, yMm: 0, bulge: Math.tan(Math.PI / 8) }, { xMm: 30000, yMm: 30000 }],
    profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 100000 + 15000 * Math.PI, elevationMm: 1500 }],
    widths: [{ stationMm: 115000, leftMm: 3000, rightMm: 3000 }, { stationMm: 125000, leftMm: 3200, rightMm: 3600 }],
  };
  const g = buildCorridor(d), k = kerbStrips(d, g)[1], part = assemblyGeometry(d, g)[1];
  if (!part || !k) throw new Error("Missing parts.");
  expect(part.geometry.lengthMm).toBeGreaterThan(6600);
  for (const row of part.geometry.sections) {
    const v = k.sections.find(s => s.stationMm === row.stationMm)?.points[0];
    expect(row.points[1]).toMatchObject({ x: v?.x, y: v?.y, z: v?.z });
  }
});

test("closed mesh and pitched export blocks agree at the top and base, without duplicated kerb solids", () => {
  const model = commit(syntheticSiteModel("assembly-test"), corridorCommand("road", "lvl-site", road));
  const el = model.elements.road;
  if (!el) throw new Error("Missing corridor.");
  const context = { elements: model.elements, floorMm: 0 };
  const plan = CORRIDOR_KIND_ROW.planGraphics?.(el, {
    elements: model.elements, scale: 100, levelId: "lvl-site", detail: "fine", drawing: "sheet",
    connectedTo: () => null, lookingUp: false, discipline: "civil", unitSystem: "metric",
  });
  // Four transition lines per kerb, one apron and one stripe outline.
  expect(plan?.filter(p => p.form === "line" && p.pen === "medium")).toHaveLength(8);
  expect(plan?.filter(p => p.form === "polyline" && p.closed)).toHaveLength(5);
  const mesh = CORRIDOR_KIND_ROW.solid?.(el, context), solid = CORRIDOR_KIND_ROW.solid?.(el, { ...context, whole: true });
  if (mesh?.form !== "mesh" || solid?.form !== "prisms") throw new Error("Missing solids.");
  const g = buildCorridor(road);
  const extra = assemblyGeometry(road, g).filter(p => p.component.kind !== "kerb").map(p => p.geometry);
  const n = [g, ...kerbStrips(road, g), ...extra].reduce((sum, part) => sum + part.faces.length, 0);
  expect(solid.blocks).toHaveLength(n);
  expect(mesh.convex).toHaveLength(n);
  expect(solid.blocks.some(b => b.tilt0 && b.tilt1 && Math.abs(b.tilt0.rise.x - b.tilt1.rise.x) > .12)).toBe(true);
  const edges = new Map<string, number>();
  mesh.indices.forEach((a, i) => {
    const b = mesh.indices[i % 3 === 2 ? i - 2 : i + 1];
    const edge = a + "," + b;
    edges.set(edge, (edges.get(edge) ?? 0) + 1);
  });
  for (const [edge, count] of edges) expect(edges.get(edge.split(",").reverse().join(","))).toBe(count);
});

test("rejects a slab extending past the centre of a bend before rendering", () => {
  const d = {
    ...road, alignment: [{ xMm: 0, yMm: 0, bulge: Math.tan(Math.PI / 8) }, { xMm: 30000, yMm: 30000 }],
    profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 100000 + 15000 * Math.PI, elevationMm: 1500 }],
    assemblies: [{ ...placement, definition: { ...placement.definition, components: [{ ...apron, side: "far" as const, widthMm: 30000 }] } }],
  };
  expect(() => buildCorridor(d)).toThrow(/folds/);
});

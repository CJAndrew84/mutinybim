/** @jest-environment node */
import { asElementId, type ModelState } from "@permitzip/bim-kernel";
import { to } from "@permitzip/bim-units";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { corridorCommand, listCorridors, readCorridor } from "../src/corridor-model";
import { CORRIDOR_KIND_ROW, corridorSolid } from "../src/corridor-graphics";
import { corridorFromLandXml, corridorLandXml } from "../src/corridor-landxml";
import { corridorTin, previewCorridor } from "../src/corridor-report";
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";
import { importLandXml } from "../src/landxml";
import { gradingSurfaceRecord } from "../src/surfaces";

const road: CorridorDesign = {
  name: "A & B <road>", startStationMm: 100000, intervalMm: 2500, depthMm: 250,
  alignment: [{ xMm: 0, yMm: 10000 }, { xMm: 10000, yMm: 10000 }],
  profile: [{ stationMm: 100000, elevationMm: 1250 }, { stationMm: 110000, elevationMm: 1250 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: 0 })),
};
const command = corridorCommand("road", "lvl-site", road);
let empty: ModelState;
beforeAll(() => { empty = syntheticSiteModel("civil-corridor-test"); });

test("a single versioned road reopens, revises and rejects stale edits or collisions with other trades", () => {
  const created = commit(empty, command);
  const old = readCorridor(created.elements.road);
  const revised = commit(created, corridorCommand("road", "lvl-site", { ...road, depthMm: 400 }, old.version));
  const saved = readCorridor(revised.elements.road);
  expect(listCorridors(revised)).toEqual([saved]);
  expect(saved.version).toBeGreaterThan(old.version);
  expect(saved.design.depthMm).toBe(400);
  expect(readCorridor(created.elements.road).design.depthMm).toBe(250);
  expect(() => commit(created, command)).toThrow(/existing corridor/);
  expect(() => commit(revised, { ...command, expectedVersion: old.version })).toThrow(/changed/);
  expect(() => commit(empty, { ...command, id: "I1", expectedVersion: 1 })).toThrow(/Only a corridor/);
  expect(() => commit(empty, { ...command, levelId: "I1" })).toThrow(/level/);
  expect(() => commit(empty, { ...command, design: { ...road, depthMm: -2 } })).toThrow();
});

test("picking, ground queries and plan geometry all follow the same shape", () => {
  const model = commit(empty, command);
  const el = model.elements.road;
  if (!el) throw new Error("Missing road.");
  const evalAt = CORRIDOR_KIND_ROW.surfaceQuery?.(el, model.elements);
  expect(evalAt?.elevationAt(5000, 7400)).toBeCloseTo(1250);
  expect(evalAt?.elevationAt(5000, 6900)).toBeNull();
  expect(CORRIDOR_KIND_ROW.pickShape?.(el, model.elements)).toMatchObject({ form: "outline" });
  const graphics = CORRIDOR_KIND_ROW.planGraphics?.(el, {
    elements: model.elements, scale: 100, levelId: "lvl-site", detail: "fine", drawing: "sheet",
    connectedTo: () => null, lookingUp: false, discipline: "civil", unitSystem: "metric",
  });
  expect(graphics).toContainEqual(expect.objectContaining({ form: "text", text: "STA 0+100.000 m" }));
  expect(graphics).toContainEqual(expect.objectContaining({ form: "polyline", closed: true }));
});

test("mesh is watertight and each export prism spans the specified vertical depth", () => {
  const g = buildCorridor(road);
  const mesh = corridorSolid(g, road.depthMm, false);
  const solid = corridorSolid(g, road.depthMm, true);
  if (mesh.form !== "mesh" || solid.form !== "prisms") throw new Error("Missing solid geometry.");
  const edges = new Map<string, number>();
  for (let i = 0; i < mesh.indices.length; i++) {
    const a = mesh.indices[i], b = mesh.indices[i % 3 === 2 ? i - 2 : i + 1];
    const key = a + "," + b;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  for (const [key, count] of edges) {
    expect(count).toBe(1);
    expect(edges.get(key.split(",").reverse().join(","))).toBe(1);
  }
  expect(mesh.convex?.length).toBe(g.faces.length);
  expect(solid.blocks.length).toBe(g.faces.length);
  for (const block of solid.blocks) expect(block.z1 - block.z0).toBe(250);
});

function withGround(length: number): ModelState {
  const design = {
    ...road, alignment: [road.alignment[0]!, { xMm: length, yMm: 10000 }],
    profile: [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 100000 + length, elevationMm: 2000 }],
  };
  const ground = gradingSurfaceRecord(asElementId("survey"), corridorTin(design, buildCorridor(design)));
  return { ...empty, elements: { ...empty.elements, survey: ground } };
}

test("opposing wedges stay separate, use the underside and include only covered ground", () => {
  const full = previewCorridor(road, withGround(10000), "survey");
  expect(full.volumeM3).toBe(15);
  expect(full.earthwork?.cutM3).toBeCloseTo(15);
  expect(full.earthwork?.fillM3).toBeCloseTo(15);
  expect(full.earthwork?.overlapM2).toBeCloseTo(60);
  expect(full.earthwork?.issues).toEqual([]);
  const partial = previewCorridor(road, withGround(5000), "survey");
  expect(partial.groundMm?.at(-1)?.[0]).toBeNull();
  expect(partial.earthwork?.cutM3).toBeCloseTo(7.5);
  expect(partial.earthwork?.overlapM2).toBeCloseTo(30);
  expect(partial.earthwork?.issues.join()).toMatch(/Partial/);
  expect(() => previewCorridor(road, empty, "missing")).toThrow(/grading surface/);
});

test("LandXML round trip preserves arc, vertical curve, projected axes, chainage, units and finished facets", () => {
  const arc = {
    ...road, alignment: [{ xMm: 0, yMm: 10000, bulge: -Math.tan(Math.PI / 8) }, { xMm: 10000, yMm: 0 }],
    profile: [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 107500, elevationMm: 750, curveLengthMm: 5000 },
      { stationMm: 100000 + 5000 * Math.PI, elevationMm: 0 }],
  };
  const xml = corridorLandXml(arc);
  expect(xml).toContain("A &amp; B &lt;road&gt;");
  const parsed = importLandXml(xml);
  expect(parsed.problems).toEqual([]);
  const first = parsed.surfaces[0]?.points[0];
  if (!first) throw new Error("Missing TIN.");
  expect(to(first.northing, "m")).toBeCloseTo(7);
  expect(to(first.easting, "m")).toBeCloseTo(0);
  const result = corridorFromLandXml(xml, road);
  expect(result.name).toBe(road.name);
  expect(result.alignment[0]?.bulge).toBeCloseTo(arc.alignment[0]!.bulge!);
  expect(result.profile[1]?.curveLengthMm).toBe(5000);
  expect(buildCorridor(result).volumeM3).toBeCloseTo(buildCorridor(arc).volumeM3);
  expect(() => corridorFromLandXml(xml.replace("<Curve ", "<Spiral "), road)).toThrow(/spiral/i);
  expect(() => corridorFromLandXml(xml.replace('radius="10"', 'radius="11"'), road)).toThrow(/radius/);
});

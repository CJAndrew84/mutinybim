/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { CORRIDOR_KIND_ROW } from "../src/corridor-graphics";
import { updateAlignment } from "../src/alignment-design";
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";
import { defaultRoadAsset, roadAssetSchedule, signalStateAt, validateRoadSignals, type RoadSignal } from "../src/road-assets";

const road: CorridorDesign = {
  name: "Test approach", startStationMm: 100000, intervalMm: 2500, depthMm: 250,
  alignment: [{ xMm: 1000, yMm: 10000 }, { xMm: 71000, yMm: 10000 }],
  profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 170000, elevationMm: 1700 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -.02 * Math.abs(offsetMm) })),
};
const signal: RoadSignal = {
  id: "SG01", stage: "proposed", stationMm: 160000, offsetMm: 4000, kind: "signal", heightMm: 2400,
  controller: "J1", phase: "A", cycleSeconds: 60, greenStartSeconds: 55, greenSeconds: 20, amberSeconds: 3,
  stopStationMm: 158500,
};
const lights = defaultRoadAsset("lighting", "LP", 104000, -4500, 170000);
const assets = [lights, signal, defaultRoadAsset("marking", "CL", 100000, 0, 113000),
  defaultRoadAsset("sign", "S", 140000, 4800, 0), defaultRoadAsset("barrier", "B", 100000, 3900, 152000)];

test("setting-out coordinates, exact extra stations and 3D paint quantities share the cross section without altering pavement", () => {
  const d = { ...road, assets };
  const g = buildCorridor(d);
  expect(g).toEqual(buildCorridor(road));
  const q = roadAssetSchedule(d, g);
  expect(q.filter(r => r.kind === "lighting").map(r => r.id)).toEqual(["LP#1", "LP#2", "LP#3"]);
  expect(q.reduce((n, r) => n + r.powerW, 0)).toBe(210);
  expect(q[0]?.points[0]).toMatchObject({ x: 5000, y: 5500, z: 950, stationMm: 104000 });
  expect(q.find(r => r.kind === "signal")?.stopLine).toMatchObject([{ x: 59500, y: 10000, z: 1585 }, { x: 59500, y: 13000, z: 1525 }]);
  expect(q.filter(r => r.kind === "marking").reduce((n, r) => n + r.areaM2, 0)).toBeCloseTo(.5 * Math.hypot(1, .01), 7);
  expect(q.find(r => r.kind === "barrier")?.lengthMm).toBeCloseTo(52000 * Math.hypot(1, .01));
  expect(q.find(r => r.kind === "sign")?.areaM2).toBeCloseTo(.9);
});

test("restationing moves the signal stop line and lighting limits without moving the physical assets", () => {
  const d = updateAlignment({ ...road, assets }, { startStationMm: 225000 });
  expect(d.assets?.[0]).toMatchObject({ stationMm: 229000, endStationMm: 295000 });
  expect(d.assets?.[1]).toMatchObject({ stationMm: 285000, stopStationMm: 283500 });
  expect(roadAssetSchedule(d)[0]?.points[0]).toMatchObject({ x: 5000, y: 5500, z: 950 });
});

test("the three-state timer wraps and project signals reject overlapping movements, mismatched heads and cycles", () => {
  expect([54, 55, 0, 14, 15, 17, 18].map(t => signalStateAt(signal, t))).toEqual(["red", "green", "green", "green", "amber", "amber", "red"]);
  const head = commit(syntheticSiteModel("signals"), corridorCommand("road", "lvl-site", { ...road, assets: [signal] }));
  const other = { ...signal, id: "SG02", phase: "B", greenStartSeconds: 17 };
  expect(() => commit(head, corridorCommand("spur", "lvl-site", { ...road, assets: [other] }))).toThrow(/conflict/);
  expect(() => validateRoadSignals([{ ...road, assets: [signal, { ...other, phase: "A" }] }])).toThrow(/matching times/);
  expect(() => validateRoadSignals([{ ...road, assets: [signal, { ...other, cycleSeconds: 65 }] }])).toThrow(/one cycle/);
  expect(() => validateRoadSignals([{ ...road, assets: [signal, { ...other, greenStartSeconds: 18 }] }])).not.toThrow();
  expect(() => validateRoadSignals([{ ...road, assets: [signal, { ...other, stage: "remove" }] }])).not.toThrow();
});

test("bad spacing, out-of-range stops, duplicate keys and excessive runs fail before drawing", () => {
  expect(() => buildCorridor({ ...road, assets: [signal, signal] })).toThrow(/Duplicate/);
  expect(() => buildCorridor({ ...road, assets: [{ ...signal, stopStationMm: 5000 }] })).toThrow(/station/);
  if (lights.kind !== "lighting") throw new Error("Wrong asset.");
  expect(() => buildCorridor({ ...road, assets: [{ ...lights, spacingMm: 0 }] })).toThrow(/spacing/);
  const line = defaultRoadAsset("marking", "m", 100000, 0, 170000);
  if (line.kind !== "marking") throw new Error("Wrong asset.");
  expect(() => buildCorridor({ ...road, assets: [{ ...line, dashMm: 10, gapMm: 1 }] })).toThrow(/number of road assets/);
});

test("road asset controls persist through commit, generate matching prisms and closed meshes and omit removals", () => {
  const m = commit(syntheticSiteModel("lights"), corridorCommand("road", "lvl-site", { ...road, assets }));
  const el = m.elements.road;
  if (!el) throw new Error("Missing corridor");
  expect(readCorridor(el).design.assets).toEqual(assets);
  const context = { elements: m.elements, floorMm: 0 };
  const mesh = CORRIDOR_KIND_ROW.solid?.(el, context), whole = CORRIDOR_KIND_ROW.solid?.(el, { ...context, whole: true });
  if (mesh?.form !== "mesh" || whole?.form !== "prisms") throw new Error("Incorrect body");
  expect(mesh.convex?.length).toBe(whole.blocks.length);
  expect(Math.max(...whole.blocks.map(p => p.z1))).toBeCloseTo(9665);
  const edges = new Map<string, number>();
  mesh.indices.forEach((a, i) => {
    const key = a + "," + mesh.indices[i % 3 === 2 ? i - 2 : i + 1];
    edges.set(key, (edges.get(key) ?? 0) + 1);
  });
  for (const [key, count] of edges) expect(edges.get(key.split(",").reverse().join(","))).toBe(count);
  const revised = commit(m, corridorCommand("road", "lvl-site", { ...road, assets: assets.map(a => ({ ...a, stage: "remove" })) }, el.version));
  const saved = revised.elements.road;
  if (!saved) throw new Error("Missing revised road.");
  const removed = CORRIDOR_KIND_ROW.solid?.(saved, { ...context, whole: true, elements: revised.elements });
  if (removed?.form !== "prisms") throw new Error("Expected prism conversion");
  expect(removed.blocks.length).toBe(buildCorridor(road).faces.length);
  expect(roadAssetSchedule(readCorridor(saved).design)).toHaveLength(9);
});

test("each supporting post gets an independent, oriented foundation beneath its local placement", () => {
  if (lights.kind !== "lighting") throw new Error("Wrong type");
  const lamp = { ...lights, foundation: { lengthMm: 1200, widthMm: 800, depthMm: 1400 } };
  const d = { ...road, assets: [lamp] };
  expect(roadAssetSchedule(d).reduce((sum, a) => sum + a.foundationM3, 0)).toBeCloseTo(3 * 1.2 * .8 * 1.4);
  const m = commit(syntheticSiteModel("foundations"), corridorCommand("road", "lvl-site", d));
  const el = m.elements.road;
  if (!el) throw new Error("Missing road.");
  const whole = CORRIDOR_KIND_ROW.solid?.(el, { elements: m.elements, floorMm: 0, whole: true });
  if (whole?.form !== "prisms") throw new Error("No export solids");
  const blocks = whole.blocks.filter(r => r.z1 - r.z0 === 1400);
  expect(blocks).toHaveLength(3);
  expect(blocks[0]).toMatchObject({ z0: -450, z1: 950 });
  expect(blocks[0]?.outline.map(p => p.x)).toEqual([4400, 5600, 5600, 4400]);
  expect(blocks[0]?.outline.map(p => p.y)).toEqual([5100, 5100, 5900, 5900]);
});

test("a single lamp is evaluated analytically on a circular roadway between mesh rows", () => {
  const R = 50000, offset = 4000, L = Math.PI * R / 2;
  const ch = L * .317;
  const d = {
    ...road, startStationMm: 0,
    alignment: [{ xMm: 0, yMm: 0, bulge: Math.tan(Math.PI / 8) }, { xMm: R, yMm: R }],
    profile: [{ stationMm: 0, elevationMm: 500 }, { stationMm: L, elevationMm: 500 }],
    assets: [defaultRoadAsset("lighting", "LP", ch, offset, ch)],
  };
  const p = roadAssetSchedule(d)[0]?.points[0];
  expect(p?.x).toBeCloseTo((R - offset) * Math.sin(ch / R), 6);
  expect(p?.y).toBeCloseTo(R - (R - offset) * Math.cos(ch / R), 6);
  expect(p?.z).toBeCloseTo(420);
});

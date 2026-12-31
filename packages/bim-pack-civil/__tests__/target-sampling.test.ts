/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { spiralVector } from "../src/clothoid";
import { buildCorridor, corridorSectionAt, corridorWidthsAt } from "../src/corridor-geometry";
import type { CorridorDesign, TargetSource, TemplateTarget } from "../src/corridor-types";
import { designChecks } from "../src/design-checks";
import { resolveJunctions } from "../src/junction";

const axis = {
  kind: "alignment", id: "spine", name: "Parallel", startStationMm: 40000,
  alignment: [{ xMm: 100000, yMm: 2100 }, { xMm: 0, yMm: 2100 }],
  profile: [{ stationMm: 40000, elevationMm: 300 }, { stationMm: 90000, elevationMm: 1300, curveLengthMm: 20000 },
    { stationMm: 140000, elevationMm: 300 }],
} as const;
const string = {
  kind: "string", id: "string", name: "Survey string",
  points: [{ x: 0, y: -3500, z: 500 }, { x: 37000, y: -4200, z: 1200 }, { x: 100000, y: -4000, z: 700 }],
} as const;
const tin = {
  kind: "terrain", id: "ground", name: "Ground",
  points: [{ x: -100, y: -5000, z: 0 }, { x: 101000, y: -5000, z: 0 },
    { x: 101000, y: 5000, z: 1000 }, { x: -100, y: 5000, z: 1000 }],
  faces: [{ a: 0, b: 1, c: 2 }, { a: 0, b: 2, c: 3 }],
} as const;
function road(links: Record<number, TemplateTarget>, targetSources: readonly TargetSource[] = [axis, string, tin]): CorridorDesign {
  return {
    name: "Road", startStationMm: 100000, intervalMm: 10000, depthMm: 475,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }],
    profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 200000, elevationMm: 2000 }],
    template: [-3500, -2000, 0, 2000, 3500].map((offsetMm, i) => ({
      offsetMm, deltaMm: -.02 * Math.abs(offsetMm), target: links[i],
    })),
    targetSources,
  };
}

it("cuts an alignment at its own chainage and uses a different string for height", () => {
  const d = road({
    0: { horizontalSource: { ...link(string), adjustMm: 100 }, verticalSource: link(axis) },
    3: { horizontalSource: { ...link(axis), adjustMm: -150 }, verticalSource: { ...link(string), adjustMm: -30 } },
    2: { verticalSource: link(axis) },
  });
  const g = buildCorridor(d);
  const row = g.sections.find(r => r.stationMm === 137000);
  expect(row?.points[3]).toMatchObject({ x: 37000, y: 1950, z: 1170 });
  expect(row?.points[0]).toMatchObject({ x: 37000, y: -4100, z: 1040 });
  expect(corridorWidthsAt(d, 137000).rightMm).toBe(4100);
  expect(corridorSectionAt(d, 150000).points[2]?.z).toBeCloseTo(1200);
  for (const s of g.sections) expect(corridorSectionAt(d, s.stationMm)).toEqual(s);
  expect(g.planAreaM2).toBeGreaterThan(700);
});

function link({ kind, id }: TargetSource) { return { kind, id }; }

it("uses terrain at the solved point rather than the axis, including when offset by a named guide", () => {
  const d = { ...road({
    0: { horizontalSource: link(string), verticalSource: link(tin) },
    2: { horizontal: "Guide", verticalSource: { ...link(tin), adjustMm: -200 } },
    3: { horizontalSource: link(axis), verticalSource: link(tin) },
    4: { verticalSource: { ...link(tin), adjustMm: 50 } },
  }), offsets: [{ name: "Guide", controls: [{ stationMm: 100000, offsetMm: 500 }] }] };
  const g = buildCorridor(d);
  const row = g.sections.find(s => s.stationMm === 137000);
  expect(row?.points.map(p => p.z)).toEqual([80, 1322, 350, 710, 900]);
  expect(row?.axis).toEqual({ x: 37000, y: 0, z: 1370 });
  expect(designChecks({ ...d, criteria: { minRadiusMm: 0, maxGradePct: 10, minCrestK: 0, minSagK: 0,
    maxCrossfallPct: 2, maxRunoffPct: .1, maxKinkDeg: 45 } }).some(f => f.kind === "runoff")).toBe(true);
});

it("adds a terrain ridge to the mesh and refuses unsupported ground between stations", () => {
  const points = [0, 36500, 100000].flatMap(x => [-5000, 5000].map(y => ({ x, y, z: x === 36500 ? 500 : 0 })));
  const faces = (n: number) => [{ a: n, b: n + 2, c: n + 3 }, { a: n, b: n + 3, c: n + 1 }];
  const t = { ...tin, points, faces: [...faces(0), ...faces(2)] };
  const links = { 2: { verticalSource: link(tin) } };
  const g = buildCorridor(road(links, [t]));
  expect(g.sections.find(s => Math.abs(s.stationMm - 136500) < 1e-5)?.points[2]?.z).toBeCloseTo(500);
  const gap = { ...tin, points: [...points.slice(0, 4), ...points.slice(2).map(p => ({ ...p, x: Math.max(37000, p.x) }))],
    faces: [...faces(0), ...faces(4)] };
  expect(() => buildCorridor(road(links, [gap]))).toThrow(/does not cover/);
  expect(() => buildCorridor(road(links, [{ ...t, faces: faces(0) }]))).toThrow(/does not cover/);
});

it("evaluates a curved reference between controls and on a skew section", () => {
  const source = { ...axis, alignment: [{ xMm: 0, yMm: 2100, bulge: .01 }, { xMm: 100000, yMm: 2100 }],
    profile: [{ stationMm: 40000, elevationMm: 0 }, { stationMm: 140006.666533, elevationMm: 1000 }] };
  const d = road({ 3: { horizontalSource: link(source), verticalSource: link(source) } }, [source]);
  const p = corridorSectionAt(d, 150000).points[3];
  expect(p?.y).toBeCloseTo(1600, 6);
  expect(p?.z).toBeCloseTo(500, 5);
  const skew = corridorSectionAt({ ...d, sectionDirectionDeg: 75 }, 150000).points[3];
  expect(skew?.x).toBeGreaterThan(50000);
  expect(skew?.z).toBeGreaterThan(500);
  const transition = { lengthMm: 110000, startCurvaturePerM: 0, endCurvaturePerM: .0004 };
  const end = spiralVector(transition, 110000);
  const spiral = { ...axis, alignment: [{ xMm: 0, yMm: 1800, transition }, { xMm: end.x, yMm: 1800 + end.y }],
    profile: [{ stationMm: 40000, elevationMm: 0 }, { stationMm: 150000, elevationMm: 1100 }] };
  const q = spiralVector(transition, 55000);
  const v = corridorSectionAt({ ...d, targetSources: [spiral] }, q.x + 100000).points[3];
  expect(v?.y).toBeCloseTo(q.y + 1800, 6);
  expect(v?.z).toBeCloseTo(550, 6);
});

it("rejects overlapping, ambiguous, short, misplaced and missing references", () => {
  const solve = (source: TargetSource) => () => buildCorridor(road({ 0: { horizontalSource: link(source) } }, [source]));
  const [a, b, c] = string.points;
  expect(solve({ ...string, points: [a, c, b] })).toThrow(/more than once/);
  expect(solve({ ...string, points: [a, b, { ...b, y: -4900 }, c] })).toThrow(/coincides/);
  expect(solve({ ...string, points: [a, b] })).toThrow(/does not reach/);
  expect(solve(axis)).toThrow(/own side|its side/);
  expect(solve(tin)).toThrow(/vertical target/);
  expect(() => buildCorridor(road({ 1: { verticalSource: link(axis) } }, []))).toThrow(/Missing/);
});

it("drives the side road opening with the linked edge and retains the through elevation", () => {
  const source = { ...string, points: [{ x: 46000, y: -100, z: 500 }, { x: 46000, y: 101000, z: 1000 }] };
  const d = { ...road({ 4: { horizontalSource: link(source), verticalSource: link(source) } }, [source]),
    alignment: [{ xMm: 50000, yMm: 0 }, { xMm: 50000, yMm: 100000 }],
    junction: { mainId: "main", stationMm: 150000, side: "left" as const, leftRadiusMm: 6200, rightRadiusMm: 6200 } };
  const roads = resolveJunctions([{ id: "main", design: road({}) }], "side", d);
  const side = roads.get("side"), main = roads.get("main");
  if (!main || !side) throw new Error("Missing roads");
  expect(main.openings?.[0]?.fromMm).toBeCloseTo(139800);
  const edge = buildCorridor(side).sections[0]?.points.at(-1);
  const match = corridorSectionAt(main, 139800).points.at(-1);
  expect(edge?.x).toBeCloseTo(match?.x ?? NaN);
  expect(edge?.z).toBeCloseTo(match?.z ?? NaN);
});

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { civilDxf } from "../src/field-export";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { CORRIDOR_KIND_ROW } from "../src/corridor-graphics";
import { CORRIDOR_IFC } from "../src/corridor-ifc";
import { gridFrame } from "../src/landxml-frame";
import { offsetAxesXml } from "../src/landxml-write";
import { corridorReturnProfile, offsetAlignments } from "../src/offset-alignments";
import { kerbStrips } from "../src/kerb-solids";
import { buildCorridor, corridorSectionAt } from "../src/corridor-geometry";
import { solveJunction } from "../src/road-junction-solve";
import type { CorridorDesign } from "../src/corridor-types";

const main: CorridorDesign = {
  name: "Mainline", startStationMm: 1080000, intervalMm: 1000, depthMm: 475,
  alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
  profile: [{ stationMm: 1080000, elevationMm: 1132.5 }, { stationMm: 1200000, elevationMm: -67.5, curveLengthMm: 90000 },
    { stationMm: 1320000, elevationMm: -547.5 }],
  template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -.025 * Math.abs(offsetMm) })),
  kerb: { widthMm: 150, upstandMm: 125 },
  widths: [[1140, 3500], [1178, 5000], [1247, 5000], [1270, 3500]].map(([ch = 0, width = 0]) =>
    ({ stationMm: ch * 1000, leftMm: width, rightMm: width })),
};
const junction = { mainId: "thru", side: "left", stationMm: 1200000, leftRadiusMm: 6200, rightRadiusMm: 6200 } as const;
const side: CorridorDesign = {
  ...main, name: "Approach", startStationMm: 0, junction,
  alignment: [{ xMm: 120, yMm: 120 }, { xMm: 120, yMm: 60120 }],
  profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 8000, elevationMm: -200, curveLengthMm: 6000 },
    { stationMm: 60000, elevationMm: 1204 }],
  widths: [{ stationMm: 25000, leftMm: 3400, rightMm: 3400 }, { stationMm: 45000, leftMm: 3000, rightMm: 3000 }],
};
function fixture() {
  const base = commit(syntheticSiteModel("junction-test"), corridorCommand("thru", "lvl-site", main));
  return commit(base, corridorCommand("spur", "lvl-site", side));
}

it.each(["left", "right"] as const)("matches native road tangencies on the %s with unequal widths and radii", throughSide => {
  const sign = throughSide === "left" ? 1 : -1;
  let model = commit(syntheticSiteModel("junction-" + throughSide), corridorCommand("thru", "lvl-site", main));
  model = commit(model, corridorCommand("spur", "lvl-site", {
    ...side, junction: { ...junction, side: throughSide, leftRadiusMm: 7200 },
    widths: [{ stationMm: 25000, leftMm: 3400, rightMm: 3000 }],
  }));
  const opening = readCorridor(model.elements.thru).design.openings?.[0];
  const approach = readCorridor(model.elements.spur).design;
  const returns = offsetAlignments(approach, buildCorridor(approach)).filter(o => o.kind === "return");
  // Local constant-width strips at the junction. Stop 2 m short of the axis to
  // check that the native side station origin is independent of the crossing.
  const lane = (widthMm: number) => [{ use: "lane", widthMm }];
  const create = { type: "civil.create_alignment", levelId: "lvl-site" };
  model = commit(model, { ...create, id: "m-axis", name: "Through", points: [{ x: -120000, y: 0 }, { x: 120000, y: 0 }] });
  model = commit(model, { ...create, id: "s-axis", name: "Side", points: [{ x: 0, y: sign * 2000 }, { x: 0, y: sign * 60000 }] });
  model = commit(model, { type: "civil.layout_road", roadId: "m", name: "Through", alignmentId: "m-axis", left: lane(5000), right: lane(5000) });
  model = commit(model, { type: "civil.layout_road", roadId: "s", name: "Side", alignmentId: "s-axis", left: lane(3400), right: lane(3000) });
  // Native radii face the through road, corridor radii face away.
  const native = solveJunction(model.elements, {
    throughRoadId: "m", sideRoadId: "s", sideEnd: "start", leftRadiusMm: 6200, rightRadiusMm: 7200,
  }, "metric");
  if ("refused" in native) throw new Error(native.refused);
  expect(native.throughSide).toBe(throughSide);
  expect(opening).toMatchObject(throughSide === "left"
    ? { fromMm: 1189400, toMm: 1209200 }
    : { fromMm: 1190800, toMm: 1210600 });
  expect(native.opening.fromMm + main.startStationMm).toBeCloseTo(opening?.fromMm ?? NaN, 6);
  expect(native.opening.toMm + main.startStationMm).toBeCloseTo(opening?.toMm ?? NaN, 6);
  expect(native.mouthStationMm).toBeCloseTo(5000 + 7200 - 2000, 6);
  for (const [i, corner] of [native.corners.right, native.corners.left].entries()) {
    const points = returns[i]?.points;
    expect(points?.[0]?.x).toBeCloseTo(corner.throughStationMm - native.throughStationMm, 6);
    expect(points?.[0]?.bulge).toBeCloseTo(corner.out * Math.tan(Math.PI / 8), 8);
    expect(points?.[1]?.y).toBeCloseTo(sign * (corner.sideStationMm + 2000), 6);
  }
});

it("keeps full chainage, trims the overlapping pavement, and creates exact circular kerb returns", () => {
  const model = fixture();
  const d = readCorridor(model.elements.thru).design, q = readCorridor(model.elements.spur).design;
  const g = buildCorridor(d), h = buildCorridor(q);
  expect(g.lengthMm).toBe(240000);
  expect(g.planAreaM2).toBeCloseTo(1978.5, 6);
  expect(q.alignment[0]).toEqual({ xMm: 0, yMm: 0 });
  expect(q.profile[0]?.elevationMm).toBeCloseTo(0);
  expect(h.sections[0]?.stationMm).toBe(5000);
  expect(h.planAreaM2).toBeCloseTo(20 * 6.8 + 20 * 6.4 + 15 * 6 + 2 * 6.2 ** 2 * (1 - Math.PI / 4), 1);
  expect(kerbStrips(d, g)).toHaveLength(3);
  expect(kerbStrips(q, h)).toHaveLength(2);
  const offsets = offsetAlignments(q, h);
  expect(offsets).toHaveLength(4);
  const arc = offsets[0];
  expect(arc?.points[0]?.bulge).toBeCloseTo(Math.tan(Math.PI / 8), 8);
  expect(arc?.points[0]?.x).toBeCloseTo(-9600);
  expect(arc?.points[1]?.x).toBeCloseTo(-3400);
  expect(arc?.points[1]?.y).toBeCloseTo(11200);
  expect(arc?.points[1]?.stationMm).toBeCloseTo(3100 * Math.PI, 5);
});

it("moves the side road in one mainline edit, protects stale edits, rejects overlapping openings and heals on detach", () => {
  const model = fixture();
  const parent = readCorridor(model.elements.thru), previous = readCorridor(model.elements.spur);
  const shifted = { ...main, alignment: main.alignment.map(p => ({ ...p, yMm: p.yMm + 1800 })) };
  const moved = commit(model, corridorCommand("thru", "lvl-site", shifted, parent.version));
  const saved = readCorridor(moved.elements.spur);
  expect(saved.design.alignment[0]?.yMm).toBeCloseTo(1800);
  expect(saved.version).toBeGreaterThan(previous.version);
  expect(() => commit(moved, corridorCommand("spur", "lvl-site", side, previous.version))).toThrow(/changed/);
  expect(() => commit(moved, corridorCommand("next", "lvl-site", side))).toThrow(/overlap/);
  const free = commit(moved, corridorCommand("spur", "lvl-site", { ...saved.design, junction: undefined }, saved.version));
  expect(readCorridor(free.elements.thru).design.openings).toBeUndefined();
  expect(readCorridor(free.elements.spur).design.tie).toBeUndefined();
});

it("edits a single return independently and carries station-based tapers into offset geometry", () => {
  const model = fixture();
  const r = readCorridor(model.elements.spur);
  const updated = commit(model, corridorCommand("spur", "lvl-site", { ...r.design,
    junction: { ...junction, leftRadiusMm: 7200, stationMm: 1201000 },
    offsets: [{ name: "Verge", controls: [{ stationMm: 10000, offsetMm: -4000 }, { stationMm: 50000, offsetMm: -6000 }] }],
  }, r.version));
  expect(readCorridor(updated.elements.thru).design.openings?.[0]).toMatchObject({ fromMm: 1190400, toMm: 1210600 });
  const child = readCorridor(updated.elements.spur).design;
  const found = offsetAlignments(child, buildCorridor(child)).find(o => o.name === "Verge");
  expect(found?.points.find(p => p.stationMm === 30000)?.x).toBeCloseTo(6000);
});

const leftReturn = { exitRadiusMm: 9000, splitPct: 100 / 3, liftMm: 60, depthMm: 355 };
const compound = { ...side, junction: { ...junction, leftRadiusMm: 6000, leftReturn } };

it("keeps both arcs, a local lifted profile and one kerb assembly tied to their parents after a move", () => {
  const base = fixture();
  const model = commit(base, corridorCommand("spur", "lvl-site", compound, readCorridor(base.elements.spur).version));
  const parent = readCorridor(model.elements.thru), child = readCorridor(model.elements.spur);
  // Start east, turn 30° at R6 and 60° at R9. Projection along the main road
  // = 6 sin(30°) + 9 (1 - sin(30°)). Side reach = 6 + (9 - 6) cos(30°).
  const through = 1200000 - 3400 - 7500, exit = 5000 + 6000 + 1500 * Math.sqrt(3);
  expect(parent.design.openings?.[0]?.fromMm).toBeCloseTo(through, 6);
  expect(parent.design.openings?.[0]?.toMm).toBeCloseTo(1209600, 6);
  const d = child.design, g = buildCorridor(d);
  const controls = offsetAlignments(d, g)[0]?.points;
  expect(controls).toHaveLength(3);
  expect(controls?.[0]?.x).toBeCloseTo(-10900, 6);
  expect(controls?.[0]?.bulge).toBeCloseTo(Math.tan(Math.PI / 24), 10);
  expect(controls?.[1]?.x).toBeCloseTo(-7900, 6);
  expect(controls?.[1]?.y).toBeCloseTo(5000 + 6000 * (1 - Math.sqrt(3) / 2), 6);
  expect(controls?.[1]?.bulge).toBeCloseTo(Math.tan(Math.PI / 12), 10);
  expect(controls?.[2]?.x).toBeCloseTo(-3400, 6);
  expect(controls?.[2]?.y).toBeCloseTo(exit, 6);
  expect(controls?.[2]?.stationMm).toBeCloseTo(4000 * Math.PI, 6);
  const z0 = corridorSectionAt(main, through).points.at(-1)?.z ?? NaN;
  const z1 = corridorSectionAt({ ...d, junction: undefined, tie: undefined }, exit).points.at(-1)?.z ?? NaN;
  const profile = corridorReturnProfile(d, g, "left");
  expect(profile[0]?.elevationMm).toBeCloseTo(z0, 6);
  expect(profile.at(-1)?.elevationMm).toBeCloseTo(z1, 6);
  expect(profile.find(p => Math.abs(p.stationMm - 2000 * Math.PI) < .0001)?.elevationMm).toBeCloseTo((z0 + z1) / 2 + 60, 6);
  // At half-length the turned angle is 30° + (1000π / 9000) radians.
  const half = exit - 9000 * Math.cos(50 * Math.PI / 180);
  expect(corridorSectionAt(d, half).points.at(-1)?.z).toBeCloseTo((z0 + z1) / 2 + 60, 6);
  const strips = kerbStrips(d, g);
  expect(strips).toHaveLength(3);
  expect(strips[0]?.sections.at(-1)?.stationMm).toBeCloseTo(exit, 6);
  expect(strips[1]?.sections[0]?.stationMm).toBeCloseTo(exit, 6);
  for (const [i, strip] of strips.entries()) {
    expect(strip.volumeM3 / strip.planAreaM2).toBeCloseTo(i === 0 ? .355 : .285, 8);
  }
  const el = model.elements.spur;
  if (!el) throw new Error("Missing return model.");
  const context = { elements: model.elements, floorMm: 0 };
  const mesh = CORRIDOR_KIND_ROW.solid?.(el, context);
  const prisms = CORRIDOR_KIND_ROW.solid?.(el, { ...context, whole: true });
  if (mesh?.form !== "mesh" || prisms?.form !== "prisms") throw new Error("Missing return solids.");
  const count = [g, ...strips].reduce((n, piece) => n + piece.faces.length, 0);
  expect(mesh.convex).toHaveLength(count);
  expect(prisms.blocks).toHaveLength(count);
  expect(Array.from(mesh.indices).every(i => i >= 0 && i < mesh.positionsMm.length / 3)).toBe(true);
  expect(prisms.blocks.some(b => Math.abs(b.z1 - b.z0 - 355) < 1e-6)).toBe(true);
  const moved = commit(model, corridorCommand("thru", "lvl-site", {
    ...main, alignment: main.alignment.map(p => ({ ...p, yMm: p.yMm + 500 })),
  }, parent.version));
  const saved = readCorridor(moved.elements.spur).design;
  expect(saved.junction?.leftReturn).toEqual(leftReturn);
  expect(offsetAlignments(saved, buildCorridor(saved))[0]?.points.at(-1)?.y).toBeCloseTo(exit + 500, 6);
});

it("preserves both tangential curves and the analytic return parabola on exchange", () => {
  const base = fixture();
  const model = commit(base, corridorCommand("spur", "lvl-site", compound, readCorridor(base.elements.spur).version));
  const saved = readCivilProject(civilProjectJson(model), "Compound return");
  const record = saved.elements.spur;
  if (!record) throw new Error("Missing side road.");
  const d = readCorridor(record).design;
  expect(d.junction?.leftReturn).toEqual(leftReturn);
  const view = civilExchange(saved);
  const last = view.corridors.find(c => c.id === "spur")?.offsets.find(o => o.name === "Left kerb return")?.points.at(-1);
  if (!last) throw new Error("Missing return endpoint.");
  // The DXF follows the sampled 3D pavement all the way past the radius change.
  const dxf = civilDxf(view);
  expect(dxf).toContain(["VERTEX", "8", "RETURN", "10", last.x, "20", last.y, "30", last.z, "70", "32", "0", "SEQEND"].join("\r\n"));
  const xml = offsetAxesXml(gridFrame(), d, buildCorridor(d)).find(p => p.name.endsWith("Left kerb return"))?.xml;
  expect(xml?.match(/<Curve /g)).toHaveLength(2);
  expect(xml).toContain('<ParaCurve length="12.566370614">');
  const axis = CORRIDOR_IFC.relations(record, saved.elements).facility?.axes.find(a => a.name === "Left kerb return");
  expect(axis?.horizontal).toHaveLength(3);
  expect(Math.abs(axis?.horizontal[0]?.startRadius ?? NaN)).toBeCloseTo(6000, 6);
  expect(Math.abs(axis?.horizontal[1]?.startRadius ?? NaN)).toBeCloseTo(9000, 6);
  const curve = axis?.vertical[0];
  expect(curve?.run).toBeCloseTo(4000 * Math.PI, 6);
  expect((curve?.startGrade ?? NaN) - (curve?.endGrade ?? NaN)).toBeCloseTo(8 * 60 / (4000 * Math.PI), 8);
});

it("rejects collapsed exit kerbs, shallow assemblies, unsupported splits and tangent overruns", () => {
  const model = fixture();
  const change = (control: Partial<typeof leftReturn>) => commit(model, corridorCommand("spur", "lvl-site", {
    ...compound, junction: { ...compound.junction, leftReturn: { ...leftReturn, ...control } },
  }, readCorridor(model.elements.spur).version));
  expect(() => change({ exitRadiusMm: 150 })).toThrow(/kerb width/);
  expect(() => change({ depthMm: 125 })).toThrow(/upstand/);
  expect(() => change({ splitPct: 100 })).toThrow(/splitPct/);
  expect(() => change({ exitRadiusMm: 100000 })).toThrow(/initial tangent/);
});

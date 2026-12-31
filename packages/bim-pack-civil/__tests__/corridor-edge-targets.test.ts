/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SITE } from "@permitzip/bim-kernel";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { updateAlignment } from "../src/alignment-design";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { buildCorridor, corridorSectionAt, corridorWidthsAt } from "../src/corridor-geometry";
import { CORRIDOR_IFC } from "../src/corridor-ifc";
import { corridorFromLandXml, corridorLandXml } from "../src/corridor-landxml";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { corridorReturnPlan } from "../src/corridor-return";
import { type CorridorDesign } from "../src/corridor-types";
import { designChecks } from "../src/design-checks";
import { solveCorridorConnection } from "../src/junction";
import { kerbStrips } from "../src/kerb-solids";
import { linkedPaving } from "../src/linked-paving";
import { detailRecord, DETAIL_KIND } from "../src/corridor-details";
import { offsetAlignments } from "../src/offset-alignments";
import { designsFromLandXml, designsLandXml } from "../src/project-landxml";

const target = (name: string, pointControl: "left" | "right" | undefined, ...pairs: [number, number][]) =>
  ({ name, pointControl, controls: pairs.map(([stationMm, offsetMm]) => ({ stationMm, offsetMm })) });
const dale: CorridorDesign = {
  name: "Dale Road", startStationMm: 1080000, depthMm: 475, intervalMm: 4000,
  alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
  profile: [{ stationMm: 1080000, elevationMm: 1132.5 }, { stationMm: 1200000, elevationMm: -67.5, curveLengthMm: 90000 },
    { stationMm: 1320000, elevationMm: -547.5 }],
  template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -.025 * Math.abs(offsetMm) })),
  kerb: { widthMm: 150, upstandMm: 125 },
  offsets: [target("North frontage", "left", [1140000, 3500], [1178000, 5000], [1247000, 5000], [1270000, 3500])],
};
const junction = { mainId: "dale", side: "left", stationMm: 1200000, leftRadiusMm: 6200, rightRadiusMm: 6200 } as const;
const mill: CorridorDesign = {
  ...dale, name: "Mill Lane", startStationMm: 0, junction, intervalMm: 500, sectionDirectionDeg: 180,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 0, yMm: 33520.9544913, bulge: -.05419052851879955 },
    { xMm: 3970.4406601, yMm: 70047.4575461 }, { xMm: 5280, yMm: 76000 }],
  profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 8000, elevationMm: -200, curveLengthMm: 6000 },
    { stationMm: 76429.398242, elevationMm: 1647.5937525 }],
  template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -.025 * Math.abs(offsetMm) })),
  widths: [{ stationMm: 25000, leftMm: 3000, rightMm: 3400 }, { stationMm: 45008.7409939, leftMm: 3000, rightMm: 3000 }],
  offsets: [target("West widening", "left", [25000, 3400], [45008.7409939, 3000])],
};

it("rebuilds the Mill Lane mouth, sections, both kerb runs and takeoff on a 6.2 m to 15 m return edit", () => {
  const first = commit(syntheticSiteModel("mill-point-controls"), corridorCommand("dale", "lvl-site", dale));
  const before = commit(first, corridorCommand("mill", "lvl-site", mill));
  const prior = readCorridor(before.elements.mill);
  const changed = commit(before, corridorCommand("mill", "lvl-site",
    { ...prior.design, junction: { ...junction, leftRadiusMm: 15000 } }, prior.version));
  const saved = readCivilProject(civilProjectJson(changed), "Edited junction");
  const through = readCorridor(saved.elements.dale).design;
  expect(through.openings?.[0]).toMatchObject({ fromMm: 1181600, toMm: 1209600 });
  const record = saved.elements.mill;
  if (!record) throw new Error("Missing side road.");
  const side = readCorridor(record).design;
  const old = buildCorridor(prior.design), g = buildCorridor(side);
  // Exact plan difference between two right-angle circular flares, compared with the faceted surface.
  expect(g.planAreaM2 - old.planAreaM2).toBeCloseTo((15 ** 2 - 6.2 ** 2) * (1 - Math.PI / 4), 1);
  expect(g.volumeM3).toBeCloseTo(g.planAreaM2 * .475, 9);
  const at = corridorSectionAt(side, 10000).points.at(-1);
  expect(at?.x).toBeCloseTo(-18400 + Math.sqrt(15000 ** 2 - 10000 ** 2), 6);
  const kerb = kerbStrips(side, g)[0]?.sections.find(p => p.stationMm === 10000)?.points[0];
  expect(kerb?.x).toBeCloseTo(at?.x ?? NaN, 6);
  expect(kerb?.z).toBeCloseTo((at?.z ?? NaN) + 125, 6);
  const mainEdges = offsetAlignments(through, buildCorridor(through)).filter(o => o.controlName === "North frontage");
  expect(mainEdges.map(o => o.name)).toEqual(["North frontage 1", "North frontage 2"]);
  expect(mainEdges[0]?.points.at(-1)?.stationMm).toEqual(1181600);
  expect(mainEdges[1]?.points[0]?.stationMm).toEqual(1209600);
  const strings = offsetAlignments(side, g);
  expect(strings.map(o => o.kind)).toEqual(["return", "edge", "return", "edge"]);
  const edge = strings.find(o => o.name === "West widening");
  expect(edge?.points[0]).toMatchObject({ stationMm: 20000, x: -3400, y: 20000 });
  expect(edge?.points[0]?.z).toBeCloseTo(strings[0]?.points.at(-1)?.z ?? NaN, 7);
  const view = civilExchange(saved).corridors.find(c => c.id === "mill");
  expect(view?.widths?.[0]?.leftM).toBeCloseTo(3.4);
  expect(view?.pointControls?.[0]).toMatchObject({ name: "West widening", side: "left" });
  expect(CORRIDOR_IFC.relations(record, saved.elements).facility?.strings?.find(p => p.name === "West widening")?.points[0]?.y).toBeCloseTo(20000);
});

it("resolves a tapered point control at the true return tangency, even without a widths table", () => {
  const spur = { ...mill, widths: undefined, offsets: [target("Outside", "left", [5000, 3400], [20000, 3700])] };
  const { design, opening } = solveCorridorConnection(dale, spur);
  const plan = corridorReturnPlan(junction, "left", design);
  expect(plan.turn).toBeCloseTo(Math.PI / 2 + Math.atan(.02), 8);
  const s = 5000 + plan.exitMm;
  const points = offsetAlignments(design, buildCorridor(design));
  expect(points[0]?.points[0]?.x).toBeCloseTo(opening.fromMm - 1200000, 5);
  expect(points[1]?.points[0]?.stationMm).toBeCloseTo(s, 5);
  expect(points[1]?.points[0]?.x).toBeCloseTo(-3400 - .02 * (s - 5000), 5);
});

it("holds independent controls, restores released widths and checks the actual taper and crossfall stations", () => {
  const design: CorridorDesign = { ...dale,
    widths: [{ stationMm: 1100000, leftMm: 2000, rightMm: 3000 }, { stationMm: 1110000, leftMm: 4700, rightMm: 4000 }],
    offsets: [target("North", "left", [1100500, 3200], [1105500, 3500]), target("Free", undefined, [1106000, -4300])],
    superelevation: [{ stationMm: 1080000, leftPct: -2, rightPct: -2 }, { stationMm: 1320000, leftPct: -4, rightPct: -4 }],
    criteria: { maxLeftTaperPct: 4, maxRightTaperPct: 9, minRadiusMm: 0, minSagK: 0, minCrestK: 0,
      maxGradePct: 100, maxCrossfallPct: 100, maxRunoffPct: 100, maxKinkDeg: 90 } };
  expect(corridorWidthsAt(design, 1103000)).toMatchObject({ leftMm: 3350, rightMm: 3300 });
  expect(corridorWidthsAt({ ...design, offsets: [] }, 1103000)).toMatchObject({ leftMm: 2810, rightMm: 3300 });
  expect(designChecks(design)).toMatchObject([{ kind: "rightTaper", stationMm: 1100000, actual: 10 },
    { kind: "leftTaper", stationMm: 1100500, actual: 6 }]);
  const g = buildCorridor(design);
  const row = g.sections.find(r => r.stationMm === 1105500);
  const edge = offsetAlignments(design, g).find(o => o.name === "North")?.points.find(p => p.stationMm === 1105500);
  expect(edge?.y).toBeCloseTo(3500);
  expect(edge?.z).toBeCloseTo(row?.points.at(-1)?.z ?? NaN, 7);
  expect(offsetAlignments(design, g).at(-1)?.points[0]?.y).toBeCloseTo(-4300);
});

it("retains controlled offsets through station shifts, axis extension and local and grid LandXML", () => {
  const startStationMm = 1000.0001239;
  const design = updateAlignment({ ...dale, offsets: [target("A & B", "right", [1080000, -3800], [1320000, -4100])] }, {
    startStationMm, alignment: [{ xMm: 0, yMm: 0 }, { xMm: 260000, yMm: 0 }],
  });
  expect(design.offsets?.[0]?.controls[0]?.stationMm).toBeCloseTo(startStationMm, 7);
  expect(design.offsets?.[0]?.controls[1]?.stationMm).toBeCloseTo(startStationMm + 260000, 7);
  const site = { ...DEFAULT_SITE, trueNorthDeg: 20, crs: { crsCode: "EPSG:27700", gridScaleFactor: .9996 } };
  const project = designsFromLandXml(designsLandXml([design], { site }), dale, { site }).choices[0]?.design;
  const local = corridorFromLandXml(corridorLandXml(design), dale);
  for (const d of [project, local]) {
    if (!d) throw new Error("Missing imported road.");
    expect(d.offsets?.[0]).toMatchObject({ pointControl: "right", name: "A & B" });
    expect(corridorWidthsAt(d, 131000).rightMm).toBeCloseTo(3950);
  }
});

it("rejects duplicate targets, ambiguous names, wrong-side, zero and out-of-range controls", () => {
  const left = target("One", "left", [1100000, 3400]);
  const check = (...offsets: NonNullable<CorridorDesign["offsets"]>) => () => buildCorridor({ ...dale, offsets });
  expect(check(left, target("Two", "left", [1110000, 3500]))).toThrow(/one horizontal target/);
  expect(check(left, target("one", undefined, [1110000, 1200]))).toThrow(/unique/);
  expect(() => buildCorridor({ ...dale, openings: [{ side: "left", fromMm: 1181600, toMm: 1209600 }],
    offsets: [left, target("One 1", undefined, [1110000, 1200])] })).toThrow(/unique/);
  expect(check(target("Right edge", "left", [1110000, 1200]))).toThrow(/unique/);
  expect(check(target("East", "right", [1110000, 1200]))).toThrow(/negative/);
  expect(check(target("West", "left", [1110000, 0]))).toThrow(/positive/);
  expect(check(target("West", "left", [1330000, 4500]))).toThrow(/within/);
  const kink = target("West", "left", [11200, 3400], [25000, 3000]);
  expect(() => solveCorridorConnection(dale, { ...mill, widths: undefined, offsets: [kink] })).toThrow(/taper break/);
});

it("keeps both Mill Lane footway courses valid at the close width break and moves the return detail with the host", () => {
  const main = commit(syntheticSiteModel("mill-linked-paving"), corridorCommand("dale", "lvl-site", dale));
  const before = commit(main, corridorCommand("mill", "lvl-site", mill));
  const host = before.elements.mill;
  if (!host) throw new Error("Missing Mill Lane.");
  const original = readCorridor(host);
  const changed = commit(before, corridorCommand("mill", "lvl-site", {
    ...original.design, junction: { ...junction, leftRadiusMm: 15000 },
  }, original.version));
  for (const head of [before, changed]) {
    const road = readCorridor(head.elements.mill).design;
    for (const side of ["left", "right"] as const) {
      const parts = linkedPaving({ kind: "course", side, zone: "approach", toMm: 45008.741,
        widthMm: 2850, depthMm: 25, coverMm: 0, crossfall: .02 }, road, buildCorridor(road));
      expect(parts.length).toBeGreaterThan(0);
      expect(parts.every(p => p.geometry.volumeM3 > 0)).toBe(true);
    }
  }
  const part = detailRecord(host, "return-walk", "Return footway", { kind: "course", side: "left",
    zone: "return", widthMm: 2850, depthMm: 25, coverMm: 0, crossfall: .02 }, "synthetic");
  const shape = (head: typeof before) => DETAIL_KIND.solid?.(part, { elements: head.elements, floorMm: 0, whole: true });
  const a = shape(before), b = shape(changed);
  expect(a?.form).toBe("mesh");
  expect(b?.form).toBe("mesh");
  expect(a).not.toEqual(b);
});

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, TemplateTarget } from "../src/corridor-types";
import { buildCorridor, corridorSectionAt, corridorWidthsAt } from "../src/corridor-geometry";
import { resolveJunctions } from "../src/junction";
import { offsetAlignments } from "../src/offset-alignments";
import { surfaceCentre } from "../src/target-links";
import { kerbStrips } from "../src/kerb-solids";
import { designChecks } from "../src/design-checks";

const offset = (name: string, ...data: [number, number][]) =>
  ({ name, controls: data.map(([stationMm, offsetMm]) => ({ stationMm, offsetMm })) });
const vertical = (mode: "relative" | "absolute", ...data: [number, number][]) =>
  ({ mode, controls: data.map(([stationMm, levelMm]) => ({ stationMm, levelMm })) });
const template = (targets: Record<number, TemplateTarget> = {}, offsets = [-3500, -2000, 0, 2000, 3500]) =>
  offsets.map((offsetMm, i) => ({ offsetMm, deltaMm: -.02 * Math.abs(offsetMm), ...(targets[i] ? { target: targets[i] } : {}) }));

const d: CorridorDesign = {
  name: "Dale Road", startStationMm: 100000, intervalMm: 5000, depthMm: 475,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 100000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 200000, elevationMm: 2000 }],
  kerb: { widthMm: 150, upstandMm: 125 },
  template: template(),
  offsets: [offset("Crown", [100000, 250]), offset("Shoulder", [111000, 2000], [123000, 2600])],
};

it("targets separate interior points, samples every knot and keeps the authored axis", () => {
  const road = { ...d, template: template({
    1: { vertical: vertical("relative", [111000, -40], [123000, -200]) },
    2: { horizontal: "Crown", vertical: vertical("absolute", [110000, 1150], [124000, 1350]) },
    3: { horizontal: "Shoulder" },
  }) };
  const row = corridorSectionAt(road, 117000);
  expect(row.axis).toEqual({ x: 17000, y: 0, z: 1170 });
  expect(row.points.map(p => p.offsetMm)).toEqual([-3500, -2000, 250, 2300, 3500]);
  expect(row.points.map(p => p.z)).toEqual([1100, 1050, 1250, 1130, 1100]);
  const g = buildCorridor(road);
  expect(g.sections.map(s => s.stationMm)).toEqual(expect.arrayContaining([110000, 111000, 123000, 124000]));
  for (const sample of g.sections) expect(corridorSectionAt(road, sample.stationMm)).toEqual(sample);
  expect(g.sections[0]?.points[2]).toMatchObject({ y: 250, z: 1150 });
  expect(g.sections.at(-1)?.points[3]).toMatchObject({ y: 2600, z: 1960 });
  expect(offsetAlignments(road, g).find(p => p.name === "Crown")?.points.at(-1)).toMatchObject({ y: 250, z: 1350 });
  expect(g.planAreaM2).toBeCloseTo(700);
  expect(g.surfaceAreaM2).toBeGreaterThan(buildCorridor(d).surfaceAreaM2);
  const raised = { ...road, profile: road.profile.map(p => ({ ...p, elevationMm: p.elevationMm + 450 })) };
  expect(corridorSectionAt(raised, 117000).points.map(p => p.z)).toEqual([1550, 1500, 1250, 1580, 1550]);
});

it("handles independent edge targets and restores saved half widths when released", () => {
  const road = { ...d, widths: [{ stationMm: 100000, leftMm: 3750, rightMm: 3500 }],
    offsets: [offset("Verge", [100000, 4000], [200000, 5000])], template: template({
      0: { vertical: vertical("absolute", [100000, 965]) },
      4: { horizontal: "Verge", vertical: vertical("relative", [100000, -110]) },
    }) };
  const g = buildCorridor(road);
  expect(corridorWidthsAt(road, 150000)).toEqual({ stationMm: 150000, leftMm: 4500, rightMm: 3500 });
  const row = corridorSectionAt(road, 150000);
  expect(row.points[0]).toMatchObject({ y: -3500, z: 965 });
  expect(row.points[4]).toMatchObject({ y: 4500, z: 1390 });
  expect(offsetAlignments(road, g).filter(x => x.name === "Verge")).toHaveLength(1);
  expect(kerbStrips(road, g)).toHaveLength(2);
  const released = { ...road, template: template() };
  expect(corridorSectionAt(released, 150000).points[4]).toMatchObject({ y: 3750, z: 1425 });
  expect(corridorSectionAt({ ...road, template: template({ 4: { horizontal: "Verge" } }) }, 150000)
    .points[4]).toMatchObject({ y: 4500, z: 1410 });
});

it("keeps a watertight mouth and eases the crown back onto its independent targets", () => {
  const parent = { ...d, template: template({ 2: { horizontal: "Crown", vertical: vertical("relative", [100000, 30]) },
    4: { vertical: vertical("absolute", [100000, 900], [200000, 1700]) } }) };
  const child: CorridorDesign = {
    ...d, name: "Mill Lane", startStationMm: 0, intervalMm: 500,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 0, yMm: 60000 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 60000, elevationMm: 1500 }],
    offsets: [offset("Crown", [0, 250]), offset("Left", [0, 3800])],
    template: template({ 2: { horizontal: "Crown", vertical: vertical("relative", [0, 75]) },
      4: { horizontal: "Left", vertical: vertical("relative", [0, -85]) } }),
    junction: { mainId: "through", side: "left", leftRadiusMm: 15000, rightRadiusMm: 6200, stationMm: 150000 },
  };
  const family = resolveJunctions([{ id: "through", design: parent }], "branch", child);
  const main = family.get("through"), side = family.get("branch");
  if (!main || !side) throw new Error("Missing test roads.");
  const mainRow = corridorSectionAt(main, 150000);
  expect(side.profile[0]?.elevationMm).toBeCloseTo(surfaceCentre(mainRow).z, 7);
  expect(side.profile[0]?.elevationMm).not.toEqual(mainRow.axis?.z);
  expect(side.alignment[0]).toMatchObject({ xMm: 50000, yMm: 0 });
  expect(main.openings?.[0]?.fromMm).toBeCloseTo(131200);
  const g = buildCorridor(side);
  const mouth = g.sections[0];
  if (!mouth) throw new Error("Missing mouth.");
  for (const point of mouth.points) {
    const match = corridorSectionAt(main, 100000 + point.x).points.at(-1);
    expect(match?.y).toBeCloseTo(point.y, 7);
    expect(match?.z).toBeCloseTo(point.z, 7);
  }
  expect(mouth.points[2]).toMatchObject({ offsetMm: 0, z: 1300 });
  for (const [s, t] of [[3500, 0], [6600, .5], [9700, 1], [26000, 1]] as const) {
    const r = corridorSectionAt(side, s);
    expect(r.points[2]?.offsetMm).toBeCloseTo(250 * t, 6);
    expect(r.points[2]?.z).toBeCloseTo((r.axis?.z ?? NaN) + 75 * t, 6);
  }
  const end = corridorSectionAt(side, 18500);
  expect(end.points[4]?.z).toBeCloseTo((end.axis?.z ?? NaN) - 85);
  expect(offsetAlignments(side, g).find(o => o.name === "Crown")?.points[0]?.x).toBeCloseTo(50000);
  expect(kerbStrips(side, g)).toHaveLength(2);
});

it("rejects missing, conflicting, out-of-range and crossing targets", () => {
  const solve = (values: Record<number, TemplateTarget>, offsets = d.offsets) =>
    () => buildCorridor({ ...d, template: template(values), offsets });
  expect(solve({ 2: { horizontal: "Unknown" } })).toThrow(/Missing horizontal target/);
  expect(solve({ 2: { horizontal: "Crown" }, 3: { horizontal: "Crown" } })).toThrow(/separate/);
  expect(solve({ 2: { horizontal: "Crown" } }, [offset("Crown", [100000, 0]), offset("crown", [100000, 50])])).toThrow(/unique/);
  expect(solve({ 2: { vertical: vertical("relative", [100000, 70], [100000, 120]) } })).toThrow(/increasing/);
  expect(solve({ 2: { vertical: vertical("absolute", [210000, 70]) } })).toThrow(/within/);
  expect(solve({ 2: { horizontal: "Shoulder" } })).toThrow(/cross or coincide/);
  expect(solve({ 4: { horizontal: "Shoulder" } }, [
    offset("Shoulder", [100000, 3800]), { ...offset("Other", [100000, 3700]), pointControl: "left" },
  ])).toThrow(/only one horizontal target/);
});

it("checks the solved crossfall and relative gradient when the crown changes", () => {
  const criteria = { minRadiusMm: 0, maxGradePct: 5, minCrestK: 0, minSagK: 0,
    maxCrossfallPct: 5, maxRunoffPct: 1, maxKinkDeg: 45 };
  const checks = designChecks({ ...d, criteria, template: template({
    2: { vertical: vertical("relative", [101000, 0], [102000, 120]) },
  }) });
  expect(checks.filter(c => c.kind === "crossfall").map(c => c.actual)).toEqual([8, 8]);
  expect(checks).toContainEqual(expect.objectContaining({ kind: "runoff", stationMm: 101000, actual: 12 }));
});

it.each([0, 2])("targets the edge on the axis of a one-sided template (vertex %i)", i => {
  const sign = i === 0 ? -1 : 1;
  const road = { ...d, offsets: [offset("Inner", [100000, 0], [200000, sign * 500])],
    template: template({ [i]: { horizontal: "Inner", vertical: vertical("relative", [100000, 50]) } },
      i === 0 ? [0, 1500, 3000] : [-3000, -1500, 0]) };
  const g = buildCorridor(road);
  expect(corridorSectionAt(road, 150000).points[i]).toMatchObject({ y: sign * 250, z: 1550 });
  expect(g.planAreaM2).toBeCloseTo(325);
});

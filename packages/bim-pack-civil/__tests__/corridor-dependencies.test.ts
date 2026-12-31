/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { asElementId, type ModelState } from "@permitzip/bim-kernel";
import { updateAlignment } from "../src/alignment-design";
import { civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { buildCorridor } from "../src/corridor-geometry";
import { corridorCommand, listCorridors, readCorridor } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import { resolveJunctions } from "../src/junction";
import { kerbStrips } from "../src/kerb-solids";
import { roadNetwork } from "../src/road-network";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const level = "lvl-site";
const junction = (mainId: string, stationMm: number, side: "left" | "right" = "left") =>
  ({ mainId, stationMm, side, leftRadiusMm: 6000, rightRadiusMm: 6000 });
function road(name: string, length: number, width: number, tie?: CorridorDesign["junction"]): CorridorDesign {
  return {
    name, startStationMm: 0, intervalMm: 2000, depthMm: 450,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: length, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: length, elevationMm: length * .02 }],
    template: [-width, 0, width].map(offsetMm => ({ offsetMm, deltaMm: offsetMm ? -.025 * Math.abs(offsetMm) : 0 })),
    kerb: { widthMm: 150, upstandMm: 125 }, ...(tie ? { junction: tie } : {}),
  };
}
const main = road("Main", 100000, 4000);
const side = road("Branch", 60000, 3000, junction("main", 50000));
const spur = road("Spur", 40000, 2500, junction("side", 35000, "right"));
function fixture(nested = false) {
  const parent = commit(syntheticSiteModel("corridor-tree"), corridorCommand("main", level, main));
  const pair = commit(parent, corridorCommand("side", level, side));
  return nested ? commit(pair, corridorCommand("spur", level, spur)) : pair;
}
function edit(model: ModelState, id: string, patch: Partial<CorridorDesign>) {
  const current = listCorridors(model).find(r => r.id === id);
  if (!current) throw new Error("Missing test corridor.");
  return commit(model, corridorCommand(id, level, { ...current.design, ...patch }, current.version));
}

it("moves the existing edge PVI when the through alignment narrows and widens again", () => {
  const seed = fixture();
  const profile = readCorridor(seed.elements.side).design.profile.map((p, i) => i === 1 ? { ...p, curveLengthMm: 0 } : p);
  const pair = edit(seed, "side", { profile });
  const narrowed = edit(pair, "main", { widths: [{ stationMm: 0, leftMm: 3500, rightMm: 4000 }] });
  const pvis = readCorridor(narrowed.elements.side).design.profile;
  expect(pvis.map(p => p.stationMm)).toEqual([0, 3500, 60000]);
  expect(pvis[1]?.elevationMm).toBeCloseTo(912.5, 8);
  expect(pvis[1]?.curveLengthMm).toBe(0);
  const restored = edit(narrowed, "main", { widths: undefined });
  expect(readCorridor(restored.elements.side).design.profile).toEqual(readCorridor(pair.elements.side).design.profile);
});

it("rebuilds descendants after a rotated alignment and raised profile, and keeps nested cuts on reload", () => {
  const initial = fixture(true);
  const changed = {
    alignment: [{ xMm: 1000, yMm: 2000 }, { xMm: 1000, yMm: 102000 }],
    profile: main.profile.map(p => ({ ...p, elevationMm: p.elevationMm + 500 })),
  };
  const preview = resolveJunctions(listCorridors(initial), "main", { ...main, ...changed });
  const updated = edit(initial, "main", changed);
  expect(updated.revision).toBe(initial.revision + 1);
  const saved = readCivilProject(civilProjectJson(updated), "rotated.json");
  for (const r of listCorridors(saved)) {
    expect(r.design).toEqual(preview.get(r.id));
    expect(r.version).toBeGreaterThan(readCorridor(initial.elements[asElementId(r.id)]).version);
  }
  const branch = readCorridor(saved.elements.side).design;
  expect(branch.openings?.[0]).toMatchObject({ fromMm: 26500, toMm: 43500, side: "right" });
  expect(kerbStrips(branch, buildCorridor(branch))).toHaveLength(3);
  const end = readCorridor(saved.elements.spur).design;
  expect(end.alignment[0]?.xMm).toBeCloseTo(-34000, 6);
  expect(end.alignment[0]?.yMm).toBeCloseTo(52000, 6);
  expect(end.alignment[1]?.yMm).toBeCloseTo(92000, 6);
  // Branch starts at 1500 mm and meets the main edge at 1400 mm. Its far end is 1200 mm.
  expect(end.profile[0]?.elevationMm).toBeCloseTo(1400 - 200 * 31 / 56, 8);
  expect(end.tie?.levelMm).toBeCloseTo(1400 - 200 * 31 / 56 - 75, 8);
  expect(roadNetwork(updated).notRead).toEqual([]);
});

it("retains upstream tangencies while editing a downstream radius, and heals cuts on detach", () => {
  const initial = fixture(true);
  const updated = edit(initial, "spur", { junction: { ...junction("side", 35000, "right"), leftRadiusMm: 9000 } });
  expect(readCorridor(updated.elements.main)).toEqual(readCorridor(initial.elements.main));
  const branch = readCorridor(updated.elements.side).design;
  expect(branch.tie).toEqual(readCorridor(initial.elements.side).design.tie);
  expect(branch.openings?.[0]).toMatchObject({ fromMm: 26500, toMm: 46500 });
  const detached = edit(updated, "side", { junction: undefined });
  expect(readCorridor(detached.elements.main).design.openings).toBeUndefined();
  expect(readCorridor(detached.elements.side).design.openings).toEqual(branch.openings);
  expect(readCorridor(detached.elements.side).design.tie).toBeUndefined();
  const free = edit(detached, "spur", { junction: undefined });
  expect(readCorridor(free.elements.side).design.openings).toBeUndefined();
});

it("refuses dependency cycles, missing parents and downstream openings in an upstream return", () => {
  const model = fixture(true);
  expect(() => edit(model, "main", { junction: junction("spur", 18000) })).toThrow(/cycle/i);
  expect(() => edit(model, "side", { junction: junction("missing", 35000) })).toThrow(/missing/i);
  expect(() => edit(model, "spur", { junction: junction("side", 16500) })).toThrow(/clear of.*return/i);
  expect(readCorridor(model.elements.spur).design.junction).toEqual(spur.junction);
});

it("uses named edge controls to size each opening and to position the next tie", () => {
  const model = fixture(true);
  const controlled = edit(model, "side", { offsets: [
    { name: "Outside", pointControl: "right", controls: [{ stationMm: 0, offsetMm: -3700 }] },
  ] });
  expect(readCorridor(controlled.elements.main).design.openings?.[0]).toMatchObject({ fromMm: 41000, toMm: 59700 });
  expect(readCorridor(controlled.elements.spur).design.tie?.setbackMm).toBeCloseTo(3700, 6);
  const opened = readCivilProject(civilProjectJson(controlled), "controlled.json");
  const moved = edit(opened, "side", { offsets: [
    { name: "Outside", pointControl: "right", controls: [{ stationMm: 0, offsetMm: -3150 }] },
  ] });
  expect(readCorridor(moved.elements.main).design.openings?.[0]?.toMm).toBeCloseTo(59150, 6);
  expect(readCorridor(moved.elements.spur).design.profile.map(p => p.stationMm)).toEqual([0, 3150, 40000]);
  const released = edit(moved, "side", { offsets: undefined });
  expect(readCorridor(released.elements.main).design.openings).toEqual(readCorridor(model.elements.main).design.openings);
  expect(readCorridor(released.elements.spur).design.tie).toEqual(readCorridor(model.elements.spur).design.tie);
});

it("refuses a point-control kink hidden between the mainline centre and return tangency", () => {
  const model = fixture();
  const controls = [{ stationMm: 52000, offsetMm: 4000 }, { stationMm: 53000, offsetMm: 4200 }, { stationMm: 54000, offsetMm: 4000 }];
  expect(() => edit(model, "main", { offsets: [{ name: "Widen", pointControl: "left", controls }] })).toThrow(/constant-width/);
  const independent = edit(model, "main", { offsets: [{ name: "Widen", controls }] });
  expect(readCorridor(independent.elements.side)).toEqual(readCorridor(model.elements.side));
});

it("moves a subtree to a different parent without retaining stale openings or cached tie data", () => {
  const extra = { ...main, name: "Parallel", alignment: main.alignment.map(p => ({ ...p, yMm: 100000 })) };
  const model = commit(fixture(true), corridorCommand("parallel", level, extra));
  const changed = edit(model, "side", { junction: junction("parallel", 40000),
    tie: { setbackMm: 1000, levelMm: 50000, grade: .15 }, openings: [] });
  expect(readCorridor(changed.elements.main).design.openings).toBeUndefined();
  expect(readCorridor(changed.elements.parallel).design.openings?.[0]).toMatchObject({ fromMm: 31000, toMm: 49000 });
  const moved = readCorridor(changed.elements.side).design;
  expect(moved.tie).toMatchObject({ levelMm: 700, setbackMm: 4000 });
  expect(moved.openings?.[0]).toMatchObject({ fromMm: 26500, toMm: 43500 });
  expect(readCorridor(changed.elements.spur).design.alignment[0]?.yMm).toBeCloseTo(135000, 8);
  const obsolete = { ...changed, elements: { ...changed.elements, spur: model.elements.spur } };
  expect(() => readCivilProject(JSON.stringify(obsolete), "stale.json")).toThrow(/inconsistent junction/i);
});

it("relabels only direct ties when the parent chainage origin changes", () => {
  const initial = fixture(true);
  const shifted = edit(initial, "main", updateAlignment(main, { startStationMm: 1000000 }));
  const saved = readCivilProject(civilProjectJson(shifted), "restationed.json");
  const branch = readCorridor(saved.elements.side).design;
  expect(branch.junction?.stationMm).toBe(1050000);
  expect(branch.alignment).toEqual(readCorridor(initial.elements.side).design.alignment);
  expect(readCorridor(saved.elements.main).design.openings?.[0]?.stationMm).toBe(1050000);
  expect(readCorridor(saved.elements.spur).design).toEqual(readCorridor(initial.elements.spur).design);
});

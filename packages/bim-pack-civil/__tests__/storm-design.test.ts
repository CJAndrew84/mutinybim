/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commandSchema, planCommit, withUpgradePolicy, type ModelState } from "@permitzip/bim-kernel";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { exampleSettings, generate, sourceFingerprint, type DrainageSettings } from "../src/drainage-planner";
import { EDIT_ALIGNMENT, readNativeAlignmentEdit } from "../src/native-alignment-edit";
import { readStormDesign, type StormDesignCommand } from "../src/storm-design";
import { stormId } from "../src/storm-design-records";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const level = "lvl-site";
const options = { ...exampleSettings, outlet: { ...exampleSettings.outlet, x: 425140 } };
const route = { Id: "Water", Kind: "Water", Diameter: .12, Points: [
  { x: 425038, y: 370040, z: 92 }, { x: 425038, y: 369960, z: 92 },
] };

function fixture() {
  const base = commit(syntheticSiteModel("highway-storm"), { type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } });
  const site = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const source = commit(site, { type: "civil.create_alignment", id: "guide", levelId: level, name: "Verge",
    startStationMm: 0, points: [{ x: 0, y: 3500 }, { x: 120000, y: 3500 }] });
  return commit(source, corridorCommand("road", level, {
    name: "Study road", startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [{ offsetMm: -3500, deltaMm: -70 }, { offsetMm: 0, deltaMm: 0 },
      { offsetMm: 3500, deltaMm: -70, target: { horizontalSource: { kind: "alignment", id: "guide" } } }],
  }));
}

function design(model: ModelState, settings: DrainageSettings = options): StormDesignCommand {
  return { type: "civil.design_storm", action: "apply", systemVersion: model.elements[stormId]?.version ?? 0,
    settings, utilities: [route], rank: 1, sourceFingerprint: sourceFingerprint(civilExchange(model)) };
}

const remove = (m: ModelState) => ({ type: "civil.design_storm", action: "remove", systemVersion: m.elements[stormId]?.version });
function network(m: ModelState) {
  const result = civilExchange(m).networks.find(n => n.id === stormId);
  if (!result) throw Error("Missing managed network.");
  return result;
}

test("creates, locks, reopens, replaces and removes one managed system without touching existing services", () => {
  const base = fixture(), before = civilExchange(base);
  const option = generate(before, options, [route])[0];
  const gully = option?.Nodes.find(n => n.Type === "Gully");
  if (!gully?.HostId || gully.ChainageM === undefined) throw Error("Expected a gully.");
  const settings = { ...options, overrides: [{ HostId: gully.HostId, ChainageM: gully.ChainageM, Side: gully.Side,
    Type: "Gully" as const, InvertLevel: gully.InvertLevel }] };
  const input = design(base, settings);
  const saved = readCivilProject(civilProjectJson(commit(base, input)), "review.json");
  const state = readStormDesign(saved);
  expect(state).toMatchObject({ settings, utilities: [route], rank: 1, stale: false, systemVersion: 1 });
  expect(state?.conflict).toBeUndefined();
  const net = network(saved);
  expect(net.nodes.length).toBe(net.pipes.length + 1);
  for (const pipe of net.pipes) {
    expect(pipe.start.z).toBeCloseTo((pipe.startInvertM ?? 0) + pipe.diameterM / 2, 6);
    expect(pipe.end.z).toBeCloseTo((pipe.endInvertM ?? 0) + pipe.diameterM / 2, 6);
  }
  const inlet = net.nodes.find(n => n.name === gully.Id);
  const part = inlet && saved.elements[inlet.id];
  expect(part?.kind === "part" && part.values["civil.sump_elevation_mm"]).toBeCloseTo((gully.InvertLevel - .25 - 100) * 1000, 2);
  expect(() => commit(saved, input)).toThrow(/changed/);
  const shorter = commit(saved, design(saved, { ...options, spacing: 44 }));
  expect(network(shorter).nodes.length).toBeLessThan(net.nodes.length);
  expect(readStormDesign(shorter)?.systemVersion).toBe(2);
  expect(() => commit(shorter, remove(saved))).toThrow(/changed/);
  const clean = commit(shorter, remove(shorter));
  expect(readStormDesign(clean)).toBeUndefined();
  expect(civilExchange(clean).networks).toEqual(before.networks);
  expect(Object.keys(clean.elements).sort()).toEqual(Object.keys(base.elements).sort());
});

test("regenerates on a linked alignment and template edit, rejects a stale proposal and preserves independently edited parts", () => {
  const base = fixture();
  const first = commit(base, design(base));
  const guide = readNativeAlignmentEdit(first, "guide");
  const moved = commit(first, { ...guide, type: EDIT_ALIGNMENT, points: guide.points.map(p => ({ ...p, y: 4200 })) });
  expect(readStormDesign(moved)).toMatchObject({ systemVersion: 2, stale: false, sourceFingerprint: sourceFingerprint(civilExchange(moved)) });
  expect(Math.max(...network(moved).nodes.map(n => n.y))).toBeGreaterThan(Math.max(...network(first).nodes.map(n => n.y)));
  expect(() => commit(moved, { ...design(first), systemVersion: 2 })).toThrow(/roads or utility/);
  const road = readCorridor(moved.elements.road);
  const edit = corridorCommand("road", level, { ...road.design,
    template: road.design.template.map(p => p.offsetMm < 0 ? { ...p, deltaMm: -140 } : p) }, road.version);
  const changed = commit(moved, edit);
  expect(readStormDesign(changed)).toMatchObject({ systemVersion: 3, stale: false });
  const id = network(moved).nodes[0]?.id;
  if (!id) throw Error("Expected a structure.");
  const tweaked = commit(moved, { type: "set_element_values", elementIds: [id], values: { "civil.rim_elevation": 230 } });
  expect(readStormDesign(tweaked)?.conflict).toMatch(/edited/);
  expect(() => commit(tweaked, remove(tweaked))).toThrow(/edited/);
  expect(() => commit(tweaked, design(tweaked))).toThrow(/edited/);
  const retained = commit(tweaked, edit);
  expect(readStormDesign(retained)).toMatchObject({ stale: true, systemVersion: 2 });
  expect(retained.elements[id]).toEqual(tweaked.elements[id]);
});

test("does not claim another system or shared parts, and undo restores the original network", () => {
  const base = fixture(), applied = commit(base, design(base));
  const actor = { id: "agent:test", name: "Test", kind: "agent" as const };
  const removed = withUpgradePolicy(() => true, () => planCommit(applied, [], {
    baseRevision: applied.revision, idempotencyKey: "remove-1", actor, command: commandSchema.parse(remove(applied)),
  }));
  if (!removed.ok) throw Error(removed.error.message);
  const undone = withUpgradePolicy(() => true, () => planCommit(removed.model, [], {
    baseRevision: removed.model.revision, idempotencyKey: "undo-1", actor, command: { type: "undo", revision: removed.model.revision },
  }, undefined, [removed.changeset]));
  if (!undone.ok) throw Error(undone.error.message);
  expect(network(undone.model).pipes).toEqual(network(applied).pipes);
  expect(readStormDesign(undone.model)?.conflict).toBeUndefined();
  const first = network(applied).nodes[0]?.id;
  const original = applied.elements.I1;
  const inlet = first && applied.elements[first];
  if (original?.kind !== "part" || !inlet || inlet.kind !== "part") throw Error("Missing test structure.");
  const shared = { ...applied, elements: { ...applied.elements, I1: { ...original, typeId: inlet.typeId } } };
  expect(() => commit(shared, remove(shared))).toThrow(/uses the highway drainage/);
  const foreign = { ...base, elements: { ...base.elements, [inlet.id]: inlet } };
  expect(() => commit(foreign, design(foreign))).toThrow(/another element/);
});

test("preserves the prior solution when the road drops below its fixed outlet and can deliberately refresh it", () => {
  const base = fixture();
  const saved = commit(base, design(base));
  const prior = network(saved);
  const road = readCorridor(saved.elements.road);
  const deep = { ...road.design, profile: road.design.profile.map(v => ({ ...v, elevationMm: v.elevationMm - 5000 })) };
  const moved = commit(saved, corridorCommand("road", level, deep, road.version));
  expect(readStormDesign(moved)).toMatchObject({ stale: true, systemVersion: 1 });
  expect(network(moved)).toEqual(prior);
  const refresh = design(moved, { ...options, outlet: { ...options.outlet, z: 91.65, rim: 94.35 } });
  const updated = commit(moved, refresh);
  expect(readStormDesign(updated)).toMatchObject({ stale: false, systemVersion: 2 });
  expect(network(updated).nodes).not.toEqual(prior.nodes);
  const site = commit(updated, { type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425001000, northSouth: 370000000, elevation: 100000 } });
  expect(readStormDesign(site)?.stale).toBe(true);
  expect(() => commit(site, design(updated))).toThrow(/roads or utility/);
});

test("cross-engine roundoff on a solved section is stable and a millimetre edit invalidates the proposal", () => {
  const road = civilExchange(fixture());
  const stamp = sourceFingerprint(road);
  const q = road.corridors[0]?.sections[0]?.points[0];
  if (!q) throw Error("Expected a solved section.");
  Object.assign(q, { z: q.z + 1e-11 });
  expect(sourceFingerprint(road)).toBe(stamp);
  Object.assign(q, { z: q.z + .001 });
  expect(sourceFingerprint(road)).not.toBe(stamp);
});

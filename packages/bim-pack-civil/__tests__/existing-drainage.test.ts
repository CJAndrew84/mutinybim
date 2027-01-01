/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import type { ModelState } from "@permitzip/bim-kernel";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { corridorCommand } from "../src/corridor-model";
import {
  exampleSettings, generate, roadCatchments, sourceFingerprint, type DrainageSettings,
} from "../src/drainage-planner";
import { estimateRoadAreas, generateHighwayDrainage, reviewExisting } from "../src/existing-drainage";
import { existingStudy, type ExistingNetwork, type ExistingStudy } from "../src/existing-types";
import { EDIT_ALIGNMENT, readNativeAlignmentEdit } from "../src/native-alignment-edit";
import { readStormDesign, type StormDesignCommand } from "../src/storm-design";
import { stormId } from "../src/storm-design-records";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const levelId = "lvl-site";
const options = { ...exampleSettings, outlet: { ...exampleSettings.outlet, x: 425140 } };
const service = { Id: "Water", Kind: "Water", Diameter: 0.15,
  Points: [{ x: 425030, y: 369980, z: 92 }, { x: 425030, y: 370020, z: 92 }] };

function fixture() {
  const base = commit(syntheticSiteModel("existing-drainage"), { type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } });
  const site = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const verge = commit(site, { type: "civil.create_alignment", id: "guide", levelId, name: "Verge",
    startStationMm: 0, points: [{ x: 0, y: 3500 }, { x: 120000, y: 3500 }] });
  const model = commit(verge, corridorCommand("road", levelId, {
    name: "Study road", startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [{ offsetMm: -3500, deltaMm: -70 }, { offsetMm: 0, deltaMm: 0 },
      { offsetMm: 3500, deltaMm: -70, target: { horizontalSource: { kind: "alignment", id: "guide" } } }],
  }));
  const road = civilExchange(model);
  const g = roadCatchments(road, options).find(q => q.side === "Left" && q.area > 0);
  if (!g) throw Error("Missing left channel catchment.");
  // One local gully to its own boundary, plus a separate downstream main
  // able to receive a new connection. Both have independent off-site loads.
  const network: ExistingNetwork = {
    name: "Survey", source: "Synthetic", crs: "EPSG:27700", verticalDatum: "Newlyn",
    nodes: [
      { id: "G", kind: "Gully", x: g.x, y: g.y, rim: g.z, invert: g.z - 1.5, areaM2: 30, offsiteLps: 1 },
      { id: "B", kind: "Manhole", x: g.x, y: g.y + 12, rim: g.z, invert: g.z - 1.8, boundary: true, limitLps: 100 },
      { id: "H", kind: "Manhole", x: 425140, y: 370008, rim: 99.35, invert: 96.65, offsiteLps: 2 },
      { id: "O", kind: "Outfall", x: 425170, y: 370008, rim: 99, invert: 96.35, limitLps: 100 },
    ],
    pipes: [
      { id: "L", from: "G", to: "B", diameter: 0.225, us: g.z - 1.5, ds: g.z - 1.8 },
      { id: "P", from: "H", to: "O", diameter: 0.45, us: 96.65, ds: 96.35 },
    ],
  };
  const study: ExistingStudy = { ...existingStudy(network), strategy: "connect", connection: "H", replaceRoad: true,
    decisions: [{ id: "G", action: "Reuse", note: "Keep this grate and local lateral" }] };
  return { model, road, g, network, study, settings: { ...options, existing: study } };
}

function apply(model: ModelState, settings: DrainageSettings): StormDesignCommand {
  return { type: "civil.design_storm", action: "apply", settings, rank: 1, utilities: [service],
    systemVersion: model.elements[stormId]?.version ?? 0, sourceFingerprint: sourceFingerprint(civilExchange(model)) };
}
function widen(model: ModelState, y: number) {
  const edit = readNativeAlignmentEdit(model, "guide");
  return commit(model, { ...edit, type: EDIT_ALIGNMENT, points: edit.points.map(q => ({ ...q, y })) });
}
function managed(model: ModelState) {
  const network = civilExchange(model).networks.find(n => n.id === stormId);
  if (!network) throw Error("Missing managed network.");
  return network;
}

test("no survey preserves the original generator and estimated road areas do not alter measured catchments", () => {
  const { road, network, settings } = fixture();
  expect(generateHighwayDrainage(road, options, [service])).toEqual(generate(road, options, [service]));
  const estimated = estimateRoadAreas(road, network);
  expect(estimated.nodes[0]?.areaM2).toBeCloseTo(840);
  expect(network.nodes[0]?.areaM2).toBe(30);
  expect(reviewExisting(road, settings)).toMatchObject({ area: 30, proposedArea: 840 });
  expect(() => estimateRoadAreas(road, { ...network, verticalDatum: "Local" })).toThrow(/datum/);
});

test("ranks mixed layouts and routes each replaced catchment and independent off-site load exactly once", () => {
  const { road, g, settings } = fixture();
  const choices = generateHighwayDrainage(road, settings, [service]);
  const best = choices[0], a = best?.Assessment;
  if (!best || !a) throw Error("Missing assessment.");
  expect(a.blocked).toEqual([]);
  expect(a.compared).toBe(choices.length);
  expect(a.path).toEqual(["H", "P", "O"]);
  expect(a.reused).toHaveLength(1);
  expect(a.reused[0]).toMatchObject({ id: "G", areaM2: g.area, side: "Left" });
  expect(best.Nodes.some(n => n.Type === "Gully" && n.Side === g.side && n.ChainageM === g.stationM)).toBe(false);
  expect(a.proposedArea).toBeCloseTo(840);
  expect(best.Summary.area).toBeCloseTo(840 - g.area);
  expect(a.hydraulics.existing).toBeCloseTo(3.45);
  expect(a.hydraulics.removed).toBeCloseTo(0.45);
  expect(a.hydraulics.proposed).toBeCloseTo(12.6);
  expect(a.hydraulics.combined).toBeCloseTo(15.6);
  expect(a.hydraulics.rows.find(r => r.id === "P")?.combined).toBeCloseTo(best.Summary.flow + 2);
  expect(a.hydraulics.rows.find(r => r.id === "L")?.combined).toBeCloseTo(g.area * 0.015 + 1);
  const { cost, carbon, excavation, newLength, reusedLength } = a.impact;
  expect(reusedLength).toBeCloseTo(42);
  expect(a.score).toBeCloseTo(cost / 100 + carbon / 20 + excavation + newLength - reusedLength);
  expect(choices.some(q => !q.Assessment?.reused.length && q.Assessment?.blocked.length)).toBe(true);
  expect(choices.map(q => q.Search.Rank)).toEqual(choices.map((_, i) => i + 1));
});

test("automatic search compares independent and tied outlets without adding separate discharge to the receiving main", () => {
  const { road, study } = fixture();
  const existing: ExistingStudy = { ...study, strategy: "auto", objective: "carbon", decisions: [], reuseGullies: false };
  const choices = generateHighwayDrainage(road, { ...options, existing });
  const separate = choices.find(q => !q.Assessment?.connection);
  if (!separate?.Assessment) throw Error("Missing independent outlet.");
  expect(separate.Assessment.separateLps).toBeCloseTo(12.6);
  expect(separate.Assessment.hydraulics.combined).toBeCloseTo(3);
  expect(choices.some(q => q.Assessment?.connection === "H")).toBe(true);
  for (const q of choices) {
    expect(q.Assessment?.score).toBe(q.Assessment?.impact.carbon);
    expect(q.Assessment?.reused).toEqual([]);
  }
});

test("refuses native application for a downstream overload or a decision referring to a missing asset", () => {
  const { model, network, study } = fixture();
  const limited = { ...network, nodes: network.nodes.map(n => n.id === "O" ? { ...n, limitLps: 5 } : n) };
  const overloaded = { ...options, existing: { ...study, network: limited } };
  expect(() => commit(model, apply(model, overloaded))).toThrow(/existing drainage assessment.*O.*discharge limit/i);
  const removed: ExistingStudy = { ...study, decisions: [{ id: "Lost", action: "Retain", note: "" }] };
  expect(() => commit(model, apply(model, { ...options, existing: removed }))).toThrow(/assessment.*Lost/i);
  expect(readStormDesign(model)).toBeUndefined();
});

test("retains survey decisions on reload and linked road regeneration, preserving the last good layout if a match is lost", () => {
  const { model, settings } = fixture();
  const saved = readCivilProject(civilProjectJson(commit(model, apply(model, settings))), "study.json");
  expect(readStormDesign(saved)).toMatchObject({ settings, stale: false, systemVersion: 1 });
  const wider = widen(saved, 4200);
  expect(readStormDesign(wider)).toMatchObject({ settings, stale: false, systemVersion: 2,
    sourceFingerprint: sourceFingerprint(civilExchange(wider)) });
  expect(managed(wider).nodes).not.toEqual(managed(saved).nodes);
  expect(() => commit(wider, { ...apply(saved, settings), systemVersion: 2 })).toThrow(/roads or utility/);
  const unmatched = widen(wider, 6500);
  expect(readStormDesign(unmatched)).toMatchObject({ settings, stale: true, systemVersion: 2 });
  expect(managed(unmatched)).toEqual(managed(wider));
  expect(() => commit(unmatched, apply(unmatched, settings))).toThrow(/assessment.*G/i);
});

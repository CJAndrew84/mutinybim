/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { TrackedReader } from "@permitzip/bim-kernel";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { corridorCommand } from "../src/corridor-model";
import { exampleSettings, sourceFingerprint, type DrainageJob } from "../src/drainage-planner";
import { writeIfc } from "../src/drainage-ifc";
import { generateHighwayDrainage } from "../src/existing-drainage";
import { existingStudy, type ExistingNetwork } from "../src/existing-types";
import { CIVIL_CLASS, CIVIL_PARAM } from "../src/ids";
import { readStormDesign } from "../src/storm-design";
import { nativeStorm, ownedStorm, recordFor, storedStorm, stormId } from "../src/storm-design-records";
import { diversionGeometry } from "../src/storm-diversion-records";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

// Pin the diversion independently of the option search. A highway ties into H,
// P bypasses a constraint via a new chamber, and Q stays entirely in the survey.
function fixture() {
  const base = commit(syntheticSiteModel("diversion-layout"), {
    type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
  });
  const site = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const model = commit(site, corridorCommand("road", "lvl-site", {
    name: "Study road", startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) / 50 })),
  }));
  const survey: ExistingNetwork = {
    name: "Study", source: "Synthetic", crs: "EPSG:27700", verticalDatum: "Newlyn",
    nodes: [
      { id: "H", kind: "Manhole", x: 425140, y: 370008, rim: 99.35, invert: 96.65, offsiteLps: 2 },
      { id: "T", kind: "Manhole", x: 425170, y: 370008, rim: 99.1, invert: 96.3, diameter: 1.05 },
      { id: "O", kind: "Outfall", x: 425200, y: 370008, rim: 99, invert: 96, limitLps: 100 },
    ],
    pipes: [
      { id: "P", from: "H", to: "T", diameter: .45, us: 96.65, ds: 96.35 },
      { id: "Q", from: "T", to: "O", diameter: .45, us: 96.3, ds: 96 },
    ],
  };
  const settings = { ...exampleSettings, existing: { ...existingStudy(survey), strategy: "connect" as const, connection: "H" } };
  const initial = generateHighwayDrainage(civilExchange(model), settings)[0];
  const downstream = survey.pipes[1];
  if (!initial || !downstream) throw Error("Missing test reach.");
  const job: DrainageJob = {
    ...initial, Settings: { ...settings, existing: { ...settings.existing, divert: true } },
    Diversions: {
      nodes: ["DV-P-MH1"], pipes: ["DV-P-P1", "DV-P-P2"], warnings: [], blocked: [],
      rows: [{ id: "P", kind: "Pipe", required: true, replacements: ["DV-P-P1", "DV-P-P2"],
        shift: 4, length: 31, reason: "Bypass", issues: [] }],
      network: {
        ...survey, nodes: [...survey.nodes, { id: "DV-P-MH1", kind: "Manhole", x: 425155, y: 370012, rim: 99.2, invert: 96.5 }],
        pipes: [
          { id: "DV-P-P1", from: "H", to: "DV-P-MH1", diameter: .45, outer: .52, n: .015, us: 96.65, ds: 96.5 },
          { id: "DV-P-P2", from: "DV-P-MH1", to: "T", diameter: .45, us: 96.5, ds: 96.35 },
          downstream,
        ],
      },
    },
  };
  return { model, job, initial, settings };
}

test("a shared receiving chamber links the proposal and diverted branch in native geometry and IFC", () => {
  const { job, initial } = fixture();
  expect(diversionGeometry(initial)).toBe(initial);
  const projected = diversionGeometry(job);
  expect(projected.Pipes).toHaveLength(initial.Pipes.length + 2);
  expect(projected.Nodes).toHaveLength(initial.Nodes.length + 2);
  const p = projected.Pipes.find(link => link.Id === "DV-P-P1");
  expect(p).toMatchObject({ USNode: "OF001", DSNode: "DV-P-MH1", OutsideDiameterM: .52 });
  expect(p?.FlowLps).toBeCloseTo(initial.Summary.flow + 2);
  expect(p?.CapacityLps).toBeGreaterThan(initial.Summary.flow + 2);
  expect(projected.Nodes.find(n => n.Id === "OF001")?.Type).toBe("Manhole");
  const ifc = writeIfc(projected);
  expect(ifc.match(/=IFCPIPESEGMENT\(/g)).toHaveLength(projected.Pipes.length);
  expect(ifc).toContain("DV-P-MH1");
  expect(ifc).toContain("DV-P-P2");
  expect(projected.Pipes.some(link => link.Id === "Q")).toBe(false);
});

test("one managed system preserves cut-chamber levels, ownership and provenance across a round trip", () => {
  const { model, job, settings } = fixture();
  const record = recordFor(job, "lvl-site", [], "abcd1234");
  const members = nativeStorm(new TrackedReader(model), record);
  const staged = { ...model, elements: { ...model.elements,
    ...Object.fromEntries([...members].map(([id, item]) => [id, { ...item, version: 1 }])) } };
  const saved = readCivilProject(civilProjectJson(staged), "diversion.json");
  const old = storedStorm(saved);
  if (!old) throw Error("Missing managed system.");
  expect(old.record.settings.existing?.divert).toBe(true);
  expect([...ownedStorm(new TrackedReader(saved), old.record).keys()]).toEqual([...members.keys()]);
  const managed = civilExchange(saved).networks.filter(system => system.id === stormId);
  expect(managed).toHaveLength(1);
  const pipe = [...members.values()].find(m => m.kind === "run_segment" && m.values?.["civil.pipe_name"] === "DV-P-P1");
  expect(pipe?.kind === "run_segment" && pipe.values).toMatchObject({
    "civil.diversion_source": "P", "civil.diversion_role": "Pipe", [CIVIL_PARAM.manningN]: .015,
    "civil.design_flow_lps": expect.closeTo(job.Summary.flow + 2), "civil.design_capacity_lps": expect.any(Number),
  });
  const end = [...members.values()].find(m => m.kind === "part" && m.values["civil.diversion_source"] === "T");
  if (end?.kind !== "part") throw Error("Missing interface chamber.");
  expect(end.classId).toBe(CIVIL_CLASS.manhole);
  expect(end.values).toMatchObject({ "civil.structure_kind": "manhole", "civil.diversion_role": "Interface",
    [CIVIL_PARAM.invertElevation]: -3700, [CIVIL_PARAM.rimElevation]: -900 });
  const locked = commit(saved, { type: "set_element_values", elementIds: [end.id], values: { "civil.rim_elevation": -500 } });
  const remove = { type: "civil.design_storm", action: "remove", systemVersion: 1 };
  expect(readStormDesign(locked)?.conflict).toMatch(/edited/);
  expect(() => commit(locked, remove)).toThrow(/edited/);
  const replaced = commit(saved, { type: "civil.design_storm", action: "apply", settings, utilities: [], rank: 1,
    sourceFingerprint: sourceFingerprint(civilExchange(saved)), systemVersion: 1 });
  expect(replaced.elements[end.id]).toBeUndefined();
  expect(civilExchange(commit(replaced, { ...remove, systemVersion: 2 })).networks).toEqual(civilExchange(model).networks);
  expect(civilExchange(commit(saved, remove)).networks).toEqual(civilExchange(model).networks);
});

test("applying a separate diversion through the Civil command preserves the survey and approved intervention", () => {
  const { model, settings } = fixture();
  const study = { ...settings.existing, strategy: "separate" as const, connection: undefined, divert: true,
    decisions: [{ id: "P", action: "Divert" as const, note: "Keep the existing chamber locations." }] };
  const design = { ...settings, outlet: { ...settings.outlet, x: 425140 }, existing: study };
  const command = { type: "civil.design_storm", action: "apply", settings: design, rank: 1, utilities: [],
    sourceFingerprint: sourceFingerprint(civilExchange(model)), systemVersion: 0 };
  const preview = generateHighwayDrainage(civilExchange(model), design)[0]?.Diversions;
  expect(preview?.blocked).toEqual([]);
  const row = preview?.rows.find(r => r.id === "P");
  expect(row?.flowLps).toBeCloseTo(2);
  expect(row?.capacityLps).toBeGreaterThan(2);
  const before = civilExchange(model).networks;
  const saved = readCivilProject(civilProjectJson(commit(model, command)), "diversion.json");
  const current = readStormDesign(saved);
  expect(current).toMatchObject({ stale: false, systemVersion: 1 });
  expect(current?.conflict).toBeUndefined();
  expect(current?.settings.existing?.decisions).toEqual(study.decisions);
  expect(current?.settings.existing?.network).toEqual(study.network);
  const metadata = storedStorm(saved)?.record.diversions;
  expect(metadata?.filter(m => m.role === "Pipe" && m.source === "P").length).toBeGreaterThan(1);
  const result = civilExchange(saved).networks;
  expect(result.filter(n => n.id !== stormId)).toEqual(before);
  expect(result.filter(n => n.id === stormId)).toHaveLength(1);
  const repeat = commit(saved, { ...command, systemVersion: 1 });
  expect(storedStorm(repeat)?.record.diversions).toEqual(metadata);
  const clean = commit(repeat, { type: "civil.design_storm", action: "remove", systemVersion: 2 });
  expect(Object.keys(clean.elements).sort()).toEqual(Object.keys(model.elements).sort());
});

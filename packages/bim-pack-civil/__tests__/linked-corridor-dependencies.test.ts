/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import type { ModelState } from "@permitzip/bim-kernel";
import { corridorCommand, listCorridors, readCorridor } from "../src/corridor-model";
import { corridorSectionAt } from "../src/corridor-geometry";
import { corridorTargetOptions } from "../src/target-sources";
import { type CorridorDesign, type TemplateTarget } from "../src/corridor-types";
import { EDIT_ALIGNMENT, readNativeAlignmentEdit } from "../src/native-alignment-edit";
import { civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const level = "lvl-site";
function road(name: string, yMm = 0, target?: TemplateTarget): CorridorDesign {
  return {
    name, startStationMm: 10000, depthMm: 400, intervalMm: 5000,
    alignment: [{ xMm: 0, yMm }, { xMm: 60000, yMm }],
    profile: [{ stationMm: 10000, elevationMm: 50 }, { stationMm: 70000, elevationMm: 650 }],
    template: [-3400, 0, 3400].map(offsetMm => ({ offsetMm, deltaMm: offsetMm ? -85 : 0, ...(!offsetMm && target ? { target } : {}) })),
  };
}
function save(model: ModelState, id: string, design: CorridorDesign) {
  return commit(model, corridorCommand(id, level, design, model.elements[id]?.version));
}
const get = (m: ModelState, id: string) => readCorridor(m.elements[id]);
const crown = (m: ModelState) => corridorSectionAt(get(m, "host").design, 35000).points[1];
const plan = { kind: "alignment", id: "guide", adjustMm: 50 } as const;
const terrain = { kind: "terrain", id: "survey", adjustMm: 35 } as const;
function tin(z: number, end = 65000) {
  return { type: "civil.build_grading_surface", id: "survey", levelId: level, name: "Survey", linearUnit: "m", featureLineIds: [],
    spotPoints: [-10000, end].flatMap(xMm => [-5000, 5000].map(yMm => ({ xMm, yMm, elevationMm: z + .02 * yMm }))) };
}

it("rebuilds a moving point at its new plan location on a revised model TIN and refuses lost coverage atomically", () => {
  const base = commit(syntheticSiteModel("linked-terrain"), tin(200));
  const guide = save(base, "guide", road("Guide", 200));
  const host = save(guide, "host", road("Host", 0, { horizontalSource: plan, verticalSource: terrain }));
  expect(crown(host)).toMatchObject({ x: 25000, y: 250, z: expect.closeTo(240, 6) });
  const moved = save(host, "guide", road("Guide", 500));
  expect(crown(moved)).toMatchObject({ y: 550, z: expect.closeTo(246, 6) });
  const raised = commit(moved, tin(350));
  expect(crown(raised)?.z).toBeCloseTo(396, 6);
  expect(get(raised, "host").version).toBe(get(host, "host").version + 2);
  expect(() => commit(raised, tin(350, 21000))).toThrow(/terrain|cover/i);
  expect(crown(readCivilProject(civilProjectJson(raised), "linked.json"))?.z).toBeCloseTo(396, 6);
});

it("solves native alignment geometry and elevations on an independent chainage and follows native edits", () => {
  const base = commit(syntheticSiteModel("linked-native"), { type: "civil.create_alignment", id: "guide",
    levelId: level, name: "Guide", startStationMm: 1000000, points: [{ x: 0, y: 200 }, { x: 60000, y: 200 }],
    profile: [{ stationMm: 1000000, elevationMm: 100 }, { stationMm: 1060000, elevationMm: 700 }] });
  const model = save(base, "host", road("Host", 0, { horizontalSource: plan, verticalSource: { ...plan, adjustMm: 125 } }));
  expect(crown(model)).toMatchObject({ y: 250, z: 475 });
  const edit = readNativeAlignmentEdit(model, "guide");
  const moved = commit(model, { ...edit, type: EDIT_ALIGNMENT, points: edit.points.map(p => ({ ...p, y: 600 })),
    profile: edit.profile.map(p => ({ ...p, elevationMm: p.elevationMm + 200 })) });
  expect(crown(moved)).toMatchObject({ y: 650, z: 675 });
  expect(get(moved, "host").version).toBe(get(model, "host").version + 1);
});

it("tracks shared imports by owner and stable ID, re-solves a replacement and prevents dangling links", () => {
  const make = (y: number): CorridorDesign => ({ ...road("Guide"), targetSources: [{ kind: "string", name: "Survey",
    id: "import:edge", points: [{ x: -500, y, z: 100 }, { x: 60500, y, z: 710 }] }] });
  const base = save(syntheticSiteModel("shared-survey"), "guide", make(150));
  const source = corridorTargetOptions(base, listCorridors(base), "host", road("Host")).find(s => s.kind === "string");
  if (!source) throw new Error("No reference string.");
  const host = save(base, "host", road("Host", 0, { horizontalSource: { id: source.id, kind: "string" } }));
  expect(crown(host)?.y).toBe(150);
  const revised = save(host, "guide", make(475));
  expect(crown(revised)?.y).toBe(475);
  expect(() => save(revised, "guide", road("Guide"))).toThrow(/missing.*target/i);
});

it("refuses cycles, missing IDs and fabricated snapshots while retaining both original designs", () => {
  const base = save(syntheticSiteModel("linked-chain"), "guide", road("Guide", 200));
  const fake = { ...road("Fake", 2000), kind: "alignment", id: "guide" };
  const host = save(base, "host", { ...road("Host", 0, { horizontalSource: plan }), targetSources: [
    { kind: "alignment", id: fake.id, name: fake.name, alignment: fake.alignment, profile: fake.profile, startStationMm: fake.startStationMm }] });
  expect(crown(host)?.y).toBe(250);
  expect(() => save(host, "guide", road("Guide", 0, { verticalSource: { ...plan, id: "host" } }))).toThrow(/cycle/);
  expect(() => save(host, "host", road("Host", 0, { horizontalSource: { ...plan, id: "nothing" } }))).toThrow(/missing/i);
  expect(crown(host)?.y).toBe(250);
});

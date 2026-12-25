/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { civilExchange, civilProjectJson, readCivilProject } from "../src/civil-exchange";
import { civilDxf, civilFieldCsv } from "../src/field-export";
import { updateAlignment } from "../src/alignment-design";
import { assemblyCsv, assemblySchedule } from "../src/assembly-exchange";
import { assemblyLibraryJson, readAssemblyLibrary } from "../src/assembly-library";
import { civilAssemblies, civilComponents } from "../src/assembly-catalog";
import { corridorCommand, listCorridors } from "../src/corridor-model";
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";

const road: CorridorDesign = {
  name: "Road", startStationMm: 100000, intervalMm: 1000, depthMm: 400,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 60000, yMm: 0, bulge: 0.12 }, { xMm: 120000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 0 }, { stationMm: 220000, elevationMm: 1200 }],
  template: [{ offsetMm: -3000, deltaMm: -60 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: -60 }],
  kerb: { widthMm: 175, upstandMm: 125 },
};
const base = updateAlignment(road, { startStationMm: 100000 });
test("every starter can regenerate on a curve, on either side, and measure its solids", () => {
  expect(civilComponents.length).toBeGreaterThan(15);
  expect(civilAssemblies.filter(a => a.components.length > 1).length).toBeGreaterThan(15);
  for (const definition of civilAssemblies) for (const side of ["left", "right"] as const) {
    const design = { ...base, assemblies: [{ id: "A", stationMm: 190000, side, definition }] };
    const rows = assemblySchedule(design, buildCorridor(design));
    expect(rows).toHaveLength(definition.components.length);
    expect(rows.every(r => r.planAreaM2 > 0 && r.volumeM3 > 0 && Number.isFinite(r.volumeM3))).toBe(true);
  }
});
test("library interchange enforces units, version, uniqueness and sizes", () => {
  const json = assemblyLibraryJson(civilAssemblies);
  expect(readAssemblyLibrary(json)).toEqual(civilAssemblies);
  for (const invalid of ["null", "{", json.replace('"mm"', '"m"'), json.replace('"version": 1', '"version": 2'), " ".repeat(2097153)])
    expect(() => readAssemblyLibrary(invalid)).toThrow();
  expect(() => assemblyLibraryJson([...civilAssemblies.slice(0, 2), ...civilAssemblies.slice(0, 1)])).toThrow();
});
test("project save preserves pinned revisions and recomputes shared-grid records with stable IDs on restation", () => {
  const seed = civilAssemblies.find(a => a.id === "crossing");
  if (!seed) throw new Error("Missing crossing");
  const definition = { ...seed, id: "test", name: '=HYPERLINK("test")' };
  const design: CorridorDesign = { ...base, assemblyLibrary: [{ ...definition, revision: 2 }],
    assemblies: [{ id: "X1", stationMm: 130000, side: "right", definition }] };
  const model = (d: CorridorDesign) => commit(syntheticSiteModel("test"), corridorCommand("road", "lvl-site", d));
  const first = model(design);
  const next = readCivilProject(civilProjectJson(first), "roundtrip");
  const saved = listCorridors(next)[0]?.design;
  expect(saved?.assemblyLibrary?.[0]?.revision).toBe(2);
  expect(saved?.assemblies?.[0]?.definition).toEqual(definition);
  const view = civilExchange(next);
  const record = view.corridors[0]?.assemblies?.[0];
  const moved = civilExchange(model(updateAlignment(design, { startStationMm: 200000 }))).corridors[0]?.assemblies?.[0];
  expect(moved?.id).toBe(record?.id);
  expect(moved?.stationM).toBeCloseTo(230);
  expect(record?.components).toHaveLength(8);
  expect(record?.components[0]?.sections[0]?.points[0]?.baseM).toEqual(expect.any(Number));
  expect(moved?.components[0]?.sections[0]?.points).toEqual(record?.components[0]?.sections[0]?.points);
  expect(civilDxf(view)).toContain("ASSEMBLY");
  expect(civilFieldCsv(view)).toContain("X1/Transition kerb");
  expect(assemblyCsv(design, buildCorridor(design))).toContain("\"'=HYPERLINK(");
});

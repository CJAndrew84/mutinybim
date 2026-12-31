/** @jest-environment node */
import { bindModelPacks, PackSet, withPackSet } from "@permitzip/bim-pack";
import { CIVIL_PACK } from "@permitzip/bim-pack-civil";
import { PROTOCOL_FEATURES } from "@permitzip/bim-sync";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import { checkScriptOutput, civil, defineScript, runScript, searchReference, sliceModel, type CivilCorridorDesign, type ScriptContext } from "../src";

const design: CivilCorridorDesign = {
  name: "Straight road", startStationMm: 15000, depthMm: 200, intervalMm: 5000,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 20000, yMm: 0 }],
  profile: [{ stationMm: 15000, elevationMm: 0 }, { stationMm: 35000, elevationMm: 0 }],
  template: [{ offsetMm: -3000, deltaMm: 0 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: 0 }],
};

const features = Object.values(PROTOCOL_FEATURES);

function fixture(modelId: string) {
  const packs = PackSet.create([CIVIL_PACK]);
  const { head } = twoLevels(modelId);
  bindModelPacks(head.modelId, packs);
  const run = (handler: (ctx: ScriptContext) => void) => {
    const script = defineScript({
      kind: "layout", reads: { levels: true, kinds: ["civil.corridor"] }, parameters: {}, run: handler,
    });
    return runScript(script, { slice: sliceModel(head, script.manifest.reads, [], features), packs, values: {}, scriptHash: modelId });
  };
  return { head, packs, run };
}

test("create, read, update and export all operate on the same corridor in the working model", async () => {
  const { head, packs, run } = fixture("script-corridor");
  const result = await run(ctx => {
    const id = civil.saveCorridor(ctx, { id: " road ", level: "Level 1", design });
    const saved = civil.corridors(ctx).find(row => row.id === id);
    if (!saved) throw new Error("Missing saved road");
    const before = civil.corridor(ctx, id);
    civil.saveCorridor(ctx, { id, level: saved.levelId, design: { ...saved.design, depthMm: 300 }, expectedVersion: saved.version });
    const after = civil.corridor(ctx, id);
    const xml = civil.corridorLandXml(ctx, id);
    const imported = civil.corridorFromLandXml(ctx, xml, { ...design, name: "Different", startStationMm: 0 });
    ctx.report("Road", {
      id, level: after.levelId, plan: after.planAreaM2, before: before.volumeM3, after: after.volumeM3,
      stations: after.sections.map(s => s.stationMm), imported,
    });
  });
  expect(result.report).toEqual([{
    label: "Road", value: { id: "road", level: "L1", plan: 120, before: 24, after: 36, stations: [15000, 20000, 25000, 30000, 35000], imported: design },
  }]);
  const checked = withPackSet(packs, () => checkScriptOutput(head, result, { features }));
  expect(checked).toMatchObject({ ok: true, steps: 2 });
  expect(head.elements.road).toBeUndefined();
});

test("a stale version is refused before the script produces edits", async () => {
  const { run } = fixture("script-corridor-stale");
  await expect(run(ctx => {
    const id = civil.saveCorridor(ctx, { id: "road", level: "L1", design });
    const version = civil.corridor(ctx, id).version;
    civil.saveCorridor(ctx, { id, level: "L1", design, expectedVersion: version + 1 });
  })).rejects.toThrow(/changed or been removed/i);
});

test.each([
  ["civil infrastructure", "civil.saveCorridor"],
  ["vertical alignment", "civil.saveCorridor"],
  ["create a road", "civil.saveCorridor"],
  ["list roads", "civil.corridors"],
  ["generate kerb returns", "civil.saveCorridor"],
  ["create offset alignments", "civil.saveCorridor"],
  ["connect side road to mainline", "civil.saveCorridor"],
  ["bank a curve", "civil.designAlignment"],
  ["superelevation transitions", "civil.designAlignment"],
  ["fit a transition spiral", "civil.designAlignment"],
  ["check highway design criteria", "civil.designAlignment"],
  ["report offset alignments", "civil.corridor"],
  ["road cut and fill", "civil.corridor"],
  ["pavement quantities", "civil.corridor"],
  ["road cross sections", "civil.corridor"],
  ["import landxml alignment", "civil.corridorFromLandXml"],
  ["export corridor landxml", "civil.corridorLandXml"],
])("finds %s in the first three kit hits", (query, expected) => {
  expect(searchReference(query, 3).map(hit => hit.name)).toContain(expected);
});

test("designer calculates a tangent arc, parabolic crest and exact section before committing", async () => {
  const { run } = fixture("alignment-editor");
  const result = await run(ctx => {
    const layout = civil.designAlignment(ctx, design, {
      horizontal: [{ kind: "append", bearingDeg: 0, lengthMm: 20000 }, { kind: "fillet", index: 1, radiusMm: 10000 }],
      vertical: [{ kind: "insert", stationMm: 27000, elevationMm: 240 }, { kind: "edit", index: 1, patch: { curveLengthMm: 6000 } }],
      stationMm: 27321,
    });
    expect(civil.corridors(ctx)).toHaveLength(0);
    const id = civil.saveCorridor(ctx, { id: "designed", level: "Level 1", design: layout.design });
    ctx.report("Alignment", [layout.horizontal[1]?.radiusMm, layout.vertical[1]?.kind, layout.section?.stationMm, civil.corridor(ctx, id).lengthMm]);
  });
  expect(result.report).toEqual([{ label: "Alignment", value: [10000, "crest", 27321, 20000 + Math.PI * 5000] }]);
});

test("assembly kit places a pinned definition and reports actual corridor quantities", async () => {
  const { run } = fixture("assembly-script");
  const result = await run(ctx => {
    const definition = civil.assemblyLibrary(ctx, "vehicle-access")[0];
    if (!definition) throw new Error("Missing access preset");
    const next = civil.placeAssembly(ctx, design, { id: "A1", stationMm: 25000, side: "right", definition });
    const id = civil.saveCorridor(ctx, { id: "drive", level: "Level 1", design: next });
    const rows = civil.assemblySchedule(ctx, id);
    ctx.report("Drive", { count: rows.length, upstand: next.kerb?.upstandMm, side: rows[0]?.side, start: rows[0]?.fromM,
      kerb: rows[0]?.lengthM, end: rows[0]?.toM, baseUnchanged: design.assemblies === undefined });
  });
  expect(result.report).toEqual([{ label: "Drive", value: {
    count: 4, upstand: 125, side: "right", start: 22.5, kerb: 5, end: 27.5, baseUnchanged: true,
  } }]);
});

/** @jest-environment node */
import { bindModelPacks, PackSet, withPackSet } from "@permitzip/bim-pack";
import { CIVIL_PACK } from "@permitzip/bim-pack-civil";
import { PROTOCOL_FEATURES } from "@permitzip/bim-sync";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import drainage from "../examples/civil-highway-drainage";
import junction from "../examples/civil-junction";
import { checkScriptOutput, civil, defineScript, runScript, searchReference, sliceModel, type ScriptContext } from "../src";

const features = Object.values(PROTOCOL_FEATURES);
function fixture(id: string) {
  const packs = PackSet.create([CIVIL_PACK]);
  const log = twoLevels(id);
  bindModelPacks(log.head.modelId, packs);
  async function preview(script: typeof drainage, values: Record<string, boolean> = {}) {
    const slice = sliceModel(log.head, script.manifest.reads, [], features);
    const scriptHash = script === junction ? "civil-junction" : script === drainage ? "civil-highway-drainage" : id;
    const output = await runScript(script, { slice, packs, values, scriptHash });
    const check = withPackSet(packs, () => checkScriptOutput(log.head, output, { features }));
    if (!check.ok) throw new Error(JSON.stringify(check));
    if (output.kind !== "edits") throw new Error("Expected script edits");
    withPackSet(packs, () => { for (const batch of output.batches) log.ok(batch); });
    return { check, report: output.report };
  }
  function run(handler: (ctx: ScriptContext) => void, reads = drainage.manifest.reads) {
    return preview(defineScript({ kind: "layout", parameters: {}, reads, run: handler }));
  }
  return { preview, run };
}

test("the Mill Lane example reports an unsupported grid without editing a general model", async () => {
  const { preview, run } = fixture("drainage-unsupported");
  const result = await preview(drainage);
  expect(result.check).toMatchObject({ steps: 0 });
  expect(result.report).toEqual([{ label: "No edits", value: expect.stringContaining("EPSG:27700") }]);
  await expect(run(ctx => { civil.highwayDrainageBasis(ctx); }, { kinds: ["civil.corridor"] }))
    .rejects.toThrow(/complete highway and service records/);
});

test("Mill Lane generates native assets once and refuses stale regeneration and removal", async () => {
  const { preview, run } = fixture("drainage-mill-lane");
  await preview(junction);
  const result = await preview(drainage);
  expect(result.check).toMatchObject({ steps: 2 }); // The network plus its review note.
  expect(result.report).toEqual([{ label: "Review drainage", value: {
    systemId: expect.any(String), nodes: expect.any(Number), pipes: expect.any(Number),
  } }]);
  const repeat = await preview(drainage);
  expect(repeat.check).toMatchObject({ steps: 0 });
  expect(repeat.report).toEqual([{ label: "Existing drainage retained", value: { stale: false, conflict: null } }]);
  await expect(run(ctx => {
    const basis = civil.highwayDrainageBasis(ctx);
    if (!basis.settings) throw new Error("Missing saved design");
    civil.designHighwayDrainage(ctx, {
      action: "apply", sourceFingerprint: "00000000", systemVersion: basis.systemVersion,
      rank: 1, utilities: [], settings: basis.settings,
    });
  })).rejects.toThrow(/roads or utility routes have changed/);
  await expect(run(ctx => {
    const basis = civil.highwayDrainageBasis(ctx);
    civil.designHighwayDrainage(ctx, { action: "remove", systemVersion: basis.systemVersion + 1 });
  })).rejects.toThrow(/drainage has changed/);
  const removed = await run(ctx => {
    const basis = civil.highwayDrainageBasis(ctx);
    civil.designHighwayDrainage(ctx, { action: "remove", systemVersion: basis.systemVersion });
    ctx.report("Version", civil.highwayDrainageBasis(ctx).systemVersion);
  });
  expect(removed.report).toEqual([{ label: "Version", value: 0 }]);
});

test("the optional existing drainage study survives a fresh Mill Lane script read", async () => {
  const { preview, run } = fixture("drainage-existing-study");
  await preview(junction);
  await preview(drainage, { assessExisting: true });
  const result = await run(ctx => {
    const study = civil.highwayDrainageBasis(ctx).settings?.existing;
    if (!study) throw new Error("Missing existing drainage study");
    ctx.report("Existing study", {
      strategy: study.strategy, links: study.network.pipes.length,
      boundaries: study.network.nodes.filter(n => n.boundary).map(n => n.id), decisions: study.decisions,
    });
  });
  expect(result.report).toEqual([{ label: "Existing study", value: {
    strategy: "separate", links: 2, boundaries: ["SW-N-MH08"],
    decisions: [{ id: "SW-N-MH08", action: "Retain", note: "Study boundary. Confirm downstream route." }],
  } }]);
});

test("drainage authoring and the existing rainfall hyetograph remain separately discoverable", () => {
  expect(searchReference("existing drainage assessment", 3).map(hit => hit.name)).toContain("civil.designHighwayDrainage");
  expect(searchReference("generate highway drainage", 3).map(hit => hit.name)).toContain("civil.designHighwayDrainage");
  expect(searchReference("civil.designStorm", 3).map(hit => hit.name)).toContain("civil.designStorm");
});

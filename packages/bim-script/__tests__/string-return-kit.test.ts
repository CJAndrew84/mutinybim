// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, withUpgradePolicy, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { building, civil, defineScript, runScript, sliceModel, units, type CivilStringReturnDesign } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { searchReference } from "../src/reference";
import { operationFamily } from "../src/consequences";

installFirstPartyAddOns();
const empty: ModelState = {
  modelId: "string-return-kit", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS,
};
const design: CivilStringReturnDesign = {
  name: "West entrance", radiusMm: 6000, kerbWidthMm: 150, upstandMm: 125, depthMm: 300, footwayWidthMm: 1800,
  entry: { name: "Set out", segment: 0, offsetMm: 250, reverse: false,
    points: [{ x: -40000, y: 10000, z: 0, bulge: .05 }, { x: -18000, y: 10000, z: 150 }] },
  exit: { name: "Site track", segment: 0, offsetMm: 0, reverse: false,
    points: [{ x: -18000, y: 10000, z: 150 }, { x: -18000, y: 32000, z: 300 }] },
  design: { exitRadiusMm: 9000, splitPct: 40, liftMm: 60,
    assembly: { inPct: 20, outPct: 30, kerbWidthMm: 200, upstandMm: 80, depthMm: 335, footwayWidthMm: 1200 } },
};

async function run(changes: object = {}) {
  const script = defineScript({
    kind: "layout", reads: { all: true }, parameters: {},
    run(ctx) {
      const levelId = building.level(ctx, { name: "String return study", elevation: units.m(0) });
      const id = civil.stringReturn(ctx, { levelId, design, ...changes });
      const edited = civil.stringReturn(ctx, { id, replace: true, levelId, design: { ...design, radiusMm: 7000 } });
      ctx.report("Return", { sameId: id === edited, record: ctx.model.find(id) });
    },
  });
  const slice = sliceModel(empty, script.manifest.reads, [], serverProtocol().features);
  return withUpgradePolicy(() => true, () => runScript(script, { slice, values: {}, scriptHash: "sha256:string-return-kit" }));
}

it("creates and edits one independent compound kerb return on the script's working revision", async () => {
  const output = await run();
  expect(operationFamily("civil.save_string_return")).toBe("create");
  expect(output.report?.[0]?.value).toMatchObject({
    sameId: true, record: { kind: "civil.string_return", stringReturn: { ...design, radiusMm: 7000 } },
  });
});

it("refuses an implicit replacement, unknown options and a return that would overrun both strings", async () => {
  await expect(run({ replace: true })).rejects.toThrow(/id of the string return/);
  await expect(run({ offst: 10 })).rejects.toThrow(/offst/);
  await expect(run({ design: { ...design, radiusMm: 90000 } })).rejects.toThrow(/tangent/);
});

it.each(["join two construction strings", "independent kerb return", "kerb from survey points"])("finds the script for %s", query => {
  expect(searchReference(query, 5).map(r => r.name)).toContain("civil.stringReturn");
});

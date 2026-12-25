// SPDX-License-Identifier: Apache-2.0
// Run after building Check in Release. No CAD process, project server or user model is needed.
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEFAULT_SITE } from "@permitzip/bim-kernel";
import { editHorizontal } from "../../../packages/bim-pack-civil/src/horizontal-design.ts";
import { buildCorridor, corridorLengthMm } from "../../../packages/bim-pack-civil/src/corridor-geometry.ts";
import { alignmentRecord } from "../../../packages/bim-pack-civil/src/alignment-exchange.ts";
import { readAlignmentRecords } from "../../../packages/bim-pack-civil/src/alignment-reader.ts";
import type { CorridorDesign } from "../../../packages/bim-pack-civil/src/corridor-types.ts";

const app = fileURLToPath(new URL("./bin/Release/net8.0/Check.dll", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "mutiny-json-"));
try {
  const site = { ...DEFAULT_SITE, trueNorthDeg: 27 };
  const rows = [-1, 1].map((sign, i) => {
    const startStationMm = 981000;
    const alignment = editHorizontal([{ xMm: 0, yMm: 0 }, { xMm: 60000, yMm: 0 }, { xMm: 60000, yMm: sign * 60000 }],
      { kind: "spiral", index: 1, lengthMm: 10000, radiusMm: 20000 });
    const end = startStationMm + corridorLengthMm(alignment);
    const design: CorridorDesign = {
      name: "Return " + i, startStationMm, alignment, intervalMm: 2000, depthMm: 250,
      template: [-3000, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: offsetMm ? -60 : 0 })),
      profile: [{ stationMm: startStationMm, elevationMm: 200 }, { stationMm: startStationMm + 30000, elevationMm: 600, curveLengthMm: 20000 },
        { stationMm: end, elevationMm: 100 }],
    };
    const geometry = buildCorridor(design);
    const record = alignmentRecord({ id: "test" + i, levelId: "base", version: 1, design }, "round-trip", site, geometry);
    return { design, geometry, record };
  });
  const from = join(dir, "from.json"), back = join(dir, "back.json");
  writeFileSync(from, JSON.stringify(rows.map(r => r.record)));
  execFileSync("dotnet", [app, from, back], { stdio: "inherit" });
  const result = readAlignmentRecords(readFileSync(back, "utf8"), rows[0]!.design, site);
  assert.equal(result.length, rows.length);
  let count = 0, max = 0;
  for (const [i, r] of result.entries()) {
    assert.equal(r.design.name, rows[i]!.design.name);
    assert.equal(r.design.profile[1]!.curveLengthMm, 20000);
    const before = rows[i]!.geometry.sections;
    const after = buildCorridor(r.design).sections;
    assert.equal(after.length, before.length);
    for (const [j, section] of after.entries()) {
      for (const [k, p] of section.points.entries()) {
        const q = before[j]!.points[k]!;
        max = Math.max(max, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
        count++;
      }
    }
  }
  assert(max < 0.001, "Return exceeded 0.001 mm in the synthetic in-memory test.");
  console.log("PASS · MutinyBIM → .NET → MutinyBIM ·", count, "section points · maximum deviation", max, "mm");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

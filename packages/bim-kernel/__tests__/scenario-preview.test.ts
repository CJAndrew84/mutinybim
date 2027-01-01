import { asBranchState, changesetTouchedIds, previewDesignScenario, type SavedVersion, type BranchRef } from "../src";
import { Log, twoLevels } from "./a13a-fixtures";

const base = twoLevels("scenario").head;
const pin: SavedVersion = { modelId: base.modelId, versionId: "base", revision: base.revision, name: "Frozen base", savedAt: "", savedBy: "test" };
function option(group: string, id: string, level: string) {
  const modelId = base.modelId + "~" + id;
  const branch: BranchRef = { baseModelId: base.modelId, modelId, branchId: id, baseRevision: base.revision, name: id, createdBy: "test", createdAt: "", state: "open" };
  const log = new Log(asBranchState(base, modelId));
  log.ok({ type: "create_level", levelId: level, name: id, elevationMm: id === "a" ? 8000 : 12000 });
  const version = { ...pin, modelId, versionId: id, revision: log.head.revision };
  return { group, branch, version, snapshot: log.head, touchedIds: log.log.flatMap(changesetTouchedIds) };
}
it("assembles disjoint changes without modifying the base or options", () => {
  const a = option("Structural", "a", "L3"), b = option("Architectural", "b", "L4");
  const preview = previewDesignScenario(base, pin, [a,b]);
  expect(preview.ok).toBe(true);
  if (!preview.ok) throw Error(preview.reason);
  expect(preview.model.elements.L3).toBeDefined();
  expect(preview.model.elements.L4).toBeDefined();
  expect(base.elements.L3).toBeUndefined();
  expect(a.snapshot.elements.L4).toBeUndefined();
  expect(b.snapshot.elements.L3).toBeUndefined();
});
it("refuses competing records, duplicate option sets and unrelated forks", () => {
  const a = option("Structural", "a", "L3"), b = option("Architectural", "b", "L3");
  expect(previewDesignScenario(base,pin,[a,b])).toMatchObject({ok:false,reason:expect.stringContaining("both change")});
  expect(previewDesignScenario(base,pin,[a,{...b,group:a.group}])).toMatchObject({ok:false,reason:expect.stringContaining("one distinct")});
  expect(previewDesignScenario(base,pin,[{...a,branch:{...a.branch,baseRevision:base.revision-1}}])).toMatchObject({ok:false});
});

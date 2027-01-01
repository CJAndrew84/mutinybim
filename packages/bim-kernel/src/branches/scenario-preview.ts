// SPDX-License-Identifier: Apache-2.0
import { canonicalJson } from "../canonical";
import { asElementId, type ModelState } from "../types";
import type { SavedVersion, BranchRef } from "./types";
import { landMergePart, sameMergeContent } from "./merge";
import { withModelStatePacks } from "../packs/scope";
import type { MergeWrite } from "./merge-types";

export interface ScenarioOption {
  readonly group: string;
  readonly branch: BranchRef;
  readonly version: SavedVersion;
  readonly snapshot: ModelState;
  /** Complete touched-record list from the branch history since the frozen base. */
  readonly touchedIds: readonly string[];
}

/** Assemble a detached preview, never a model commit. A host must verify
 * authorization, exact saved versions and complete history before calling.
 * Refuse shared-record edits conservatively, even on independent fields:
 * cross-discipline changes may share dependencies. */
export function previewDesignScenario(base: ModelState, pin: SavedVersion, options: readonly ScenarioOption[]) {
  const refused = (reason: string) => ({ ok: false as const, reason });
  if (pin.modelId !== base.modelId || pin.revision !== base.revision || !pin.versionId)
    return refused("Choose an exact saved Main version.");
  if (!options.length || options.length > 12) return refused("Select between one and twelve option sets.");
  const groups = new Set<string>(), branches = new Set<string>();
  const owners = new Map<string, string>();
  const writes: MergeWrite[] = [];
  for (const { group, branch, version, snapshot, touchedIds } of options) {
    if (!group.trim() || groups.has(group.trim()) || branches.has(branch.branchId))
      return refused("Choose only one distinct option per option set.");
    groups.add(group.trim()); branches.add(branch.branchId);
    if (branch.baseModelId !== base.modelId || branch.parentBranchId || branch.baseRevision !== base.revision ||
        version.modelId !== branch.modelId || snapshot.modelId !== branch.modelId ||
        version.revision !== snapshot.revision || version.revision < base.revision || !version.versionId)
      return refused("All options must be saved direct branches of the same frozen Main revision.");
    if (canonicalJson(snapshot.settings) !== canonicalJson(base.settings) ||
        canonicalJson(snapshot.connections) !== canonicalJson(base.connections))
      return refused("An option changes model settings or connections. Use native merge review for this combination.");
    for (const id of new Set(touchedIds)) {
      const original = base.elements[id] ?? null, next = snapshot.elements[id] ?? null;
      if (sameMergeContent(original, next)) continue;
      const owner = owners.get(id);
      if (owner) return refused(`Options ${owner} and ${group} both change ${id}; resolve through native merge review.`);
      owners.set(id, group);
      writes.push({ elementId: asElementId(id), record: next });
      if (writes.length > 5000) return refused("Scenario changes more than 5,000 records. Split the study.");
    }
  }
  try {
    const result = withModelStatePacks(base, () => landMergePart(base, writes));
    if (!result.ok) return refused(result.error.message);
    return { ok: true as const, model: result.model, changedIds: result.changedIds, removedIds: result.removedIds,
      // The receipt identifies source history, not an approval or issuance.
      receipt: { base: pin, options: options.map(({ group, branch, version }) => ({ group, branchId: branch.branchId, version })) } };
  } catch (error) {
    return refused(error instanceof Error ? error.message : "Cannot compose the selected options.");
  }
}

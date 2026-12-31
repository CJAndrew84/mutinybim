// SPDX-License-Identifier: Apache-2.0
import { executeCommand, MATERIAL_ID_KEY, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { liveJunction } from "./road-junction-solve";
import { roadJunctionReport } from "./road-junction-report";
import { LAYOUT_JUNCTION } from "./road-junctions";

/** A junction edit keeps both road identities, the approaching end and the paving specification. */
export function readNativeJunctionEdit(model: ModelState, id: string) {
  const record = liveJunction(model.elements, id);
  if (!record) throw new Error("Choose an existing road junction.");
  const { name, leftRadiusMm, rightRadiusMm } = record;
  return { junctionId: id, name, leftRadiusMm, rightRadiusMm, expectedRevision: Number(model.revision) };
}
export type NativeJunctionEdit = ReturnType<typeof readNativeJunctionEdit>;

export function previewNativeJunctionEdit(model: ModelState, draft: NativeJunctionEdit) {
  const j = liveJunction(model.elements, draft.junctionId);
  if (!j) throw new Error("This junction no longer exists.");
  const material = j.values?.[MATERIAL_ID_KEY];
  const command = {
    type: LAYOUT_JUNCTION, replace: true, ...draft,
    throughRoadId: j.throughRoadId, sideRoadId: j.sideRoadId, sideEnd: j.sideEnd,
    ...(j.depthMm === undefined ? {} : { depthMm: j.depthMm }),
    ...(typeof material === "string" ? { materialId: material } : {}),
  } as const;
  const result = executeCommand(model, command);
  if (!result.ok) throw new Error(result.error.message);
  const report = withModelStatePacks(result.model, () => roadJunctionReport(result.model, j.id));
  if ("refused" in report) throw new Error(report.refused);
  if (!report.at || !report.corners.length) throw new Error(report.problems[0] ?? "Cannot draw these returns.");
  return { model: result.model, command, report };
}

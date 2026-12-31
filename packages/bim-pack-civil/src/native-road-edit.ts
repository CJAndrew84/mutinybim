// SPDX-License-Identifier: Apache-2.0
import { executeCommand, MATERIAL_ID_KEY, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { roadReport, type RoadReport } from "./road-report";
import { roadStrips, type RoadStripUse } from "./road-strips";
import { LAYOUT_ROAD, roadStripId, roundStripMm, type LayoutRoadCommand } from "./roads";

export interface NativeStripEdit {
  name: string;
  use: RoadStripUse;
  widthMm: number;
  /** Percent down away from the centreline, on either side. */
  fallPct: number;
  /** Step up from the previous strip's far edge. */
  stepMm: number;
  depthMm?: number;
  materialId?: string;
}

export interface NativeRoadEdit {
  roadId: string;
  name: string;
  alignmentId: string;
  expectedRevision: number;
  /** Missing bounds continue to follow the ends of the alignment. */
  fromStationMm?: number;
  toStationMm?: number;
  left: NativeStripEdit[];
  right: NativeStripEdit[];
}

/** Recover native layout inputs in command order. Refuse any record the writer cannot reproduce. */
export function readNativeRoadEdit(model: ModelState, roadId: string): NativeRoadEdit {
  const strips = roadStrips(model.elements, roadId);
  const first = strips[0];
  if (!first) throw new Error("Choose an existing native road.");
  const { roadName, alignmentId, levelId, fromStationMm, toStationMm } = first;
  if (strips.some(s => s.roadName !== roadName || s.alignmentId !== alignmentId || s.levelId !== levelId
    || s.fromStationMm !== fromStationMm || s.toStationMm !== toStationMm)) {
    throw new Error("Give all strips the same road name, alignment, level and end stations before editing.");
  }
  function outward(side: "left" | "right"): NativeStripEdit[] {
    let run = 0, height = 0;
    return strips.filter(s => s.side === side).sort((a, b) => a.innerMm - b.innerMm).map((s, i) => {
      const materialId = s.values?.[MATERIAL_ID_KEY];
      const stepMm = roundStripMm(s.innerRiseMm - height);
      // Native rise is recorded to 0.001 mm. At the 25% limit rounding can put the quotient just beyond it.
      const fallPct = Math.max(-25, Math.min(25, -100 * s.riseMm / s.widthMm));
      if (s.id !== roadStripId(roadId, side, i) || roundStripMm(run) !== s.innerMm
        || Math.abs(stepMm) > 1000 || roundStripMm(height + stepMm) !== s.innerRiseMm
        || roundStripMm(-fallPct / 100 * s.widthMm) !== s.riseMm
        || (materialId !== undefined && typeof materialId !== "string")) {
        throw new Error(`Check ${s.name}. Its strip order, offsets or properties cannot be preserved by the native layout command.`);
      }
      run += s.widthMm;
      height = s.innerRiseMm + s.riseMm;
      return {
        name: s.name, use: s.use, widthMm: s.widthMm, stepMm, fallPct,
        ...(s.depthMm !== undefined ? { depthMm: s.depthMm } : {}), ...(materialId !== undefined ? { materialId } : {}),
      };
    });
  }
  return {
    roadId, name: roadName, alignmentId, expectedRevision: model.revision,
    ...(fromStationMm !== undefined ? { fromStationMm } : {}), ...(toStationMm !== undefined ? { toStationMm } : {}),
    left: outward("left"), right: outward("right"),
  };
}

/** Dry run exactly the edit the host submits. The result shares the saved alignment and uses live junction cuts. */
export function previewNativeRoadEdit(model: ModelState, draft: NativeRoadEdit, stationMm?: number): {
  command: LayoutRoadCommand; model: ModelState; report: RoadReport;
} {
  if (draft.expectedRevision === undefined) throw new Error("Reopen the saved road before applying.");
  const command: LayoutRoadCommand = { ...draft, type: LAYOUT_ROAD, replace: true };
  const result = executeCommand(model, command);
  if (!result.ok) throw new Error(result.error.message);
  const report = withModelStatePacks(result.model, () => roadReport(result.model, {
    roadId: draft.roadId, ...(stationMm !== undefined ? { stationsMm: [stationMm] } : {}),
  }));
  if ("refused" in report) throw new Error(report.refused);
  return { command, model: result.model, report };
}

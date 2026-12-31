// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { bankCurve, bankSchema } from "./bank-curve";
import { designChecks } from "./design-checks";
import type { PackReadDef } from "@permitzip/bim-pack/runtime";
import { buildCorridor, corridorLengthMm, corridorSectionAt } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign } from "./corridor-types";
import { horizontalElements, editHorizontal, horizontalEditSchema } from "./horizontal-design";
import { verticalElements, editVertical, verticalEditSchema, insertVertical } from "./vertical-design";

/** Keep endpoint controls attached. Interior chainages are measured from the original datum. */
export function updateAlignment(design: CorridorDesign, patch: Partial<CorridorDesign>): CorridorDesign {
  const next = { ...design, ...patch };
  if (!patch.alignment && patch.startStationMm === undefined) return next;
  const delta = next.startStationMm - design.startStationMm;
  const oldEnd = design.startStationMm + corridorLengthMm(design.alignment);
  const end = next.startStationMm + corridorLengthMm(next.alignment);
  const profile = next.profile.map((point, i) => ({
    ...point, stationMm: i === 0 ? next.startStationMm : i === next.profile.length - 1 ? end :
      point.stationMm + (patch.profile ? 0 : delta),
  }));
  const widths = "widths" in patch ? patch.widths : design.widths?.map(point => ({
    ...point, stationMm: Math.abs(point.stationMm - oldEnd) < 0.001 ? end : point.stationMm + delta,
  }));
  const shift = <T extends { stationMm: number }>(point: T) => ({
    ...point, stationMm: Math.abs(point.stationMm - oldEnd) < .001 ? end : point.stationMm + delta,
  });
  const template = patch.template ?? design.template.map(vertex => {
    const vertical = vertex.target?.vertical;
    if (!vertical) return vertex;
    return { ...vertex, target: { ...vertex.target, vertical: { ...vertical, controls: vertical.controls.map(shift) } } };
  });
  const superelevation = "superelevation" in patch ? patch.superelevation : design.superelevation?.map(shift);
  const offsets = "offsets" in patch ? patch.offsets : design.offsets?.map(o => ({ ...o, controls: o.controls.map(shift) }));
  const assemblies = "assemblies" in patch ? patch.assemblies : design.assemblies?.map(shift);
  const assets = "assets" in patch ? patch.assets : design.assets?.map(asset => {
    const updated = shift(asset);
    if ("endStationMm" in updated) return { ...updated, endStationMm: shift({ stationMm: updated.endStationMm }).stationMm };
    if (updated.kind === "signal") return { ...updated, stopStationMm: shift({ stationMm: updated.stopStationMm }).stationMm };
    return updated;
  });
  verticalElements(profile);
  return { ...next, profile, template, ...(assemblies ? { assemblies } : {}), ...(assets ? { assets } : {}), ...(superelevation ? { superelevation } : {}), ...(offsets ? { offsets } : {}), ...(widths ? { widths } : {}) };
}

const index = z.number().int().min(0).max(499);
const edit = z.strictObject({
  design: corridorDesignSchema,
  options: z.strictObject({
    startStationMm: z.number().optional(),
    bank: bankSchema.optional(),
    horizontal: z.array(horizontalEditSchema).max(500).optional(),
    vertical: z.array(z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("edit"), index, patch: verticalEditSchema }),
      z.strictObject({ kind: z.literal("insert"), stationMm: z.number(), elevationMm: z.number().optional() }),
      z.strictObject({ kind: z.literal("remove"), index }),
    ])).max(500).optional(),
    stationMm: z.number().optional(),
  }),
});

/** A stateless design calculation. Saving still requires the version-checked Civil command. */
export function designAlignment(input: unknown) {
  const { design, options } = edit.parse(input);
  const alignment = (options.horizontal ?? []).reduce((points, op) => editHorizontal(points, op), design.alignment);
  const next = updateAlignment(design, { alignment, startStationMm: options.startStationMm ?? design.startStationMm });
  let profile = next.profile;
  for (const op of options.vertical ?? []) {
    if (op.kind === "insert") profile = insertVertical(profile, op.stationMm, op.elevationMm);
    if (op.kind === "edit") profile = editVertical(profile, op.index, op.patch);
    if (op.kind === "remove") {
      if (op.index === 0 || op.index >= profile.length - 1) throw new Error("Select an interior profile point to remove.");
      profile = profile.filter((_, i) => i !== op.index);
    }
  }
  const result = corridorDesignSchema.parse({ ...next, profile,
    ...(options.bank ? { superelevation: bankCurve(next, options.bank) } : {}),
  });
  const geometry = buildCorridor(result);
  return {
    design: result, checks: designChecks(result), lengthMm: geometry.lengthMm, horizontal: horizontalElements(alignment, next.startStationMm),
    vertical: verticalElements(profile),
    ...(options.stationMm === undefined ? {} : { section: corridorSectionAt(result, options.stationMm) }),
  };
}

export const ALIGNMENT_DESIGN_READ: PackReadDef = {
  id: "civil.design_alignment", label: "Design highway tangents, arcs and vertical curves or query a section at chainage",
  run: (_model, input) => designAlignment(input),
};

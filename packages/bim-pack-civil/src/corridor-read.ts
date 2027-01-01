// SPDX-License-Identifier: Apache-2.0
// Keep the revision cache independent of the commands that regenerate derived systems.
import { z } from "zod";
import { recordsOfKinds, type BimElement, type ModelState } from "@permitzip/bim-kernel";
import { buildCorridor } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign, type CorridorGeometry } from "./corridor-types";
import { kerbStrips } from "./kerb-solids";
import { CIVIL_CLASS } from "./ids";

export const CORRIDOR_KIND = CIVIL_CLASS.corridor;
export const corridorKey = z.string().trim().min(1).max(120).refine(k => !(k in Object.prototype), "Choose a different model ID.");
const stored = z.looseObject({
  kind: z.literal(CORRIDOR_KIND), id: corridorKey, levelId: corridorKey, version: z.number().int().nonnegative(),
  corridor: corridorDesignSchema,
});
export interface CorridorSummary {
  readonly id: string;
  readonly version: number;
  readonly levelId: string;
  readonly design: CorridorDesign;
}

type Decoded = { readonly ok: true; readonly item: CorridorSummary; readonly geometry: CorridorGeometry }
  | { readonly ok: false; readonly reason: string };
const decoded = new WeakMap<object, Decoded>();

/** Records are immutable. All consumers of a revision share the same triangulation. */
export function decodeCorridor(record: object): Decoded {
  const hit = decoded.get(record);
  if (hit) return hit;
  const raw = stored.safeParse(record);
  if (!raw.success) return { ok: false, reason: "Unreadable corridor: " + raw.error.issues[0]?.path.join(".") };
  const { id, version, levelId, corridor: design } = raw.data;
  try {
    const result = { ok: true, item: { id, version, levelId, design }, geometry: buildCorridor(design) } as const;
    kerbStrips(design, result.geometry);
    decoded.set(record, result);
    return result;
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Invalid corridor geometry." };
  }
}

export function readCorridor(record: BimElement | undefined): CorridorSummary {
  if (!record || String(record.kind) !== CORRIDOR_KIND) throw new Error("Choose an existing civil corridor.");
  const result = decodeCorridor(record);
  if (!result.ok) throw new Error(record.id + ": " + result.reason);
  return result.item;
}

export function listCorridors(model: ModelState): readonly CorridorSummary[] {
  return recordsOfKinds(model.elements, [CORRIDOR_KIND]).map(readCorridor);
}

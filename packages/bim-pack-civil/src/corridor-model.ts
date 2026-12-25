// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, draftElements, finish, guard, recordsOfKinds, refuse, TrackedReader,
  type BimElement, type ModelState,
} from "@permitzip/bim-kernel";
import type { PackCommandDef } from "@permitzip/bim-pack/runtime";
import { buildCorridor } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign, type CorridorGeometry } from "./corridor-types";
import { CIVIL_CLASS } from "./ids";

export const CORRIDOR_KIND = CIVIL_CLASS.corridor;
export const SAVE_CORRIDOR = "civil.save_corridor";
const key = z.string().trim().min(1).max(120).refine(k => !(k in Object.prototype), "Choose a different model ID.");
const saveSchema = z.strictObject({
  type: z.literal(SAVE_CORRIDOR), id: key, levelId: key,
  design: corridorDesignSchema, expectedVersion: z.number().int().nonnegative().optional(),
});
export type SaveCorridor = z.output<typeof saveSchema>;

declare module "@permitzip/bim-kernel/commands" {
  interface PackCommandTypes { "civil.save_corridor": SaveCorridor }
}

export function corridorCommand(id: string, levelId: string, design: CorridorDesign, expectedVersion?: number): SaveCorridor {
  return { type: SAVE_CORRIDOR, id, levelId, design, ...(expectedVersion === undefined ? {} : { expectedVersion }) };
}

const stored = z.looseObject({
  kind: z.literal(CORRIDOR_KIND), id: key, levelId: key, version: z.number().int().nonnegative(),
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

export const SAVE_CORRIDOR_COMMAND: PackCommandDef = {
  type: SAVE_CORRIDOR, schema: saveSchema,
  execute(model, command) {
    return guard(() => {
      const parsed = saveSchema.safeParse(command);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        refuse("invalid_value", "Invalid corridor " + issue?.path.join(".") + ": " + issue?.message);
      }
      const { id: keyId, levelId, expectedVersion, design } = parsed.data;
      const id = asElementId(keyId);
      const reader = new TrackedReader(model);
      const level = reader.get(asElementId(levelId));
      if (level.kind !== "level") refuse("wrong_kind", "Choose a level for the corridor.", [level.id]);
      const current = reader.find(id);
      if (current && expectedVersion === undefined) refuse("already_exists", "Choose a new ID or edit the existing corridor.", [id]);
      if (current && String(current.kind) !== CORRIDOR_KIND) refuse("wrong_kind", "Only a corridor can be edited here.", [id]);
      if (current?.version !== expectedVersion) refuse("invalid_value", "The corridor has changed or been removed. Reopen it before saving.", [id]);
      if (current) {
        const prior = decodeCorridor(current);
        if (!prior.ok) refuse("invalid_value", prior.reason, [id]);
        if (prior.item.levelId !== levelId) refuse("invalid_value", "Keep the corridor on its original level.", [id]);
      }
      // Store only the design, preserving the kernel's identity, phase, group and edit history on update.
      const record: object = {
        ...(current ?? { id, kind: CORRIDOR_KIND, version: 0, authoredRev: {}, classId: CORRIDOR_KIND,
          levelId, partition: { level: level.name, zone: "Z1", discipline: "civil" } }),
        name: design.name, corridor: design,
      };
      const result = decodeCorridor(record);
      if (!result.ok) refuse("invalid_value", result.reason, [id]);
      const working = draftElements(model.elements);
      working[id] = record as BimElement; // Open pack record, checked by the kind schema above.
      const summary = (current ? "Updated " : "Created ") + design.name + " (" + result.geometry.sections.length + " sections).";
      return finish(reader, working, [id], [], () => [], { summary: [summary] });
    });
  },
};

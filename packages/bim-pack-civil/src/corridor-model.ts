// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, draftElements, finish, guard, recordsOfKinds, refuse, TrackedReader,
  type BimElement, type ModelState,
} from "@permitzip/bim-kernel";
import type { PackCommandDef } from "@permitzip/bim-pack/runtime";
import { buildCorridor } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign, type CorridorGeometry } from "./corridor-types";
import { kerbStrips } from "./kerb-solids";
import { resolveJunctions } from "./junction";
import { sourceLinks } from "./target-sources";
import { decodeFeatureLineRecord } from "./feature-lines";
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
      // One optimistic commit covers a moved mainline, attached approaches and kerb gaps.
      const roads = listCorridors(model);
      let family: Map<string, CorridorDesign>;
      try {
        family = resolveJunctions(roads, id, design, model, reader);
      } catch (error) {
        refuse("invalid_value", error instanceof Error ? error.message : "Invalid road junction.", [id]);
      }
      const working = draftElements(model.elements);
      const touched = [];
      let count = 0;
      for (const [key, solved] of family) {
        const target = asElementId(key);
        const original = reader.find(target);
        if (original && target !== id) {
          const existing = readCorridor(original);
          if (existing.levelId !== levelId) refuse("invalid_value", "Join roads on the same site level.", [target]);
          if (JSON.stringify(existing.design) === JSON.stringify(corridorDesignSchema.parse(solved))) continue;
        }
        const record: object = {
          ...(original ?? { id: target, kind: CORRIDOR_KIND, version: 0, authoredRev: {}, classId: CORRIDOR_KIND,
            levelId, partition: { level: level.name, zone: "Z1", discipline: "civil" } }),
          name: solved.name, corridor: solved,
        };
        const result = decodeCorridor(record);
        if (!result.ok) refuse("invalid_value", result.reason, [target]);
        if (target === id) count = result.geometry.sections.length;
        working[target] = record as BimElement; // Checked by the open kind's decoder.
        touched.push(target);
      }
      const summary = (current ? "Updated " : "Created ") + design.name + " (" + count + " sections).";
      return finish(reader, working, touched, [], () => [], { summary: [summary] });
    });
  },
};

/** Native path and TIN edits use their existing authorisation and transaction.
 * Refresh all direct consumers (including surface-relative feature lines) and
 * the junctions and secondary links below them before the edit can commit. */
export function rebuildTargetConsumers(reader: TrackedReader, working: ReturnType<typeof draftElements>, source: string) {
  const touched: ReturnType<typeof asElementId>[] = [];
  const roads = listCorridors(reader.model);
  const direct = roads.filter(({ design }) => sourceLinks(design).some(link => {
    if (link.id === source) return true;
    if (link.kind !== "string" || link.id.startsWith("import:") || link.id.startsWith("shared:")) return false;
    const line = reader.find(asElementId(link.id));
    if (!line) return false;
    const decoded = decodeFeatureLineRecord(line);
    return decoded.ok && decoded.featureLine.vertices.some(v => v.relativeToSurfaceId === source);
  }));
  const first = direct[0];
  if (!first) return touched;
  try {
    const solved = resolveJunctions(roads, first.id, first.design, { ...reader.model, elements: working }, reader, direct.map(r => r.id));
    for (const [key, design] of solved) {
      const id = asElementId(key);
      const original = reader.get(id);
      const before = readCorridor(original);
      const corridor = corridorDesignSchema.parse(design);
      if (JSON.stringify(corridor) === JSON.stringify(before.design)) continue;
      const record = { ...original, corridor };
      const decoded = decodeCorridor(record);
      if (!decoded.ok) throw new Error(before.design.name + ": " + decoded.reason);
      working[id] = record;
      touched.push(id);
    }
  } catch (error) {
    refuse("invalid_value", error instanceof Error ? error.message : "Unable to rebuild connected corridors.", [asElementId(source)]);
  }
  return touched;
}

// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, draftElements, executeCommand, finish, guard, instanceMaterialId, isLiveElement,
  packElementRecord, recordsOfKinds, refuse, TrackedReader, withUpgradePolicy,
  type ElementKindItem, type MeasureRuleDef, type ModelState, type PlanGraphic,
} from "@permitzip/bim-kernel";
import type { PackClass, PackCommandDef } from "@permitzip/bim-pack/runtime";
import { corridorSolid } from "./corridor-graphics";
import { CIVIL_MATERIAL } from "./materials";
import { buildStringReturn, stringReturnDesignSchema } from "./string-return-geometry";
export * from "./string-return-geometry";

export const STRING_RETURN_KIND = "civil.string_return";
export const SAVE_STRING_RETURN = "civil.save_string_return";
const key = z.string().trim().min(1).max(120).refine(id => !(id in Object.prototype), "Choose a different model ID.");
const save = z.strictObject({
  type: z.literal(SAVE_STRING_RETURN), id: key, levelId: key, design: stringReturnDesignSchema,
  expectedRevision: z.number().int().nonnegative(), replace: z.boolean().optional(),
});
export type StringReturnEdit = Omit<z.output<typeof save>, "type">;

declare module "@permitzip/bim-kernel/commands" {
  interface PackCommandTypes { "civil.save_string_return": z.output<typeof save> }
}

export function stringReturnCommand(edit: StringReturnEdit) {
  return { ...edit, type: SAVE_STRING_RETURN } as const;
}

const stored = z.looseObject({
  kind: z.literal(STRING_RETURN_KIND), id: key, levelId: key, name: z.string(),
  stringReturn: stringReturnDesignSchema,
});
type Decoded = { ok: true; data: z.output<typeof stored>; geometry: ReturnType<typeof buildStringReturn> }
  | { ok: false; reason: string };
const cache = new WeakMap<object, Decoded>();

/** Immutable model records share one solved alignment, tessellation and
 * quantity result between the property editor, plan, sections and export. */
function decode(record: object): Decoded {
  const hit = cache.get(record);
  if (hit) return hit;
  const read = stored.safeParse(record);
  if (!read.success) return { ok: false, reason: "Cannot read string return " + read.error.issues[0]?.path.join(".") };
  try {
    const geometry = buildStringReturn(read.data.stringReturn);
    const result = { ok: true, data: read.data, geometry } as const;
    cache.set(record, result);
    return result;
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "Invalid return geometry." };
  }
}

export function listStringReturns(model: ModelState): StringReturnEdit[] {
  return recordsOfKinds(model.elements, [STRING_RETURN_KIND]).filter(isLiveElement).map(record => {
    const read = decode(record);
    if (!read.ok) throw new Error(record.id + " " + read.reason);
    const { id, levelId, stringReturn } = read.data;
    return { id, levelId, design: structuredClone(stringReturn), expectedRevision: Number(model.revision), replace: true };
  });
}

export const STRING_RETURN_CLASS: PackClass = {
  id: STRING_RETURN_KIND, label: "Kerb return assembly", discipline: "civil",
  ifc: { entity: "IfcGeographicElement", predefinedType: "USERDEFINED", objectType: "KERB_RETURN_ASSEMBLY", exportOnly: true },
  recognize: { elementKinds: [STRING_RETURN_KIND], where: [{ path: "classId", op: "equals", value: STRING_RETURN_KIND }] },
  description: "A kerb and optional footway swept between two surveyed or drawn construction strings",
};
export const STRING_RETURN_KIND_ROW: ElementKindItem = {
  kind: STRING_RETURN_KIND, label: "Kerb return", nature: "physical", play: false, classId: STRING_RETURN_KIND,
  viewCategory: "structure", scheduleListing: "stored_order", upgrade: { newForOlderPeers: true },
  shape: {
    fields: [
      { name: "levelId", form: "text" }, { name: "name", form: "text", authored: true },
      { name: "stringReturn", form: "civil.string_return_design", authored: true },
    ],
    accepts: record => decode(record).ok,
    points(el) {
      const r = decode(el);
      return r.ok ? r.geometry.loft.outline : [];
    },
  },
  read(record) {
    const r = decode(record);
    return r.ok ? { ok: true } : r;
  },
  anchor(el) {
    const r = decode(el);
    return r.ok ? r.geometry.points[Math.floor(r.geometry.points.length / 2)] ?? null : null;
  },
  tagText(el) {
    const r = decode(el);
    return r.ok ? r.data.name : null;
  },
  pickShape(el) {
    const r = decode(el);
    return r.ok ? { form: "outline", points: r.geometry.loft.outline } : null;
  },
  planGraphics(el, ctx) {
    const r = decode(el);
    if (!r.ok || ctx.lookingUp || (ctx.levelId && ctx.levelId !== r.data.levelId)) return [];
    const loft = r.geometry.loft;
    const items: PlanGraphic[] = [{ form: "polyline", closed: true, pen: "medium", points: loft.outline }];
    if (r.data.stringReturn.footwayWidthMm && ctx.detail !== "coarse") items.push({
      form: "polyline", closed: false, pen: "thin",
      points: loft.geometry.sections.flatMap(s => s.points[1] ? [s.points[1]] : []),
    });
    return items;
  },
  solid(el, ctx) {
    const r = decode(el);
    if (!r.ok) return null;
    const { geometry, bottomMm } = r.geometry.loft;
    const body = corridorSolid(geometry, 0, ctx.whole === true, bottomMm);
    return { ...body, materialId: instanceMaterialId(el) ?? CIVIL_MATERIAL.concreteSidewalk };
  },
};

export const STRING_RETURN_MEASURES: MeasureRuleDef = {
  id: STRING_RETURN_KIND, label: "Kerb return assemblies", kinds: [STRING_RETURN_KIND],
  measures: [
    { key: "qto.length", kind: "length", unit: "m", from: "plan length of the tangent arcs", label: "Length", primary: true },
    { key: "qto.area", kind: "area", unit: "m2", from: "assembly plan triangles", label: "Area" },
    { key: "qto.volume", kind: "volume", unit: "m3", from: "integrated section depths", label: "Volume" },
    { key: "qto.count", kind: "count", unit: "ea", from: "one per return", label: "Count" },
  ],
  measure(el): Readonly<Record<string, number>> {
    const r = decode(el);
    if (!r.ok) return { "qto.count": 1 };
    const { lengthMm, areaMm2, volumeMm3 } = r.geometry;
    return { "qto.length": lengthMm / 1000, "qto.area": areaMm2 / 1e6, "qto.volume": volumeMm3 / 1e9, "qto.count": 1 };
  },
};

export const SAVE_STRING_RETURN_COMMAND: PackCommandDef = {
  type: SAVE_STRING_RETURN, schema: save,
  execute(model, command) {
    return guard(() => {
      const parsed = save.safeParse(command);
      if (!parsed.success) refuse("invalid_value", "Check the construction strings. " + parsed.error.issues[0]?.message);
      const { levelId, design, replace, expectedRevision } = parsed.data;
      const id = asElementId(parsed.data.id);
      if (expectedRevision !== model.revision) refuse("invalid_value", "The model has changed. Reopen the return.", [id]);
      const reader = new TrackedReader(model);
      const level = reader.get(asElementId(levelId));
      if (level.kind !== "level" || !isLiveElement(level)) refuse("wrong_kind", "Choose a live site level.", [level.id]);
      const old = reader.find(id);
      if (replace) {
        if (!old || !isLiveElement(old) || String(old.kind) !== STRING_RETURN_KIND)
          refuse("wrong_kind", "Choose an existing construction string return.", [id]);
        const existing = decode(old);
        if (!existing.ok) refuse("invalid_value", existing.reason, [id]);
        if (existing.data.levelId !== levelId) refuse("invalid_value", "Keep the existing return on its site level.", [id]);
      } else if (old) refuse("already_exists", "Choose a new ID or edit the existing return.", [id]);
      const record = {
        ...(old ?? { id, kind: STRING_RETURN_KIND, levelId, version: 0, authoredRev: {}, classId: STRING_RETURN_KIND,
          partition: { level: level.name, zone: "Z1", discipline: "civil" } }),
        name: design.name, stringReturn: design,
      };
      const read = decode(record);
      if (!read.ok) refuse("invalid_value", read.reason, [id]);
      const working = draftElements(model.elements);
      working[id] = packElementRecord([STRING_RETURN_KIND_ROW], record);
      return finish(reader, working, [id], [], () => [], { summary: [(old ? "Edited " : "Created ") + design.name + "."] });
    });
  },
};

export function previewStringReturn(model: ModelState, edit: StringReturnEdit, serverFeatures?: readonly string[]) {
  const command = stringReturnCommand(edit);
  const result = withUpgradePolicy(feature => serverFeatures?.includes(feature) ?? true, () => executeCommand(model, command));
  if (!result.ok) throw new Error(result.error.message);
  const record = result.model.elements[asElementId(edit.id.trim())];
  if (!record) throw new Error("The preview did not create a kerb return.");
  const r = decode(record);
  if (!r.ok) throw new Error(r.reason);
  return { model: result.model, command, geometry: r.geometry };
}

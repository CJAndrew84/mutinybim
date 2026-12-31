// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, isLiveElement, packElementRecord, recordsOfKinds,
  type BimElement, type ElementKindItem, type IfcRelationRow, type ModelState, type PlanGraphic,
} from "@permitzip/bim-kernel";
import type { PackClass } from "@permitzip/bim-pack/runtime";
import { corridorSolid } from "./corridor-graphics";
import { decodeCorridor } from "./corridor-model";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { combineRoadParts } from "./kerb-solids";
import { linkedPaving, pavingSchema } from "./linked-paving";
import { markingBody, markingSchema } from "./linked-markings";
import { CIVIL_MATERIAL } from "./materials";

const kind = "civil.corridor_detail";
const classes = { course: "civil.footway_course", tactile: "civil.tactile_paving", marking: "civil.road_marking" };
const byClass = (id: string) => ({ elementKinds: [kind], where: [{ path: "classId", op: "equals" as const, value: id }] });
export const DETAIL_CLASSES: readonly PackClass[] = [
  { id: classes.course, label: "Footway course", discipline: "civil", recognize: byClass(classes.course),
    ifc: { entity: "IfcCourse", predefinedType: "PAVEMENT", exportOnly: true } },
  { id: classes.tactile, label: "Tactile paving", discipline: "civil", recognize: byClass(classes.tactile),
    ifc: { entity: "IfcPavement", predefinedType: "RIGID", exportOnly: true } },
  { id: classes.marking, label: "Road marking", discipline: "civil", recognize: byClass(classes.marking),
    ifc: { entity: "IfcSurfaceFeature", predefinedType: "LINEMARKING", exportOnly: true } },
];

const key = z.string().trim().min(1).max(120);
const rule = z.union([pavingSchema, z.strictObject({ kind: z.literal("marking"), layout: markingSchema })]);
const detail = z.looseObject({
  kind: z.literal(kind), name: key, hostId: key, levelId: key, rule, classId: key,
}).refine(d => classes[d.rule.kind] === d.classId, "The detail class must match its construction.");
type Detail = z.output<typeof detail>;
export type CorridorDetailRule = z.output<typeof rule>;

const parsed = new WeakMap<object, Detail>();
function read(el: object) {
  const hit = parsed.get(el);
  if (hit) return hit;
  const result = detail.safeParse(el);
  if (!result.success) return null;
  parsed.set(el, result.data);
  return result.data;
}

function resolved(el: BimElement, elements: ModelState["elements"]) {
  const part = read(el);
  const host = part && elements[part.hostId];
  if (!part || !host || !isLiveElement(host)) return null;
  const r = decodeCorridor(host);
  return r.ok && r.item.levelId === part.levelId ? { rule: part.rule, d: r.item.design, g: r.geometry } : null;
}

function body(r: CorridorDetailRule, d: CorridorDesign, g: CorridorGeometry) {
  if (r.kind === "marking") return markingBody(r.layout, d, g);
  const parts = linkedPaving(r, d, g).map(part => corridorSolid(part.geometry, r.depthMm, false));
  const first = parts.shift();
  if (!first) return null;
  const shape = combineRoadParts(first, parts);
  const materialId = r.kind === "tactile" ? CIVIL_MATERIAL.adaTactileYellow :
    r.coverMm === 0 ? CIVIL_MATERIAL.concreteSidewalk : r.coverMm >= 80 ? CIVIL_MATERIAL.crushedStone : CIVIL_MATERIAL.asphaltPaving;
  return shape.form === "mesh" ? { ...shape, materialId } : shape;
}

// No independent coordinates to get stale. The body, IFC writer and plan consume
// the same immutable host record. A missing host leaves the original link intact.
export const DETAIL_KIND: ElementKindItem = {
  kind, label: "Corridor detail", nature: "physical", viewCategory: "structure", play: false,
  upgrade: { newForOlderPeers: true },
  shape: {
    fields: [{ name: "hostId", form: "id" }, { name: "levelId", form: "text" },
      { name: "name", form: "text" }, { name: "rule", form: "civil.detail_rule" }],
    accepts: el => !!read(el),
  },
  read: el => read(el) ? { ok: true } : { ok: false, reason: "Invalid corridor detail." },
  tagText: el => read(el)?.name ?? null,
  solid(el, ctx) {
    const part = resolved(el, ctx.elements);
    if (!part) return null;
    try { return body(part.rule, part.d, part.g); }
    catch (e) {
      if (ctx.whole) throw e;
      return null;
    }
  },
  planGraphics(el, ctx) {
    if (ctx.lookingUp) return [];
    const part = resolved(el, ctx.elements);
    if (!part || part.rule.kind === "marking" || part.rule.coverMm > 0) return [];
    try {
      return linkedPaving(part.rule, part.d, part.g).map(({ outline }): PlanGraphic =>
        ({ form: "polyline", closed: true, pen: "thin", points: outline }));
    } catch { return []; }
  },
};

export const DETAIL_IFC: IfcRelationRow = {
  id: "civil.marking_host", label: "Road below a marking", kinds: [kind],
  relations(el, elements) {
    const p = read(el);
    return { objects: [], relations: p?.rule.kind === "marking" && elements[p.hostId] ?
      [{ entity: "IfcRelAdheresToElement", relating: asElementId(p.hostId), related: [el.id] }] : [] };
  },
};

export function detailRecord(host: BimElement, id: string, name: string, construction: CorridorDetailRule, source: string, guid?: string) {
  const record = decodeCorridor(host);
  if (!record.ok) throw new Error("Choose a corridor as the host for " + name);
  return packElementRecord([DETAIL_KIND], {
    id: asElementId(id), kind, version: 1, authoredRev: {}, partition: host.partition,
    name, hostId: host.id, levelId: record.item.levelId, classId: classes[construction.kind], rule: construction,
    ...(guid ? { provenance: { source, ifcReferenceId: source, ifcGlobalId: guid } } : {}),
  });
}

/** Add only the missing bindings of an older example, never replace a saved
 * corridor, a deleted detail or any record the user has created. */
export function attachExampleDetails(model: ModelState, seed: ModelState): ModelState {
  if (model.modelId !== seed.modelId || Object.values(model.elements).some(e => String(e.kind) === kind)) return model;
  const extra: Record<string, BimElement> = {};
  for (const el of recordsOfKinds(seed.elements, [kind])) {
    const part = read(el);
    if (!part || model.elements[el.id]) return model;
    const host = model.elements[part.hostId];
    if (!host || !isLiveElement(host) || !decodeCorridor(host).ok) return model;
    extra[el.id] = el;
  }
  return Object.keys(extra).length ? { ...model, elements: { ...model.elements, ...extra } } : model;
}

type PlanPart = { id: string; type: "course" | "tactile" | "white" | "yellow"; paths: { x: number; y: number }[][] };

/** The plan preview can have different geometry from the saved products. */
export function corridorDetailPlan(model: ModelState, roads: ReadonlyMap<string, { design: CorridorDesign; geometry: CorridorGeometry }>) {
  return recordsOfKinds(model.elements, [kind]).flatMap((el): PlanPart[] => {
    const part = read(el);
    const road = part && roads.get(part.hostId);
    if (!part || !road) return [];
    try {
      const rule = part.rule;
      if (rule.kind === "marking") {
        const mesh = markingBody(rule.layout, road.design, road.geometry);
        if (!mesh) return [];
        const { positionsMm: v, indices } = mesh;
        const paths: PlanPart["paths"] = [];
        for (let i = 0; i < indices.length; i += 3) {
          const triangle = [indices[i], indices[i + 1], indices[i + 2]].flatMap(k => {
            if (k === undefined) return [];
            const x = v[k * 3], y = v[k * 3 + 1];
            return x === undefined || y === undefined ? [] : [{ x, y }];
          });
          const [a, b, c] = triangle;
          if (a && b && c && (b.x - a.x) * (c.y - a.y) > (b.y - a.y) * (c.x - a.x)) paths.push(triangle);
        }
        return [{ id: el.id, type: rule.layout.colour, paths }];
      }
      if (rule.coverMm > 0) return [];
      const paths = linkedPaving(rule, road.design, road.geometry).map(p => p.outline);
      return [{ id: el.id, type: rule.kind, paths }];
    } catch { return []; }
  });
}

/** Top courses only: the ground cut follows the same solved footways as IFC. */
export function corridorPavingGeometry(elements: ModelState["elements"], hostId: string, d: CorridorDesign, g: CorridorGeometry) {
  return recordsOfKinds(elements, [kind]).flatMap(el => {
    const p = read(el);
    if (p?.hostId !== hostId || p.rule.kind !== "course" || p.rule.coverMm !== 0) return [];
    // A refused/folded course retains its original reference product; it must
    // not take the entire valid ground clip away with it.
    try { return linkedPaving(p.rule, d, g).map(part => part.geometry); }
    catch { return []; }
  });
}

// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { areaConvexPieces, asElementId, convexIntersectionArea, isLiveElement, packElementRecord, recordsOfKinds,
  type BimElement, type ElementKindItem, type ModelState, type KindSolidShape, type Vec2 } from "@permitzip/bim-kernel";
import type { PackClass } from "@permitzip/bim-pack/runtime";
import { decodeCorridor } from "./corridor-model";
import type { CorridorGeometry } from "./corridor-types";
import { kerbStrips } from "./kerb-solids";
import { assemblyGeometry } from "./assembly-geometry";
import { corridorPavingGeometry } from "./corridor-details";
import { CIVIL_MATERIAL } from "./materials";

export const GROUND_KIND = "civil.corridor_ground";
export const GROUND_CLASS: PackClass = {
  id: GROUND_KIND, label: "Corridor-clipped ground", discipline: "civil",
  recognize: { elementKinds: [GROUND_KIND] },
  ifc: { entity: "IfcGeographicElement", predefinedType: "TERRAIN", exportOnly: true },
};
const point = z.object({ x: z.number(), y: z.number(), z: z.number() });
type Point = z.output<typeof point>;
const triangle = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative(), z.number().int().nonnegative()]);
const schema = z.looseObject({
  kind: z.literal(GROUND_KIND), name: z.string().min(1), classId: z.literal(GROUND_KIND),
  hostIds: z.array(z.string()).min(1), points: z.array(point).min(3), faces: z.array(triangle).min(1),
}).refine(r => r.faces.every(f => f.every(i => i < r.points.length)), "Ground face references a missing vertex.");
type Ground = z.output<typeof schema>;
const parsed = new WeakMap<object, Ground>();
function read(el: object) {
  const prior = parsed.get(el);
  if (prior) return prior;
  const r = schema.safeParse(el);
  if (!r.success) return null;
  parsed.set(el, r.data);
  return r.data;
}
const cross = (a: Vec2, b: Vec2, c: Vec2) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const CELL = 4000;
function cells(poly: readonly Vec2[], visit: (key: string) => void) {
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  for (let x = Math.floor(Math.min(...xs)/CELL); x <= Math.floor(Math.max(...xs)/CELL); x++)
    for (let y = Math.floor(Math.min(...ys)/CELL); y <= Math.floor(Math.max(...ys)/CELL); y++) visit(x + ":" + y);
}
function triangles(g: CorridorGeometry): Vec2[][] {
  const points = g.sections.flatMap(s => s.points);
  return g.faces.flatMap(f => {
    const a = points[f.a], b = points[f.b], c = points[f.c];
    return a && b && c && Math.abs(cross(a,b,c)) > .01 ? [[a,b,c]] : [];
  });
}
/** Use the actual solved road, kerb, footway and non-marking assembly faces,
 * not a centreline buffer or the nominal junction radius. */
function masks(ground: Ground, elements: ModelState["elements"]) {
  const index = new Map<string, Vec2[][]>();
  const add = (g: CorridorGeometry) => {
    for (const t of triangles(g)) cells(t, key => {
      const bucket = index.get(key) ?? [];
      bucket.push(t); index.set(key, bucket);
    });
  };
  for (const id of ground.hostIds) {
    const host = elements[id];
    if (!host || !isLiveElement(host)) continue;
    const r = decodeCorridor(host);
    if (!r.ok) return null;
    add(r.geometry);
    kerbStrips(r.item.design, r.geometry).forEach(add);
    assemblyGeometry(r.item.design, r.geometry).forEach(p => {
      if (p.component.kind !== "marking" && p.component.kind !== "kerb") add(p.geometry);
    });
    corridorPavingGeometry(elements, id, r.item.design, r.geometry).forEach(add);
  }
  return index;
}
/** The uncut terrain is immutable. Subtract the union of the latest footprint
 * from each original triangle, preserving its plane at all new vertices. */
export function cutGround(points: readonly Point[], faces: readonly (readonly [number,number,number])[],
  index: ReadonlyMap<string, readonly Vec2[][]>) {
  const positionsMm: number[] = [], indices: number[] = [], vertices = new Map<string,number>();
  function vertex(p: Point) {
    const key = [p.x,p.y,p.z].map(n => Math.round(n*1000)).join(",");
    const old = vertices.get(key);
    if (old !== undefined) return old;
    const i = positionsMm.length/3;
    positionsMm.push(p.x,p.y,p.z); vertices.set(key,i); return i;
  }
  for (const [i,j,k] of faces) {
    const a = points[i], b = points[j], c = points[k];
    if (!a || !b || !c) continue;
    const det = cross(a,b,c);
    if (Math.abs(det) <= .01) continue;
    const candidates = new Set<Vec2[]>();
    cells([a,b,c], key => index.get(key)?.forEach(t => candidates.add(t)));
    const holes = [...candidates].filter(t => convexIntersectionArea([a,b,c],t) > .01);
    const zAt = (p: Vec2) => a.z + (b.z-a.z)*cross(a,p,c)/det + (c.z-a.z)*cross(a,b,p)/det;
    for (const piece of holes.length ? areaConvexPieces([a,b,c], holes) : [det > 0 ? [a,b,c] : [a,c,b]]) {
      const first = piece[0];
      if (!first) continue;
      for (let n=1;n+1<piece.length;n++) {
        const second=piece[n], third=piece[n+1];
        if (!second || !third || cross(first,second,third)<=.01) continue;
        indices.push(...[first,second,third].map(p => vertex({...p,z:zAt(p)})));
      }
    }
  }
  return { positionsMm, indices };
}
// The editor can build several equivalent element tables for plan, 3D and IFC.
// Retain the mesh while the immutable corridor and detail records agree.
const cache = new WeakMap<object, { dependencies: (BimElement | undefined)[]; shape: KindSolidShape }>();
export const GROUND_ROW: ElementKindItem = {
  kind: GROUND_KIND, label: "Corridor-clipped ground", nature: "physical", viewCategory: "structure", play: false,
  upgrade: { newForOlderPeers: true },
  shape: { fields: [{name:"hostIds",form:"civil.ground_hosts"},{name:"points",form:"civil.ground_points"},
    {name:"faces",form:"civil.ground_faces"},{name:"name",form:"text"}], accepts: el => !!read(el) },
  read: el => read(el) ? {ok:true} : {ok:false,reason:"Invalid corridor-clipped ground."},
  tagText: el => read(el)?.name ?? null,
  solid(el, ctx) {
    const g=read(el);
    if (!g) return null;
    const dependencies = [...g.hostIds.map(id => ctx.elements[id]),
      ...recordsOfKinds(ctx.elements, ["civil.corridor_detail"])];
    const prior=cache.get(el);
    if(prior && prior.dependencies.length===dependencies.length &&
      prior.dependencies.every((value,i)=>value===dependencies[i])) return prior.shape;
    const index=masks(g,ctx.elements);
    if(!index) return null;
    const mesh=cutGround(g.points,g.faces,index);
    if(!mesh.indices.length) return null;
    const result: KindSolidShape = {...mesh,form:"mesh",category:"structure",role:"architecture",materialId:CIVIL_MATERIAL.turfLawn};
    cache.set(el,{dependencies,shape:result});
    return result;
  },
};
export function groundRecord(host: BimElement, id: string, name: string, hostIds: string[],
  points: Point[], faces: [number,number,number][], source: string, guid: string) {
  return packElementRecord([GROUND_ROW], {
    id:asElementId(id),kind:GROUND_KIND,version:1,authoredRev:{},partition:host.partition,
    classId:GROUND_KIND,name,hostIds,points,faces,
    provenance:{source,ifcReferenceId:source,ifcGlobalId:guid},
  });
}
/** Migrate only known example snapshots. Do not replace edited corridors or existing ground records. */
export function attachExampleGround(model: ModelState, seed: ModelState): ModelState {
  if(model.modelId!==seed.modelId || recordsOfKinds(model.elements,[GROUND_KIND]).length) return model;
  const extras: Record<string,BimElement>={};
  for(const e of recordsOfKinds(seed.elements,[GROUND_KIND])) {
    const g=read(e);
    if(!g || model.elements[e.id] || !g.hostIds.every(id => { const host = model.elements[id]; return !!host && decodeCorridor(host).ok; })) return model;
    extras[e.id]=e;
  }
  return Object.keys(extras).length ? {...model,elements:{...model.elements,...extras}} : model;
}

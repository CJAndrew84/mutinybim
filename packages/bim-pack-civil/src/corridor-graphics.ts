// SPDX-License-Identifier: Apache-2.0
import type { BimElement, ElementKindItem, KindSolidShape, PlanGraphic, Vec2 } from "@permitzip/bim-kernel";
import { CORRIDOR_KIND, decodeCorridor } from "./corridor-model";
import type { CorridorGeometry } from "./corridor-types";
import { CIVIL_MATERIAL } from "./materials";
import { corridorTin } from "./corridor-report";
import { gradingSurfaceQuery, gradingSurfaceRecord, trianglePlane } from "./surfaces";
import { combineRoadParts, kerbStrips } from "./kerb-solids";
import { roadAssetPlan, roadAssetSolids } from "./road-assets-solids";
import { civilStationText } from "./stationing";

function boundary(g: CorridorGeometry): number[] {
  const width = g.sections[0]?.points.length ?? 0;
  const last = (g.sections.length - 1) * width;
  const indices = g.sections.map((_, i) => i * width);
  for (let j = 1; j < width; j++) indices.push(last + j);
  for (let i = last - 1; i >= width - 1; i -= width) indices.push(i);
  for (let j = width - 2; j > 0; j--) indices.push(j);
  return indices;
}

function footprint(g: CorridorGeometry): Vec2[] {
  const points = g.sections.flatMap(s => s.points);
  return boundary(g).flatMap(i => points[i] ? [points[i]] : []);
}

function centreline(el: BimElement) {
  const r = decodeCorridor(el);
  if (!r.ok) return [];
  const j = r.item.design.template.findIndex(p => p.offsetMm === 0);
  return r.geometry.sections.flatMap(s => s.points[j] ? [s.points[j]] : []);
}

/** A closed mesh in the viewer. File exports use the exact same faces as closed, pitched prisms. */
export function corridorSolid(g: CorridorGeometry, depth: number, whole: boolean): KindSolidShape {
  const top = g.sections.flatMap(s => s.points);
  const body = { category: "structure", role: "architecture" } as const;
  if (whole) {
    const blocks = g.faces.map(f => {
      const a = top[f.a], b = top[f.b], c = top[f.c];
      if (!a || !b || !c) throw new Error("Missing corridor face vertex.");
      const plane = trianglePlane(a, b, c);
      if (!plane) throw new Error("Degenerate corridor triangle.");
      const outline = [a, b, c].map(({ x, y }) => ({ x, y }));
      return { outline, z0: a.z - depth, z1: a.z, tilt0: plane.tilt1, tilt1: plane.tilt1 };
    });
    return { ...body, form: "prisms", divided: true, blocks };
  }
  const n = top.length;
  const bottom = top.map(p => ({ ...p, z: p.z - depth }));
  const points = [...top, ...bottom];
  const indices: number[] = [];
  const convex = g.faces.map(({ a, b, c }) => {
    indices.push(a, b, c, a + n, c + n, b + n);
    const face = [a, b, c];
    return { r0: face.flatMap(i => bottom[i] ? [bottom[i]] : []), r1: face.flatMap(i => top[i] ? [top[i]] : []) };
  });
  const rim = boundary(g);
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length];
    if (b !== undefined) indices.push(a, a + n, b + n, a, b + n, b);
  });
  return {
    ...body, form: "mesh", positionsMm: points.flatMap(p => [p.x, p.y, p.z]), indices, convex,
    uvs: points.flatMap(p => [p.x / 4000, p.y / 4000]), materialId: CIVIL_MATERIAL.asphaltPaving,
  };
}

const surfaceCache = new WeakMap<BimElement, ReturnType<typeof gradingSurfaceQuery>>();
export const CORRIDOR_KIND_ROW: ElementKindItem = {
  kind: CORRIDOR_KIND, label: "Road corridor", nature: "physical", play: false, classId: CORRIDOR_KIND,
  upgrade: { newForOlderPeers: true },
  shape: {
    fields: [
      { name: "levelId", form: "text" }, { name: "name", form: "text", authored: true },
      { name: "corridor", form: "civil.corridor_design", authored: true },
    ],
    accepts: record => decodeCorridor(record).ok,
    polyline3d: centreline,
    points(el) {
      const r = decodeCorridor(el);
      return r.ok ? footprint(r.geometry) : [];
    },
  },
  read(record) {
    const r = decodeCorridor(record);
    return r.ok ? { ok: true } : r;
  },
  anchor(el) {
    const points = centreline(el);
    return points[Math.floor(points.length / 2)] ?? null;
  },
  tagText(el) {
    const r = decodeCorridor(el);
    return r.ok ? r.item.design.name : null;
  },
  pickShape(el) {
    const r = decodeCorridor(el);
    return r.ok ? { form: "outline", points: footprint(r.geometry) } : null;
  },
  planGraphics(el, ctx) {
    if (ctx.lookingUp) return [];
    const r = decodeCorridor(el);
    if (!r.ok || (ctx.levelId && ctx.levelId !== r.item.levelId)) return [];
    const { sections } = r.geometry;
    const design = r.item.design;
    const graphics: PlanGraphic[] = [{ form: "polyline", closed: true, pen: "medium", points: footprint(r.geometry) }];
    for (const [j, v] of design.template.entries()) {
      if (j === 0 || j === design.template.length - 1 || (v.offsetMm && ctx.detail === "coarse")) continue;
      graphics.push({ form: "polyline", closed: false, pen: "thin",
        points: sections.flatMap(s => s.points[j] ? [s.points[j]] : []), ...(v.offsetMm === 0 ? { dash: "center" } : {}) });
    }
    if (ctx.discipline === "civil" && ctx.detail !== "coarse") {
      let last = -Infinity;
      for (const s of sections) {
        const left = s.points.at(-1);
        if (!left || s.stationMm - last < 38 * ctx.scale) continue;
        if (Math.abs((s.stationMm - design.startStationMm) / design.intervalMm % 1) > 1e-6) continue;
        const a = s.directionDeg * Math.PI / 180;
        const at = { x: left.x - Math.sin(a) * 2.2 * ctx.scale, y: left.y + Math.cos(a) * 2.2 * ctx.scale };
        graphics.push({ form: "line", a: left, b: at, pen: "thin" },
          { form: "text", at, text: civilStationText(s.stationMm, ctx.unitSystem ?? "metric"), heightMm: 1.8,
            anchor: "middle", rotationDeg: (s.directionDeg + 270) % 180 - 90, paperOffsetMm: { x: 0, y: -1.5 } });
        last = s.stationMm;
      }
    }
    for (const k of kerbStrips(design, r.geometry)) {
      graphics.push({ form: "polyline", closed: true, pen: "thin", points: footprint(k) });
    }
    graphics.push(...roadAssetPlan(design, r.geometry, ctx.discipline === "civil" && ctx.detail !== "coarse"));
    return graphics;
  },
  solid(el, ctx) {
    const r = decodeCorridor(el);
    if (!r.ok) return null;
    const d = r.item.design;
    const whole = ctx.whole === true;
    return combineRoadParts(corridorSolid(r.geometry, d.depthMm, whole),
      [...kerbStrips(d, r.geometry).map(k => corridorSolid(k, (d.kerb?.upstandMm ?? 0) + 160, whole)),
        ...roadAssetSolids(d, r.geometry, whole)]);
  },
  surfaceQuery(el) {
    const cached = surfaceCache.get(el);
    if (cached) return cached;
    const r = decodeCorridor(el);
    if (!r.ok) return null;
    const tin = corridorTin(r.item.design, r.geometry);
    const evaluator = gradingSurfaceQuery(gradingSurfaceRecord(el.id, tin));
    surfaceCache.set(el, evaluator);
    return evaluator;
  },
};

// SPDX-License-Identifier: Apache-2.0
import type { KindSolidShape, PlanGraphic } from "@permitzip/bim-kernel";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { roadAssetSchedule, STOP_WIDTH_MM, type AssetPoint } from "./road-assets";

type Point = { x: number; y: number; z: number };
type Block = { base: Point[]; height: number };

function post(p: Point, radius: number, height: number): Block {
  return { height, base: Array.from({ length: 12 }, (_, i) => {
    const t = Math.PI * i / 6;
    return { x: p.x + radius * Math.cos(t), y: p.y + radius * Math.sin(t), z: p.z };
  }) };
}

/** A run with a fixed horizontal width and a vertical thickness. */
function slab(a: Point, b: Point, width: number, height: number): Block {
  const dx = b.x - a.x, dy = b.y - a.y;
  const f = width / (2 * Math.hypot(dx, dy));
  const side = (p: Point, sign: number) => ({ x: p.x - dy * f * sign, y: p.y + dx * f * sign, z: p.z });
  return { height, base: [side(a, -1), side(b, -1), side(b, 1), side(a, 1)] };
}

function strip(out: Block[], path: readonly Point[], width: number, height: number) {
  for (const [i, p] of path.entries()) {
    const prev = path[i - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) > .00001) out.push(slab(prev, p, width, height));
  }
}

function mount(p: AssetPoint, height: number, left: number, ahead = 0) {
  const a = p.directionDeg * Math.PI / 180;
  return { x: p.x + Math.cos(a) * ahead - Math.sin(a) * left, y: p.y + Math.sin(a) * ahead + Math.cos(a) * left, z: p.z + height };
}

/** These are physical envelopes. Removal assets stay on the schedule only. */
function assetBlocks(design: CorridorDesign, geometry: CorridorGeometry) {
  const out: Block[] = [];
  const assets = new Map(design.assets?.map(a => [a.id, a]));
  for (const row of roadAssetSchedule(design, geometry)) {
    const a = assets.get(row.assetId), p = row.points[0];
    if (!a || !p || a.stage === "remove") continue;
    if ("foundation" in a && a.foundation) {
      const { widthMm, lengthMm, depthMm } = a.foundation;
      out.push(slab(mount(p, -depthMm, 0, -lengthMm / 2), mount(p, -depthMm, 0, lengthMm / 2), widthMm, depthMm));
    }
    switch (a.kind) {
      case "lighting": {
        const tip = a.armMm * (p.offsetMm >= 0 ? -1 : 1);
        out.push(post(p, 70, a.heightMm));
        if (tip) out.push(slab(mount(p, a.heightMm - 70, 0), mount(p, a.heightMm - 70, tip), 70, 70));
        out.push(slab(mount(p, a.heightMm, tip - 350), mount(p, a.heightMm, tip + 350), 280, 115));
        break;
      }
      case "signal":
        out.push(post(p, 60, a.heightMm), slab(mount(p, a.heightMm, -170), mount(p, a.heightMm, 170), 220, 950));
        strip(out, row.stopLine ?? [], STOP_WIDTH_MM, 3);
        break;
      case "sign":
        out.push(post(p, 55, a.clearanceMm),
          slab(mount(p, a.clearanceMm, -a.widthMm / 2), mount(p, a.clearanceMm, a.widthMm / 2), 45, a.heightMm));
        break;
      case "marking": strip(out, row.points, a.widthMm, 3); break;
      case "barrier": strip(out, row.points, a.widthMm, a.heightMm); break;
    }
  }
  return out;
}

/** The model and file export share the same closed volumes, including longitudinal grade. */
function part({ base, height }: Block, whole: boolean): KindSolidShape {
  const common = { role: "architecture", category: "structure" } as const;
  const a = base[0], b = base[1];
  if (!a || !b) throw new Error("Missing road asset geometry.");
  if (whole) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const k = (b.z - a.z) / (dx * dx + dy * dy);
    const tilt = { at: { x: a.x, y: a.y }, rise: { x: k * dx, y: k * dy } };
    return { ...common, form: "prisms", blocks: [{
      outline: base.map(({ x, y }) => ({ x, y })), z0: a.z, z1: a.z + height,
      ...(k ? { tilt0: tilt, tilt1: tilt } : {}),
    }] };
  }
  const top = base.map(p => ({ ...p, z: p.z + height }));
  const n = base.length, indices: number[] = [];
  for (let i = 1; i < n - 1; i++) indices.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, j, j + n, i, j + n, i + n);
  }
  const all = [...base, ...top];
  return { ...common, form: "mesh", indices, positionsMm: all.flatMap(p => [p.x, p.y, p.z]),
    uvs: all.flatMap(p => [p.x / 4000, p.y / 4000]), convex: [{ r0: base, r1: top }] };
}

export function roadAssetSolids(design: CorridorDesign, geometry: CorridorGeometry, whole: boolean) {
  return assetBlocks(design, geometry).map(block => part(block, whole));
}

export function roadAssetPlan(design: CorridorDesign, geometry: CorridorGeometry, labels: boolean): PlanGraphic[] {
  const result: PlanGraphic[] = assetBlocks(design, geometry).map(({ base }) =>
    ({ form: "polyline", points: base, closed: true, pen: "thin" }));
  if (labels) for (const item of roadAssetSchedule(design, geometry)) {
    const p = item.points[0];
    if (!p || item.points.length !== 1 || item.stage === "remove") continue;
    result.push({ form: "text", at: p, text: item.id, heightMm: 1.8, anchor: "middle", rotationDeg: 0, paperOffsetMm: { x: 0, y: -2 } });
  }
  return result;
}

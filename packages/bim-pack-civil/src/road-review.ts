// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { ModelState, Vec2 } from "@permitzip/bim-kernel";
import { corridorPieces, pointAlong } from "./corridor-pieces";
import type { CorridorDesign } from "./corridor-types";
import { DESIGN_VEHICLES, solveVehicleSweptPath, type DesignVehicleSpec } from "./swept-path";

export const trackingSchema = z.strictObject({
  vehicle: z.enum(["car", "su_30", "refuse_truck", "fire_apparatus", "wb_50", "wb_67"]),
  offsetMm: z.number().min(-20000).max(20000),
  clearanceMm: z.number().min(0).max(10000),
  reverseRoute: z.boolean(),
  turnRadiusMm: z.number().min(1000).max(100000).optional(),
});
export type TrackingOptions = z.infer<typeof trackingSchema>;
const car: DesignVehicleSpec = { id: "car", name: "Example car", widthFt: 1850 / 304.8, wheelbaseFt: 2800 / 304.8,
  frontOverhangFt: 900 / 304.8, rearOverhangFt: 950 / 304.8, maxSteerAngleDeg: 36 };

function samples(d: CorridorDesign, offset: number) {
  const pieces = corridorPieces(d.alignment);
  const length = pieces.reduce((total, p) => total + p.lengthMm, 0);
  const step = Math.max(400, length / 3500);
  const points: Vec2[] = [];
  for (const p of pieces) {
    const count = Math.ceil(p.lengthMm / step);
    for (let i = points.length ? 1 : 0; i <= count; i++) {
      const at = pointAlong(p, p.lengthMm * i / count), a = at.directionDeg * Math.PI / 180;
      points.push({ x: at.point.x - offset * Math.sin(a), y: at.point.y + offset * Math.cos(a) });
    }
  }
  return points;
}

// Construct a circular turn between the approach and departure tangent, preserving the offset lane.
function turn(d: CorridorDesign, branch: CorridorDesign, o: TrackingOptions) {
  const j = branch.junction;
  const r = o.turnRadiusMm;
  if (!j || !r) throw new Error("Choose a connected side road.");
  const hand = (j.side === "left" ? 1 : -1) * (o.reverseRoute ? -1 : 1);
  const main = samples(d, o.reverseRoute ? -o.offsetMm : o.offsetMm);
  if (o.reverseRoute) main.reverse();
  const side = samples(branch, o.offsetMm);
  const p = side[0], q = side[1];
  if (!p || !q) throw new Error("Missing departure tangent.");
  const angle = Math.atan2(q.y - p.y, q.x - p.x) - hand * Math.PI / 2;
  const u = { x: Math.cos(angle), y: Math.sin(angle) }, v = { x: -hand * u.y, y: hand * u.x };
  const project = (a: Vec2, b: Vec2) => (a.x - p.x) * b.x + (a.y - p.y) * b.y;
  const run = hand * o.offsetMm;
  const world = (a: number, b: number) => ({ x: p.x + u.x * a + v.x * b, y: p.y + u.y * a + v.y * b });
  const firstLeg = corridorPieces(branch.alignment)[0];
  if (!firstLeg || firstLeg.kind !== "line" || run + r > firstLeg.lengthMm || run + r < 0)
    throw new Error("Choose a radius that fits the side-road tangent.");
  const approach = [...main].reverse().findIndex(t => project(t, u) < -r);
  const start = main.length - approach - 1;
  const end = side.findIndex(t => project(t, v) > run + r);
  const before = main[start];
  if (approach < 0 || !before || end < 1 || Math.abs(project(before, v) - run) > .1 || Math.abs(project(before, u) + r) > 1000)
    throw new Error("The approach needs a longer straight. Try a different turn radius.");
  const count = Math.max(16, Math.ceil(r * Math.PI / 800));
  const curve = Array.from({ length: count + 1 }, (_, i) => {
    const t = i * Math.PI / (count * 2);
    return world(r * (Math.sin(t) - 1), run + r * (1 - Math.cos(t)));
  });
  return [...main.slice(0, start + 1), ...curve, ...side.slice(end)];
}

export function roadTracking(design: CorridorDesign, options: TrackingOptions, model?: ModelState, branch?: CorridorDesign) {
  const o = trackingSchema.parse(options);
  const path = branch ? turn(design, branch, o) : samples(design, o.reverseRoute ? -o.offsetMm : o.offsetMm);
  if (o.reverseRoute && !branch) path.reverse();
  const length = path.reduce((sum, p, i) => {
    const prev = path[i - 1];
    return sum + (prev ? Math.hypot(p.x - prev.x, p.y - prev.y) : 0);
  }, 0);
  if (length > 5000000) throw new Error("Choose a route under 5 km for tracking.");
  return solveVehicleSweptPath(path, o.vehicle === "car" ? car : DESIGN_VEHICLES[o.vehicle],
    { stepMm: Math.max(300, length / 4000), clearanceBufferFt: o.clearanceMm / 304.8, model });
}

// SPDX-License-Identifier: Apache-2.0
import { edgeTarget } from "./target-links";
import type { CorridorDesign } from "./corridor-types";
import { corridorPieces, pointAlong } from "./corridor-pieces";
import { widthProfile } from "./corridor-width";
import { solveTangentReturn } from "./kerb-tangent";
import { kerbReturnPlan, type KerbReturnDesign } from "./kerb-return";
import { pathCurvatureAt, pathTurn } from "./road-geometry";

type Side = "left" | "right";
const degree = Math.PI / 180;

/** X points along the entering mainline tangent. Y points out along the
 * original approach, with its origin at the lane edge. Mirror the right
 * corner, so both offsets and turns are positive towards the local left. */
export function approachReturn(d: CorridorDesign, side: Side, setback: number,
  square: ReturnType<typeof kerbReturnPlan>, radiusMm: number, design?: KerbReturnDesign) {
  const first = d.alignment[0], second = d.alignment[1];
  if (!first || !second || first.bulge || first.transition) throw new Error("The side road needs a straight first tangent.");
  const initial = Math.hypot(second.xMm - first.xMm, second.yMm - first.yMm);
  const start = initial - setback;
  if (start <= 0) throw new Error("Extend the initial tangent past the through-road edge.");
  const nominal = square.exitMm + setback;
  const linked = d.template.at(side === "left" ? -1 : 0)?.target?.horizontalSource;
  const controlled = linked || edgeTarget(d, side);
  if (nominal < initial && !d.widths && !controlled) return;
  const pieces = corridorPieces(d.alignment);
  const length = pieces.reduce((s, p) => s + p.lengthMm, 0);
  const widths = widthProfile(d, length, [], d.template.at(-1)?.offsetMm ?? 0, -(d.template[0]?.offsetMm ?? 0));
  const width = widths.at(setback)[side];
  if (nominal < initial && Math.abs(widths.at(nominal)[side] - width) < .000001 &&
      !widths.controls.some(p => p.distance > setback && p.distance < nominal && Math.abs(p[side] - width) > .000001)) {
    // A control exactly at the nominal exit can start a taper there. An
    // unchanged width up to the exit alone doesn't guarantee a tangent join.
    if (controlled && Math.abs(widths.at(nominal + .001)[side] - width) > 1e-8)
      throw new Error("Move the side taper break away from the return tangency.");
    return;
  }
  const sign = side === "left" ? 1 : -1;
  const az = Math.atan2(second.yMm - first.yMm, second.xMm - first.xMm);
  const sin = Math.sin(az), cos = Math.cos(az);
  const fixed = d.sectionDirectionDeg !== undefined;
  const next = pieces[1];
  const bend = next && next.kind !== "line" && Math.abs(pathTurn(az, pointAlong(next, 0).directionDeg * degree)) < 1e-7 ? next : null;
  if (nominal >= initial && !bend) throw new Error("Lengthen the initial tangent or join a tangent curve before the kerb return ends.");
  // Only admit the first smooth approach bend. Crossing a subsequent break or
  // reverse curve needs a different section inversion and an explicit check.
  const limit = start + (bend?.lengthMm ?? 0);
  const frame = (run: number) => {
    if (run <= start || !bend) return { x: 0, y: run, nx: -1, ny: 0, h: Math.PI / 2, k: 0 };
    const u = run - start, v = pointAlong(bend, u);
    const dx = v.point.x - first.xMm, dy = v.point.y - first.yMm;
    const h = Math.PI / 2 + sign * pathTurn(az, v.directionDeg * degree);
    return { x: sign * (dx * sin - dy * cos), y: dx * cos + dy * sin - setback,
      nx: fixed ? -1 : -Math.sin(h), ny: fixed ? 0 : Math.cos(h), h, k: fixed ? 0 : sign * pathCurvatureAt(bend, u) };
  };
  const edge = (run: number) => {
    const s = run + setback, f = frame(run), w = widths.at(s)[side];
    const i = widths.controls.findIndex(p => p.distance > s);
    const a = widths.controls[i - 1], b = widths.controls[i];
    // On a curved reference the slope between knots is not constant.
    const lo = Math.max(0, s - .0005), hi = Math.min(length, s + .0005);
    const slope = linked ? (widths.at(hi)[side] - widths.at(lo)[side]) / (hi - lo) :
      a && b ? (b[side] - a[side]) / (b.distance - a.distance) : 0;
    const speed = 1 - f.k * w;
    if (speed <= 0) return null;
    const heading = Math.atan2(speed * Math.sin(f.h) + slope * f.ny, speed * Math.cos(f.h) + slope * f.nx);
    return { point: { x: f.x + w * f.nx, y: f.y + w * f.ny }, heading, z: 0 };
  };
  const fit = solveTangentReturn({
    entry: { fromMm: -1e7, toMm: -width, guessMm: -width - square.entryMm, at: x => ({ point: { x, y: 0 }, heading: 0, z: 0 }) },
    exit: { fromMm: 0, toMm: limit, guessMm: square.exitMm, at: edge },
    direction: 1, radiusMm, design,
  });
  if ("refused" in fit || fit.exitMm >= limit - .001 || fit.exitMm < 1)
    throw new Error("The " + side + " return cannot fit the initial tangent and first smooth bend. Check the radii and side taper.");
  const { entryMm: x0, exitMm, turn } = fit;
  const curve = kerbReturnPlan(radiusMm, turn, design);
  const fail = () => new Error("The " + side + " return folds across the approach sections. Increase the approach radius or shorten the return.");
  if (widths.controls.some(c => Math.abs(c.distance - setback - exitMm) < .001)) {
    const before = edge(exitMm - .001), after = edge(exitMm + .001);
    if (!before || !after || Math.abs(pathTurn(before.heading, after.heading)) > 1e-5)
      throw new Error("Move the side taper break away from the return tangency.");
  }

  // One-to-one projection of chainage along the return onto side-road
  // sections. Reject turns crossing the same forward section twice.
  const residual = (f: ReturnType<typeof frame>, p: { x: number; y: number }) =>
    (x0 + p.x - f.x) * f.ny - (p.y - f.y) * f.nx;
  const runAt = (s: number) => {
    if (s <= 0) return 0;
    if (s >= curve.lengthMm) return exitMm;
    const p = curve.pointAt(s);
    if (fixed || p.y <= start) return p.y;
    let lo = start, hi = exitMm;
    for (let i = 0; i < 44; i++) {
      const mid = (lo + hi) / 2;
      if (residual(frame(mid), p) > 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const atRun = (run: number) => {
    const f = frame(run);
    let lo = 0, hi = curve.lengthMm;
    if (run > 0 && run < exitMm) for (let i = 0; i < 44; i++) {
      const mid = (lo + hi) / 2;
      if (residual(f, curve.pointAt(mid)) < 0) lo = mid;
      else hi = mid;
    }
    const stationMm = run <= 0 ? 0 : run >= exitMm ? curve.lengthMm : (lo + hi) / 2;
    const p = curve.pointAt(stationMm);
    const widthMm = (x0 + p.x - f.x) * f.nx + (p.y - f.y) * f.ny;
    if (!(widthMm > 0 && f.k * widthMm < 1) || Math.abs(residual(f, p)) > .001 ||
      (stationMm > 0 && Math.cos(p.heading) * f.ny - Math.sin(p.heading) * f.nx <= 0)) throw fail();
    return { ...p, stationMm, widthMm };
  };
  if (bend && exitMm > start && Math.abs(pathTurn(az, pointAlong(bend, exitMm - start).directionDeg * degree)) > Math.PI / 3)
    throw fail();
  return { ...curve, turn, entryMm: -x0 - width, exitMm, runAt, atRun };
}

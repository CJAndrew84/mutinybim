// SPDX-License-Identifier: Apache-2.0
import { asElementId, type Vec2 } from "@permitzip/bim-kernel";
import { kerbReturnPlan, type KerbReturnDesign } from "./kerb-return";
import { pathTurn, roadPath } from "./road-geometry";

/** The heading follows the return's travel, even when its source is stationed in reverse. */
export interface TangentString {
  readonly fromMm: number;
  readonly toMm: number;
  readonly guessMm: number;
  readonly at: (stationMm: number) => { readonly point: Vec2; readonly heading: number; readonly z: number } | undefined | null;
}
interface ReturnInput {
  readonly entry: TangentString;
  readonly exit: TangentString;
  readonly direction: 1 | -1;
  readonly radiusMm: number;
  readonly design?: KerbReturnDesign;
}

const clamp = (range: TangentString, s: number) => Math.min(range.toMm, Math.max(range.fromMm, s));
const det = (u: Vec2, v: Vec2) => u.x * v.y - u.y * v.x;
const norm = (p: Vec2) => Math.hypot(p.x, p.y);

/** Solve two horizontal closure equations in the two parent stations. Re-evaluating
 * the headings at every step includes the changing turn and compound arc split.
 * Keep all probes on their finite strings. A clamped result must still close. */
export function solveStationPair(entry: TangentString, exit: TangentString,
  residual: (a: number, b: number) => Vec2 | null) {
  let a = clamp(entry, entry.guessMm), b = clamp(exit, exit.guessMm);
  const slope = (range: TangentString, s: number, at: (station: number) => Vec2 | null) => {
    const lo = clamp(range, s - 0.1), hi = clamp(range, s + 0.1);
    const l = at(lo), h = at(hi);
    return l && h && hi > lo ? { x: (h.x - l.x) / (hi - lo), y: (h.y - l.y) / (hi - lo) } : null;
  };
  for (let i = 0; i < 20; i++) {
    const delta = residual(a, b);
    if (!delta || !Number.isFinite(norm(delta))) return null;
    if (norm(delta) < 0.000001) return { entryMm: a, exitMm: b };
    const da = slope(entry, a, s => residual(s, b)), db = slope(exit, b, s => residual(a, s));
    if (!da || !db || Math.abs(det(da, db)) < 1e-9) return null;
    const stepA = det(delta, db) / det(da, db), stepB = det(da, delta) / det(da, db);
    let improved = false;
    for (let factor = 1; factor >= 1 / 128; factor /= 2) {
      const nextA = clamp(entry, a - factor * stepA), nextB = clamp(exit, b - factor * stepB);
      const next = residual(nextA, nextB);
      if (next && norm(next) < norm(delta)) {
        a = nextA;
        b = nextB;
        improved = true;
        break;
      }
    }
    if (!improved) return null;
  }
  return null;
}

/** Solve on the actual offset strings, not their chords. Make measured circular
 * segments and the profile only once the two tangencies agree. */
export function solveTangentReturn({ entry, exit, direction, radiusMm, design }: ReturnInput) {
  const failed = { refused: "the return cannot fit tangent to both strings. Check the radius, approach directions and available lengths" };
  if (!(radiusMm > 0) || !Number.isFinite(radiusMm)) return failed;
  if (design?.exitRadiusMm !== undefined && (!(design.exitRadiusMm > 0) || !Number.isFinite(design.exitRadiusMm)
    || !((design.splitPct ?? 50) > 0 && (design.splitPct ?? 50) < 100))) return failed;
  const trial = (a: number, b: number) => {
    const p = entry.at(a), q = exit.at(b);
    if (!p || !q) return null;
    const turn = direction * pathTurn(p.heading, q.heading);
    if (!(turn > 1e-6 && turn < Math.PI - 1e-6)) return null;
    const curve = kerbReturnPlan(radiusMm, turn, design);
    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    const project = ({ x, y }: Vec2) => ({ x: p.point.x + c * x - direction * s * y, y: p.point.y + s * x + direction * c * y });
    const end = project(curve.pointAt(curve.lengthMm));
    return { delta: { x: end.x - q.point.x, y: end.y - q.point.y }, p, q, turn, curve, project };
  };
  const stations = solveStationPair(entry, exit, (a, b) => trial(a, b)?.delta ?? null);
  if (!stations) return failed;
  const fit = trial(stations.entryMm, stations.exitMm);
  if (!fit || !Number.isFinite(fit.p.z) || !Number.isFinite(fit.q.z)) return failed;
  const { p, q, curve, turn, project } = fit;
  const segments = curve.arcs.map((arc, i) => ({
    kind: "arc" as const, bulge: direction * Math.tan(arc.turn / 4),
    to: i === curve.arcs.length - 1 ? q.point : project(arc),
  }));
  const lift = design?.liftMm ?? 0, length = curve.lengthMm;
  if (!Number.isFinite(lift)) return failed;
  const path = roadPath({
    kind: "path", levelId: asElementId("corner"), start: p.point, segments, offsetMm: 0, lateral: "center",
    profile: [{ stationMm: 0, elevationMm: p.z },
      ...(lift ? [{ stationMm: length / 2, elevationMm: (p.z + q.z) / 2 + 2 * lift, curveLengthMm: length }] : []),
      { stationMm: length, elevationMm: q.z }],
  }, 0);
  if ("problem" in path || path.pieces.length !== segments.length || Math.abs(path.toMm - length) > 0.001) return failed;
  return { ...stations, path, turn };
}

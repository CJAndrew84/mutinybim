// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from "@permitzip/bim-kernel";
import { solveStationPair, type TangentString } from "./kerb-tangent";
import { offsetPoint, pathCurvatureAt, pathHeadingAt, pathPointAt, roadStationAt, roadStations, type RoadPath, type RoadStation } from "./road-geometry";

const cross = (u: Vec2, v: Vec2) => u.x * v.y - u.y * v.x;

/** Find the nearest crossing of the approach end tangent and the finite
 * through axis. A chord brackets a curved crossing, it never defines it. */
export function axisCrossing(path: RoadPath, end: Vec2, u: Vec2) {
  let found: { at: Vec2; stationMm: number; t: Vec2; past: number } | null = null;
  const distance = (p: Vec2) => cross(u, { x: p.x - end.x, y: p.y - end.y });
  for (const p of path.pieces) {
    const point = (s: number) => pathPointAt(p.piece, p.fromMm + s);
    const tangent = (s: number) => {
      const h = pathHeadingAt(p.piece, p.fromMm + s);
      return { x: Math.cos(h), y: Math.sin(h) };
    };
    // Chord spans turn through at most 5 degrees, including on spirals.
    const k = Math.max(Math.abs(pathCurvatureAt(p.piece, p.fromMm)), Math.abs(pathCurvatureAt(p.piece, p.fromMm + p.lengthMm)));
    const count = Math.max(1, Math.ceil(p.lengthMm * k * 36 / Math.PI));
    if (!Number.isFinite(count) || count > 20000) return null;
    for (let i = 1; i <= count; i++) {
      const from = (i - 1) * p.lengthMm / count, to = i * p.lengthMm / count;
      let lo = from, hi = to;
      const a = distance(point(lo)), b = distance(point(hi));
      if (Math.abs(b - a) < 1e-9) continue;
      let s = lo - a * (hi - lo) / (b - a);
      if (s < lo - 0.5 || s > hi + 0.5) continue;
      if (p.piece.kind !== "line") {
        if (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > 1e-6) continue;
        for (let step = 0; step < 48 && hi - lo > 1e-7; step++) {
          const mid = (hi + lo) / 2;
          if ((distance(point(mid)) < 0) === (a < 0)) lo = mid;
          else hi = mid;
        }
        s = Math.abs(a) < 1e-6 ? from : Math.abs(b) < 1e-6 ? to : (lo + hi) / 2;
      }
      s = Math.min(p.lengthMm, Math.max(0, s));
      const at = point(s), t = tangent(s);
      const past = (end.x - at.x) * u.x + (end.y - at.y) * u.y;
      if (!found || Math.abs(past) < Math.abs(found.past)) found = { at, stationMm: p.startMm + s, t, past };
    }
  }
  return found;
}

export function edgeString(path: RoadPath, offsetMm: number, riseMm: number, forward: number, guessMm: number): TangentString {
  return {
    fromMm: path.fromMm, toMm: path.toMm, guessMm,
    at(s) {
      const frame = roadStationAt(path, s);
      if (!frame || frame.stretch > 1 + 1e-10) return null;
      const heading = Math.atan2(-frame.left.x, frame.left.y) + (forward === 1 ? 0 : Math.PI);
      return { point: offsetPoint(frame, offsetMm), heading, z: frame.z + riseMm };
    },
  };
}

/** Grade starts where the actual side axis meets the offset through edge. */
export function laneCrossing(through: TangentString, side: TangentString) {
  return solveStationPair(through, side, (a, b) => {
    const p = through.at(a), q = side.at(b);
    return p && q ? { x: p.point.x - q.point.x, y: p.point.y - q.point.y } : null;
  });
}

/** Keep the parent mesh vertices, including any intermediate arc joints. */
export function edgeStations(path: RoadPath, from: number, to: number): readonly RoadStation[] {
  const a = roadStationAt(path, from), b = roadStationAt(path, to);
  if (!a || !b) return [];
  if (Math.abs(from - to) < 0.01) return [a];
  const middle = (roadStations(path) ?? []).filter(p => p.stationMm > Math.min(from, to) + 0.01 && p.stationMm < Math.max(from, to) - 0.01);
  return [a, ...(from < to ? middle : middle.reverse()), b];
}

/** Signed area between a sequence of drawing chords and its true offset.
 * Circular segments are exact. For each short spiral span integrate
 * 1/2 (P − P0) × dP with four-point Gauss quadrature about its first point. */
export function chordCorrection(path: RoadPath, stations: readonly RoadStation[], offset: number) {
  const reverse = (stations[0]?.stationMm ?? 0) > (stations.at(-1)?.stationMm ?? 0);
  const points = reverse ? [...stations].reverse() : stations;
  let area = 0, j = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!a || !b) continue;
    const mid = (a.stationMm + b.stationMm) / 2, span = b.stationMm - a.stationMm;
    let p = path.pieces[j];
    while (p && p.startMm + p.lengthMm < mid) p = path.pieces[++j];
    if (!p || p.piece.kind === "line") continue;
    if (p.piece.kind === "arc") {
      const signedRadius = Math.sign(p.piece.sweep) * p.piece.radiusMm;
      const angle = span / signedRadius;
      area += (signedRadius - offset) ** 2 * (angle - Math.sin(angle)) / 2;
      continue;
    }
    const origin = offsetPoint(a, offset);
    for (const [node, weight] of [[0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538]] as const) {
      for (const sign of [-1, 1]) {
        const d = p.fromMm + mid - p.startMm + sign * node * span / 2;
        const q = pathPointAt(p.piece, d), h = pathHeadingAt(p.piece, d);
        const speed = 1 - offset * pathCurvatureAt(p.piece, d);
        area += weight * span / 4 * speed * ((q.x - origin.x) * Math.sin(h) - (q.y - origin.y) * Math.cos(h) - offset);
      }
    }
  }
  return reverse ? -area : area;
}

// SPDX-License-Identifier: Apache-2.0
import { closestSpiral, stationOfPoint, type Vec2 } from "@permitzip/bim-kernel";
import { corridorPieces, type CorridorPiece } from "./corridor-pieces";
import type { CorridorDesign, TargetSource } from "./corridor-types";
import { mitreStretch, pathHeadingAt, pathPointAt, pathTurn, roadFrame, type RoadStation } from "./road-geometry";
import { sampleVertical, verticalAt } from "./vertical-design";

type Axis = Extract<TargetSource, { kind: "alignment" }>;
type String3D = Extract<TargetSource, { kind: "string" }>;
const EPS = .00001;
const at = (f: RoadStation) => " at Ch " + (f.stationMm / 1000).toFixed(3) + " m.";
const residual = (f: RoadStation, p: Vec2) => (p.x - f.point.x) * f.left.y - (p.y - f.point.y) * f.left.x;

/** Split arcs and clothoids at tangencies to the section. Each bracket is
 * monotone, so even the two cuts of a tight curve cannot masquerade as one. */
function cuts(piece: CorridorPiece, f: RoadStation, add: (s: number) => void) {
  let start = 0;
  const span = (end: number) => {
    const a = residual(f, pathPointAt(piece, start)), b = residual(f, pathPointAt(piece, end));
    if (Math.abs(a) <= EPS) add(start);
    if (Math.abs(b) <= EPS) add(end);
    if (Math.abs(a) > EPS && Math.abs(b) > EPS && a * b < 0) {
      if (piece.kind === "line") add(end * a / (a - b));
      else {
        let lo = start, hi = end;
        for (let n = 0; n < 56 && hi - lo > 1e-8; n++) {
          const mid = (lo + hi) / 2;
          if (a * residual(f, pathPointAt(piece, mid)) > 0) lo = mid;
          else hi = mid;
        }
        add((lo + hi) / 2);
      }
    }
    start = end;
  };
  if (piece.kind !== "line") {
    const sign = Math.sign(piece.sweep);
    const initial = pathHeadingAt(piece, 0);
    const turn = sign * (Math.atan2(f.left.y, f.left.x) - initial);
    for (let t = turn - Math.floor(turn / Math.PI) * Math.PI; t < Math.abs(piece.sweep) - 1e-12; t += Math.PI) {
      if (t <= 1e-12) continue;
      if (piece.kind === "arc") span(t * piece.radiusMm);
      else {
        let lo = 0, hi = piece.lengthMm;
        for (let n = 0; n < 52; n++) {
          const s = (lo + hi) / 2;
          if (sign * (pathHeadingAt(piece, s) - initial) < t) lo = s;
          else hi = s;
        }
        span((lo + hi) / 2);
      }
    }
  }
  span(piece.lengthMm);
}

function chain(alignment: CorridorDesign["alignment"]) {
  let length = 0;
  const parts = corridorPieces(alignment).map(piece => {
    const start = length;
    if (!(piece.lengthMm > EPS)) throw new Error("A target alignment has a collapsed segment.");
    length += piece.lengthMm;
    return { start, piece, end: length };
  });
  return { parts, length };
}

function find(parts: ReturnType<typeof chain>["parts"], s: number) {
  const i = parts.findIndex(p => p.end >= s - EPS);
  const part = parts[i];
  if (!part) throw new Error("Target station is outside the alignment.");
  const distance = Math.min(part.piece.lengthMm, Math.max(0, s - part.start));
  return { ...part, distance, next: parts[i + 1]?.piece, point: pathPointAt(part.piece, distance) };
}

/** The width solver works before the pavement exists. Match its rays to
 * the fixed sections and bisectors used by the finished mesh. */
export function targetFrames(d: CorridorDesign) {
  const { parts } = chain(d.alignment);
  const fixed = d.sectionDirectionDeg === undefined ? undefined : (d.sectionDirectionDeg - 90) * Math.PI / 180;
  const frame = (s: number) => {
    const { piece, point, distance, end, next } = find(parts, s);
    const heading = pathHeadingAt(piece, distance);
    const turn = fixed === undefined && next && Math.abs(s - end) <= EPS ? pathTurn(heading, pathHeadingAt(next, 0)) : 0;
    return roadFrame(d.startStationMm + s, point, 0, fixed ?? heading + turn / 2, mitreStretch(turn));
  };
  // Preserve a break in the source even between regular mesh stations.
  const project = (p: Vec2, add: (s: number) => void) => {
    let best = Infinity, s = 0;
    for (const { piece, start } of parts) {
      if (fixed !== undefined) {
        cuts(piece, roadFrame(0, p, 0, fixed), x => add(start + x));
        continue;
      }
      const hit = piece.kind === "spiral" ? closestSpiral(piece, p) : stationOfPoint(piece.path, p);
      if (Math.abs(hit.offsetMm) < best) {
        best = Math.abs(hit.offsetMm);
        s = start + hit.stationMm;
      }
    }
    if (fixed === undefined) add(s);
  };
  return { frame, project };
}

function targetAxis(d: CorridorDesign, source: Axis) {
  const { parts, length } = chain(source.alignment);
  const profileEvents: number[] = [];
  const limit = (): never => { throw new Error("Reduce the number of target sections."); };
  sampleVertical({ ...d, ...source }, length, profileEvents, 2000, limit);
  for (const { start, end, piece } of parts) {
    profileEvents.push(start, end);
    if (piece.kind !== "line") {
      const n = Math.ceil(Math.max(Math.abs(piece.sweep) / (.025 * Math.PI), piece.lengthMm / Math.sqrt(40 * piece.radiusMm)));
      if (profileEvents.length + n > 10000) limit();
      for (let i = 1; i < n; i++) profileEvents.push(start + piece.lengthMm * i / n);
    }
  }
  const start = source.startStationMm;
  const end = start + length;
  const profile = source.profile.map((p, i) => i === 0 ? { ...p, stationMm: start } :
    i === source.profile.length - 1 ? { ...p, stationMm: end } : p);
  return {
    breaks: [...new Set(profileEvents)].map(s => find(parts, s).point),
    intersect(f: RoadStation, add: (s: number, p: Vec2, z: number) => void) {
      for (const { piece, start: from } of parts) {
        cuts(piece, f, t => {
          const distance = from + t;
          add(distance, pathPointAt(piece, t), verticalAt(profile, start + distance).elevationMm);
        });
      }
    },
  };
}

function targetString(source: String3D) {
  const segments = source.points.slice(1).map((b, i) => {
    const a = source.points[i];
    if (!a || Math.hypot(a.x - b.x, a.y - b.y) <= EPS) throw new Error(source.name + " needs distinct plan points.");
    return { a, b };
  });
  return {
    breaks: source.points,
    intersect(f: RoadStation, add: (s: number, p: Vec2, z: number) => void) {
      for (const [i, { a, b }] of segments.entries()) {
        const x = residual(f, a), y = residual(f, b);
        if (Math.abs(x) <= EPS && Math.abs(y) <= EPS) throw new Error(source.name + " coincides with the section" + at(f));
        if (Math.abs(x) <= EPS) add(i, a, a.z);
        else if (Math.abs(y) <= EPS) add(i + 1, b, b.z);
        else if (x * y < 0) {
          const t = x / (x - y);
          add(i + t, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, a.z + t * (b.z - a.z));
        }
      }
    },
  };
}

export function targetIntersections(d: CorridorDesign, source: Axis | String3D) {
  const { frame, project } = targetFrames(d);
  const path = source.kind === "alignment" ? targetAxis(d, source) : targetString(source);
  const events = new Set<number>();
  // Round-trip through the absolute station once, as the section inspector
  // will. Keep the end positions supplied by the host alignment itself.
  for (const p of path.breaks) project(p, s => events.add(d.startStationMm + s - d.startStationMm));
  const hits = new Map<number, { offsetMm: number; z: number }>();
  const cut = (f: RoadStation) => {
    const old = hits.get(f.stationMm);
    if (old) return old;
    let hit: { offsetMm: number; z: number } | undefined;
    let location = 0;
    path.intersect(f, (s, p, z) => {
      if (hit && s !== location) throw new Error(source.name + " crosses the section more than once" + at(f));
      location = s;
      hit = { offsetMm: (p.x - f.point.x) * f.left.x + (p.y - f.point.y) * f.left.y, z };
    });
    if (!hit) throw new Error(source.name + " does not reach the section" + at(f));
    if (hits.size < 4096) hits.set(f.stationMm, hit);
    return hit;
  };
  return { frame, cut, events };
}

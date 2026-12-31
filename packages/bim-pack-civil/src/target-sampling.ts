// SPDX-License-Identifier: Apache-2.0
import { asElementId, type Vec2 } from "@permitzip/bim-kernel";
import { qty } from "@permitzip/bim-units";
import type { CorridorDesign, TargetLink, TargetSource } from "./corridor-types";
import type { RoadStation } from "./road-geometry";
import { gradingSurfaceQuery, gradingSurfaceRecord } from "./surfaces";
import { targetIntersections } from "./target-intersections";

const EPS = .00001;
const lines = new WeakMap<CorridorDesign, Map<TargetSource, ReturnType<typeof targetIntersections>>>();
const terrains = new WeakMap<TargetSource, NonNullable<ReturnType<typeof gradingSurfaceQuery>>>();

function resolve(d: CorridorDesign, link: TargetLink) {
  const found = d.targetSources?.filter(s => s.id === link.id && s.kind === link.kind);
  if (!found?.[0] || found.length !== 1) throw new Error("Missing or ambiguous " + link.kind + " target " + link.id + ".");
  return found[0];
}

/** Immutable design revisions share their exact cuts across width, level,
 * junction, section inspector and take-off queries. */
function linear(d: CorridorDesign, link: TargetLink, events: number[]) {
  const source = resolve(d, link);
  if (source.kind === "terrain") throw new Error("Terrain can only be used as a vertical target.");
  const cache = lines.get(d) ?? new Map<TargetSource, ReturnType<typeof targetIntersections>>();
  const path = cache.get(source) ?? targetIntersections(d, source);
  cache.set(source, path);
  lines.set(d, cache);
  for (const station of path.events) events.push(station);
  return path;
}

export function linkedOffset(d: CorridorDesign, link: TargetLink, events: number[]) {
  const { frame, cut } = linear(d, link, events);
  const offset = (f: RoadStation) => (cut(f).offsetMm + (link.adjustMm ?? 0)) / f.stretch;
  return { offset, at: (s: number) => offset(frame(s)) };
}

function terrain(source: Extract<TargetSource, { kind: "terrain" }>) {
  const cached = terrains.get(source);
  if (cached) return cached;
  const record = gradingSurfaceRecord(asElementId(source.id), {
    id: source.id, name: source.name, linearUnit: "mm", sourceLinearUnit: "millimeter", role: "unassigned",
    points: source.points.map((p, i) => ({
      id: String(i), easting: qty("length", p.x, "mm"), northing: qty("length", p.y, "mm"), elevation: qty("length", p.z, "mm"),
    })),
    faces: source.faces,
  });
  const tin = gradingSurfaceQuery(record);
  if (!tin) throw new Error("Check the triangles and overlaps in terrain " + source.name + ".");
  terrains.set(source, tin);
  return tin;
}

/** Use the pack's indexed TIN evaluator. Refuse unsupported samples and
 * holes between them. At a change of facet slope add a mesh station so
 * the strip does not bridge a ridge on an otherwise coarse section grid. */
export function linkedHeight(d: CorridorDesign, link: TargetLink, events: number[], extra?: Set<number>) {
  const source = resolve(d, link);
  const dz = link.adjustMm ?? 0;
  if (source.kind !== "terrain") {
    const { cut } = linear(d, link, events);
    return (f: RoadStation) => cut(f).z + dz;
  }
  const tin = terrain(source);
  let previous: { p: Vec2; s: number } | undefined;
  return (f: RoadStation, p: Vec2) => {
    const s = f.stationMm - d.startStationMm;
    const fail = () => new Error("Terrain " + source.name + " does not cover the point near Ch " +
      (f.stationMm / 1000).toFixed(3) + " m or gives ambiguous levels.");
    const hit = tin.sampledSupportAt(p.x, p.y);
    if (hit.status !== "supported") throw fail();
    if (extra && previous && tin.profileAlong) {
      const a = previous.p;
      const length = Math.hypot(a.x - p.x, a.y - p.y);
      let reached = 0, slope: number | undefined;
      for (const piece of [...tin.profileAlong(a, p)].sort((l, r) => l.fromMm - r.fromMm)) {
        if (piece.toMm <= reached + EPS) continue;
        if (piece.fromMm > reached + EPS) throw fail();
        const grade = (piece.toElevationMm - piece.fromElevationMm) / (piece.toMm - piece.fromMm);
        if (slope !== undefined && Math.abs(grade - slope) > 1e-8 && reached > EPS && reached < length - EPS) {
          extra.add(previous.s + reached / length * (s - previous.s));
          if (extra.size > 2000) throw new Error("Too many terrain breaks. Split the corridor.");
        }
        slope = grade;
        reached = piece.toMm;
      }
      if (reached < length - EPS) throw fail();
    }
    previous = { p, s };
    return hit.elevationMm + dz;
  };
}

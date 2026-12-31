// SPDX-License-Identifier: Apache-2.0
import { edgeTarget } from "./target-links";
import { civilLoft, rampLevel, STATION_EPS_MM } from "./assembly-loft";
import { componentSide } from "./assembly-types";
import type { KindSolidShape } from "@permitzip/bim-kernel";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { corridorKerbAt, corridorReturnPlan, KERB_EMBED_MM } from "./corridor-return";
import { kerbRuns, type OffsetPoint } from "./offset-alignments";

function normal(a: OffsetPoint, b: OffsetPoint) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < .000001) throw new Error("Zero-length kerb segment.");
  return { x: (a.y - b.y) / length, y: (b.x - a.x) / length, length };
}

export { KERB_EMBED_MM };
type Side = "left" | "right";

/** Outward direction per mm of true lateral width. Share the mitre between
 * the back of the kerb and adjacent slabs so they meet even on bends. */
export function kerbFrames(design: CorridorDesign, g: CorridorGeometry, side: Side) {
  const sign = side === "left" ? 1 : -1;
  const breaks = edgeTarget(design, side)?.controls ?? design.widths;
  const corners = new Set(breaks?.map(w => w.stationMm));
  const axis = design.template.findIndex(p => p.offsetMm === 0);
  const vertices = new Set(design.alignment.map(p => p.xMm + "," + p.yMm));
  for (const row of g.sections) {
    const q = row.axis ?? row.points[axis];
    if (q && vertices.has(q.x + "," + q.y)) corners.add(row.stationMm);
  }
  const plan = design.junction && corridorReturnPlan(design.junction, side, design);
  const origin = design.startStationMm + (design.tie?.setbackMm ?? 0);
  return kerbRuns(design, g, side).map(run => run.map((p, i) => {
    // The two exact arc tangents agree at the join. A chord bisector across
    // unequal radii would move the outer edge when a section is inserted.
    if (plan && p.stationMm <= origin + plan.exitMm + .00001) {
      const heading = plan.atRun(p.stationMm - origin).heading;
      const direction = (g.sections[0]?.directionDeg ?? 0) * Math.PI / 180 + sign * heading;
      return { ...p, outward: { x: Math.cos(direction), y: Math.sin(direction) } };
    }
    const prev = run[i - 1], next = run[i + 1];
    const incoming = prev ? normal(prev, p) : null, outgoing = next ? normal(p, next) : null;
    const a = incoming ?? outgoing;
    const b = outgoing ?? incoming;
    if (!a || !b) throw new Error("Incomplete kerb.");
    // Small parts introduce unevenly spaced stations. On a smooth edge the
    // opposite chord lengths weight the normals to give the tangent exactly
    // for a circle. A simple bisector at a very short chord can reverse a slab.
    // Keep true mitres at alignment vertices and width breaks.
    if (incoming && outgoing && !corners.has(p.stationMm)) {
      const x = a.x * b.length + b.x * a.length, y = a.y * b.length + b.y * a.length;
      const length = Math.hypot(x, y);
      if (length > .000001) return { ...p, outward: { x: sign * x / length, y: sign * y / length } };
    }
    const scale = sign / Math.max(.125, 1 + a.x * b.x + a.y * b.y);
    return { ...p, outward: { x: (a.x + b.x) * scale, y: (a.y + b.y) * scale } };
  }));
}

/** Adjust the existing top continuously. No second kerb under a dropped crossing,
 * and the base stays at the usual depth below the asphalt edge. */
export function kerbStrips(design: CorridorDesign, g: CorridorGeometry) {
  const { kerb } = design;
  if (!kerb) return [];
  const result: (CorridorGeometry & { side: Side; bottomMm: readonly number[] })[] = [];
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    const changes = (design.assemblies ?? []).flatMap(p => p.definition.components.flatMap(c =>
      c.kind === "kerb" && componentSide(p, c) === side ? [{ p, c }] : []));
    const plan = design.junction && corridorReturnPlan(design.junction, side, design);
    const depth = plan?.design?.depthMm;
    const origin = design.startStationMm + (design.tie?.setbackMm ?? 0);
    const runs = kerbFrames(design, g, side);
    // Stop an independent return assembly at the side tangency. Sharing that
    // station avoids tapering the depth along the next stretch of ordinary kerb.
    const strips = runs.flatMap((run, i) => {
      if (!plan || !design.tie || depth === undefined || i !== 0) return [{ run, depth: undefined }];
      const end = design.startStationMm + design.tie.setbackMm + plan.exitMm;
      const at = run.findIndex(p => Math.abs(p.stationMm - end) <= .00001);
      if (at < 1 || at === run.length - 1) throw new Error("Incomplete kerb return assembly.");
      return [{ run: run.slice(0, at + 1), depth }, { run: run.slice(at), depth: undefined }];
    });
    for (const { run, depth: total } of strips) {
      const bottomMm: number[] = [];
      const sections = run.map(({ x, y, z, stationMm, outward }) => {
        const change = changes.find(({ p, c }) => stationMm >= p.stationMm + c.fromMm - STATION_EPS_MM &&
          stationMm <= p.stationMm + c.toMm + STATION_EPS_MM);
        const transition = plan?.design?.assembly && stationMm < origin + plan.exitMm
          ? corridorKerbAt(design, side, plan.atRun(stationMm - origin).stationMm / plan.lengthMm) : undefined;
        const upstand = transition?.upstandMm ?? (change ? rampLevel(change.p, change.c, stationMm, kerb.upstandMm) : kerb.upstandMm);
        const width = transition?.kerbWidthMm ?? kerb.widthMm;
        const top = { x, y, z: z + upstand, offsetMm: 0 };
        const outer = { x: x + outward.x * width, y: y + outward.y * width, z: top.z, offsetMm: width * sign };
        const thickness = transition?.depthMm ?? total;
        const base = thickness === undefined ? z - KERB_EMBED_MM : top.z - thickness;
        bottomMm.push(base, base);
        return { stationMm, directionDeg: 0, gradePct: 0, points: sign === 1 ? [top, outer] : [outer, top] };
      });
      const { geometry } = civilLoft(sections, bottomMm, "The kerb", sign === 1 ? 0 : 1);
      result.push({ ...geometry, side, bottomMm });
    }
  }
  return result;
}

export function combineRoadParts(main: KindSolidShape, kerbs: readonly KindSolidShape[]): KindSolidShape {
  if (!kerbs.length) return main;
  if (main.form === "prisms") return { ...main, blocks: [...main.blocks, ...kerbs.flatMap(k => k.form === "prisms" ? k.blocks : [])] };
  if (main.form !== "mesh") return main;
  const positionsMm = Array.from(main.positionsMm), indices = Array.from(main.indices);
  // Mesh buffers can be array-like without an iterator. Append in place to
  // avoid a second full allocation or a spread past the call argument limit.
  const append = (out: number[], source: ArrayLike<number>, offset: number) => {
    for (let i = 0; i < source.length; i++) {
      const value = source[i];
      if (value === undefined) throw new Error("Incomplete corridor mesh.");
      out.push(value + offset);
    }
  };
  const uvs = [...(main.uvs ?? [])], convex = [...(main.convex ?? [])];
  for (const part of kerbs) if (part.form === "mesh") {
    const n = positionsMm.length / 3;
    append(indices, part.indices, n);
    append(positionsMm, part.positionsMm, 0);
    for (const uv of part.uvs ?? []) uvs.push(uv);
    for (const piece of part.convex ?? []) convex.push(piece);
  }
  return { ...main, positionsMm, indices, uvs, convex };
}

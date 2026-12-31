// SPDX-License-Identifier: Apache-2.0
import { civilLoft, rampLevel, STATION_EPS_MM } from "./assembly-loft";
import { componentSide } from "./assembly-types";
import type { KindSolidShape } from "@permitzip/bim-kernel";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { kerbRuns, type OffsetPoint } from "./offset-alignments";

function normal(a: OffsetPoint, b: OffsetPoint) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < .000001) throw new Error("Zero-length kerb segment.");
  return { x: (a.y - b.y) / length, y: (b.x - a.x) / length, length };
}

export const KERB_EMBED_MM = 160;
type Side = "left" | "right";

/** Outward direction per mm of true lateral width. Share the mitre between
 * the back of the kerb and adjacent slabs so they meet even on bends. */
export function kerbFrames(design: CorridorDesign, g: CorridorGeometry, side: Side) {
  const sign = side === "left" ? 1 : -1;
  const corners = new Set(design.widths?.map(w => w.stationMm));
  const axis = design.template.findIndex(p => p.offsetMm === 0);
  const vertices = new Set(design.alignment.map(p => p.xMm + "," + p.yMm));
  for (const row of g.sections) {
    const q = row.points[axis];
    if (q && vertices.has(q.x + "," + q.y)) corners.add(row.stationMm);
  }
  return kerbRuns(design, g, side).map(run => run.map((p, i) => {
    const prev = run[i - 1], next = run[i + 1];
    const incoming = prev ? normal(prev, p) : null, outgoing = next ? normal(p, next) : null;
    const a = incoming ?? outgoing;
    const b = outgoing ?? incoming;
    if (!a || !b) throw new Error("Incomplete kerb.");
    // Use the exact normal at the tangent point of a circular return.
    if (i === 0 && design.tie && p.stationMm === g.sections[0]?.stationMm) {
      const direction = g.sections[0].directionDeg * Math.PI / 180;
      return { ...p, outward: { x: Math.cos(direction), y: Math.sin(direction) } };
    }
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
  const result: (CorridorGeometry & { bottomMm: readonly number[] })[] = [];
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    const changes = (design.assemblies ?? []).flatMap(p => p.definition.components.flatMap(c =>
      c.kind === "kerb" && componentSide(p, c) === side ? [{ p, c }] : []));
    for (const run of kerbFrames(design, g, side)) {
      const bottomMm: number[] = [];
      const sections = run.map(({ x, y, z, stationMm, outward }) => {
        const change = changes.find(({ p, c }) => stationMm >= p.stationMm + c.fromMm - STATION_EPS_MM &&
          stationMm <= p.stationMm + c.toMm + STATION_EPS_MM);
        const upstand = change ? rampLevel(change.p, change.c, stationMm, kerb.upstandMm) : kerb.upstandMm;
        const top = { x, y, z: z + upstand, offsetMm: 0 };
        const outer = { x: x + outward.x * kerb.widthMm, y: y + outward.y * kerb.widthMm,
          z: top.z, offsetMm: kerb.widthMm * sign };
        bottomMm.push(z - KERB_EMBED_MM, z - KERB_EMBED_MM);
        return { stationMm, directionDeg: 0, gradePct: 0, points: sign === 1 ? [top, outer] : [outer, top] };
      });
      const { geometry } = civilLoft(sections, bottomMm, "The kerb", sign === 1 ? 0 : 1);
      result.push({ ...geometry, bottomMm });
    }
  }
  return result;
}

export function combineRoadParts(main: KindSolidShape, kerbs: readonly KindSolidShape[]): KindSolidShape {
  if (!kerbs.length) return main;
  if (main.form === "prisms") return { ...main, blocks: [...main.blocks, ...kerbs.flatMap(k => k.form === "prisms" ? k.blocks : [])] };
  if (main.form !== "mesh") return main;
  const positionsMm = [...main.positionsMm], indices = [...main.indices];
  const uvs = [...(main.uvs ?? [])], convex = [...(main.convex ?? [])];
  for (const part of kerbs) if (part.form === "mesh") {
    const n = positionsMm.length / 3;
    // Large assemblies can exceed a browser's function argument limit.
    for (const i of part.indices) indices.push(i + n);
    for (const coordinate of part.positionsMm) positionsMm.push(coordinate);
    for (const uv of part.uvs ?? []) uvs.push(uv);
    for (const piece of part.convex ?? []) convex.push(piece);
  }
  return { ...main, positionsMm, indices, uvs, convex };
}

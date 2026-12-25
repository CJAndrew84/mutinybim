// SPDX-License-Identifier: Apache-2.0
import type { KindSolidShape } from "@permitzip/bim-kernel";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { kerbRuns, type OffsetPoint } from "./offset-alignments";

function normal(a: OffsetPoint, b: OffsetPoint) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < .000001) throw new Error("Zero-length kerb segment.");
  return { x: (a.y - b.y) / length, y: (b.x - a.x) / length };
}

/** Each kerb uses the same closed loft and pitched facets as the pavement. */
export function kerbStrips(design: CorridorDesign, g: CorridorGeometry): CorridorGeometry[] {
  const { kerb } = design;
  if (!kerb) return [];
  const result: CorridorGeometry[] = [];
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    for (const run of kerbRuns(design, g, side)) {
      const sections = run.map((p, i) => {
        const prev = run[i - 1], next = run[i + 1];
        const incoming = prev ? normal(prev, p) : null, outgoing = next ? normal(p, next) : null;
        let a = incoming ?? outgoing;
        let b = outgoing ?? incoming;
        if (!a || !b) throw new Error("Incomplete kerb.");
        // Use the exact normal at the tangent point of a circular return.
        if (i === 0 && design.tie) {
          const direction = (g.sections[0]?.directionDeg ?? 0) * Math.PI / 180;
          a = b = { x: sign * Math.cos(direction), y: sign * Math.sin(direction) };
        }
        const scale = sign * kerb.widthMm / Math.max(.125, 1 + a.x * b.x + a.y * b.y);
        const top = { x: p.x, y: p.y, z: p.z + kerb.upstandMm, offsetMm: 0 };
        const outer = { x: p.x + (a.x + b.x) * scale, y: p.y + (a.y + b.y) * scale, z: top.z, offsetMm: kerb.widthMm * sign };
        return { stationMm: p.stationMm, directionDeg: 0, gradePct: 0, points: sign === 1 ? [top, outer] : [outer, top] };
      });
      const faces = sections.slice(1).flatMap((_, i) => {
        const a = i * 2;
        return [{ a, b: a + 2, c: a + 3 }, { a, b: a + 3, c: a + 1 }];
      });
      const points = sections.flatMap(r => r.points);
      let planAreaM2 = 0, surfaceAreaM2 = 0;
      for (const face of faces) {
        const a = points[face.a], b = points[face.b], c = points[face.c];
        if (!a || !b || !c) throw new Error("Incomplete kerb geometry.");
        const u = b.x - a.x, v = b.y - a.y, w = b.z - a.z, x = c.x - a.x, y = c.y - a.y, z = c.z - a.z;
        const area = u * y - v * x;
        if (!(area > .001)) throw new Error("The kerb folds back. Reduce the kerb width or increase the bend radius.");
        planAreaM2 += area / 2e6;
        surfaceAreaM2 += Math.hypot(v * z - w * y, w * x - u * z, area) / 2e6;
      }
      const lengthMm = run.reduce((n, p, i) => {
        const a = run[i - 1];
        return a ? n + Math.hypot(p.x - a.x, p.y - a.y) : n;
      }, 0);
      result.push({ lengthMm, sections, faces, planAreaM2, surfaceAreaM2, volumeM3: planAreaM2 * (kerb.upstandMm + 160) / 1000 });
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
    indices.push(...part.indices.map(i => i + n));
    positionsMm.push(...part.positionsMm);
    uvs.push(...(part.uvs ?? []));
    convex.push(...(part.convex ?? []));
  }
  return { ...main, positionsMm, indices, uvs, convex };
}

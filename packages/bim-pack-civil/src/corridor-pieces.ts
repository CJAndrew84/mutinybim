// SPDX-License-Identifier: Apache-2.0
import { asElementId, stationOfPoint, type Vec2 } from "@permitzip/bim-kernel";
import { pathPieces, pointAtStation, type PathPlacement, type PathSegment } from "@permitzip/bim-pack/runtime";
import { closestSpiral, spiralAt, spiralChords, spiralPiece, type Clothoid } from "./clothoid";
import type { CorridorDesign } from "./corridor-types";

type Alignment = CorridorDesign["alignment"];
type SimplePiece = ReturnType<typeof pathPieces>[number] & { readonly path: PathPlacement };
export type CorridorPiece = SimplePiece | Clothoid;

/** One measured piece per control interval. Keep a kernel path on lines and arcs for station and offset queries. */
export function corridorPieces(alignment: Alignment): CorridorPiece[] {
  if (alignment.length < 2) throw new Error("An alignment needs at least two points.");
  if (alignment.length > 500) throw new Error("An alignment can have up to 500 points.");
  const last = alignment.at(-1);
  if (last?.bulge) throw new Error("The last alignment point has no outgoing arc.");
  if (last?.transition) throw new Error("The last alignment point has no outgoing transition.");
  return alignment.slice(1).map((p, i) => {
    const prev = alignment[i];
    if (!prev) throw new Error("Incomplete alignment geometry.");
    const from = { x: prev.xMm, y: prev.yMm }, to = { x: p.xMm, y: p.yMm };
    if (prev.transition) {
      if (prev.bulge) throw new Error("A transition cannot have a circular bulge.");
      return spiralPiece(from, to, prev.transition);
    }
    const segment: PathSegment = prev.bulge ? { kind: "arc", to, bulge: prev.bulge } : { kind: "line", to };
    const path: PathPlacement = {
      kind: "path", levelId: asElementId("corridor-datum"), lateral: "center", offsetMm: 0,
      start: from, segments: [segment],
    };
    const piece = pathPieces(path)[0];
    if (!piece) throw new Error("Missing alignment segment.");
    return { ...piece, path };
  });
}

export function pointAlong(piece: CorridorPiece, distanceMm: number) {
  const distance = Math.max(0, Math.min(piece.lengthMm, distanceMm));
  if (piece.kind === "spiral") return spiralAt(piece, distance);
  const at = pointAtStation(piece.path, distance);
  if (!at) throw new Error("Section lies outside the alignment.");
  if (distance <= 0) return { ...at, point: piece.from };
  if (distance >= piece.lengthMm) return { ...at, point: piece.to };
  return at;
}

export function corridorHit(alignment: Alignment, cursor: Vec2, startStationMm = 0) {
  let best: { point: Vec2; offsetMm: number; index: number; stationMm: number; distanceMm: number } | undefined;
  let start = startStationMm;
  for (const [index, p] of corridorPieces(alignment).entries()) {
    const hit = p.kind === "spiral" ? closestSpiral(p, cursor) : stationOfPoint(p.path, cursor);
    if (!best || Math.abs(hit.offsetMm) < Math.abs(best.offsetMm) - 1e-9) {
      best = { ...hit, index, stationMm: start + hit.stationMm, distanceMm: hit.stationMm };
    }
    start += p.lengthMm;
  }
  if (!best) throw new Error("An alignment needs at least two points.");
  return best;
}

/** Compatibility path for kernel consumers. Use the native pieces for measurement, as the path uses 1 mm chords on spirals. */
export function corridorPath(alignment: Alignment): Pick<PathPlacement, "start" | "segments"> {
  const segments: PathSegment[] = [];
  const pieces = corridorPieces(alignment);
  const first = pieces[0];
  if (!first) throw new Error("An alignment needs at least two points.");
  for (const p of pieces) {
    if (p.kind !== "spiral") segments.push(...p.path.segments);
    else for (const to of spiralChords(p)) segments.push({ kind: "line", to });
  }
  return { start: first.from, segments };
}

export function corridorLengthMm(alignment: Alignment): number {
  return corridorPieces(alignment).reduce((s, p) => s + p.lengthMm, 0);
}

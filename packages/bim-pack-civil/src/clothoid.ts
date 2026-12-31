// SPDX-License-Identifier: Apache-2.0
import { spiralPiece, spiralPI } from "@permitzip/bim-kernel";
import type { LandXmlCoordGeomElement } from "./landxml-networks";

export { closestSpiral, spiralAt, spiralChords, spiralPI, spiralPiece, spiralVector, type Clothoid, type Transition } from "@permitzip/bim-kernel";

/** Preserve the signed entrance and exit curvature of a LandXML spiral. Both offsets and angles use grid east/north. */
export function landXmlSpiral(part: Extract<LandXmlCoordGeomElement, { kind: "spiral" }>) {
  if (!part.rot || part.spiType?.toLowerCase() !== "clothoid") throw new Error("Specify a clothoid spiral with cw or ccw rotation.");
  const curvature = (r?: number) => r ? (part.rot === "ccw" ? 1000 : -1000) / r : 0;
  const transition = {
    lengthMm: part.lengthMm, startCurvaturePerM: curvature(part.radiusStartMm), endCurvaturePerM: curvature(part.radiusEndMm),
  };
  const piece = spiralPiece(part.start, part.end, transition);
  const pi = spiralPI(piece);
  if (Math.hypot(pi.x - part.pi.x, pi.y - part.pi.y) > 1) throw new Error("Spiral PI disagrees with the endpoint tangents.");
  return piece;
}

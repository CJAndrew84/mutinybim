// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from "@permitzip/bim-kernel";
import type { CorridorDesign } from "./corridor-types";
import type { LandXmlCoordGeomElement } from "./landxml-networks";

export type Transition = NonNullable<CorridorDesign["alignment"][number]["transition"]>;
export type Clothoid = {
  readonly kind: "spiral";
  readonly from: Vec2;
  readonly to: Vec2;
  readonly lengthMm: number;
  readonly transition: Transition;
  readonly tangent: number;
  readonly radiusMm: number;
  readonly sweep: number;
};

// Positive nodes and weights for sixteen-point Gauss-Legendre integration on [-1, 1].
const pairs = [
  [.09501250983763744, .1894506104550685], [.2816035507792589, .1826034150449236],
  [.4580167776572274, .16915651939500254], [.6178762444026438, .14959598881657673],
  [.755404408355003, .12462897125553387], [.8656312023878318, .09515851168249279],
  [.9445750230732326, .06225352393864789], [.9894009349916499, .027152459411754095],
] as const;

/** Heading relative to the start tangent, in radians. Signed curvature varies linearly in chainage. */
function angle(c: Transition, s: number) {
  return s / 1000 * (c.startCurvaturePerM + (c.endCurvaturePerM - c.startCurvaturePerM) * s / (2 * c.lengthMm));
}

/** Integrate the unit tangent directly in local mm. Sampling density only affects display and meshing. */
export function spiralVector(c: Transition, s: number, tangent = 0): Vec2 {
  const half = s / 2;
  let x = 0, y = 0;
  for (const [node, weight] of pairs) {
    const a = tangent + angle(c, half * (1 - node));
    const b = tangent + angle(c, half * (1 + node));
    x += (Math.cos(a) + Math.cos(b)) * weight;
    y += (Math.sin(a) + Math.sin(b)) * weight;
  }
  return { x: x * half, y: y * half };
}

export function spiralPiece(from: Vec2, to: Vec2, transition: Transition): Clothoid {
  const { lengthMm, startCurvaturePerM: a, endCurvaturePerM: b } = transition;
  const sweep = angle(transition, lengthMm);
  if (!(lengthMm > 0 && lengthMm <= 1e8 && Number.isFinite(sweep)) || a === b || a * b < 0) {
    throw new Error("A clothoid needs a positive length and different curvatures. Split reversals at zero curvature.");
  }
  if (Math.abs(sweep) < 1e-10 || Math.abs(sweep) >= Math.PI - 1e-8) {
    throw new Error("Spiral deflection must lie between 0° and 180°. Use a shorter transition or increase the radius.");
  }
  const local = spiralVector(transition, lengthMm);
  const dx = to.x - from.x, dy = to.y - from.y;
  const chord = Math.hypot(dx, dy);
  if (!(chord > 1e-5) || Math.abs(chord - Math.hypot(local.x, local.y)) > .001) {
    throw new Error("Spiral endpoints disagree with the length and curvature.");
  }
  const tangent = Math.atan2(dy, dx) - Math.atan2(local.y, local.x);
  return { kind: "spiral", from, to, lengthMm, transition, tangent, sweep, radiusMm: 1000 / Math.max(Math.abs(a), Math.abs(b)) };
}

export function spiralAt(c: Clothoid, s: number) {
  const a = c.tangent + angle(c.transition, s);
  const d = spiralVector(c.transition, s, c.tangent);
  const point = s <= 0 ? c.from : s >= c.lengthMm ? c.to : { x: c.from.x + d.x, y: c.from.y + d.y };
  return { point, directionDeg: Math.atan2(Math.sin(a), Math.cos(a)) * 180 / Math.PI };
}

/** Intersection of start and end tangent rays, used for LandXML. */
export function spiralPI(c: Clothoid): Vec2 {
  const end = c.tangent + c.sweep;
  const before = ((c.to.x - c.from.x) * Math.sin(end) - (c.to.y - c.from.y) * Math.cos(end)) / Math.sin(c.sweep);
  return { x: c.from.x + before * Math.cos(c.tangent), y: c.from.y + before * Math.sin(c.tangent) };
}

/** Nearest point on a bounded spiral. Bracket minima of squared distance by its signed derivative. */
export function closestSpiral(c: Clothoid, q: Vec2) {
  const derivative = (s: number) => {
    const { point } = spiralAt(c, s);
    const theta = c.tangent + angle(c.transition, s);
    return (point.x - q.x) * Math.cos(theta) + (point.y - q.y) * Math.sin(theta);
  };
  let d = Infinity, stationMm = 0;
  function consider(s: number) {
    const { point } = spiralAt(c, s);
    const distance = Math.hypot(point.x - q.x, point.y - q.y);
    if (distance < d) { d = distance; stationMm = s; }
  }
  consider(0);
  consider(c.lengthMm);
  const count = Math.max(4, Math.ceil(Math.abs(c.sweep) * 16));
  let previous = derivative(0);
  for (let i = 1; i <= count; i++) {
    let a = c.lengthMm * (i - 1) / count, b = c.lengthMm * i / count;
    const next = derivative(b);
    if (previous <= 0 && next > 0) {
      for (let j = 0; j < 48 && b - a > 1e-8; j++) {
        const mid = (a + b) / 2;
        if (derivative(mid) < 0) a = mid;
        else b = mid;
      }
      consider((a + b) / 2);
    }
    previous = next;
  }
  const { point, directionDeg } = spiralAt(c, stationMm);
  const a = directionDeg * Math.PI / 180;
  const left = Math.cos(a) * (q.y - point.y) - Math.sin(a) * (q.x - point.x);
  return { point, stationMm, offsetMm: left >= 0 ? d : -d };
}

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

/** Chord approximation for display or legacy kernel paths only. The analytical station and offset API does not use it. */
export function spiralChords(p: Clothoid, toleranceMm = 1, max = 4000): Vec2[] {
  const n = Math.max(6, Math.min(max, Math.ceil(p.lengthMm / Math.sqrt(8 * toleranceMm * p.radiusMm))));
  return Array.from({ length: n }, (_, i) => spiralAt(p, p.lengthMm * (i + 1) / n).point);
}

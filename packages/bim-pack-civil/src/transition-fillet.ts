// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from "@permitzip/bim-kernel";
import { spiralVector } from "./clothoid";

/**
 * Symmetric tangent–clothoid–arc–clothoid–tangent at a PI. Angles are
 * radians from +X, positive anticlockwise. Distances along the axis are mm.
 * Both design workflows use the same shift and tangent setback.
 */
export function transitionFillet(pi: Vec2, heading: number, turn: number, radius: number, length: number, maximum: number) {
  const theta = length / (2 * radius);
  if (!(theta >= 1e-10 && length <= 1e8 && radius >= 1)) throw new Error("Check the transition length and radius.");
  if (2 * theta >= Math.abs(turn) - 1e-8) throw new Error("The two spirals consume the whole bend. Shorten the transition or increase the radius.");
  const k = Math.sign(turn) * 1000 / radius;
  const entry = { lengthMm: length, startCurvaturePerM: 0, endCurvaturePerM: k };
  const exit = { lengthMm: length, startCurvaturePerM: k, endCurvaturePerM: 0 };
  const local = spiralVector(entry, length);
  const shift = Math.abs(local.y) - 2 * radius * Math.sin(theta / 2) ** 2;
  const setback = local.x - radius * Math.sin(theta) + (radius + shift) * Math.abs(Math.tan(turn / 2));
  if (!(setback < maximum)) throw new Error("Spirals do not fit. Extend the straights or shorten the transition.");
  const ts = { x: pi.x - setback * Math.cos(heading), y: pi.y - setback * Math.sin(heading) };
  const st = { x: pi.x + setback * Math.cos(heading + turn), y: pi.y + setback * Math.sin(heading + turn) };
  const a = spiralVector(entry, length, heading);
  const b = spiralVector({ ...entry, endCurvaturePerM: -k }, length, heading + turn + Math.PI);
  return {
    ts, sc: { x: ts.x + a.x, y: ts.y + a.y }, cs: { x: st.x + b.x, y: st.y + b.y }, st,
    entry, exit, sweep: turn - Math.sign(turn) * 2 * theta, setback,
  };
}

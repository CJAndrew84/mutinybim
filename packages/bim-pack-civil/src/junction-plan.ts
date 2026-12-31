// SPDX-License-Identifier: Apache-2.0

import { kerbReturnPlan, type KerbReturnDesign } from "./kerb-return";

type ReturnInput = { readonly design?: KerbReturnDesign; readonly widthMm: number; readonly radiusMm: number };
type Opening = { readonly fromMm: number; readonly toMm: number };

/** Tangent lane-edge returns between straight tangents. Left and right face INTO
 * the junction. The crossing angle is between that incoming direction and the
 * forward through tangent. Callers enforce their own minimum crossing angle. */
export function junctionPlan(input: {
  readonly stationMm: number;
  readonly throughSide: "left" | "right";
  readonly throughWidthMm: number;
  readonly sin: number;
  readonly cos: number;
  readonly left: ReturnInput;
  readonly right: ReturnInput;
}) {
  const { stationMm, throughSide, throughWidthMm, sin, cos } = input;
  const corner = ({ widthMm, radiusMm, design }: ReturnInput, away: number) => {
    // Project the intersection of the two offset edges onto each axis.
    // 'away' is +1 for the return ahead of the through station, -1 behind.
    const along = (away * widthMm - throughWidthMm * cos) / sin;
    const back = (throughWidthMm - away * widthMm * cos) / sin;
    const turn = Math.acos(Math.max(-1, Math.min(1, away * cos)));
    const curve = kerbReturnPlan(radiusMm, turn, design);
    const throughOffsetMm = along + away * curve.entryMm;
    return { throughStationMm: stationMm + throughOffsetMm, throughOffsetMm, sideDistanceMm: back + curve.exitMm, turn, curve };
  };
  const sign = throughSide === "left" ? 1 : -1;
  const left = corner(input.left, sign), right = corner(input.right, -sign);
  const opening = {
    fromMm: Math.min(left.throughStationMm, right.throughStationMm),
    toMm: Math.max(left.throughStationMm, right.throughStationMm),
  };
  return { left, right, opening, mouthDistanceMm: Math.max(left.sideDistanceMm, right.sideDistanceMm) };
}

/** Tangencies may touch. Native cuts allow 1 mm of rounding, corridor openings are exact. */
export function openingsOverlap(a: Opening, b: Opening, toleranceMm: number): boolean {
  return a.fromMm < b.toMm - toleranceMm && b.fromMm < a.toMm - toleranceMm;
}

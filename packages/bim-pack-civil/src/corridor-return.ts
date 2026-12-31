// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign } from "./corridor-types";
import { kerbReturnPlan } from "./kerb-return";

type Junction = NonNullable<CorridorDesign["junction"]>;
type Side = "left" | "right";

/** Return chainage increases from the mainline edge to the side road edge.
 * The names face out along the side road, in the direction of its chainage. */
export function corridorReturnPlan(j: Junction, side: Side) {
  const radius = side === "left" ? j.leftRadiusMm : j.rightRadiusMm;
  const design = side === "left" ? j.leftReturn : j.rightReturn;
  return { ...kerbReturnPlan(radius, Math.PI / 2, design), design };
}

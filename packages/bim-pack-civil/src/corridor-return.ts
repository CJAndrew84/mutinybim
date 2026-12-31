// SPDX-License-Identifier: Apache-2.0
import { approachReturn } from "./corridor-approach";
import type { CorridorDesign } from "./corridor-types";
import { kerbAssemblyAt, kerbReturnPlan } from "./kerb-return";

type Junction = NonNullable<CorridorDesign["junction"]>;
type Side = "left" | "right";

/** Return chainage increases from the mainline edge to the side road edge.
 * The names face out along the side road, in the direction of its chainage. */
export function corridorReturnPlan(j: Junction, side: Side, d?: CorridorDesign, setback = d?.tie?.setbackMm) {
  const radius = side === "left" ? j.leftRadiusMm : j.rightRadiusMm;
  const design = side === "left" ? j.leftReturn : j.rightReturn;
  const square = kerbReturnPlan(radius, Math.PI / 2, design);
  const curved = d && setback !== undefined ? approachReturn(d, side, setback, square, radius, design) : undefined;
  if (curved) return { ...curved, design, curved: true };
  return { ...square, design, turn: Math.PI / 2, curved: false, runAt: (s: number) => square.pointAt(s).y,
    atRun: (run: number) => ({ ...square.atRun(run), widthMm: undefined }) };
}

export const KERB_EMBED_MM = 160;

/** The side road's cached tie supplies the mainline section after reopening.
 * The ordinary constant-depth mode deliberately remains local to the return. */
export function corridorKerbAt(d: CorridorDesign, side: Side, fraction: number) {
  const design = side === "left" ? d.junction?.leftReturn : d.junction?.rightReturn;
  if (!d.kerb) return;
  const parent = (k: NonNullable<CorridorDesign["kerb"]>) => ({
    kerbWidthMm: k.widthMm, upstandMm: k.upstandMm, depthMm: k.upstandMm + KERB_EMBED_MM,
  });
  const entry = design?.assembly ? d.tie?.mainKerb : d.kerb;
  if (!entry) throw new Error("Reapply this junction to tie the return assembly to the mainline.");
  return kerbAssemblyAt(design, fraction, parent(entry), parent(d.kerb));
}

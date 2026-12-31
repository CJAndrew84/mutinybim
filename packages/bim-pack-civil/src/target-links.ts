// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorSection } from "./corridor-types";

type Offset = NonNullable<CorridorDesign["offsets"]>[number];
type Side = "left" | "right";

/** Read the original edge-only link when opening a project saved before template targets. */
export function edgeTarget(d: CorridorDesign, side: Side): Offset | undefined {
  const name = d.template.at(side === "left" ? -1 : 0)?.target?.horizontal;
  return d.offsets?.find(o => name ? o.name === name : o.pointControl === side);
}

export function boundSide(d: CorridorDesign, offset: Offset): Side | undefined {
  if (offset.pointControl) return offset.pointControl;
  if (d.template.at(-1)?.target?.horizontal === offset.name) return "left";
  if (d.template[0]?.target?.horizontal === offset.name) return "right";
  return undefined;
}

/** Surface intersection with the alignment ray. A moving crown need not coincide
 * with the alignment, and its imposed level need not be the profile elevation. */
export function surfaceCentre(row: CorridorSection) {
  const at = row.points.findIndex(p => p.offsetMm >= 0);
  const b = row.points[at], a = row.points[at - 1];
  if (b?.offsetMm === 0) return b;
  if (!a || !b || a.offsetMm >= 0) throw new Error("The pavement must span the alignment at this station.");
  const f = -a.offsetMm / (b.offsetMm - a.offsetMm);
  return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z), offsetMm: 0 };
}

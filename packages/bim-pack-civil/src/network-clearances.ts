// SPDX-License-Identifier: Apache-2.0
import type { ModelState } from "@permitzip/bim-kernel";
import { evaluateCrossingClearances, findRunCrossings, type RunCrossing } from "@permitzip/bim-pack/runtime";
import { segmentEndInvertsMm, segmentOuterDiamMm } from "./utility-checks";
import { networkServices } from "./network-design";

export interface NetworkClearance extends RunCrossing {
  readonly systemAId: string;
  readonly systemBId: string;
  readonly requiredMm: number;
  readonly status: "clash" | "vertical_clearance" | "horizontal_clearance" | "clear";
}

const cache = new WeakMap<ModelState["elements"], { verticalMm: number; horizontalMm: number; rows: readonly NetworkClearance[] }>();

/** Check separate systems, including pairs of the same service. The site utility solver supplies invert and diameter precedence.
 * Full plan crossings plus near approaches within the horizontal threshold. Defaults are editable project assumptions. */
export function networkClearances(model: ModelState, verticalMm = 300, horizontalMm = 500): readonly NetworkClearance[] {
  if (![verticalMm, horizontalMm].every(v => Number.isFinite(v) && v >= 0 && v <= 100000)) throw new RangeError("Choose clearances from 0 to 100,000 mm.");
  const { elements } = model;
  const last = cache.get(elements);
  if (last && last.verticalMm === verticalMm && last.horizontalMm === horizontalMm) return last.rows;
  const kinds = Object.values(networkServices);
  const hits = findRunCrossings(elements, {
    systemKindsA: kinds, systemKindsB: kinds, minHorizontalClearanceMm: Math.max(.001, horizontalMm),
    excludeConnected: true, includeSameSystem: false, outerDiameterMm: segmentOuterDiamMm,
    centerlineZMm(segment, t) {
      const od = segmentOuterDiamMm(segment);
      const { startMm, endMm } = segmentEndInvertsMm(segment, elements, od);
      return startMm + t * (endMm - startMm) + od / 2;
    },
  });
  const violations = evaluateCrossingClearances(hits, { minHorizontalMm: horizontalMm, minVerticalMm: verticalMm, units: "metric" });
  const byCrossing = new Map(violations.map(v => [v.crossing, v.kind]));
  const rows: NetworkClearance[] = [];
  for (const hit of hits) {
    const a = elements[hit.segmentAId], b = elements[hit.segmentBId];
    if (a?.kind !== "run_segment" || b?.kind !== "run_segment") continue;
    rows.push({ ...hit, systemAId: a.systemId, systemBId: b.systemId, requiredMm: hit.kind === "crossing" ? verticalMm : horizontalMm,
      status: byCrossing.get(hit) ?? "clear" });
  }
  cache.set(elements, { verticalMm, horizontalMm, rows });
  return rows;
}

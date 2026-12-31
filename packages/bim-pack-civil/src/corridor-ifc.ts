// SPDX-License-Identifier: Apache-2.0
import type { IfcAxisLayout, IfcLinearFacility, IfcRelationRow } from "@permitzip/bim-kernel";
import { CORRIDOR_KIND, decodeCorridor } from "./corridor-model";
import type { CorridorDesign } from "./corridor-types";
import { horizontalElements } from "./horizontal-design";
import { verticalElements } from "./vertical-design";
import { kerbRuns, offsetAlignments, type OffsetPoint } from "./offset-alignments";

const direction = (bearing: number) => (90 - bearing) * Math.PI / 180;
const radius = (perMetre: number) => perMetre === 0 ? 0 : 1000 / perMetre;

function axis(name: string, startStationMm: number, points: CorridorDesign["alignment"], profile: CorridorDesign["profile"]): IfcAxisLayout {
  const plan = horizontalElements(points);
  const horizontal = plan.map(p => {
    const from = points[p.index];
    if (!from) throw new Error("Missing horizontal segment start.");
    const r = -Math.sign(p.sweepDeg) * p.radiusMm;
    return {
      x: from.xMm, y: from.yMm, direction: direction(p.startBearingDeg), length: p.lengthMm,
      startRadius: from.transition ? radius(from.transition.startCurvaturePerM) : r,
      endRadius: from.transition ? radius(from.transition.endCurvaturePerM) : r,
    };
  });
  const last = plan.at(-1), end = points.at(-1);
  if (!last || !end) throw new Error("Missing horizontal alignment.");
  horizontal.push({ x: end.xMm, y: end.yMm, direction: direction(last.endBearingDeg), length: 0, startRadius: 0, endRadius: 0 });

  // Normalise the permitted ±1 mm endpoint tolerance as in the corridor evaluator.
  const vertical: IfcAxisLayout["vertical"][number][] = [];
  const rows = verticalElements(profile.map((p, i) => i === 0 ? { ...p, stationMm: startStationMm } :
    i === profile.length - 1 ? { ...p, stationMm: startStationMm + last.endStationMm } : p));
  for (const [i, row] of rows.entries()) {
    const prev = rows[i - 1];
    const grade = (row.inGradePct ?? 0) / 100;
    if (prev && row.beginMm - prev.endMm > 1e-5) {
      vertical.push({ distance: prev.endMm - startStationMm, z: prev.endLevelMm, run: row.beginMm - prev.endMm, startGrade: grade, endGrade: grade });
    }
    if (row.lengthMm > 0 || i === rows.length - 1) {
      vertical.push({ distance: row.beginMm - startStationMm, z: row.beginLevelMm, run: row.lengthMm,
        startGrade: grade, endGrade: (row.outGradePct ?? row.inGradePct ?? 0) / 100 });
    }
  }
  return { name, startStationMm, horizontal, vertical };
}

/** Plan returns are circular. Their vertical profile follows the flared pavement
 * samples at distances along the arc, not distances measured on the side road. */
function returnedProfile(a: IfcAxisLayout, edge: readonly OffsetPoint[]) {
  const plan = a.horizontal[0], start = edge[0];
  if (!plan || !start) throw new Error("Missing return coordinates.");
  const r = Math.abs(plan.startRadius);
  const result: IfcAxisLayout["vertical"][number][] = [];
  let distance = 0, z = start.z;
  for (const sample of edge) {
    const run = sample.stationMm - start.stationMm;
    if (run <= 0) continue;
    const final = run >= r - 1e-4;
    const angle = Math.acos(Math.max(0, 1 - run / r));
    const target = final ? plan.length : r * angle;
    if (target <= distance) continue;
    const grade = (sample.z - z) / (target - distance);
    result.push({ distance, z, run: target - distance, startGrade: grade, endGrade: grade });
    distance = target;
    z = sample.z;
    if (final) {
      result.push({ distance, z, run: 0, startGrade: grade, endGrade: grade });
      return result;
    }
  }
  throw new Error("Incomplete return profile.");
}

export const CORRIDOR_IFC: IfcRelationRow = {
  id: "civil.corridor_layout", label: "Road and alignment", kinds: [CORRIDOR_KIND],
  relations(el) {
    const record = decodeCorridor(el);
    if (!record.ok) throw new Error(record.reason);
    const { name, startStationMm, alignment, profile } = record.item.design;
    const axes = [axis(name, startStationMm, alignment, profile)];
    const strings: NonNullable<IfcLinearFacility["strings"]>[number][] = [];
    for (const path of offsetAlignments(record.item.design, record.geometry)) {
      const first = path.points[0];
      if (!first || path.points.length < 2) continue;
      if (path.kind === "return" && path.points.length === 2 && first.bulge) {
        const layout = axis(path.name, first.stationMm, path.points.map(p => ({ xMm: p.x, yMm: p.y, bulge: p.bulge })),
          path.points.map(p => ({ stationMm: p.stationMm, elevationMm: p.z })));
        const edge = kerbRuns(record.item.design, record.geometry, first.bulge > 0 ? "left" : "right")[0];
        axes.push({ ...layout, vertical: returnedProfile(layout, edge ?? []) });
      } else strings.push(path);
    }
    return { objects: [], relations: [], facility: { entity: "IfcRoad", name, axes, strings } };
  },
};

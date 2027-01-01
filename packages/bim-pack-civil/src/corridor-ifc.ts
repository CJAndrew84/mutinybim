// SPDX-License-Identifier: Apache-2.0
import type { IfcAxisLayout, IfcLinearFacility, IfcRelationRow } from "@permitzip/bim-kernel";
import { CORRIDOR_KIND, decodeCorridor } from "./corridor-model";
import type { CorridorDesign } from "./corridor-types";
import { horizontalElements } from "./horizontal-design";
import { verticalElements } from "./vertical-design";
import { corridorReturnPvis, offsetAlignments } from "./offset-alignments";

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

/** The ordinary blended surface can have more vertices than the editable
 * PVI limit. Export those levels as consecutive grades in return chainage. */
function sampledLevels(profile: CorridorDesign["profile"]) {
  const result: IfcAxisLayout["vertical"][number][] = [];
  let grade = 0;
  for (const [i, p] of profile.entries()) {
    const next = profile[i + 1];
    const run = next ? next.stationMm - p.stationMm : 0;
    if (next) grade = (next.elevationMm - p.elevationMm) / run;
    result.push({ distance: p.stationMm, z: p.elevationMm, run, startGrade: grade, endGrade: grade });
  }
  return result;
}

export const CORRIDOR_IFC: IfcRelationRow = {
  id: "civil.corridor_layout", label: "Civil facility and alignment", kinds: [CORRIDOR_KIND],
  relations(el) {
    const record = decodeCorridor(el);
    if (!record.ok) throw new Error(record.reason);
    const { name, startStationMm, alignment, profile } = record.item.design;
    const axes = [axis(name, startStationMm, alignment, profile)];
    const strings: NonNullable<IfcLinearFacility["strings"]>[number][] = [];
    for (const path of offsetAlignments(record.item.design, record.geometry)) {
      const first = path.points[0];
      if (!first || path.points.length < 2) continue;
      if (path.kind === "return" && first.bulge) {
        const profile = corridorReturnPvis(record.item.design, record.geometry, first.bulge > 0 ? "left" : "right");
        const sampled = !profile.some(p => p.curveLengthMm);
        const layout = axis(path.name, first.stationMm, path.points.map(p => ({ xMm: p.x, yMm: p.y, bulge: p.bulge })),
          sampled ? path.points.map(p => ({ stationMm: p.stationMm, elevationMm: p.z })) : profile);
        axes.push(sampled ? { ...layout, vertical: sampledLevels(profile) } : layout);
      } else strings.push(path);
    }
    return { objects: [], relations: [], facility: { entity: record.item.design.facility === "rail" ? "IfcRailway" : "IfcRoad", name, axes, strings } };
  },
};

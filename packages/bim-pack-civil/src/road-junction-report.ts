// SPDX-License-Identifier: Apache-2.0
import { areaText, asElementId, lengthText, MATERIAL_ID_KEY, materialIn, projectMaterialRecordId, unitSystemOf, type BimElement, type ElementId, type ModelState, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import type { CalcSheetBuildRequest, CalcSheetSpec, CalcSheetTemplateRow } from "@permitzip/bim-kernel/calc-sheets";
import type { PackReadDef, PackReadScope } from "@permitzip/bim-pack/runtime";
import { qty, to } from "@permitzip/bim-units";
import { z } from "zod";
import { CORRIDOR_KIND } from "./corridor-model";
import { roadNetwork, stripNetwork, type RoadNetwork } from "./road-network";
export { roadNetwork, type RoadNetwork } from "./road-network";
import { junctionReads, junctionsSolved, liveJunction, readRoadCorner, readRoadJunction, roadCorners, ROAD_CORNER_KIND, ROAD_JUNCTION_KIND, type JunctionCorner } from "./road-junction-solve";
import type { KerbReturnDesign } from "./kerb-return";
import { cornersMatch, junctionPartQuantities } from "./road-junctions";
import { readRoadStrip, roadStrips, ROAD_STRIP_KIND, type RoadStripUse } from "./road-strips";
import { civilStationText } from "./stationing";
import { roadStationAt } from "./road-geometry";

/** What a junction is made of, and how a model's roads join into a network. */

export interface RoadJunctionPart {
  readonly elementId: ElementId;
  readonly name: string;
  readonly corner: JunctionCorner | null;
  readonly use: RoadStripUse | "mouth";
  readonly materialId: string | null;
  readonly materialName: string | null;
  readonly areaM2: number | null;
  readonly depthMm: number | null;
  readonly volumeM3: number | null;
}
export interface RoadJunctionReport {
  readonly junctionId: string;
  readonly name: string;
  readonly throughRoadId: string;
  readonly sideRoadId: string;
  readonly sideEnd: "start" | "end";
  /** Where the centrelines meet. Null, like the figures below, when the junction can't be worked out. */
  readonly at: Vec2 | null;
  readonly throughStationMm: number | null;
  readonly mouthStationMm: number | null;
  readonly angleDeg: number | null;
  readonly mouthGradePct: number | null;
  readonly corners: readonly {
    readonly corner: JunctionCorner; readonly radiusMm: number; readonly throughStationMm: number; readonly sideStationMm: number;
    readonly assembly?: KerbReturnDesign["assembly"];
    readonly exitRadiusMm?: number; readonly splitPct?: number; readonly liftMm?: number; readonly depthMm?: number;
    readonly lengthMm: number; readonly turnDeg: number; readonly startElevationMm: number; readonly endElevationMm: number;
  }[];
  readonly parts: readonly RoadJunctionPart[];
  readonly problems: readonly string[];
  readonly notChecked: readonly string[];
}
export const JUNCTION_NOT_CHECKED: readonly string[] = [
  "Radii, sight distance and turning vehicles against a road standard. civil.swept_path tests a vehicle's path.",
  "Where water runs across the mouth, curb ramps, crossings, markings and signals.",
];

export function roadJunctionReport(model: ModelState, junctionId: string): RoadJunctionReport | { readonly refused: string } {
  const { elements } = model;
  const j = liveJunction(elements, junctionId);
  if (!j) return { refused: `There's no junction ${junctionId} in this model.` };
  const units = unitSystemOf(model);
  const solved = junctionsSolved(elements, units).get(j.id);
  if (!solved) return { refused: `There's no junction ${junctionId} in this model.` };
  const ok = "refused" in solved ? null : solved;
  const problems: string[] = [];
  if ("refused" in solved) problems.push(`It isn't drawn because ${solved.refused}.`);
  else if (!cornersMatch(elements, j.id, solved)) problems.push("Its corners aren't the curb and sidewalk its roads have now. Lay it out again with replace.");
  const parts = [{ id: j.id, name: `${j.name}, mouth`, corner: null, use: "mouth" as const, depthMm: j.depthMm, values: j.values }, ...roadCorners(elements, j.id)].map((p): RoadJunctionPart => {
    const elementId = asElementId(p.id), el = elements[elementId], q = el ? junctionPartQuantities(elements, el) : null;
    const stated = p.values?.[MATERIAL_ID_KEY], materialId = typeof stated === "string" ? stated : null;
    return {
      elementId, name: p.name, corner: p.corner, use: p.use, materialId, materialName: materialId === null ? null : materialIn(elements, materialId)?.name ?? null,
      areaM2: q ? q.areaMm2 / 1e6 : null, depthMm: p.depthMm ?? null, volumeM3: q?.volumeMm3 === undefined ? null : q.volumeMm3 / 1e9,
    };
  });
  const bare = parts.filter((p) => p.materialName === null), thin = parts.filter((p) => p.depthMm === null);
  if (bare.length > 0) problems.push(`No material is known for ${bare.map((p) => p.name).join(", ")}.`);
  if (thin.length > 0) problems.push(`No depth is given for ${thin.map((p) => p.name).join(", ")}, so there's no volume.`);
  return {
    junctionId: j.id, name: j.name, throughRoadId: j.throughRoadId, sideRoadId: j.sideRoadId, sideEnd: j.sideEnd,
    at: ok?.at ?? null, throughStationMm: ok?.throughStationMm ?? null, mouthStationMm: ok?.mouthStationMm ?? null, angleDeg: ok?.angleDeg ?? null, mouthGradePct: ok?.mouthGradePct ?? null,
    corners: ok ? (["left", "right"] as const).map((corner) => {
      const { radiusMm, throughStationMm, sideStationMm, design, path, turn } = ok.corners[corner];
      const start = roadStationAt(path, 0), end = roadStationAt(path, path.toMm);
      if (!start || !end) throw new Error("Cannot read the kerb return's end levels.");
      return { corner, radiusMm, throughStationMm, sideStationMm, ...design,
        ...(design?.exitRadiusMm === undefined ? {} : { splitPct: design.splitPct ?? 50 }),
        lengthMm: path.toMm, turnDeg: turn * 180 / Math.PI, startElevationMm: start.z, endElevationMm: end.z };
    }) : [],
    parts, problems, notChecked: JUNCTION_NOT_CHECKED,
  };
}

const volumeWords = (m3: number, units: UnitSystem): string => (units === "metric" ? `${m3.toFixed(1)} m³` : `${to(qty("volume", m3, "m3"), "yd3").toFixed(1)} yd³`);
export const ROAD_JUNCTION_SHEET_ID = "civil.road_junction";

export function roadJunctionSheetSpec(model: ModelState, request: CalcSheetBuildRequest): CalcSheetSpec | { readonly refused: string } {
  if (Object.keys(request.options ?? {}).length > 0) return { refused: "A road junction block takes no options." };
  if (!request.subjectId) return { refused: "Place this block on a road junction." };
  const report = roadJunctionReport(model, request.subjectId);
  if ("refused" in report) return report;
  const units = unitSystemOf(model);
  const nameOf = (roadId: string): string => roadStrips(model.elements, roadId)[0]?.roadName ?? roadId;
  const station = (v: number | null): string => (v === null ? "not known" : civilStationText(v, units));
  const edges = stripNetwork(model).edges.filter((e) => e.fromNode === report.junctionId || e.toNode === report.junctionId);
  const materials = report.parts.flatMap((p) => (p.materialId && model.elements[projectMaterialRecordId(p.materialId)] ? [projectMaterialRecordId(p.materialId)] : []));
  return {
    template: ROAD_JUNCTION_SHEET_ID,
    title: `${report.name}: junction`,
    inputs: [{ key: "problems", label: "To sort out", unit: "1", bind: { from: "typed", value: report.problems.length }, basis: report.problems.length === 0 ? "nothing found" : "see below" }],
    lookups: [], steps: [], checks: [],
    citations: [
      { section: "Read from", note: "The two roads as they are now. Areas are in plan. The roads' own tables leave out what the junction takes, so adding them counts nothing twice." },
      { section: "Not checked", note: report.notChecked.join(" ") },
    ],
    sections: [
      {
        title: "Where the roads meet", headers: ["What", "Value"],
        rows: [
          ["Through road", nameOf(report.throughRoadId)], ["Station on it", station(report.throughStationMm)], ["Side road", nameOf(report.sideRoadId)], ["Its lanes stop at", station(report.mouthStationMm)],
          ["Angle", report.angleDeg === null ? "not known" : `${report.angleDeg.toFixed(1)}°`],
          ["Grade across the mouth", report.mouthGradePct === null ? "not known" : `${(Math.round(report.mouthGradePct * 10) / 10 + 0).toFixed(1)}% ${report.mouthGradePct < -0.05 ? "down" : report.mouthGradePct > 0.05 ? "up" : ""} into the side road`.replace("-", "").replace("  ", " ")],
          ...report.corners.map((c) => c.exitRadiusMm === undefined
            ? [`Radius, ${c.corner} corner`, lengthText(c.radiusMm, units)]
            : [`Radii, ${c.corner} corner`, [c.radiusMm, c.exitRadiusMm].map(r => lengthText(r, units)).join(" / ")]),
        ],
      },
      { title: "Roads joined", headers: ["Road", "From", "To", "Length"], rows: edges.map((e) => [e.name, station(e.fromStationMm), station(e.toStationMm), lengthText(e.lengthM * 1000, units)]) },
      {
        title: "Quantities", headers: ["Part", "Material", "Area", "Volume"],
        rows: report.parts.map((p) => [p.use === "mouth" ? "Mouth paving" : p.name, p.materialName ?? "Not stated", p.areaM2 === null ? "not known" : areaText(p.areaM2 * 1e6, units), p.volumeM3 === null ? "" : volumeWords(p.volumeM3, units)]),
      },
      ...(report.problems.length > 0 ? [{ title: "To sort out", headers: ["No.", "What"], rows: report.problems.map((p, i) => [String(i + 1), p]) }] : []),
    ],
    result: { key: "problems", label: "To sort out" },
    reads: [...new Set<ElementId>([...report.parts.map((p) => p.elementId), ...junctionReads(model.elements, report), ...materials])],
  };
}

export const ROAD_JUNCTION_SHEET: CalcSheetTemplateRow = {
  id: ROAD_JUNCTION_SHEET_ID,
  label: "Road junction",
  discipline: "civil",
  subjectKinds: [ROAD_JUNCTION_KIND],
  build: (model, request) => roadJunctionSheetSpec(model, request),
  // A strip or another junction laid out later changes the stretches between them.
  additionalReads: () => (el: BimElement) => readRoadStrip(el) !== null || readRoadJunction(el) !== null || readRoadCorner(el) !== null,
};

const NEEDS = [ROAD_JUNCTION_KIND, ROAD_CORNER_KIND, ROAD_STRIP_KIND, "component", "level"];
const partial = (scope?: PackReadScope, kinds = NEEDS): string | null => {
  const missing = scope?.complete ? [] : kinds.filter((kind) => !scope?.holdsAll(kind));
  return missing.length > 0 ? `This needs every ${missing.join(", ")} in the script's reads. Add them to reads.kinds, or use reads: { all: true }.` : null;
};
const junctionInput = z.strictObject({ junctionId: z.string().trim().min(1).max(120) });

export const CIVIL_JUNCTION_REPORT_READ = {
  id: "civil.junction_report",
  label: "Read a road junction's corners, paving, quantities and what is wrong with it",
  run(model: ModelState, input: unknown, scope?: PackReadScope): RoadJunctionReport | { readonly refused: string } {
    const parsed = junctionInput.safeParse(input);
    if (!parsed.success) return { refused: "civil.junction_report takes a junction's id." };
    const missing = partial(scope);
    return missing ? { refused: missing } : roadJunctionReport(model, parsed.data.junctionId);
  },
} satisfies PackReadDef;

export const CIVIL_ROAD_NETWORK_READ = {
  id: "civil.road_network",
  label: "Read how roads join: junctions, the stretches between them, and roads that meet with no junction",
  run(model: ModelState, _input: unknown, scope?: PackReadScope): RoadNetwork | { readonly refused: string } {
    const missing = partial(scope, [...NEEDS, CORRIDOR_KIND]);
    return missing ? { refused: missing } : roadNetwork(model);
  },
} satisfies PackReadDef;

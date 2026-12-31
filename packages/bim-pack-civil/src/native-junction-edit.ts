// SPDX-License-Identifier: Apache-2.0
import { asElementId, executeCommand, MATERIAL_ID_KEY, withUpgradePolicy, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { assemblyStripAt, cornerStations } from "./corner-assembly";
import type { KerbReturnDesign } from "./kerb-return";
import { offsetPoint, roadStationAt, roadStations } from "./road-geometry";
import { cornerStripSection, junctionsSolved, liveJunction, splitRoadEdge, type JunctionCorner, type SolvedJunction } from "./road-junction-solve";
import { roadJunctionReport } from "./road-junction-report";
import { LAYOUT_JUNCTION, nearerEnd } from "./road-junctions";
import { pathOfStrip, roadStrips, type RoadStrip, type RoadStripUse } from "./road-strips";

export interface NativeJunctionEdit {
  junctionId: string;
  name: string;
  leftRadiusMm: number;
  rightRadiusMm: number;
  leftReturn?: KerbReturnDesign;
  rightReturn?: KerbReturnDesign;
  expectedRevision: number;
  create?: { throughRoadId: string; sideRoadId: string; sideEnd: "start" | "end" };
}

interface ReturnPoint { readonly x: number; readonly y: number; readonly z: number; readonly stationMm: number }
export interface NativeReturnEdge {
  readonly roadId: string;
  readonly name: string;
  /** Looking along increasing road chainage, even at the start of the side road. */
  readonly side: JunctionCorner;
  readonly points: readonly ReturnPoint[];
}
export interface NativeReturnPath {
  readonly throughSide: JunctionCorner;
  readonly throughStationMm: number;
  readonly sideStationMm: number;
  readonly lengthMm: number;
  readonly turnDeg: number;
  /** From the through-road tangent towards the side road, with local chainage. */
  readonly points: readonly ReturnPoint[];
  readonly entryStrips?: NativeReturnPath["strips"];
  readonly exitStrips?: NativeReturnPath["strips"];
  readonly strips: readonly { use: RoadStripUse; widthMm: number; innerRiseMm: number; riseMm: number; depthMm: number | null }[];
}

/** Highway edge picks use the same lane split and offsets as the junction solver.
 * Include untrimmed edges so existing returns can be changed or replaced. */
export function nativeReturnEdges(model: ModelState, extraStationsMm?: readonly number[]): NativeReturnEdge[] {
  const groups = new Map<string, RoadStrip[]>();
  for (const strip of roadStrips(model.elements)) {
    const group = groups.get(strip.roadId);
    if (group) group.push(strip);
    else groups.set(strip.roadId, [strip]);
  }
  const edges: NativeReturnEdge[] = [];
  for (const [roadId, strips] of groups) {
    const first = strips[0], path = first && pathOfStrip(model.elements, first);
    if (!first || !path || "problem" in path) continue;
    const stations = roadStations(extraStationsMm ? { ...path, extraStationsMm } : path);
    if (!stations || stations.length < 2) continue;
    for (const side of ["left", "right"] as const) {
      const { edgeMm, edgeRiseMm } = splitRoadEdge({ strips }, side);
      if (edgeMm <= 0) continue;
      const offset = side === "left" ? edgeMm : -edgeMm;
      const points = stations.map(s => ({ ...offsetPoint(s, offset), z: s.z + edgeRiseMm, stationMm: s.stationMm }));
      edges.push({ roadId, name: first.roadName, side, points });
    }
  }
  return edges;
}

/** A junction edit keeps both road identities, the approaching end and the paving specification. */
export function readNativeJunctionEdit(model: ModelState, id: string): NativeJunctionEdit {
  const record = liveJunction(model.elements, id);
  if (!record) throw new Error("Choose an existing road junction.");
  const { name, leftRadiusMm, rightRadiusMm, leftReturn, rightReturn } = record;
  return { junctionId: id, name, leftRadiusMm, rightRadiusMm, leftReturn, rightReturn, expectedRevision: Number(model.revision) };
}

/** Produce an editable draft only. Check for clashes again at commit against the same model revision. */
export function newNativeJunctionEdit(model: ModelState, throughRoadId: string, sideRoadId: string, end?: "start" | "end"): NativeJunctionEdit {
  const through = roadStrips(model.elements, throughRoadId)[0], side = roadStrips(model.elements, sideRoadId)[0];
  if (!through || !side || throughRoadId === sideRoadId) throw new Error("Choose two different native roads.");
  const sideEnd = end ?? nearerEnd(model.elements, throughRoadId, sideRoadId);
  if (!sideEnd) throw new Error("Choose an approach with a measurable centreline.");
  let n = 1;
  while (model.elements[asElementId("kerb-junction-" + n)]) n++;
  return {
    junctionId: "kerb-junction-" + n, name: (through.roadName + " / " + side.roadName).slice(0, 120).trim(),
    leftRadiusMm: 6000, rightRadiusMm: 6000, expectedRevision: Number(model.revision),
    create: { throughRoadId, sideRoadId, sideEnd },
  };
}

function returnPath(solved: SolvedJunction, corner: JunctionCorner): NativeReturnPath {
  const { path, turn, throughStationMm, sideStationMm, design, assembly } = solved.corners[corner];
  const samples = cornerStations(solved.corners[corner]), middle = roadStationAt(path, path.toMm / 2);
  if (!samples || !middle) throw new Error("Cannot sample the " + corner + " return.");
  const stations = samples.some(s => Math.abs(s.stationMm - middle.stationMm) < 1e-6)
    ? samples : [...samples, middle].sort((a, b) => a.stationMm - b.stationMm);
  const stripsAt = (fraction: number) => solved.outer.map((o, i) => {
    const { use, widthMm, innerRiseMm, riseMm, depthMm } = assembly ? assemblyStripAt(assembly, i, fraction) : cornerStripSection(o, design);
    return { use, widthMm, innerRiseMm, riseMm, depthMm: depthMm ?? null };
  });
  return {
    throughSide: solved.throughSide, throughStationMm, sideStationMm, lengthMm: path.toMm, turnDeg: turn * 180 / Math.PI,
    points: stations.map(s => ({ ...s.point, z: s.z, stationMm: s.stationMm })),
    strips: stripsAt(.5),
    ...(assembly ? { entryStrips: stripsAt(0), exitStrips: stripsAt(1) } : {}),
  };
}

export function previewNativeJunctionEdit(model: ModelState, draft: NativeJunctionEdit, serverFeatures?: readonly string[]) {
  const { create, ...fields } = draft;
  const j = liveJunction(model.elements, draft.junctionId);
  if (!create && !j) throw new Error("This junction no longer exists.");
  const arms = create ?? j;
  if (!arms) throw new Error("Choose a through road and a side road.");
  const material = j?.values?.[MATERIAL_ID_KEY];
  const command = {
    type: LAYOUT_JUNCTION, replace: !create, ...fields,
    throughRoadId: arms.throughRoadId, sideRoadId: arms.sideRoadId, sideEnd: arms.sideEnd,
    ...(j?.depthMm === undefined ? {} : { depthMm: j.depthMm }),
    ...(typeof material === "string" ? { materialId: material } : {}),
  } as const;
  // A new junction adds a Civil partition and owned element kinds. Predict on
  // the host's feature set when available. A standalone preview has no remote
  // peers. Submission always goes through the host's own commit policy.
  const result = withUpgradePolicy(feature => serverFeatures?.includes(feature) ?? true, () => executeCommand(model, command));
  if (!result.ok) throw new Error(result.error.message);
  const report = withModelStatePacks(result.model, () => roadJunctionReport(result.model, draft.junctionId));
  if ("refused" in report) throw new Error(report.refused);
  const solved = junctionsSolved(result.model.elements).get(draft.junctionId);
  if (!solved || "refused" in solved || !report.at || !report.corners.length)
    throw new Error(report.problems[0] ?? "Cannot draw these returns.");
  const returns = { left: returnPath(solved, "left"), right: returnPath(solved, "right") };
  return { model: result.model, command, report, returns };
}

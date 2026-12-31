// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorSection } from "./corridor-types";
import { assetPlacements, type RoadAsset } from "./road-assets-rules";

export interface AssetPoint {
  readonly x: number; readonly y: number; readonly z: number;
  readonly stationMm: number; readonly directionDeg: number; readonly offsetMm: number;
}
export interface RoadAssetInstance {
  readonly id: string; readonly assetId: string; readonly kind: RoadAsset["kind"]; readonly stage: RoadAsset["stage"];
  readonly points: readonly AssetPoint[]; readonly stopLine?: readonly AssetPoint[];
  readonly lengthMm: number; readonly areaM2: number; readonly foundationM3: number; readonly powerW: number;
}

/** Evaluate on the authored section ray, including fixed section directions, mitres, tapers and bank.
 * Beyond the pavement the last segment's crossfall is continued. */
export function project(row: CorridorSection, offsetMm: number): AssetPoint {
  const { points, stationMm, directionDeg } = row;
  const i = points.findIndex(p => p.offsetMm >= offsetMm);
  const j = i < 0 ? points.length - 1 : Math.max(1, i);
  const a = points[j - 1], b = points[j];
  if (!a || !b || a.offsetMm >= b.offsetMm) throw new Error("The road asset needs increasing template offsets.");
  const f = (offsetMm - a.offsetMm) / (b.offsetMm - a.offsetMm);
  return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z),
    stationMm, directionDeg, offsetMm };
}

function stopLine(row: CorridorSection, side: number) {
  const line = row.points.filter(p => side * p.offsetMm >= 0).map(p => project(row, p.offsetMm));
  if (row.axis && !line.some(p => p.offsetMm === 0)) {
    const centre = project(row, 0);
    if (side < 0) line.push(centre);
    else line.unshift(centre);
  }
  return line;
}
function length(points: readonly AssetPoint[]) {
  return points.reduce((total, p, i) => {
    const a = points[i - 1];
    return a ? total + Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) : total;
  }, 0);
}

export const STOP_WIDTH_MM = 200;

/** One row per physical item, clipping dashed lines at the design end and counting every column. */
export function projectRoadAssets(design: CorridorDesign, sections: readonly CorridorSection[],
  sample: (distances: readonly number[]) => CorridorSection[]): RoadAssetInstance[] {
  const runs = assetPlacements(design, sections);
  const existing = new Map(sections.map(s => [s.stationMm, s]));
  const missing = new Set<number>();
  for (const { stations, asset } of runs) {
    for (const s of stations) if (!existing.has(s)) missing.add(s);
    if (asset.kind === "signal" && !existing.has(asset.stopStationMm)) missing.add(asset.stopStationMm);
  }
  const requests = [...missing].sort((a, b) => a - b);
  if (requests.length) {
    const rows = sample(requests.map(station => station - design.startStationMm));
    for (const [index, station] of requests.entries()) {
      const row = rows[index];
      if (row) existing.set(station, row);
    }
  }
  function section(station: number) {
    const row = existing.get(station);
    if (!row) throw new Error("Asset placement needs a valid section.");
    return row;
  }
  return runs.map(({ id, asset, stations }) => {
    const { kind, stage, offsetMm } = asset;
    const points = stations.map(s => project(section(s), offsetMm));
    for (const [i, p] of points.entries()) {
      const a = points[i - 1];
      if (!a) continue;
      const prev = project(section(a.stationMm), 0), next = project(section(p.stationMm), 0);
      if ((p.x - a.x) * (next.x - prev.x) + (p.y - a.y) * (next.y - prev.y) <= 1e-8)
        throw new Error(asset.id + " folds across a bend. Reduce the offset or increase the radius.");
    }
    const stop = asset.kind === "signal" ? stopLine(section(asset.stopStationMm), offsetMm) : undefined;
    const lengthMm = length(points);
    const areaM2 = asset.kind === "marking" ? lengthMm * asset.widthMm / 1e6 :
      asset.kind === "sign" ? asset.widthMm * asset.heightMm / 1e6 : stop ? length(stop) * STOP_WIDTH_MM / 1e6 : 0;
    const base = "foundation" in asset ? asset.foundation : undefined;
    const foundationM3 = base ? base.widthMm * base.lengthMm * base.depthMm / 1e9 : 0;
    return { id, assetId: asset.id, kind, stage, points, ...(stop ? { stopLine: stop } : {}),
      lengthMm, areaM2, foundationM3, powerW: asset.kind === "lighting" ? asset.powerW : 0 };
  });
}

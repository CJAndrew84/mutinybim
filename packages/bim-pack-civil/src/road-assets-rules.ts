// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CorridorDesign, CorridorSection } from "./corridor-types";

const key = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
const station = z.number().min(-1e10).max(1e10);
const common = {
  id: key, stage: z.enum(["existing", "proposed", "remove", "as-built"]),
  stationMm: station, offsetMm: z.number().min(-100000).max(100000),
};
const width = z.number().min(10).max(10000);
const height = z.number().min(100).max(30000);
const foundation = z.strictObject({ widthMm: width, lengthMm: width, depthMm: width }).optional();
const seconds = z.number().int().min(1).max(3600);

export const roadAssetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("lighting"), foundation, endStationMm: station, spacingMm: z.number().min(1000).max(1e6),
    heightMm: height, armMm: z.number().min(0).max(10000), powerW: z.number().positive().max(10000) }),
  z.strictObject({ ...common, kind: z.literal("signal"), foundation, controller: key, phase: key, heightMm: height,
    cycleSeconds: seconds, greenStartSeconds: z.number().int().min(0).max(3599), greenSeconds: seconds,
    amberSeconds: seconds, stopStationMm: station }),
  z.strictObject({ ...common, kind: z.literal("sign"), foundation, legend: z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f]+$/u),
    heightMm: height, widthMm: width, clearanceMm: z.number().min(100).max(10000) }),
  z.strictObject({ ...common, kind: z.literal("marking"), endStationMm: station, widthMm: width,
    dashMm: z.number().min(10).max(1e6), gapMm: z.number().min(0).max(1e6) }),
  z.strictObject({ ...common, kind: z.literal("barrier"), endStationMm: station, widthMm: width, heightMm: height }),
]);

export type RoadAsset = z.output<typeof roadAssetSchema>;
export type RoadSignal = Extract<RoadAsset, { kind: "signal" }>;

export function defaultRoadAsset(kind: RoadAsset["kind"], id: string, stationMm: number, offsetMm: number, endStationMm: number): RoadAsset {
  const fields = { id, stage: "proposed" as const, stationMm, offsetMm };
  switch (kind) {
    case "lighting": return { kind, ...fields, endStationMm, spacingMm: 30000, heightMm: 8000, armMm: 1500, powerW: 70 };
    case "signal": return { kind, ...fields, controller: "J01", phase: "A", heightMm: 2300, stopStationMm: stationMm,
      cycleSeconds: 60, greenStartSeconds: 0, greenSeconds: 25, amberSeconds: 3 };
    case "sign": return { kind, ...fields, legend: "Town centre", widthMm: 1500, heightMm: 600, clearanceMm: 2100 };
    case "marking": return { kind, ...fields, endStationMm, widthMm: 100, dashMm: 2000, gapMm: 4000 };
    case "barrier": return { kind, ...fields, endStationMm, widthMm: 300, heightMm: 800 };
  }
}

function modulo(t: number, cycle: number) { return ((t % cycle) + cycle) % cycle; }

/** Simple exclusive phase simulation. Timings use a common time origin across controllers. */
export function signalStateAt(s: RoadSignal, seconds: number): "red" | "amber" | "green" {
  const elapsed = modulo(seconds - s.greenStartSeconds, s.cycleSeconds);
  return elapsed < s.greenSeconds ? "green" : elapsed < s.greenSeconds + s.amberSeconds ? "amber" : "red";
}

/** Heads on the same controller must agree even when on different roads. Different phases are exclusive. */
export function validateRoadSignals(roads: Iterable<CorridorDesign>) {
  const groups = new Map<string, Map<string, RoadSignal>>();
  for (const road of roads) for (const s of road.assets ?? []) {
    if (s.kind !== "signal") continue;
    if (s.greenStartSeconds >= s.cycleSeconds || s.greenSeconds + s.amberSeconds >= s.cycleSeconds)
      throw new Error(s.id + " needs a start in the cycle and some red time.");
    if (s.stage === "remove") continue;
    const phases = groups.get(s.controller) ?? new Map<string, RoadSignal>();
    for (const other of phases.values()) {
      if (other.cycleSeconds !== s.cycleSeconds) throw new Error(s.controller + " must use one cycle duration.");
      if (other.phase === s.phase) {
        if (other.greenStartSeconds !== s.greenStartSeconds || other.greenSeconds !== s.greenSeconds || other.amberSeconds !== s.amberSeconds)
          throw new Error(s.controller + " phase " + s.phase + " heads need matching times.");
      } else if (signalStateAt(s, other.greenStartSeconds) !== "red" || signalStateAt(other, s.greenStartSeconds) !== "red")
        throw new Error(s.controller + " conflict between phases " + s.phase + " and " + other.phase + ". Separate green and amber times.");
    }
    phases.set(s.phase, s);
    groups.set(s.controller, phases);
  }
}

type Placement = { asset: RoadAsset; id: string; stations: number[] };

/** Preserve both limits, every intervening civil sample and the exact ends of clipped dashes. */
export function assetPlacements(design: CorridorDesign, sections: readonly CorridorSection[]) {
  const ids = new Set<string>();
  const rows: Placement[] = [];
  const first = sections[0], last = sections.at(-1);
  if (!first || !last) throw new Error("Road assets require valid sections.");
  validateRoadSignals([design]);
  let total = 0;
  for (const item of design.assets ?? []) {
    const result = roadAssetSchema.safeParse(item);
    if (!result.success) throw new Error("Check asset " + item.id + " " + result.error.issues[0]?.path.join(".") + ".");
    const asset = result.data;
    if (ids.has(asset.id)) throw new Error("Duplicate road asset ID " + asset.id + ".");
    ids.add(asset.id);
    const start = asset.stationMm, end = "endStationMm" in asset ? asset.endStationMm : start;
    const stop = asset.kind === "signal" ? asset.stopStationMm : start;
    if (Math.min(start, stop) < first.stationMm - .00001 || Math.max(end, stop) > last.stationMm + .00001 ||
        end < start || ((asset.kind === "marking" || asset.kind === "barrier") && end - start < 1))
      throw new Error(asset.id + " needs ordered stations within the paved corridor.");
    if (asset.kind === "signal" && !asset.offsetMm) throw new Error(asset.id + " needs a left or right offset for the stop line.");
    function place(s: number, e: number, index?: number) {
      const stations = [s];
      if (e > s) {
        for (const p of sections) if (p.stationMm > s + .001 && p.stationMm < e - .001) stations.push(p.stationMm);
        stations.push(e);
      }
      total += stations.length;
      if (rows.length >= 1200 || total > 8000) throw new Error("Reduce the number of road assets or increase spacing.");
      rows.push({ asset, id: asset.id + (index === undefined ? "" : "#" + index), stations });
    }
    if (asset.kind === "lighting") {
      for (let n = 0; start + n * asset.spacingMm <= end + .00001; n++) {
        const s = start + n * asset.spacingMm;
        place(s, s, n + 1);
      }
    } else if (asset.kind === "marking" && asset.gapMm) {
      for (let n = 0; start + n * (asset.dashMm + asset.gapMm) < end; n++) {
        const s = start + n * (asset.dashMm + asset.gapMm);
        if (end - s >= 1) place(s, Math.min(s + asset.dashMm, end), n + 1);
      }
    } else place(start, end);
  }
  return rows;
}

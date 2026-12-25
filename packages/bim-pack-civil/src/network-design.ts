// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { fromCanonical, qty } from "@permitzip/bim-units";
import { END_INVERT_KEY, START_INVERT_KEY } from "@permitzip/bim-pack/runtime";
import { recordsOfKinds, type ModelState, type RunSegment } from "@permitzip/bim-kernel";
import { CIVIL_PARAM, CIVIL_RCP, CIVIL_STORM_SERVICE } from "./ids";
import { manningFullFlow, manningNFor } from "./manning";
import { computePressureHydraulics } from "./utility-calcs";
import { MANNING_N_BY_UTILITY_MATERIAL, UTILITY_MATERIAL, UTILITY_SERVICE } from "./utility-catalog";

export const networkServices = {
  storm: CIVIL_STORM_SERVICE, sanitary: UTILITY_SERVICE.sanitary, water: UTILITY_SERVICE.water, fire_water: UTILITY_SERVICE.fireWater,
  gas: UTILITY_SERVICE.gasSite, electric: UTILITY_SERVICE.electricSite, telecom: UTILITY_SERVICE.telecom,
} as const;
export const networkMaterials = {
  concrete: { material: "pe", materialId: CIVIL_RCP }, pvc: { material: "pvc", materialId: UTILITY_MATERIAL.pvcSdr35 },
  hdpe: { material: "pe", materialId: UTILITY_MATERIAL.hdpe }, ductile: { material: "steel", materialId: UTILITY_MATERIAL.dip },
} as const;

const name = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f]+$/u);
const mm = z.number().min(-1e10).max(1e10);
const node = z.strictObject({ name, xMm: mm, yMm: mm, rimMm: mm, invertMm: mm });
export const networkDesignSchema = z.strictObject({
  name, service: z.enum(["storm", "sanitary", "water", "fire_water", "gas", "electric", "telecom"]),
  material: z.enum(["concrete", "pvc", "hdpe", "ductile"]), diameterMm: z.number().min(10).max(4000),
  nodes: z.array(node).min(2).max(100), flowLps: z.number().min(0).max(1e6).optional(),
  minCoverMm: z.number().min(0).max(100000).optional(),
}).superRefine((design, ctx) => {
  const names = new Set<string>();
  for (const [i, n] of design.nodes.entries()) {
    const prev = design.nodes[i - 1];
    const problem = (message: string) => ctx.addIssue({ code: "custom", path: ["nodes", i], message });
    if (names.has(n.name)) problem("Use a different name for each node.");
    names.add(n.name);
    if (n.rimMm - n.invertMm < design.diameterMm) problem(n.name + " has the pipe crown above its rim.");
    if (!prev) continue;
    const l = Math.hypot(n.xMm - prev.xMm, n.yMm - prev.yMm);
    if (l < 1) problem(n.name + " coincides with the previous node.");
    else if (Math.abs(n.invertMm - prev.invertMm) > l / 6) problem(n.name + " exceeds the pitched pipe limit of 1 in 6.");
  }
});
export type NetworkDesign = z.infer<typeof networkDesignSchema>;
export type NetworkNode = NetworkDesign["nodes"][number];
export const NETWORK_TAG = "civil.network_layout";
export const NETWORK_FLOW = "civil.network_lps";

const numeric = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? n : undefined;
function isGravity(kind: string) { return kind === networkServices.storm || kind === networkServices.sanitary; }

/** Gravity capacity uses nominal bore. Cover is checked to nominal crown at the structure rims only. */
function hydraulics(serviceKind: string, diameterMm: number, material: string, lengthMm: number,
  gradientPct?: number, flowLps?: number, suppliedN?: number) {
  if (!(lengthMm > 0 && diameterMm > 0)) return {};
  if (isGravity(serviceKind)) {
    if (gradientPct === undefined || gradientPct < 0) return {};
    const n = suppliedN && suppliedN > 0 ? suppliedN : MANNING_N_BY_UTILITY_MATERIAL[material] ?? manningNFor(material);
    const full = manningFullFlow(qty("length", diameterMm, "mm"), fromCanonical("slope", gradientPct / 100), n);
    return { capacityLps: full.capacity * 1000, velocityMps: Number(full.velocity), manningN: n };
  }
  if ((serviceKind === networkServices.water || serviceKind === networkServices.fire_water) && flowLps !== undefined && flowLps >= 0) {
    const h = computePressureHydraulics({ material, lengthFt: lengthMm / 304.8, diameterIn: diameterMm / 25.4, flowGpm: flowLps * 60 / 3.785411784 });
    return { frictionLossM: h.headLossFt * .3048, velocityMps: h.velocityFps * .3048, hazenWilliamsC: h.hazenWilliamsC };
  }
  return {};
}

export function previewNetwork(design: NetworkDesign) {
  const d = networkDesignSchema.parse(design);
  const kind = networkServices[d.service];
  const material = networkMaterials[d.material].materialId;
  const findings: string[] = [];
  for (const n of d.nodes) {
    if (n.rimMm - n.invertMm - d.diameterMm < (d.minCoverMm ?? 0)) findings.push(n.name + " has less than the specified cover.");
  }
  const pipes = d.nodes.slice(1).map((end, i) => {
    const start = d.nodes[i];
    if (!start) throw new Error("Missing pipe start.");
    const span = Math.hypot(end.xMm - start.xMm, end.yMm - start.yMm);
    const lengthMm = Math.hypot(span, start.invertMm - end.invertMm);
    const gradientPct = 100 * (start.invertMm - end.invertMm) / span;
    const result = hydraulics(kind, d.diameterMm, material, lengthMm, gradientPct, d.flowLps);
    const name = start.name + " → " + end.name;
    if (isGravity(kind) && gradientPct <= 0) findings.push(name + " needs a positive fall for gravity flow.");
    if ((d.flowLps ?? 0) > (result.capacityLps ?? Infinity)) findings.push(name + " exceeds full-flow capacity.");
    return { name, lengthMm, gradientPct, ...result };
  });
  return { pipes, findings, lengthMm: pipes.reduce((total, p) => total + p.lengthMm, 0) };
}

export interface NetworkPoint {
  id: string; name: string; xMm: number; yMm: number; classId?: string; diameterMm?: number; rimMm?: number; invertMm?: number;
}
type Point = { x: number; y: number; z: number };
export interface NetworkPipe {
  id: string; name: string; startId?: string; endId?: string; start: Point; end: Point;
  startInvertMm?: number; endInvertMm?: number; lengthMm: number; diameterMm: number; material: string; gradientPct?: number;
  capacityLps?: number; velocityMps?: number; frictionLossM?: number; manningN?: number; hazenWilliamsC?: number;
}
export interface NetworkSummary {
  id: string; version: number; name: string; serviceKind: string; levelId?: string;
  nodes: NetworkPoint[]; pipes: NetworkPipe[]; design?: NetworkDesign;
}

/** Read actual model connections. Never infer connectivity from two coincident coordinates. */
export function listCivilNetworks(model: ModelState): NetworkSummary[] {
  const out: NetworkSummary[] = [];
  const runs = new Map<string, RunSegment[]>();
  for (const el of recordsOfKinds(model.elements, ["run_segment"])) {
    if (el.kind !== "run_segment" || el.domain !== "pipe") continue;
    const group = runs.get(el.systemId) ?? [];
    group.push(el);
    runs.set(el.systemId, group);
  }
  for (const system of recordsOfKinds(model.elements, ["mep_system"])) {
    if (system.kind !== "mep_system" || !Object.values(networkServices).some(kind => kind === system.systemKind)) continue;
    const { id, version, name, systemKind: serviceKind } = system;
    const flowLps = numeric(system.values?.[NETWORK_FLOW]);
    const points = new Map<string, NetworkPoint>();
    const pipes: NetworkPipe[] = [];
    const members = runs.get(id) ?? [];
    for (const segment of members) {
      if (segment.size.shape !== "pipe") continue;
      const level = model.elements[segment.levelId];
      const z = level?.kind === "level" ? level.elevationMm : 0;
      const start = { ...segment.start, z: z + segment.start.z }, end = { ...segment.end, z: z + segment.end.z };
      const startId = segment.links.start?.elementId, endId = segment.links.end?.elementId;
      for (const ref of [startId, endId]) {
        if (!ref || points.has(ref)) continue;
        const p = model.elements[ref];
        if (p?.kind === "part") points.set(ref, { id: ref, name: p.mark, classId: p.classId, diameterMm: numeric(p.values["civil.structure_diameter_mm"]),
          xMm: p.position.x, yMm: p.position.y, rimMm: numeric(p.values[CIVIL_PARAM.rimElevation]), invertMm: numeric(p.values[CIVIL_PARAM.invertElevation]) });
        else if (p?.kind === "run_fitting") points.set(ref, { id: ref, name: p.label, xMm: p.position.x, yMm: p.position.y });
      }
      const startInvertMm = numeric(segment.values?.[START_INVERT_KEY]) ?? (startId ? points.get(startId)?.invertMm : undefined);
      const endInvertMm = numeric(segment.values?.[END_INVERT_KEY]) ?? (endId ? points.get(endId)?.invertMm : undefined);
      const span = Math.hypot(start.x - end.x, start.y - end.y);
      const lengthMm = Math.hypot(span, start.z - end.z);
      const gradientPct = startInvertMm === undefined || endInvertMm === undefined || !span ? undefined : 100 * (startInvertMm - endInvertMm) / span;
      const diameterMm = segment.size.nominalMm, material = segment.size.materialId ?? segment.size.material;
      pipes.push({ id: segment.id, name: String(segment.values?.["civil.pipe_name"] ?? segment.id), start, end, startId, endId,
        startInvertMm, endInvertMm, lengthMm, gradientPct, diameterMm, material,
        ...hydraulics(serviceKind, diameterMm, material, lengthMm, gradientPct, flowLps, numeric(segment.values?.[CIVIL_PARAM.manningN])) });
    }
    const nodes = [...points.values()];
    const levelId = members[0]?.levelId;
    let design: NetworkDesign | undefined;
    if (system.values?.[NETWORK_TAG] === "linear-v1") {
      const number = (key: string) => Number(key.split(":").at(-1));
      nodes.sort((a, b) => number(a.id) - number(b.id));
      pipes.sort((a, b) => number(a.id) - number(b.id));
      const first = pipes[0];
      const simple = first && nodes.length === pipes.length + 1 &&
        nodes.every((p, i) => p.id === id + ":n:" + i) &&
        pipes.every((p, i) => p.id === id + ":p:" + i && p.startId === nodes[i]?.id && p.endId === nodes[i + 1]?.id &&
          p.diameterMm === first.diameterMm && p.material === first.material && p.startInvertMm === nodes[i]?.invertMm && p.endInvertMm === nodes[i + 1]?.invertMm);
      if (simple) {
        const result = networkDesignSchema.safeParse({ name, flowLps, minCoverMm: numeric(system.values?.["civil.min_cover"]),
          service: Object.keys(networkServices).find(key => networkServices[key as keyof typeof networkServices] === serviceKind),
          material: Object.keys(networkMaterials).find(key => networkMaterials[key as keyof typeof networkMaterials].materialId === first.material),
          diameterMm: first.diameterMm, nodes: nodes.map(p => ({ name: p.name, xMm: p.xMm, yMm: p.yMm, invertMm: p.invertMm, rimMm: p.rimMm })) });
        if (result.success) design = result.data;
      }
    }
    out.push({ id, name, serviceKind, version, levelId, nodes, pipes, design });
  }
  return out;
}

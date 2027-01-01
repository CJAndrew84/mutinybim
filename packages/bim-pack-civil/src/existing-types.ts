// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
const id = z.string().trim().min(1).max(128);
const condition = z.enum(["Unknown","Good","Poor","Failed"]).optional();
const level = z.number().min(-500).max(9000);
const dimension = z.number().positive().max(20);
export const existingNetworkSchema = z.strictObject({
  name: id, source: z.string().min(1).max(4096), crs: z.literal("EPSG:27700"), verticalDatum: id,
  nativeSystemId: id.optional(),
  nodes: z.array(z.strictObject({
    id, kind: z.enum(["Gully","Manhole","Outfall"]), x: z.number(), y: z.number(), rim: level, invert: level,
    boundary: z.boolean().optional(), diameter: dimension.optional(), areaM2: z.number().nonnegative().max(1e8).optional(),
    offsiteLps: z.number().nonnegative().max(1e6).optional(), condition, limitLps: z.number().nonnegative().max(1e6).optional(),
  })).min(2).max(500),
  pipes: z.array(z.strictObject({
    id, from: id, to: id, diameter: dimension, us: level, ds: level, outer: dimension.optional(),
    n: z.number().min(.005).max(.1).optional(), condition,
  })).min(1).max(500),
});
export type ExistingNetwork = z.infer<typeof existingNetworkSchema>;
export const actionSchema = z.enum(["Retain","Reuse","Adjust","Extend","Divert","Replace","Abandon","Remove"]);
export type Intervention = z.infer<typeof actionSchema>;
export const decisionSchema = z.strictObject({ id, action: actionSchema, note: z.string().max(256) });
export type Decision = z.infer<typeof decisionSchema>;
/** A cut level is the top of the retained chamber in survey grid metres.
 * An omitted treatment or cut level remains unconfirmed. */
export const chamberTreatmentSchema = z.strictObject({
  id, method: z.enum(["Excavate", "Concrete", "Backfill"]), cutLevel: level.optional(),
  surface: z.string().trim().min(1, "Enter a reinstatement surface or mark it to confirm.").max(128),
  note: z.string().max(256).optional(),
}).refine(t => t.method !== "Excavate" || t.cutLevel === undefined, {
  path: ["cutLevel"], message: "Full excavation leaves no retained chamber. Clear the cut level.",
});
export type ChamberTreatment = z.infer<typeof chamberTreatmentSchema>;
export const ratesSchema = z.strictObject({
  pipeCostM: z.number().nonnegative(), pipeCarbonM: z.number().nonnegative(),
  trenchCostM3: z.number().nonnegative(), trenchCarbonM3: z.number().nonnegative(),
  nodeCost: z.number().nonnegative(), nodeCarbon: z.number().nonnegative(),
});
export type Rates = z.infer<typeof ratesSchema>;
export interface LoadCase {
  replaced: string[];
  additions: {id:string; flowLps:number}[];
}
export interface HydraulicRow {
  id:string; kind:"Pipe"|"Outfall"; existing:number; proposed:number; combined:number;
  capacity?:number; overload:boolean; path:string[]; gradient?:number; length?:number;
}
export interface HydraulicReport {
  rows:HydraulicRow[]; warnings:string[]; blocked:string[];
  existing:number; proposed:number; combined:number; removed:number;
}
export interface ImpactRow {
  id:string; kind:"Pipe"|"Gully"|"Manhole"|"Outfall"; action:Intervention; reason:string;
  locked:boolean; conflict:boolean; existingCover?:number; proposedCover?:number; levelDelta?:number; gap?:number;
}
export interface ImpactReport {
  rows:ImpactRow[]; warnings:string[]; blocked:string[];
  cost:number; carbon:number; excavation:number; newLength:number; reusedLength:number;
}

export const existingStudySchema = z.strictObject({
  network: existingNetworkSchema,
  strategy: z.enum(["auto", "separate", "connect"]),
  connection: id.optional(),
  objective: z.enum(["balanced", "cost", "carbon", "excavation", "reuse"]),
  rates: ratesSchema,
  decisions: z.array(decisionSchema).max(1000),
  replaceRoad: z.boolean(),
  reuseGullies: z.boolean(),
  divert: z.boolean().optional(),
  chamberTreatments: z.array(chamberTreatmentSchema).max(500).optional(),
}).superRefine(({ network, chamberTreatments }, ctx) => {
  if (!chamberTreatments?.length) return;
  const nodes = new Map(network.nodes.map(n => [n.id, n]));
  const seen = new Set<string>();
  for (const [index, treatment] of chamberTreatments.entries()) {
    const { id, cutLevel } = treatment;
    const issue = (field: string, message: string) =>
      ctx.addIssue({ code: "custom", path: ["chamberTreatments", index, field], message: id + " · " + message });
    if (seen.has(id)) issue("id", "Record only one treatment per chamber.");
    seen.add(id);
    const node = nodes.get(id);
    if (!node || (node.kind !== "Manhole" && node.kind !== "Gully")) {
      issue("id", "Choose a surveyed manhole or gully for chamber treatment.");
    } else if (cutLevel !== undefined && (cutLevel <= node.invert || cutLevel >= node.rim)) {
      issue("cutLevel", "Set the cut level above the surveyed invert (" + node.invert + " m) and below the rim (" + node.rim + " m).");
    }
  }
});
export type ExistingStudy = z.infer<typeof existingStudySchema>;
export interface ReusedInlet {
  id: string; areaM2: number; distance: number; flowLps: number;
  corridor: string; chainage: number; side: string;
}
export interface ExistingAssessment {
  hydraulics: HydraulicReport;
  impact: ImpactReport;
  existingArea: number;
  proposedArea: number;
  connection?: string;
  path: string[];
  reused: ReusedInlet[];
  separateLps: number;
  warnings: string[];
  blocked: string[];
  compared: number;
  score: number;
}
export function existingStudy(network: ExistingNetwork): ExistingStudy {
  return {
    network, strategy: "auto", objective: "balanced", decisions: [], replaceRoad: false, reuseGullies: true,
    rates: { pipeCostM: 110, pipeCarbonM: 26, trenchCostM3: 45, trenchCarbonM3: 8, nodeCost: 1200, nodeCarbon: 210 },
  };
}

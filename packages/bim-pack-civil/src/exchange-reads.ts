// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { siteOf } from "@permitzip/bim-kernel";
import type { PackReadDef } from "@permitzip/bim-pack/runtime";
import { projectLandXml } from "./project-landxml";
import { alignmentRecords } from "./alignment-exchange";
import { readAlignmentRecords } from "./alignment-reader";
import { civilExchange, finiteJson } from "./civil-exchange";
import { checkRoad, sourceFingerprint } from "./drainage-planner";
import { readStormDesign } from "./storm-design";
import { civilDxf, civilFieldCsv } from "./field-export";
import { readCorridor } from "./corridor-model";
import { listCivilNetworks } from "./network-design";
import { networkClearances } from "./network-clearances";
import { roadTracking, trackingSchema } from "./road-review";
import { civilAssemblies } from "./assembly-catalog";
import { assemblySchedule } from "./assembly-exchange";
import { buildCorridor } from "./corridor-geometry";
import { corridorDesignSchema } from "./corridor-types";

export const EXCHANGE_READS: readonly PackReadDef[] = [
  { id: "civil.storm_basis", label: "Read highway drainage inputs and current road fingerprint", run(model, input, scope) {
    z.strictObject({}).parse(input);
    const kinds = ["level", "site", "civil.corridor", "civil.grading_surface", "mep_system", "part", "part_type", "run_segment", "run_fitting", "zone"];
    const missing = kinds.filter(kind => !scope?.holdsAll(kind));
    if (missing.length) return { refused: "Include complete highway and service records in reads: " + missing.join(", ") };
    const view = civilExchange(model);
    const current = readStormDesign(model);
    const basis = {
      ...current, sourceFingerprint: sourceFingerprint(view),
      systemVersion: current?.systemVersion ?? 0, stale: current?.stale ?? false,
    };
    try {
      checkRoad(view);
      return basis;
    } catch (error) {
      return { ...basis, unsupported: error instanceof Error ? error.message : "Check the highway geometry and grid." };
    }
  } },
  { id: "civil.assembly_library", label: "Browse civil components and assemblies", run(_model, input) {
    const { search } = z.strictObject({ search: z.string().max(120).optional() }).parse(input);
    const term = search?.trim().toLowerCase();
    return term ? civilAssemblies.filter(a => [a.id, a.name, a.category, a.description].some(s => s.toLowerCase().includes(term))) : civilAssemblies;
  } },
  { id: "civil.assembly_schedule", label: "Measure corridor components", run(model, input) {
    const { id } = z.strictObject({ id: z.string() }).parse(input);
    const { design } = readCorridor(model.elements[id]);
    return assemblySchedule(design, buildCorridor(design));
  } },
  { id: "civil.exchange", label: "Export applied civil design in shared metres", run(model, input) {
    const { format } = z.strictObject({ format: z.enum(["json", "alignments", "assets", "landxml", "dxf", "csv"]) }).parse(input);
    if (format === "landxml") return projectLandXml(model);
    if (format === "alignments") return finiteJson(alignmentRecords(model));
    const view = civilExchange(model);
    if (format === "dxf") return civilDxf(view);
    if (format === "csv") return civilFieldCsv(view);
    return finiteJson(format === "assets" ? view.corridors.flatMap(c => c.assets) : view);
  } },
  { id: "civil.alignment_records", label: "Read alignment transfer JSON", run(model, input) {
    const { text, defaults, levels } = z.strictObject({ text: z.string(), defaults: corridorDesignSchema,
      levels: z.strictObject({ startLevelMm: z.number(), endLevelMm: z.number() }).optional(),
    }).parse(input);
    return readAlignmentRecords(text, defaults, siteOf(model), levels);
  } },
  { id: "civil.networks", label: "Read site networks, capacities and crossing clearances", run(model, input) {
    const limits = z.strictObject({ verticalMm: z.number().optional(), horizontalMm: z.number().optional() }).parse(input);
    return { revision: model.revision, networks: listCivilNetworks(model), crossings: networkClearances(model, limits.verticalMm, limits.horizontalMm) };
  } },
  { id: "civil.road_tracking", label: "Vehicle swept path along a road or into a connected branch", run(model, input) {
    const { id, options, branchId } = z.strictObject({ id: z.string(), branchId: z.string().optional(), options: trackingSchema }).parse(input);
    const road = readCorridor(model.elements[id]);
    const branch = branchId ? readCorridor(model.elements[branchId]) : undefined;
    if (branch && branch.design.junction?.mainId !== road.id) throw new Error("Select a side road connected to the approach.");
    return roadTracking(road.design, options, model, branch?.design);
  } },
];

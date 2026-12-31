// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { recordsOfKinds, type ModelState } from "@permitzip/bim-kernel";
import type { PackReadDef } from "@permitzip/bim-pack/runtime";
import { qty, to } from "@permitzip/bim-units";
import { corridorDesignSchema, type CorridorDesign, type CorridorGeometry, type CorridorReport } from "./corridor-types";
import { buildCorridor } from "./corridor-geometry";
import { listCorridors, readCorridor } from "./corridor-model";
import { corridorFromLandXml, corridorLandXml } from "./corridor-landxml";
import { GRADING_SURFACE_KIND, decodeGradingRecord, gradingSurfaceQuery, type GradingSurface } from "./surfaces";
import { cutFillBetween } from "./tin-volume";
import { kerbStrips } from "./kerb-solids";
import { offsetAlignments } from "./offset-alignments";
import { EXCHANGE_READS } from "./exchange-reads";
import { ALIGNMENT_DESIGN_READ } from "./alignment-design";

export function corridorGrounds(model: ModelState): readonly { id: string; name: string }[] {
  return recordsOfKinds(model.elements, [GRADING_SURFACE_KIND]).map(el => {
    const name: unknown = Reflect.get(el, "name");
    const role: unknown = Reflect.get(el, "role");
    return { id: el.id, name: String(name ?? el.id) + " (" + String(role ?? "unassigned") + ")" };
  });
}

/** The formation follows the same facets as the running surface, a vertical depth below. */
export function corridorTin(design: CorridorDesign, geometry: CorridorGeometry, depthMm = 0): GradingSurface {
  return {
    id: "corridor-tin", name: design.name, role: "proposed", linearUnit: "mm", sourceLinearUnit: "millimeter",
    points: geometry.sections.flatMap(s => s.points).map((p, i) => ({
      id: String(i + 1), easting: qty("length", p.x, "mm"), northing: qty("length", p.y, "mm"),
      elevation: qty("length", p.z - depthMm, "mm"),
    })),
    faces: geometry.faces,
  };
}

export function previewCorridor(design: CorridorDesign, model: ModelState, groundId?: string): CorridorReport {
  const parsed = corridorDesignSchema.safeParse(design);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(issue?.path.join(".") + ": " + issue?.message);
  }
  const geometry = buildCorridor(parsed.data);
  kerbStrips(parsed.data, geometry);
  if (groundId === undefined) return geometry;
  const ground = model.elements[groundId];
  if (!ground || String(ground.kind) !== GRADING_SURFACE_KIND) throw new Error("Choose an existing grading surface.");
  const decoded = decodeGradingRecord(ground);
  if (!decoded.ok) throw new Error(decoded.reason);
  const evaluator = gradingSurfaceQuery(ground);
  if (!evaluator) throw new Error("The selected ground has no usable triangles.");
  const volumes = cutFillBetween(decoded.surface, corridorTin(parsed.data, geometry, parsed.data.depthMm));
  const overlapM2 = to(volumes.overlapArea, "m2");
  const issues = [...volumes.issues];
  const tolerance = Math.max(1e-6, geometry.planAreaM2 * 1e-7);
  if (overlapM2 > geometry.planAreaM2 + tolerance) throw new Error("Overlapping ground triangles would double count earthwork.");
  if (overlapM2 > 0 && overlapM2 < geometry.planAreaM2 - tolerance) {
    issues.push("Partial ground coverage. Cut and fill include only the covered part of the formation.");
  }
  return {
    ...geometry,
    ...(geometry.sections[0]?.axis ? { axisGroundMm: geometry.sections.map(({ axis }) =>
      axis ? evaluator.elevationAt(axis.x, axis.y) : null) } : {}),
    groundMm: geometry.sections.map(section => section.points.map(p => evaluator.elevationAt(p.x, p.y))),
    earthwork: { cutM3: to(volumes.cut, "m3"), fillM3: to(volumes.fill, "m3"), overlapM2, issues },
  };
}

const query = z.strictObject({ id: z.string().min(1), groundId: z.string().min(1).optional() });
function target(model: ModelState, input: unknown) {
  const parsed = query.safeParse(input);
  if (!parsed.success) throw new Error("Supply a corridor id and optionally a groundId.");
  return { item: readCorridor(model.elements[parsed.data.id]), groundId: parsed.data.groundId };
}

export const CORRIDOR_READS: readonly PackReadDef[] = [
  ALIGNMENT_DESIGN_READ, ...EXCHANGE_READS,
  {
    id: "civil.corridor_from_landxml", label: "Read a LandXML alignment and profile into a corridor design",
    run(_model, input) {
      const parsed = z.strictObject({ xml: z.string(), defaults: corridorDesignSchema }).safeParse(input);
      if (!parsed.success) throw new Error("Supply LandXML text and corridor design defaults.");
      return corridorFromLandXml(parsed.data.xml, parsed.data.defaults);
    },
  },
  { id: "civil.corridors", label: "Civil corridors with alignments, profiles and version numbers", run: listCorridors },
  {
    id: "civil.corridor", label: "Corridor cross-sections, pavement quantities and cut and fill to formation",
    run(model, input) {
      const { item, groundId } = target(model, input);
      const report = previewCorridor(item.design, model, groundId);
      return { ...item, ...report, offsetAlignments: offsetAlignments(item.design, report) };
    },
  },
  {
    id: "civil.corridor_landxml", label: "Export civil alignment, profile and finished surface to metric LandXML",
    run(model, input) { return corridorLandXml(target(model, input).item.design); },
  },
];

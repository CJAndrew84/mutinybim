// SPDX-License-Identifier: Apache-2.0
import { corridorReturnPlan } from "./corridor-return";
import { z } from "zod";
import type { CorridorDesign } from "./corridor-types";

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/, "Use letters, digits, dots, hyphens or underscores.");
const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f]+$/u, "Use a single line.");
const relative = z.number().min(-1000000).max(1000000);
const level = z.number().min(-50000).max(50000);

/** Local dimensions in millimetres. Increasing offsets run outwards on the selected edge.
 * Parts are positioned by station relative to the assembly insertion point. */
export const civilComponentSchema = z.strictObject({
  id, name: text(80), material: text(64),
  kind: z.enum(["kerb", "slab", "marking", "post", "panel"]),
  side: z.enum(["near", "far"]), anchor: z.enum(["edge", "back", "axis", "span"]),
  fromMm: relative, toMm: relative,
  offsetMm: z.number().min(-100000).max(100000), widthMm: z.number().min(1).max(100000),
  heightMm: z.number().min(1).max(50000), levelMm: level, outerLevelMm: level.optional(),
  taperMm: z.number().min(0).max(1000000).optional(),
}).superRefine((c, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: "custom", message: c.name + " · " + message });
  if (c.toMm - c.fromMm < 10) fail("Allow at least 10 mm between the start and end.");
  if ((c.taperMm ?? 0) * 2 > c.toMm - c.fromMm) fail("The two transitions exceed the component length.");
  if (c.kind === "kerb") {
    if (!c.taperMm || c.taperMm < 10) fail("A kerb replacement needs end transitions of at least 10 mm.");
    if (c.levelMm < 0 || c.levelMm > 2000) fail("Choose a kerb upstand from 0 to 2,000 mm.");
  }
});
export type CivilComponent = Readonly<z.output<typeof civilComponentSchema>>;
export interface AssemblyDefinition {
  readonly id: string; readonly name: string; readonly category: string; readonly revision: number;
  readonly description: string; readonly components: readonly CivilComponent[];
}
export interface AssemblyPlacement {
  readonly id: string; readonly stationMm: number; readonly side: "left" | "right";
  /** An embedded revision keeps a previously placed assembly independent of subsequent library edits. */
  readonly definition: AssemblyDefinition;
}
const unique = (rows: readonly { id: string }[]) => new Set(rows.map(c => c.id.toLowerCase())).size === rows.length;
export const assemblyDefinitionSchema: z.ZodType<AssemblyDefinition> = z.strictObject({
  id, name: text(80), category: text(48), revision: z.number().int().min(1).max(1e9),
  description: z.string().trim().max(240).regex(/^[^\u0000-\u001f]*$/u),
  components: z.array(civilComponentSchema).min(1).max(64).refine(unique, "Component IDs must be distinct within an assembly."),
});
export const assemblyDefinitionsSchema = z.array(assemblyDefinitionSchema).max(64)
  .refine(unique, "Each assembly in this library needs its own ID.");
export const assemblyPlacementSchema: z.ZodType<AssemblyPlacement> = z.strictObject({
  id, stationMm: z.number().min(-1e10).max(1e10), side: z.enum(["left", "right"]), definition: assemblyDefinitionSchema,
});
export const assemblyPlacementsSchema = z.array(assemblyPlacementSchema).max(128)
  .refine(unique, "Each assembly placement needs its own ID.");

export function componentSide(p: AssemblyPlacement, c: CivilComponent): "left" | "right" {
  return c.side === "near" ? p.side : p.side === "left" ? "right" : "left";
}

type Range = { id: string; from: number; to: number };
/** Add section breaks before evaluation so transitions, kerb interfaces and thin markings
 * share actual corridor sections. Keep placements away from junction seams and returns. */
export function addAssemblyEvents(d: CorridorDesign, events: number[], length: number) {
  if (!d.assemblies?.length) return;
  const reaches = d.junction ? {
    left: corridorReturnPlan(d.junction, "left", d).exitMm,
    right: corridorReturnPlan(d.junction, "right", d).exitMm,
  } : { left: 0, right: 0 };
  const kerbs: Record<"left" | "right", Range[]> = { left: [], right: [] };
  const seen = new Set<string>();
  const start = d.startStationMm, eps = 1e-5;
  let count = 0;
  for (const p of d.assemblies) {
    if (seen.has(p.id.toLowerCase())) throw new Error("Duplicate assembly placement " + p.id + ".");
    seen.add(p.id.toLowerCase());
    if (p.stationMm < start - eps || p.stationMm > start + length + eps)
      throw new Error(p.id + " insertion point is outside the alignment.");
    for (const c of p.definition.components) {
      if (++count > 1024) throw new Error("More than 1,024 assembly components on one road. Split the arrangement.");
      const label = p.id + " / " + c.name;
      const from = p.stationMm + c.fromMm, to = p.stationMm + c.toMm;
      const side = componentSide(p, c);
      const across = c.anchor === "span" && c.kind !== "kerb";
      const reach = across ? Math.max(reaches.left, reaches.right) : reaches[side];
      if (from < start - eps || to > start + length + eps || to <= from)
        throw new Error(label + " extends beyond the road. Move the insertion point or shorten the component.");
      if (d.tie && from < start + d.tie.setbackMm + reach - eps)
        throw new Error(label + " crosses the side-road return. Move it past the kerb tangency.");
      if (d.openings?.some(o => (o.side === side || across) && from < o.toMm - eps && to > o.fromMm + eps))
        throw new Error(label + " intersects a junction opening. Move it clear of the kerb returns.");
      if (c.kind === "kerb") {
        if (!d.kerb) throw new Error(label + " needs a corridor kerb. Enable kerbs before placing this assembly.");
        kerbs[side].push({ id: label, from, to });
      }
      events.push(from - start, to - start);
      if (c.taperMm) events.push(from - start + c.taperMm, to - start - c.taperMm);
    }
  }
  for (const ranges of Object.values(kerbs)) {
    ranges.sort((a, b) => a.from - b.from);
    for (let i = 1; i < ranges.length; i++) {
      const a = ranges[i - 1], b = ranges[i];
      if (a && b && a.to > b.from + eps) throw new Error(a.id + " overlaps " + b.id + " on the same kerb.");
    }
  }
}

// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

/** AlignFinder 0.11 geometry JSON. WGS84 plan coordinates and concept
 * formation levels are evidence, never automatically engineering coordinates. */
const routePoint = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number()]);
const candidateSchema = z.looseObject({
  concept_only: z.literal(true),
  strategic: z.boolean(),
  source: z.unknown(),
  preset: z.string().optional(),
  assumptions: z.looseObject({ preset: z.string().optional() }).optional(),
  projection: z.string().min(1),
  alignment: z.array(routePoint).min(2).max(100000),
  length_m: z.number().positive(),
  grade_feasible: z.boolean(),
  issues: z.array(z.unknown()).max(5000),
});
export type AlignFinderEvidence = z.infer<typeof candidateSchema>;
export function readAlignFinderEvidence(text: string): AlignFinderEvidence {
  if (text.length > 20_000_000) throw new Error("AlignFinder geometry JSON exceeds 20 MB.");
  const raw: unknown = JSON.parse(text);
  return candidateSchema.parse(raw);
}

const estimateSchema = z.looseObject({
  concept: z.literal(true), source: z.unknown(), mode: z.string(), catalogue: z.unknown(),
  options: z.array(z.looseObject({ name: z.string().min(1),
    estimate: z.looseObject({ status: z.string(), cost: z.number().nonnegative().optional(),
      carbonKg: z.number().nonnegative().optional(), unpriced: z.unknown().optional() }).nullable().optional(),
  })).min(1).max(100),
});
export type AlignFinderEstimate = z.infer<typeof estimateSchema>;
export function readAlignFinderEstimate(text: string): AlignFinderEstimate {
  if (text.length > 20_000_000) throw new Error("AlignFinder estimate JSON exceeds 20 MB.");
  const raw: unknown = JSON.parse(text);
  return estimateSchema.parse(raw);
}

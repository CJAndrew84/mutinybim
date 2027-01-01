// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import {
  asElementId, draftElements, finish, guard, recordsOfKinds, refuse, TrackedReader,
  type BimElement, type ElementId, type ModelState,
} from "@permitzip/bim-kernel";
import type { PackCommandDef } from "@permitzip/bim-pack/runtime";
import { civilExchange, type CivilExchange } from "./civil-exchange";
import { generateHighwayDrainage as generate } from "./existing-drainage";
import { verifyNativeSurvey } from "./existing-native";
import { sourceFingerprint } from "./drainage-planner";
import { nativeStorm, ownedStorm, recordFor, storedStorm, stormId, stormInputs, type StormRecord } from "./storm-design-records";

const type = z.literal("civil.design_storm");
const version = z.number().int();
const command = z.discriminatedUnion("action", [
  z.strictObject({ type, action: z.literal("apply"), systemVersion: version.nonnegative(), ...stormInputs }),
  z.strictObject({ type, action: z.literal("remove"), systemVersion: version.positive() }),
]);
// The command registry uses an object schema discriminated by command type.
// The nested action still has a strict, separately typed payload.
const schema = z.strictObject({
  type, action: z.enum(["apply", "remove"]), systemVersion: version.nonnegative(),
  ...z.strictObject(stormInputs).partial().shape,
}).refine(input => command.safeParse(input).success, "Check the highway drainage action and design inputs.");
export type StormDesignCommand = z.infer<typeof command>;
declare module "@permitzip/bim-kernel/commands" {
  interface PackCommandTypes { "civil.design_storm": StormDesignCommand }
}

// Compare solved geometry separately from optimistic concurrency versions:
// the kernel gives a restored corridor a fresh version when an edit is undone.
function geometry(ex: CivilExchange) {
  return sourceFingerprint({ ...ex, corridors: ex.corridors.map(c => ({ ...c, revision: 0 })) });
}

function problem(error: unknown) {
  if (error instanceof z.ZodError) return "Invalid drainage data at " + error.issues[0]?.path.join(".");
  return error instanceof Error ? error.message : "Check the highway drainage design.";
}

/** A pipe may have many replacement legs, including those reconnecting a
 * relocated chamber. A treatment alone never decommissions an asset. */
function surveyChanges(record: StormRecord): { removals: string[]; abandoned: string[] } {
  const study = record.settings.existing;
  if (!study || !record.assessment) return { removals: [], abandoned: [] };
  const { nodes, pipes } = study.network;
  const structures = new Set(nodes.map(n => n.id));
  const runs = new Set(pipes.map(p => p.id));
  const next = new Map<string, string>();
  for (const p of pipes) {
    next.set(p.from, p.id);
    next.set(p.id, p.to);
  }
  const keep = new Set<string>(), remove = new Set<string>(), abandon = new Set<string>();
  for (const start of [record.assessment.connection, ...record.assessment.reused]) {
    for (let id = start; id !== undefined && !keep.has(id); id = next.get(id)) keep.add(id);
  }
  for (const { id, action } of study.decisions) {
    if (!structures.has(id) && !runs.has(id)) continue;
    if (action === "Remove" || action === "Replace") remove.add(id);
    else if (action === "Abandon") abandon.add(id);
    else if (action !== "Divert") keep.add(id);
  }
  const newStructures = new Set(record.layout.structures.map(n => n.name));
  const newRuns = new Set(record.layout.pipes.map(p => p.name));
  for (const { name, role, source } of record.diversions ?? []) {
    if (role === "Interface") keep.add(source);
    if (role === "Moved" && structures.has(source) && newStructures.has(name)) remove.add(source);
    if (role === "Pipe" && runs.has(source) && newRuns.has(name)) remove.add(source);
  }
  return {
    removals: [...remove].filter(id => !keep.has(id) && !abandon.has(id)).sort(),
    abandoned: [...abandon].filter(id => !keep.has(id)).sort(),
  };
}

export function readStormDesign(model: ModelState) {
  const prior = storedStorm(model);
  if (!prior) return;
  const { record, systemVersion } = prior;
  const { settings, utilities, rank, sourceFingerprint } = record;
  let stale = true;
  let conflict: string | undefined;
  try {
    const ex = civilExchange(model);
    stale = geometry(ex) !== record.geometry;
    if (settings.existing?.network.nativeSystemId) {
      try { verifyNativeSurvey(ex, settings.existing.network); }
      catch { stale = true; } // Never mask a changed survey. Allow re-assessment and replacement.
    }
    ownedStorm(new TrackedReader(model), record);
  } catch (error) { conflict = problem(error); }
  const changes = stale || conflict ? { removals: [], abandoned: [] } : surveyChanges(record);
  return { systemId: stormId, systemVersion, settings, utilities, rank, sourceFingerprint, stale, conflict,
    assessment: record.assessment, ...changes };
}

type Draft = ReturnType<typeof draftElements>;
type Update = { touched: ElementId[]; removedIds: ElementId[]; summary: string[] };

function apply(reader: TrackedReader, working: Draft, input: StormDesignCommand, changedRoads?: readonly ElementId[]): Update {
  const prior = storedStorm(reader.model);
  if ((prior?.systemVersion ?? 0) !== input.systemVersion)
    refuse("invalid_value", "The highway drainage has changed. Refresh the design before applying.");
  const old = prior ? ownedStorm(reader, prior.record) : new Map<ElementId, BimElement>();
  let next = new Map<ElementId, BimElement>();
  let summary = "Removed highway drainage.";
  if (input.action === "apply") {
    // Exchange and clearance reports cache by element collection. Never warm
    // those caches on a draft that still needs the new network written to it.
    const model = changedRoads ? { ...reader.model, elements: draftElements(working) } : reader.model;
    const ex = civilExchange(model);
    for (const el of recordsOfKinds(working, ["site", "civil.corridor"])) reader.find(el.id);
    for (const net of ex.networks) {
      reader.find(asElementId(net.id));
      for (const part of [...net.pipes, ...net.nodes]) reader.find(asElementId(part.id));
    }
    const level = ex.corridors[0]?.levelId;
    if (!level || ex.corridors.some(c => c.levelId !== level))
      refuse("invalid_value", "Place the connected highway corridors on a shared site level.");
    if (changedRoads) {
      // finish() publishes new versions only after all dependants have been staged.
      for (const c of ex.corridors) if (changedRoads.includes(asElementId(c.id))) c.revision++;
    } else if (input.sourceFingerprint !== sourceFingerprint(ex)) {
      refuse("invalid_value", "The roads or utility routes have changed. Refresh the drainage options.");
    }
    const jobs = generate(ex, input.settings, input.utilities);
    let job = jobs[input.rank - 1] ?? (changedRoads ? jobs[0] : undefined);
    const priorInterface = prior?.record.assessment;
    if (changedRoads && priorInterface) {
      // Rank is local to a search. Keep the actual receiving asset and reused
      // gullies when two alternatives swap order after a road edit.
      const compatible = jobs.filter(option => {
        const a = option.Assessment;
        return a && !a.blocked.length && a.connection === priorInterface.connection &&
          a.reused.length === priorInterface.reused.length && a.reused.every(g => priorInterface.reused.includes(g.id));
      });
      if (!job || !compatible.includes(job)) job = compatible[0];
      if (!job) refuse("invalid_value", "Review the previous connection, reused inlets and approved interventions.");
    }
    if (!job) refuse("invalid_value", "This drainage option is no longer available. Refresh the options.");
    if (job.Assessment?.blocked.length) refuse("invalid_value", "Resolve the existing drainage assessment before applying. " + job.Assessment.blocked[0]);
    if (job.Diversions?.blocked.length) refuse("invalid_value", "Review proposed diversions. " + job.Diversions.blocked[0]);
    next = nativeStorm(reader, recordFor(job, level, input.utilities, geometry(ex)));
    summary = "Highway drainage (review only): option " + job.Search.Rank + ", " + job.Nodes.length + " structures, " +
      job.Pipes.length + " pipes, " + job.Conflicts.length + " clearance issues.";
  }
  // Refuse every collision before changing the caller's corridor draft.
  for (const id of next.keys()) {
    if (!old.has(id) && reader.find(id)) refuse("already_exists", "A drainage ID belongs to another element.", [id]);
  }
  const removedIds = [...old.keys()].filter(id => !next.has(id));
  for (const id of removedIds) delete working[id];
  for (const [id, item] of next) working[id] = item;
  return { touched: [...next.keys()], removedIds, summary: [summary] };
}

/** One transaction for the edited road, every dependent corridor and the
 * managed network. An unsolved option leaves the last good geometry intact
 * and the comparison in readStormDesign exposes it as stale. */
export function finishRoadEdit(reader: TrackedReader, working: Draft, touched: ElementId[], message: string) {
  let update: Update = { touched: [], removedIds: [], summary: [] };
  if (reader.find(stormId) && touched.some(id => String(working[id]?.kind) === "civil.corridor")) {
    try {
      const prior = storedStorm(reader.model);
      if (prior) {
        const { settings, utilities, rank, sourceFingerprint } = prior.record;
        update = apply(reader, working, { type: "civil.design_storm", action: "apply", systemVersion: prior.systemVersion,
          settings, utilities, rank, sourceFingerprint }, touched);
      }
    } catch (error) {
      update.summary.push("Highway drainage retained without regeneration. " + problem(error));
    }
  }
  return finish(reader, working, [...touched, ...update.touched], [], () => [], {
    removedIds: update.removedIds, summary: [message, ...update.summary],
  });
}

export const DESIGN_STORM_NETWORK: PackCommandDef = {
  type: "civil.design_storm", schema,
  execute(model, raw) {
    return guard(() => {
      const parsed = command.safeParse(raw);
      if (!parsed.success) refuse("invalid_value", problem(parsed.error));
      const reader = new TrackedReader(model);
      const working = draftElements(model.elements);
      let update: Update;
      try { update = apply(reader, working, parsed.data); }
      catch (error) { refuse("invalid_value", problem(error), [stormId]); }
      return finish(reader, working, update.touched, [], () => [], { removedIds: update.removedIds, summary: update.summary });
    });
  },
};

// SPDX-License-Identifier: Apache-2.0
import { proposeDiversions } from "./drainage-diversions";
import { nativeStormSurvey, verifyNativeSurvey } from "./existing-native";
export { nativeStormSurvey };
import { checkRoad, generate, roadCatchments, type DrainageRoad, type DrainageSettings, type DrainageJob,
  type DrainageBore, type UtilityRoute } from "./drainage-planner";
import { existingStudySchema, type ExistingAssessment, type ExistingNetwork, type ExistingStudy,
  type ReusedInlet, type ImpactReport } from "./existing-types";
import { assessHydraulics, downstreamPath, diversionFlows } from "./existing-hydraulics";
import { assessImpact } from "./existing-impact";

export { assessHydraulics, downstreamPath, assessImpact };
type Node = ExistingNetwork["nodes"][number];
type Site = ReturnType<typeof roadCatchments>[number];
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const sumArea = (network: ExistingNetwork) => network.nodes.reduce((sum, n) => sum + (n.areaM2 ?? 0), 0);

function checkFrame(road: DrainageRoad, network: ExistingNetwork) {
  checkRoad(road);
  if (road.coordinates.crs?.crsCode !== network.crs || road.coordinates.crs.verticalDatum !== network.verticalDatum)
    throw Error("Match the survey grid and vertical datum before assessing drainage.");
  if (network.nodes.some(n => distance(n, road.coordinates.origin) > 100000))
    throw Error("Check existing asset positions against the project grid.");
}

/** Estimate contributing areas once per triangle using nearest grate. */
export function estimateRoadAreas(road: DrainageRoad, network: ExistingNetwork): ExistingNetwork {
  checkFrame(road, network);
  const nodes = network.nodes.map(n => n.kind === "Gully" ? { ...n, areaM2: 0 } : n);
  const gullies = nodes.filter(n => n.kind === "Gully");
  if (!gullies.length) throw Error("Provide survey gullies before allocating road areas.");
  for (const corridor of road.corridors) {
    const points = corridor.sections.flatMap(row => row.points);
    for (const face of corridor.faces) {
      const a = points[face.a], b = points[face.b], c = points[face.c];
      if (!a || !b || !c) throw Error("Check corridor faces.");
      const centre = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
      const receiver = gullies.reduce((u, v) => distance(u, centre) < distance(v, centre) ? u : v);
      receiver.areaM2 = (receiver.areaM2 ?? 0) + Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    }
  }
  return { ...network, nodes, source: network.source + " Road areas estimated by nearest grate to each face centroid." };
}

function survey(road: DrainageRoad, p: DrainageSettings, study: ExistingStudy) {
  const { network, decisions, rates } = study;
  verifyNativeSurvey(road, network);
  checkFrame(road, network);
  const hydraulics = assessHydraulics(network, p, { replaced: [], additions: [] });
  const impact = assessImpact(network, road, p, undefined, hydraulics, decisions, rates, []);
  return { hydraulics, impact, area: sumArea(network) };
}

export function reviewExisting(road: DrainageRoad, p: DrainageSettings) {
  const study = existingStudySchema.parse(p.existing);
  const baseline = survey(road, p, study);
  const proposedArea = roadCatchments(road, p).reduce((total, n) => total + n.area, 0);
  return { ...baseline, proposedArea };
}

function permitted(study: ExistingStudy, baseline: ImpactReport) {
  const excluded = new Set(baseline.rows.filter(row => row.action === "Divert" || row.action === "Replace" ||
    row.action === "Remove" || row.action === "Abandon" || (row.kind === "Pipe" && row.conflict) || (row.locked && row.action === "Retain")).map(r => r.id));
  return (id: string) => downstreamPath(study.network, id).every(k => !excluded.has(k));
}

function match(sites: Site[], p: DrainageSettings, study: ExistingStudy, baseline: ImpactReport) {
  const allowed = permitted(study, baseline);
  const retained = new Set<number>(), reused: ReusedInlet[] = [];
  if (study.reuseGullies) {
    const candidates = study.network.nodes.filter(n => n.kind === "Gully" && allowed(n.id));
    const order = new Set(study.decisions.filter(d => d.action === "Reuse").map(d => d.id));
    candidates.sort((a, b) => Number(order.has(b.id)) - Number(order.has(a.id)));
    for (const n of candidates) {
      let closest = -1, limit = 2;
      sites.forEach((site, i) => {
        if (retained.has(i) || site.area === 0 || Math.abs(n.rim - site.channelZ) > .15) return;
        if (p.overrides.some(k => k.Type === "Gully" && k.HostId === site.host && k.Side === site.side &&
          Math.abs(k.ChainageM - site.stationM) < .01)) return;
        const gap = distance(site, n);
        if (gap < limit) { closest = i; limit = gap; }
      });
      const q = sites[closest];
      if (!q) continue;
      retained.add(closest);
      reused.push({ id: n.id, areaM2: q.area, flowLps: q.area * p.rain * p.runoff / 3600, distance: limit,
        corridor: q.host, chainage: q.stationM, side: q.side });
    }
  }
  return { retained, reused };
}

function connections(study: ExistingStudy, baseline: ImpactReport, p: DrainageSettings): (Node | undefined)[] {
  const junctions = study.network.nodes.filter(n => n.kind !== "Gully");
  if (study.strategy === "connect") {
    const tie = junctions.find(n => n.id === study.connection);
    if (!tie) throw Error("Select an existing manhole or outfall for connection.");
    return [tie];
  }
  if (study.strategy === "separate") return [undefined];
  const allowed = permitted(study, baseline);
  const byLevel = junctions.filter(n => allowed(n.id)).sort((a, b) =>
    a.invert - b.invert || distance(a, p.outlet) - distance(b, p.outlet));
  return [undefined, ...byLevel.slice(0, 3)];
}

function score(study: ExistingStudy, report: ImpactReport) {
  const { cost, carbon, excavation, reusedLength, newLength } = report;
  switch (study.objective) {
    case "cost": return cost;
    case "carbon": return carbon;
    case "excavation": return excavation;
    case "reuse": return -reusedLength;
    case "balanced": return cost / 100 + carbon / 20 + excavation + newLength - reusedLength;
  }
}

function assess(road: DrainageRoad, p: DrainageSettings, study: ExistingStudy, job: DrainageJob,
  tie: Node | undefined, reused: ReusedInlet[], warnings: string[]): ExistingAssessment {
  const { network, replaceRoad, decisions, rates } = study;
  const additions = reused.map(({ id, flowLps }) => ({ id, flowLps }));
  if (tie) additions.push({ id: tie.id, flowLps: job.Summary.flow });
  const replaced = replaceRoad ? network.nodes.filter(n => n.areaM2 !== undefined).map(n => n.id) : [];
  const hydraulics = assessHydraulics(network, p, { replaced, additions });
  const paths = additions.flatMap(q => downstreamPath(network, q.id));
  const impact = assessImpact(network, road, p, job, hydraulics, decisions, rates, [...new Set(paths)]);
  const path = tie ? downstreamPath(network, tie.id) : [];
  const separateLps = tie ? 0 : job.Summary.flow;
  const blocked = [...hydraulics.blocked, ...impact.blocked];
  const proposedArea = job.Summary.area + reused.reduce((sum, q) => sum + q.areaM2, 0);
  if (tie && network.pipes.some(q => q.from === tie.id && q.us > tie.invert + 1e-5))
    blocked.push(tie.id + " outgoing pipe is above the new connection invert.");
  return { hydraulics, impact, existingArea: sumArea(network), proposedArea, path, connection: tie?.id, reused,
    separateLps, blocked, compared: 0, score: score(study, impact),
    warnings: [...warnings, ...hydraulics.warnings, ...impact.warnings,
      ...(reused.length ? ["Check inlet capture, bypass and local regrading at each matched grate."] : []),
      ...(tie ? ["OF001 marks the tie-in interface. Confirm connection details and permissions."] : []),
      "Coincident peaks only. No allowance for storage, backwater or flow control."] };
}

function checkedDiversions(road: DrainageRoad, job: DrainageJob) {
  const plan = proposeDiversions(road, job);
  if (plan.blocked.length || !plan.pipes.length) return plan;
  try {
    const report = diversionFlows(plan.network, job);
    plan.blocked.push(...report.blocked);
    const flows = new Map(report.rows.map(r => [r.id, r]));
    for (const row of plan.rows) {
      if (row.kind !== "Pipe") continue;
      for (const id of row.replacements) {
        const link = flows.get(id);
        if (!link) throw Error("Missing hydraulic link " + id);
        row.flowLps = link.combined;
        if (link.capacity !== undefined) row.capacityLps = Math.min(row.capacityLps ?? Infinity, link.capacity);
      }
    }
    const dry = plan.rows.filter(r => r.flowLps === 0).length;
    if (dry) plan.warnings.push(dry + " source runs have zero assigned combined inflow. Confirm upstream loads before judging diversion capacity.");
  } catch (e) {
    plan.blocked.push(e instanceof Error ? e.message : "Check the revised network.");
  }
  return plan;
}

/** Compare feasible gravity layouts at several discharge points. Shortlist
 * per interface so an inexpensive new run cannot crowd out all reuse cases. */
export function generateHighwayDrainage(road: DrainageRoad, p: DrainageSettings,
  utilities: readonly UtilityRoute[] = [], catalogue?: readonly DrainageBore[]): DrainageJob[] {
  if (!p.existing) return generate(road, p, utilities, catalogue);
  const study = existingStudySchema.parse(p.existing);
  const baseline = survey(road, p, study);
  const sites = roadCatchments(road, p);
  const reuse = match(sites, p, study, baseline.impact);
  const modes = [{ retained: new Set<number>(), reused: [] as ReusedInlet[] }];
  if (reuse.retained.size) modes.push(reuse);
  const options: (DrainageJob & { Assessment: ExistingAssessment })[] = [];
  const warnings: string[] = [];
  let trials = 0, feasible = 0;
  for (const tie of connections(study, baseline.impact, p)) {
    const outlet = tie ? { x: tie.x, y: tie.y, z: tie.invert, rim: tie.rim } : p.outlet;
    for (const mode of modes) {
      trials += road.corridors.length > 1 ? 72 : 36;
      let jobs: DrainageJob[];
      try {
        jobs = generate(road, { ...p, outlet }, utilities, catalogue, mode.retained);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        warnings.push((tie?.id ?? "Fixed outfall") + (mode.retained.size ? " with gully reuse" : "") + " · " + error.message);
        continue;
      }
      feasible += jobs[0]?.Search.Feasible ?? 0;
      for (const job of jobs.slice(0, 6)) {
        const Assessment = assess(road, p, study, job, tie, mode.reused, []);
        options.push({ ...job, Settings: p, Assessment });
      }
    }
  }
  if (!options.length) throw Error(warnings.join(" ") || "No drainage option available.");
  function issues(job: typeof options[number]) {
    return job.Conflicts.length + job.Assessment.impact.rows.filter(r => r.conflict).length;
  }
  function overlaps(job: typeof options[number]) {
    return job.Conflicts.filter(q => q.GapM < 0).length +
      job.Assessment.impact.rows.filter(r => r.gap !== undefined && r.gap < 0).length;
  }
  options.sort((a, b) => a.Assessment.blocked.length - b.Assessment.blocked.length ||
    overlaps(a) - overlaps(b) || issues(a) - issues(b) ||
    a.Assessment.score - b.Assessment.score || a.Summary.cost - b.Summary.cost);
  return options.map((job, i) => {
    job.Assessment.compared = options.length;
    job.Assessment.warnings.push(...warnings);
    job.Search = { Method: "Existing drainage · " + study.objective, Trials: trials, Feasible: feasible, Rank: i + 1 };
    if (!study.divert) return job;
    // Only route the option being viewed, exported or committed.
    let plan: DrainageJob["Diversions"];
    return { ...job, get Diversions() { return plan ??= checkedDiversions(road, job); } };
  });
}

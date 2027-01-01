// SPDX-License-Identifier: Apache-2.0
import { fromCanonical, qty, to } from "@permitzip/bim-units";
import type { DrainageJob, DrainageSettings } from "./drainage-planner";
import type { ExistingNetwork, HydraulicReport, HydraulicRow, LoadCase } from "./existing-types";
import { manningFullFlow } from "./manning";
import { rationalRunoff } from "./runoff";

type Node = ExistingNetwork["nodes"][number];
type Pipe = ExistingNetwork["pipes"][number];
interface Run {
  pipe: Pipe;
  from: Node;
  to: Node;
  length: number;
}

// A gravity split would need a flow allocation rule. Reject it to avoid
// copying the whole catchment down both branches.
function graph(network: ExistingNetwork) {
  const nodes = new Map<string, Node>();
  const ids = new Set<string>();
  const next = new Map<string, string>();
  const incoming = new Map<string, Run[]>();
  const outgoing = new Map<string, Run>();
  const outfalls: Node[] = [];
  function unique(id: string) {
    const key = id.toLowerCase();
    if (ids.has(key)) throw Error("Duplicate existing drainage asset ID " + id);
    ids.add(key);
  }
  for (const node of network.nodes) {
    unique(node.id);
    nodes.set(node.id, node);
    if (node.boundary && node.kind === "Gully") throw Error("Invalid study boundary at gully " + node.id);
    if (node.kind === "Outfall" || node.boundary) outfalls.push(node);
    else if (node.limitLps !== undefined) throw Error("Discharge limit outside study boundary at " + node.id);
  }
  for (const pipe of network.pipes) {
    unique(pipe.id);
    const from = nodes.get(pipe.from), to = nodes.get(pipe.to);
    if (!from || !to || from === to) throw Error("Check existing pipe connections for " + pipe.id);
    if (from.kind === "Outfall" || from.boundary) throw Error("Outgoing pipe at outfall or boundary " + from.id);
    if (outgoing.has(from.id)) throw Error("Multiple downstream pipes at " + from.id);
    const length = Math.hypot(from.x - to.x, from.y - to.y);
    if (!(length > 0 && Number.isFinite(length))) throw Error("Check plan length for " + pipe.id);
    const run = { pipe, from, to, length };
    const upstream = incoming.get(to.id) ?? [];
    upstream.push(run);
    incoming.set(to.id, upstream);
    outgoing.set(from.id, run);
    next.set(from.id, pipe.id);
    next.set(pipe.id, to.id);
  }

  // Walk upstream once, then reverse to accumulate both tributaries before
  // checking the receiving pipe. Independent outfalls stay independent.
  const queue = [...outfalls];
  const runs: Run[] = [];
  for (const node of queue) {
    for (const run of incoming.get(node.id) ?? []) {
      queue.push(run.from);
      runs.push(run);
    }
  }
  if (!outfalls.length || queue.length !== nodes.size) {
    throw Error("Cycle or missing downstream path to an existing outfall or study boundary.");
  }
  return { nodes, next, runs: runs.reverse(), outgoing, outfalls };
}

function trace(next: Map<string, string>, id: string): string[] {
  const path = [id];
  for (let key = next.get(id); key !== undefined; key = next.get(key)) path.push(key);
  return path;
}

/** Includes the starting node or pipe, each downstream asset and the receiving outfall or boundary. */
export function downstreamPath(network: ExistingNetwork, id: string): string[] {
  const { nodes, next } = graph(network);
  if (!nodes.has(id) && !next.has(id)) throw Error("Unknown existing drainage asset " + id);
  return trace(next, id);
}

type Flows = Pick<HydraulicRow, "existing" | "proposed" | "combined">;
function accumulate(target: Flows, source: Flows) {
  target.existing += source.existing;
  target.proposed += source.proposed;
  target.combined += source.combined;
}

/**
 * Coincident peaks in L/s. Route demand without clipping it at a bottleneck:
 * this checks the whole downstream route for the required capacity. Storage,
 * tailwater, backwater, attenuation and flood routing need a dynamic model.
 */
export function assessHydraulics(network: ExistingNetwork, settings: DrainageSettings, loads: LoadCase): HydraulicReport {
  const { nodes, next, runs, outgoing, outfalls } = graph(network);
  const { rain, runoff, n, utilisation } = settings;
  if (![rain, runoff, n, utilisation].every(Number.isFinite) || rain <= 0 || runoff <= 0 || runoff > 1 ||
    n <= 0 || utilisation <= 0 || utilisation > 1) throw Error("Check rainfall, runoff, roughness and utilisation.");

  const warnings: string[] = [], blocked: string[] = [], rows: HydraulicRow[] = [];
  const totals = { existing: 0, proposed: 0, combined: 0, removed: 0 };
  const flows = new Map<Node, Flows>();
  const replaced = new Set(loads.replaced);
  const missingAreas: string[] = [];
  const intensity = qty("rainfall_intensity", rain, "mm/h");
  for (const id of replaced) {
    if (!nodes.has(id)) throw Error("Unknown replaced catchment node " + id);
  }
  for (const node of nodes.values()) {
    const { id, areaM2, offsiteLps = 0 } = node;
    if (areaM2 === undefined && (node.kind === "Gully" || replaced.has(id))) missingAreas.push(id);
    const local = to(rationalRunoff(runoff, intensity, fromCanonical("area", areaM2 ?? 0)), "L/s");
    // Even when all the contributing road is replaced, external flows remain.
    if (replaced.has(id)) totals.removed += local;
    flows.set(node, { existing: local + offsiteLps, proposed: 0, combined: replaced.has(id) ? offsiteLps : local + offsiteLps });
  }
  function at(node: Node) {
    const flow = flows.get(node);
    if (!flow) throw Error("Missing hydraulic node " + node.id);
    return flow;
  }
  for (const { id, flowLps } of loads.additions) {
    const node = nodes.get(id);
    if (!node) throw Error("Unknown proposed connection node " + id);
    if (!Number.isFinite(flowLps) || flowLps < 0) throw Error("Check proposed flow at " + id);
    const flow = at(node);
    flow.proposed += flowLps;
    flow.combined += flowLps;
  }
  if (missingAreas.length) {
    warnings.push("Missing catchment area at " + missingAreas.length + " node(s) including " +
      missingAreas.slice(0, 3).join(", ") + ". Their local runoff is excluded.");
  }
  if (network.nodes.some(node => node.offsiteLps === undefined)) {
    warnings.push("Unspecified off-site inflows assumed zero. Verify upstream contributions.");
  }
  if (network.pipes.some(pipe => pipe.n === undefined)) warnings.push("Unspecified pipe roughness uses Manning n = " + n + ".");
  if (network.nodes.some(node => !node.condition || node.condition === "Unknown") ||
    network.pipes.some(pipe => !pipe.condition || pipe.condition === "Unknown")) {
    warnings.push("Asset condition incomplete. Check survey, defects and sediment before relying on full bore.");
  }

  function check(row: HydraulicRow) {
    rows.push(row);
    const { capacity, existing, combined, kind, id } = row;
    if (capacity === undefined) return;
    const limit = kind === "Pipe" ? capacity * utilisation : capacity;
    if (existing > limit) warnings.push(id + " already exceeds the flow allowance under existing loads.");
    if (combined > capacity) {
      row.overload = true;
      blocked.push(id + (kind === "Pipe" ? " exceeds full-flow capacity." : " exceeds the discharge limit."));
    } else if (combined > limit) {
      blocked.push(id + " has insufficient headroom at the selected utilisation.");
    }
  }
  for (const { pipe, from, to: receiver, length } of runs) {
    const { id, us, ds, diameter } = pipe;
    const gradient = (us - ds) / length;
    const flow = at(from);
    accumulate(at(receiver), flow);
    if (gradient <= 0) blocked.push(id + " has a flat or adverse gradient. Verify gravity flow.");
    const downstream = outgoing.get(receiver.id);
    if (downstream && downstream.pipe.us > ds + 1e-5) blocked.push(id + " has an uphill step at " + receiver.id + ".");
    if (us < from.invert - 1e-5 || ds < receiver.invert - 1e-5 || us + diameter > from.rim || ds + diameter > receiver.rim) {
      blocked.push("Check pipe inverts and crown against structure levels for " + id + ".");
    }
    const capacity = gradient <= 0 ? 0 : to(manningFullFlow(
      fromCanonical("length", diameter), fromCanonical("slope", gradient), pipe.n ?? n,
    ).capacity, "L/s");
    // Option ranking inspects flows and restrictions, so only materialise the
    // potentially long downstream paths when viewed or exported.
    check({ id, kind: "Pipe", ...flow, capacity, gradient, length, overload: false, get path() { return trace(next, id); } });
  }
  for (const node of outfalls) {
    const { id, limitLps } = node, flow = at(node);
    accumulate(totals, flow);
    if (node.boundary) warnings.push(id + " is a study boundary. Verify the onward route and receiving outfall.");
    if (limitLps === undefined) warnings.push(id + " has no confirmed discharge limit.");
    check({ id, kind: "Outfall", ...flow, capacity: limitLps, overload: false, path: [id] });
  }
  return { rows, warnings, blocked, ...totals };
}

/** Recheck the actual replacement lengths and gradients using identical loads. */
export function diversionFlows(network: ExistingNetwork, job: DrainageJob) {
  const { Settings: settings, Assessment: assessment } = job;
  const study = settings.existing;
  if (!study || !assessment) throw Error("Missing existing drainage assessment.");
  const additions = assessment.reused.map(({ id, flowLps }) => ({ id, flowLps }));
  if (assessment.connection) additions.push({ id: assessment.connection, flowLps: job.Summary.flow });
  const replaced = study.replaceRoad ? network.nodes.filter(n => n.areaM2 !== undefined).map(n => n.id) : [];
  return assessHydraulics(network, settings, { additions, replaced });
}

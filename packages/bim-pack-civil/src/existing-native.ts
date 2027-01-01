// SPDX-License-Identifier: Apache-2.0
import type { DrainageRoad } from "./drainage-planner";
import { downstreamPath } from "./existing-hydraulics";
import { existingNetworkSchema, type ExistingNetwork } from "./existing-types";
import { CIVIL_CLASS, CIVIL_STORM_SERVICE } from "./ids";

type Node = ExistingNetwork["nodes"][number];
type Pipe = ExistingNetwork["pipes"][number];

function structureKind(classId: string | undefined, id: string): Node["kind"] {
  if (classId === CIVIL_CLASS.stormInlet) return "Gully";
  if (classId === CIVIL_CLASS.manhole) return "Manhole";
  if (classId === CIVIL_CLASS.outfall) return "Outfall";
  throw Error("Classify the native storm structure " + id + " before assessment.");
}

// A pipe can have been drawn from its downstream end. Follow native links
// towards each known outfall, keeping adverse gradients visible. Where no
// outfall is modelled, retain the authored start → end order for review.
function orient(nodes: Node[], pipes: Pipe[]) {
  const neighbours = new Map(nodes.map(n => [n.id, new Set<string>()]));
  for (const p of pipes) {
    const a = neighbours.get(p.from), b = neighbours.get(p.to);
    if (!a || !b) throw Error("Check native storm connections for " + p.id);
    a.add(p.to);
    b.add(p.from);
  }
  const queue = nodes.filter(n => n.kind === "Outfall").map(n => n.id);
  const depth = new Map(queue.map(id => [id, 0]));
  for (const id of queue) {
    for (const other of neighbours.get(id) ?? []) {
      if (depth.has(other)) continue;
      depth.set(other, (depth.get(id) ?? 0) + 1);
      queue.push(other);
    }
  }
  const outgoing = new Set<string>();
  for (const p of pipes) {
    if ((depth.get(p.from) ?? 0) < (depth.get(p.to) ?? 0)) {
      [p.from, p.to] = [p.to, p.from];
      [p.us, p.ds] = [p.ds, p.us];
    }
    outgoing.add(p.from);
  }
  for (const node of nodes) {
    if (!neighbours.get(node.id)?.size) throw Error("Unconnected native storm structure " + node.id);
    if (node.kind === "Manhole" && !outgoing.has(node.id)) node.boundary = true;
  }
}

/** Copy one independent Civil storm system into the editable assessment. */
export function nativeStormSurvey(road: DrainageRoad, id: string): ExistingNetwork {
  const matches = road.networks.filter(system => system.id === id);
  const system = matches[0];
  if (matches.length !== 1 || system?.serviceKind !== CIVIL_STORM_SERVICE ||
    id === "highway-sw-sys-highway-drainage-review-only") {
    throw Error("Select an independent native storm network. Check the system " + id + ".");
  }
  const crs = road.coordinates.crs;
  if (crs?.crsCode !== "EPSG:27700" || !crs.verticalDatum) {
    throw Error("Set the British National Grid and vertical datum before importing native drainage.");
  }
  const nodes = system.nodes.map<Node>(n => {
    if (n.rimM === undefined || n.invertM === undefined || n.rimM <= n.invertM) {
      throw Error("Check native rim and invert levels for " + n.id);
    }
    return { id: n.id, kind: structureKind(n.classId, n.id), x: n.x, y: n.y, rim: n.rimM, invert: n.invertM,
      diameter: n.diameterM };
  });
  const pipes = system.pipes.map<Pipe>(p => {
    if (!p.startId || !p.endId) throw Error("Complete native storm connections for " + p.id);
    if (p.startInvertM === undefined || p.endInvertM === undefined) throw Error("Check native pipe inverts for " + p.id);
    return { id: p.id, from: p.startId, to: p.endId, diameter: p.diameterM,
      us: p.startInvertM, ds: p.endInvertM, n: p.manningN };
  });
  orient(nodes, pipes);
  const survey = existingNetworkSchema.parse({
    nativeSystemId: id, name: system.name, crs: crs.crsCode, verticalDatum: crs.verticalDatum,
    source: "Native Civil storm system " + id + ". Nominal bores. Verify survey levels, catchments and external flows.",
    nodes, pipes,
  });
  // Check the entire graph for cycles, disconnected ends and unsupported splits.
  downstreamPath(survey, pipes[0]?.id ?? "");
  return survey;
}

// Match Civil's exchange precision of 0.001 mm. Array order, labels and
// assessment inputs can change without moving or reconnecting an asset.
function geometry(network: ExistingNetwork) {
  const order = (a: Node | Pipe, b: Node | Pipe) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1;
  return JSON.stringify([
    network.crs, network.verticalDatum,
    [...network.nodes].sort(order).map(n => [n.id, n.kind, n.x, n.y, n.rim, n.invert, n.diameter, !!n.boundary]),
    [...network.pipes].sort(order).map(p => [p.id, p.from, p.to, p.us, p.ds, p.diameter, p.outer]),
  ], (_key, value: unknown) => typeof value === "number" ? Math.round(value * 1e6) : value);
}

/** Reject stale native snapshots without overwriting the engineer's survey inputs. */
export function verifyNativeSurvey(road: DrainageRoad, network: ExistingNetwork): void {
  if (network.nativeSystemId === undefined) return;
  const current = nativeStormSurvey(road, network.nativeSystemId);
  if (geometry(current) !== geometry(network)) {
    throw Error("The native storm network has changed. Reload the existing drainage survey and review affected decisions.");
  }
}

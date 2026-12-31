// SPDX-License-Identifier: Apache-2.0
import { asElementId, isLiveElement, recordsOfKinds, unitSystemOf, type ModelState, type UnitSystem, type Vec2 } from "@permitzip/bim-kernel";
import { CORRIDOR_KIND, decodeCorridor } from "./corridor-model";
import type { CorridorDesign } from "./corridor-types";
import { openingsOverlap } from "./junction-plan";
import { solveCorridorConnection } from "./junction";
import { offsetPoint, roadStationAt, roadStations } from "./road-geometry";
import { junctionsSolved, roadJunctions } from "./road-junction-solve";
import { pathOfStrip, roadStrips, type RoadStrip } from "./road-strips";

export interface RoadNetwork {
  /** Junctions, and road ends that join nothing. */
  readonly nodes: readonly { readonly nodeId: string; readonly kind: "junction" | "end"; readonly name: string; readonly x: number; readonly y: number; readonly roadIds: readonly string[] }[];
  /** One stretch by station. For a corridor use corridorId to find its record. Otherwise roadId identifies native strips. */
  readonly edges: readonly { readonly edgeId: string; readonly roadId: string; readonly corridorId?: string; readonly name: string; readonly fromNode: string; readonly toNode: string; readonly fromStationMm: number; readonly toStationMm: number; readonly lengthM: number }[];
  /** Roads that touch or cross in plan with no junction between them, so their areas may count the same ground twice. */
  readonly unjoined: readonly { readonly roadIds: readonly [string, string]; readonly x: number; readonly y: number; readonly message: string }[];
  /** Roads and junctions left out, and why. */
  readonly notRead: readonly { readonly id: string; readonly message: string }[];
}

type Line = readonly Vec2[];
function crossing(a: Line, b: Line): Vec2 | null {
  const side = (o: Vec2, p: Vec2, q: Vec2): number => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1], q = a[i];
    if (!p || !q) continue;
    for (let k = 1; k < b.length; k++) {
      const r = b[k - 1], s = b[k];
      if (!r || !s || Math.max(p.x, q.x) < Math.min(r.x, s.x) || Math.max(r.x, s.x) < Math.min(p.x, q.x) || Math.max(p.y, q.y) < Math.min(r.y, s.y) || Math.max(r.y, s.y) < Math.min(p.y, q.y)) continue;
      const c = side(p, q, r), d = side(p, q, s);
      if (c * d <= 0 && side(r, s, p) * side(r, s, q) <= 0 && c !== d) return { x: r.x + ((s.x - r.x) * c) / (c - d), y: r.y + ((s.y - r.y) * c) / (c - d) };
    }
  }
  return null;
}

type Road = {
  id: string; name: string; corridorId?: string; levelMm: number;
  fromMm: number; toMm: number; start: Vec2; end: Vec2;
  outline: Line; box: [number, number, number, number];
};

function footprint(left: Line, right: Line): Pick<Road, "outline" | "box"> {
  const outline = [...left, ...[...right].reverse(), ...left.slice(0, 1)];
  const box: Road["box"] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of outline) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return { outline, box };
}

/** Native junction sheets only track strips. Reading corridors there would introduce an untracked dependency. */
export const stripNetwork = (model: ModelState): RoadNetwork => network(model, false);
export const roadNetwork = (model: ModelState): RoadNetwork => network(model, true);

function network(model: ModelState, includeCorridors: boolean): RoadNetwork {
  const { elements } = model, units: UnitSystem = unitSystemOf(model);
  const notRead: RoadNetwork["notRead"][number][] = [], nodes: RoadNetwork["nodes"][number][] = [], edges: RoadNetwork["edges"][number][] = [];
  const byRoad = new Map<string, RoadStrip[]>();
  for (const s of roadStrips(elements)) byRoad.set(s.roadId, [...(byRoad.get(s.roadId) ?? []), s]);
  const solved = junctionsSolved(elements, units);
  /** Where a side road's lanes stop, so two side roads facing each other across a third don't read as touching. */
  const mouths = roadJunctions(elements).flatMap((j) => { const s = solved.get(j.id); return s && !("refused" in s) ? [{ roadId: j.sideRoadId, end: j.sideEnd, stationMm: s.mouthStationMm }] : []; });
  const roads: Road[] = [];
  for (const [id, strips] of byRoad) {
    const first = strips[0], path = first && pathOfStrip(elements, first), stations = path && !("problem" in path) ? roadStations(path) : null;
    const lo = mouths.find((m) => m.roadId === id && m.end === "start")?.stationMm, hi = mouths.find((m) => m.roadId === id && m.end === "end")?.stationMm;
    if (!first || !path || "problem" in path || !stations) {
      notRead.push({ id, message: `${first?.roadName ?? id} can't be drawn on its centreline.` });
      continue;
    }
    const reach = (side: "left" | "right"): number => Math.max(0, ...strips.filter((s) => s.side === side).map((s) => s.innerMm + s.widthMm));
    const cut = (at: number | undefined) => { const s = at === undefined ? null : roadStationAt(path, at); return s ? [s] : []; };
    const drawn = [...cut(lo), ...stations.filter((s) => s.stationMm > (lo ?? -Infinity) && s.stationMm < (hi ?? Infinity)), ...cut(hi)];
    const left = drawn.map((s) => offsetPoint(s, reach("left"))), right = drawn.map((s) => offsetPoint(s, -reach("right")));
    const start = stations[0]?.point, end = stations.at(-1)?.point;
    if (start && end) roads.push({ id, name: first.roadName, fromMm: path.fromMm, toMm: path.toMm, start, end, levelMm: path.levelMm, ...footprint(left, right) });
  }
  const stops = new Map<string, { nodeId: string; stationMm: number }[]>();
  const stop = (road: string, nodeId: string, stationMm: number): void => { stops.set(road, [...(stops.get(road) ?? []), { nodeId, stationMm }]); };
  const joined = new Set<string>();
  const pair = (a: string, b: string): string => JSON.stringify([a, b].sort());
  for (const j of roadJunctions(elements)) {
    const s = solved.get(j.id), side = roads.find((r) => r.id === j.sideRoadId);
    if (!s || "refused" in s || !side) {
      notRead.push({ id: j.id, message: `${j.name} isn't drawn${s && "refused" in s ? ` because ${s.refused}` : ""}.` });
      continue;
    }
    nodes.push({ nodeId: j.id, kind: "junction", name: j.name, x: s.at.x, y: s.at.y, roadIds: [j.throughRoadId, j.sideRoadId] });
    stop(j.throughRoadId, j.id, s.throughStationMm);
    stop(j.sideRoadId, j.id, j.sideEnd === "end" ? side.toMm : side.fromMm);
    joined.add(pair(j.throughRoadId, j.sideRoadId));
  }
  if (includeCorridors) {
    const civil = corridorRoads(model, new Set(byRoad.keys()), new Set(nodes.map(n => n.nodeId)), notRead);
    for (const road of civil.roads) roads.push(road);
    for (const { node, through, stationMm, branches } of civil.junctions) {
      nodes.push(node);
      stop(through.id, node.nodeId, stationMm);
      for (const branch of branches) {
        stop(branch.id, node.nodeId, branch.fromMm);
        joined.add(pair(through.id, branch.id));
      }
    }
  }
  for (const r of roads) {
    const at = [...(stops.get(r.id) ?? [])].sort((a, b) => a.stationMm - b.stationMm);
    for (const which of ["start", "end"] as const) {
      const stationMm = which === "start" ? r.fromMm : r.toMm, near = which === "start" ? at[0] : at.at(-1);
      if (near && Math.abs(near.stationMm - stationMm) < 1) continue;
      const p = r[which];
      const nodeId = `${r.id}/${which}`;
      nodes.push({ nodeId, kind: "end", name: `${r.name}, ${which}`, x: p.x, y: p.y, roadIds: [r.id] });
      if (which === "start") at.unshift({ nodeId, stationMm });
      else at.push({ nodeId, stationMm });
    }
    for (const [i, b] of at.entries()) {
      const a = at[i - 1];
      if (a) edges.push({ edgeId: `${r.id}/${a.nodeId}>${b.nodeId}`, roadId: r.id, ...(r.corridorId ? { corridorId: r.corridorId } : {}), name: r.name, fromNode: a.nodeId, toNode: b.nodeId, fromStationMm: a.stationMm, toStationMm: b.stationMm, lengthM: (b.stationMm - a.stationMm) / 1000 });
    }
  }
  const unjoined: RoadNetwork["unjoined"][number][] = [];
  for (const [i, a] of roads.entries()) {
    for (const b of roads.slice(i + 1)) {
      if (joined.has(pair(a.id, b.id)) || a.box[2] < b.box[0] || b.box[2] < a.box[0] || a.box[3] < b.box[1] || b.box[3] < a.box[1]) continue;
      const at = crossing(a.outline, b.outline);
      if (at) unjoined.push({ roadIds: [a.id, b.id], x: at.x, y: at.y, message: `${[a.name, b.name].sort((p, q) => p.localeCompare(q)).join(" and ")} touch or cross in plan with no junction${a.levelMm === b.levelMm ? "" : ", on different levels"}.` });
    }
  }
  return { nodes, edges, unjoined, notRead };
}

type CivilRoad = Road & { corridorId: string; levelId: string; design: CorridorDesign };
type Join = { node: RoadNetwork["nodes"][number]; through: CivilRoad; stationMm: number; branches: CivilRoad[] };

/** A saved junction is a claim. Check it against both applied designs before merging graph nodes. */
function checkConnection(main: CorridorDesign, side: CorridorDesign) {
  const { design, opening } = solveCorridorConnection(main, side);
  const close = (a: number, b: number) => Math.abs(a - b) <= .001;
  const matching = main.openings?.some(o => o.side === opening.side && close(o.fromMm, opening.fromMm)
    && close(o.toMm, opening.toMm) && (o.stationMm === undefined || o.stationMm === opening.stationMm));
  const tie = side.tie, solved = design.tie;
  const onAxis = design.alignment.slice(0, 2).every((p, i) => {
    const q = side.alignment[i];
    return q && close(p.xMm, q.xMm) && close(p.yMm, q.yMm);
  });
  const onProfile = design.profile.slice(0, 2).every((p, i) => {
    const q = side.profile[i];
    return q && close(p.stationMm, q.stationMm) && close(p.elevationMm, q.elevationMm);
  });
  if (!matching || !onAxis || !onProfile || !tie || !solved || !close(tie.setbackMm, solved.setbackMm)
    || tie.mainKerb?.widthMm !== solved.mainKerb?.widthMm || tie.mainKerb?.upstandMm !== solved.mainKerb?.upstandMm
    || !close(tie.levelMm, solved.levelMm) || Math.abs((tie.backGrade ?? tie.grade) - solved.backGrade) > 1e-8
    || Math.abs((tie.aheadGrade ?? tie.grade) - solved.aheadGrade) > 1e-8) {
    throw new Error("The saved opening or tie is out of date. Reapply the junction.");
  }
  return opening;
}

function corridorRoads(model: ModelState, ids: Set<string>, nodeIds: Set<string>, notRead: RoadNetwork["notRead"][number][]) {
  const byId = new Map<string, CivilRoad>();
  const junctions = new Map<string, Join>();
  for (const id of ids) {
    nodeIds.add(id + "/start");
    nodeIds.add(id + "/end");
  }
  // A native road id groups strips. It can equal a model element id, including a corridor's.
  for (const el of recordsOfKinds(model.elements, [CORRIDOR_KIND])) {
    if (!isLiveElement(el)) continue;
    const decoded = decodeCorridor(el);
    if (!decoded.ok) {
      notRead.push({ id: el.id, message: decoded.reason });
      continue;
    }
    const { item: { id: corridorId, levelId, design }, geometry: { sections, lengthMm } } = decoded;
    const level = model.elements[asElementId(levelId)];
    const a = design.alignment[0], b = design.alignment.at(-1);
    if (!a || !b || level?.kind !== "level" || !isLiveElement(level)) {
      notRead.push({ id: corridorId, message: design.name + " needs a live level and centreline." });
      continue;
    }
    let id = "corridor/" + corridorId;
    while (ids.has(id) || nodeIds.has(id + "/start") || nodeIds.has(id + "/end")) id = "/" + id;
    ids.add(id);
    nodeIds.add(id + "/start");
    nodeIds.add(id + "/end");
    // Use the full axis for chainage, but only the built surface (after the setback) for crossing checks.
    const low = sections.flatMap(s => s.points.slice(0, 1)), high = sections.flatMap(s => s.points.slice(-1));
    byId.set(corridorId, {
      id, corridorId, levelId, design, name: design.name, levelMm: level.elevationMm,
      fromMm: design.startStationMm, toMm: design.startStationMm + lengthMm,
      start: { x: a.xMm, y: a.yMm }, end: { x: b.xMm, y: b.yMm }, ...footprint(low, high),
    });
  }
  type Claim = { side: CivilRoad; through: CivilRoad; stationMm: number; opening: ReturnType<typeof checkConnection> };
  const claims = new Map<string, Claim[]>();
  for (const side of byId.values()) {
    const j = side.design.junction;
    if (!j) continue;
    const through = byId.get(j.mainId);
    try {
      if (!through || through.levelId !== side.levelId) throw new Error("Choose a through corridor on the same site level.");
      const opening = checkConnection(through.design, side.design);
      const group = claims.get(through.id) ?? [];
      group.push({ through, side, stationMm: j.stationMm, opening });
      claims.set(through.id, group);
    } catch (error) {
      notRead.push({ id: side.corridorId, message: side.name + " junction. " + (error instanceof Error ? error.message : "Cannot solve the connection.") });
    }
  }
  for (const group of claims.values()) {
    for (const { through, side, stationMm, opening } of group) {
      if (group.some(other => other.side !== side && other.opening.side === opening.side && openingsOverlap(opening, other.opening, 0))) {
        notRead.push({ id: side.corridorId, message: side.name + " has overlapping junction returns." });
        continue;
      }
      // Opposite side roads at one chainage share one node, with no zero-length through stretch.
      const key = through.id + "/at/" + stationMm;
      const saved = junctions.get(key);
      const branches = [...(saved?.branches ?? []), side];
      let nodeId = saved?.node.nodeId ?? key;
      if (!saved) while (nodeIds.has(nodeId)) nodeId = "/" + nodeId;
      nodeIds.add(nodeId);
      const arms = [through, ...branches];
      const node = { nodeId, kind: "junction" as const, ...side.start, name: arms.map(r => r.name).join(" / "), roadIds: arms.map(r => r.id) };
      junctions.set(key, { node, through, stationMm, branches });
    }
  }
  return { roads: byId.values(), junctions: junctions.values() };
}

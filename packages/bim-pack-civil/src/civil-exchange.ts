// SPDX-License-Identifier: Apache-2.0
import { readModelSnapshot, siteOf, type ModelState } from "@permitzip/bim-kernel";
import { listCorridors, type CorridorSummary } from "./corridor-model";
import { alignmentRecord, civilKey } from "./alignment-exchange";
import { assemblyRecords } from "./assembly-exchange";
import { gridFrame } from "./landxml-frame";
import { offsetAlignments } from "./offset-alignments";
import { readGradingSurfaces } from "./surfaces";
import { surfacePointsMm } from "./contours";
import { networkClearances } from "./network-clearances";
import { listCivilNetworks } from "./network-design";
import { buildCorridor, roadAssetSchedule, widthProfile } from "./corridor-geometry";
import type { KerbReturnDesign } from "./kerb-return";
import { resolveJunctions } from "./junction";
import { edgeTarget } from "./target-links";
import type { CorridorGeometry, TargetLink, TargetSource } from "./corridor-types";

type Frame = ReturnType<typeof gridFrame>;
const zero = { x: 0, y: 0, z: 0 };
const version = "1.0.0";
const format = "MutinyBIM.Civil";
function networks(model: ModelState, f: Frame) {
  const level = (z?: number) => z === undefined ? undefined : f.toGrid({ x: 0, y: 0, z }).z;
  return listCivilNetworks(model).map(({ nodes, pipes, design, ...sys }) => ({
    ...sys, service: design?.service, material: design?.material, flowLps: design?.flowLps,
    minimumCoverM: design?.minCoverMm === undefined ? undefined : design.minCoverMm / 1000,
    nodes: nodes.map(({ xMm, yMm, rimMm, invertMm, diameterMm, ...node }) => {
      const { x, y } = f.toGrid({ x: xMm, y: yMm, z: 0 });
      return { ...node, x, y, diameterM: diameterMm === undefined ? undefined : diameterMm / 1000, rimM: level(rimMm), invertM: level(invertMm) };
    }),
    pipes: pipes.map(({ start, end, startInvertMm, endInvertMm, diameterMm, lengthMm, ...pipe }) => ({
      ...pipe, diameterM: diameterMm / 1000, lengthM: lengthMm / 1000,
      start: f.toGrid(start), end: f.toGrid(end), startInvertM: level(startInvertMm), endInvertM: level(endInvertMm),
    })),
  }));
}

function assets(road: CorridorSummary, geometry: CorridorGeometry, modelId: string, f: Frame) {
  const m = f.scale / 1000;
  return roadAssetSchedule(road.design, geometry).map(a => {
    const source = road.design.assets?.find(x => x.id === a.assetId);
    const p = a.points[0];
    if (!source || !p) throw new Error("A road asset has no source or position.");
    const pos = f.toGrid(p);
    const Parameters: Record<string, number> = {};
    for (const [key, value] of Object.entries(source)) {
      if (typeof value !== "number") continue;
      if (key.endsWith("Mm")) Parameters[key.slice(0, -2) + "M"] = value * (key.endsWith("StationMm") ? m : .001);
      else Parameters[key] = value;
    }
    if ("foundation" in source && source.foundation) {
      Parameters.foundationWidthM = source.foundation.widthMm / 1000;
      Parameters.foundationLengthM = source.foundation.lengthMm / 1000;
      Parameters.foundationDepthM = source.foundation.depthMm / 1000;
    }
    const record = {
      SchemaVersion: 1, AssetId: civilKey(modelId, road.id, a.kind, a.id), Kind: a.kind, Units: "m",
      CatalogueId: "MutinyBIM.Civil." + a.kind, CatalogueVersion: version,
      Parameters: { ...Parameters, stationM: p.stationMm * m, offsetM: p.offsetMm * m, eastingM: pos.x, northingM: pos.y, levelM: pos.z },
      Sources: [{ FileId: modelId, ModelId: modelId, ElementId: road.id, AttachmentPath: "", SourceRevision: String(road.version) }],
    };
    return { ...record, sourceId: a.assetId, instance: a.id, stage: a.stage,
      ...(source.kind === "sign" ? { legend: source.legend } : {}),
      ...(source.kind === "signal" ? { phase: source.phase, controller: source.controller } : {}),
      points: a.points.map(f.toGrid), stopLine: a.stopLine?.map(f.toGrid),
      lengthM: a.lengthMm / 1000, areaM2: a.areaM2, powerW: a.powerW, foundationM3: a.foundationM3 };
  });
}

/** Keep the independent source geometry inspectable on the exchange grid.
 * Adjustment distances never include the site's origin translation. */
function sourceRecord(source: TargetSource, frame: Frame) {
  if (source.kind !== "alignment") return { ...source, points: source.points.map(frame.toGrid) };
  const m = frame.scale / 1000;
  return {
    id: source.id, name: source.name, kind: source.kind, startStationM: source.startStationMm * m,
    alignment: source.alignment.map(p => {
      const { x, y } = frame.toGrid({ x: p.xMm, y: p.yMm, z: 0 });
      const t = p.transition;
      return { x, y, bulge: p.bulge, transition: t && {
        lengthM: t.lengthMm * m, startCurvaturePerM: t.startCurvaturePerM / frame.scale, endCurvaturePerM: t.endCurvaturePerM / frame.scale,
      } };
    }),
    profile: source.profile.map(p => ({
      stationM: p.stationMm * m, elevationM: frame.toGrid({ x: 0, y: 0, z: p.elevationMm }).z,
      curveLengthM: p.curveLengthMm === undefined ? undefined : p.curveLengthMm * m,
    })),
  };
}

/** The civil view is derived. The native records remain the sole source for editing. */
export function civilExchange(model: ModelState) {
  const site = siteOf(model), f = gridFrame(site);
  const m = f.scale / 1000;
  const link = (t?: TargetLink) => t && ({
    kind: t.kind, id: t.id, adjustM: t.adjustMm === undefined ? undefined : t.adjustMm * m,
  });
  const controls = (r?: KerbReturnDesign) => r && ({
    exitRadiusM: r.exitRadiusMm === undefined ? undefined : r.exitRadiusMm * m, splitPct: r.splitPct,
    liftM: r.liftMm === undefined ? undefined : r.liftMm / 1000,
    depthM: r.depthMm === undefined ? undefined : r.depthMm / 1000,
    assembly: r.assembly && {
      inPct: r.assembly.inPct, outPct: r.assembly.outPct,
      kerbWidthM: r.assembly.kerbWidthMm === undefined ? undefined : r.assembly.kerbWidthMm / 1000,
      upstandM: r.assembly.upstandMm === undefined ? undefined : r.assembly.upstandMm / 1000,
      depthM: r.assembly.depthMm === undefined ? undefined : r.assembly.depthMm / 1000,
    },
  });
  const terrain = readGradingSurfaces(model.elements);
  if (terrain.problems.length) throw new Error("Check terrain before export. " + terrain.problems[0]);
  const roads = listCorridors(model);
  const ids = new Set<string>();
  const corridors = roads.map(road => {
    const { id, version: revision, levelId, design: d } = road;
    if (ids.has(id) || model.elements[id]?.kind.toString() !== "civil.corridor" || model.elements[levelId]?.kind !== "level")
      throw new Error("Invalid road ID or level for " + d.name + ".");
    ids.add(id);
    const g = buildCorridor(d);
    const pointControls = d.offsets?.filter(o => o.pointControl);
    const names = new Set(d.template.map(t => t.target?.horizontal));
    const horizontal = d.offsets?.filter(o => names.has(o.name));
    const linkedEdge = d.template[0]?.target?.horizontalSource || d.template.at(-1)?.target?.horizontalSource;
    const widths = linkedEdge || edgeTarget(d, "left") || edgeTarget(d, "right") ? widthProfile(d, g.lengthMm, [], d.template.at(-1)?.offsetMm ?? 0,
      -(d.template[0]?.offsetMm ?? 0)).controls.map(p => ({
        stationMm: d.startStationMm + p.distance, leftMm: p.left, rightMm: p.right,
      })) : d.widths;
    return {
      id, revision, levelId, name: d.name, alignment: alignmentRecord(road, model.modelId, site, g),
      ...(d.targetSources?.length && { targetSources: d.targetSources.map(s => sourceRecord(s, f)) }),
      template: d.template.map(({ offsetMm, deltaMm, target }) => ({
        offsetM: offsetMm / 1000, deltaM: deltaMm / 1000,
        ...(target && { target: {
          horizontalSource: link(target.horizontalSource), verticalSource: link(target.verticalSource),
          horizontal: target.horizontal,
          vertical: target.vertical && {
            mode: target.vertical.mode,
            controls: target.vertical.controls.map(c => ({
              stationM: c.stationMm * m,
              levelM: target.vertical?.mode === "absolute" ? f.toGrid({ x: 0, y: 0, z: c.levelMm }).z : c.levelMm * m,
            })),
          },
        } }),
      })),
      ...(horizontal?.length ? { horizontalTargets: horizontal.map(o => ({
        name: o.name, controls: o.controls.map(c => ({ stationM: c.stationMm * m, offsetM: c.offsetMm * m })),
      })) } : {}),
      depthM: d.depthMm / 1000, intervalM: d.intervalMm * m, sectionDirectionLocalDeg: d.sectionDirectionDeg,
      widths: widths?.map(w => ({ stationM: w.stationMm * m, leftM: w.leftMm / 1000, rightM: w.rightMm / 1000 })),
      ...(pointControls?.length ? { pointControls: pointControls.map(o => ({
        name: o.name, side: o.pointControl, controls: o.controls.map(c => ({ stationM: c.stationMm * m, offsetM: c.offsetMm / 1000 })),
      })) } : {}),
      superelevation: d.superelevation?.map(c => ({ stationM: c.stationMm * m, leftPct: c.leftPct, rightPct: c.rightPct })),
      kerb: d.kerb && { widthM: d.kerb.widthMm / 1000, upstandM: d.kerb.upstandMm / 1000 },
      junction: d.junction && { mainId: d.junction.mainId, side: d.junction.side, stationM: d.junction.stationMm * m,
        leftRadiusM: d.junction.leftRadiusMm * m, rightRadiusM: d.junction.rightRadiusMm * m,
        leftReturn: controls(d.junction.leftReturn), rightReturn: controls(d.junction.rightReturn) },
      offsets: offsetAlignments(d, g).map(path => ({ name: path.name, kind: path.kind,
        points: path.points.map(p => ({ ...f.toGrid(p), stationM: p.stationMm * m, bulge: p.bulge })) })),
      sections: g.sections.map(r => ({ stationM: r.stationMm * m, gradePct: r.gradePct,
        ...(r.axis && { axis: f.toGrid(r.axis) }),
        points: r.points.map(p => ({ ...f.toGrid(p), offsetM: p.offsetMm * m })) })),
      faces: g.faces, quantities: { lengthM: g.lengthMm / 1000, planAreaM2: g.planAreaM2, surfaceAreaM2: g.surfaceAreaM2, volumeM3: g.volumeM3 },
      ...(d.assemblies?.length ? { assemblies: assemblyRecords(d, g, id, model.modelId, f) } : {}),
      assets: assets(road, g, model.modelId, f),
    };
  });
  return {
    format, version, projectId: model.modelId, revision: model.revision,
    coordinates: { units: "m", axes: ["east", "north", "up"], origin: f.toGrid(zero), rotationDeg: f.rotationDeg,
      gridScale: f.scale, crs: site.crs ?? null, offsetPositive: "left", chainage: "grid", quantities: "ground", faceIndexBase: 0 },
    corridors, networks: networks(model, f),
    clearanceReview: { verticalM: .3, horizontalM: .5, crossings: networkClearances(model).map(c => {
      const { x, y } = f.toGrid({ ...c.pointMm, z: 0 });
      return { x, y, a: c.segmentAId, b: c.segmentBId, kind: c.kind, status: c.status, requiredM: c.requiredMm / 1000,
        verticalM: c.verticalClearanceMm / 1000, horizontalM: c.horizontalClearanceMm / 1000 };
    }) },
    surfaces: terrain.surfaces.map(s => ({ id: s.id, name: s.name, role: s.role,
      points: surfacePointsMm(s).map(f.toGrid), faces: s.faces })),
  };
}
export type CivilExchange = ReturnType<typeof civilExchange>;

export function finiteJson(value: unknown) {
  return JSON.stringify(value, (key, item: unknown) => {
    if (typeof item === "number" && !Number.isFinite(item)) throw new Error("Non-finite value in " + key + ".");
    return item;
  });
}

export function civilProjectJson(model: ModelState) {
  return finiteJson({ ...model, civilExchange: civilExchange(model) });
}

// Match significant values, independent of object member order and platform round-off.
function agrees(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= Math.max(1, Math.abs(a)) * 1e-12;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && agrees(Reflect.get(a, k), Reflect.get(b, k)));
}

export function readCivilProject(text: string, source: string): ModelState {
  const model = readModelSnapshot(text, source);
  const view: unknown = Reflect.get(model, "civilExchange");
  Reflect.deleteProperty(model, "civilExchange");
  const roads = listCorridors(model);
  // The shared solver covers the whole attached family, including grandchildren.
  // Compare every saved design in it, but solve the family only once on reopen.
  const priorById = new Map(roads.map(r => [r.id, r.design]));
  const checked = new Set<string>();
  for (const r of roads) {
    const linked = r.design.template.some(t => t.target?.horizontalSource || t.target?.verticalSource);
    if (checked.has(r.id) || (!linked && !r.design.junction && !r.design.openings && !r.design.tie)) continue;
    for (const [id, resolved] of resolveJunctions(roads, r.id, r.design, model)) {
      checked.add(id);
      const prior = priorById.get(id);
      if (!agrees(JSON.parse(finiteJson(resolved)), JSON.parse(finiteJson(prior)))) {
        const kind = prior?.targetSources?.length ? "template target" : "junction";
        throw new Error("Inconsistent " + kind + " geometry in " + source + ".");
      }
    }
  }
  if (view !== undefined) {
    if (!view || typeof view !== "object" || Reflect.get(view, "version") !== version || Reflect.get(view, "format") !== format)
      throw new Error("Unsupported civil exchange version in " + source + ".");
    if (!agrees(view, JSON.parse(finiteJson(civilExchange(model))))) throw new Error("The civil exchange view disagrees with the native model. Restore the original file or import the alignment separately.");
  }
  return model;
}

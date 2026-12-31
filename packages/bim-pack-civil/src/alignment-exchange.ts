// SPDX-License-Identifier: Apache-2.0
import { siteOf, type ModelState, type SiteFrame } from "@permitzip/bim-kernel";
import { gridFrame } from "./landxml-frame";
import { horizontalElements } from "./horizontal-design";
import { verticalElements, verticalAt } from "./vertical-design";
import { corridorPieces, pointAlong } from "./corridor-pieces";
import { listCorridors, type CorridorSummary } from "./corridor-model";
import { buildCorridor } from "./corridor-geometry";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";

type XY = { readonly x: number; readonly y: number };
type Frame = ReturnType<typeof gridFrame>;
const point = (X: number, Y: number, Z = 0) => ({ X, Y, Z });

// Stable application keys for GUID fields in external editors. Not used for trust or integrity.
export function civilKey(...parts: (string | number)[]) {
  const source = JSON.stringify(parts);
  const bytes = [17, 83, 131, 251].map((factor, index) => {
    let word = index + 1;
    for (let k = 0; k < source.length; k++) word = Math.imul(word, factor) + source.charCodeAt(k);
    return (word >>> 0).toString(16).padStart(8, "0");
  }).join("");
  return [bytes.slice(0, 8), bytes.slice(8, 12), "8" + bytes.slice(13, 16), "a" + bytes.slice(17, 20), bytes.slice(20)].join("-");
}

function tangentIntersection(a: XY, b: XY, inBearing: number, outBearing: number) {
  const angle = (bearing: number) => (90 - bearing) * Math.PI / 180;
  const u = angle(inBearing), v = angle(outBearing);
  const cross = Math.sin(v - u);
  if (Math.abs(cross) < 1e-12) return undefined;
  const t = ((b.x - a.x) * Math.sin(v) - (b.y - a.y) * Math.cos(v)) / cross;
  return { x: a.x + t * Math.cos(u), y: a.y + t * Math.sin(u) };
}

function horizontal(d: CorridorDesign, f: Frame, parent: string) {
  const h = horizontalElements(d.alignment, d.startStationMm);
  const m = f.scale / 1000;
  function map(p: XY) {
    const { x, y } = f.toGrid({ ...p, z: 0 });
    return point(x, y);
  }
  return corridorPieces(d.alignment).map((p, i) => {
    const r = h[i];
    if (!r) throw new Error("Incomplete horizontal element table.");
    const pi = tangentIntersection(p.from, p.to, r.startBearingDeg, r.endBearingDeg);
    const radius = (curvature: number) => curvature === 0 ? 0 : f.scale / Math.abs(curvature);
    const clockwise = r.sweepDeg > 0;
    const bearing = (r.startBearingDeg - f.rotationDeg + 360) % 360;
    return {
      Id: civilKey(parent, "h", i), EntityType: p.kind === "line" ? "Tangent" : p.kind === "arc" ? "Arc" : "Spiral",
      StartStation: r.startStationMm * m, EndStation: r.endStationMm * m, Length: p.lengthMm * m,
      StartPoint: map(p.from), EndPoint: map(p.to), MidPoint: map(pointAlong(p, p.lengthMm / 2).point),
      StartDirection: bearing * Math.PI / 180, SweepAngle: Math.abs(r.sweepDeg) * Math.PI / 180,
      Clockwise: clockwise, Radius: r.radiusMm * m, ...(pi ? { PI: map(pi) } : {}),
      ...(p.kind === "arc" ? { CenterPoint: map(p.center) } : {}),
      ...(p.kind === "spiral" ? { SpiralDefinition: "Clothoid", SpiralDirection: clockwise ? "cw" : "ccw",
        RadiusStart: radius(p.transition.startCurvaturePerM), RadiusEnd: radius(p.transition.endCurvaturePerM),
        SpiralLength: p.lengthMm * m } : {}),
    };
  });
}

function vertical(d: CorridorDesign, f: Frame, parent: string) {
  const m = f.scale / 1000;
  const origin = f.toGrid({ x: 0, y: 0, z: 0 }).z;
  const at = (s: number, z = verticalAt(d.profile, s).elevationMm) => point(s * m, origin + z * m);
  const rows = verticalElements(d.profile);
  const Entities = [];
  let last = d.startStationMm;
  for (const v of rows) {
    if (v.beginMm > last + 1e-6) Entities.push({
      Id: civilKey(parent, "v", Entities.length), EntityType: "Tangent", Length: (v.beginMm - last) * m,
      StartStation: last * m, EndStation: v.beginMm * m, StartPoint: at(last), EndPoint: at(v.beginMm),
    });
    if (v.lengthMm > 0) Entities.push({
      Id: civilKey(parent, "v", Entities.length), EntityType: "ParabolaSymmetric", Length: v.lengthMm * m,
      StartStation: v.beginMm * m, EndStation: v.endMm * m, StartPoint: at(v.beginMm), EndPoint: at(v.endMm),
      MidPoint: at(v.stationMm), PVI: at(v.stationMm, v.elevationMm), PVIStation: v.stationMm * m,
      GradeIn: (v.inGradePct ?? 0) / 100, GradeOut: (v.outGradePct ?? 0) / 100, K: (v.k ?? 0) * f.scale,
      kValue: Math.abs(v.k ?? 0) * f.scale,
    });
    last = v.endMm;
  }
  return { Id: civilKey(parent, "profile"), AlignmentId: parent, Name: d.name + " design", Entities,
    StartStation: d.startStationMm * m, EndStation: last * m, Length: (last - d.startStationMm) * m };
}

/** Geometry-only transfer. Coordinates are metres on the grid. Profile X is chainage, Y is level. */
export function alignmentRecord(road: CorridorSummary, modelId: string, site: SiteFrame, geometry: CorridorGeometry) {
  const { id, version, design: d } = road;
  const f = gridFrame(site), m = f.scale / 1000;
  const Id = civilKey(modelId, id);
  const axis = d.template.findIndex(p => p.offsetMm === 0);
  const SampleLines = geometry.sections.map((section, i) => {
    const n = section.points.length;
    function p(index: number) {
      const pt = index === axis && section.axis ? section.axis : section.points[index];
      if (!pt) throw new Error("Missing section point.");
      const { x, y, z } = f.toGrid(pt);
      return point(x, y, z);
    }
    return { Id: civilKey(Id, "section", i), AlignmentId: Id, Station: section.stationMm * m,
      CenterPoint: p(axis), LeftPoint: p(n - 1), RightPoint: p(0) };
  });
  return { Id, Name: d.name, SourceModel: modelId, AlignmentType: "Centerline", FeatureDefinition: "Road centreline",
    StartStation: d.startStationMm * m, EndStation: (d.startStationMm + geometry.lengthMm) * m, Length: geometry.lengthMm * m,
    Entities: horizontal(d, f, Id), Profiles: [vertical(d, f, Id)], SampleLines,
    Stations: SampleLines.map(p => p.Station),
    CustomData: { SourceId: id, Revision: version, Units: "m", CRS: site.crs?.crsCode ?? "", GridScale: f.scale,
      VerticalDatum: site.crs?.verticalDatum ?? "", Bearing: "clockwise from grid north, radians" } };
}

export function alignmentRecords(model: ModelState) {
  const site = siteOf(model);
  const names = new Set<string>();
  return listCorridors(model).map(road => {
    const name = road.design.name.toLowerCase();
    if (names.has(name)) throw new Error("Give each alignment a distinct name before exporting to CAD.");
    names.add(name);
    return alignmentRecord(road, model.modelId, site, buildCorridor(road.design));
  });
}

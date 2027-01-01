// SPDX-License-Identifier: Apache-2.0
import type { SiteFrame, SitePoint, Vec2 } from "@permitzip/bim-kernel";
import { spiralPI } from "./clothoid";
import { surfacePointsMm } from "./contours";
import { corridorPieces } from "./corridor-geometry";
import type { CorridorDesign, CorridorGeometry, TargetLink, TargetSource, TemplateTarget } from "./corridor-types";
import { roadwayRef } from "./landxml";
import { gridFrame } from "./landxml-frame";
import { escapeXml } from "./landxml-networks";
import { corridorReturnPvis, offsetAlignments } from "./offset-alignments";
import type { GradingSurface, TinFace } from "./surfaces";

type Frame = ReturnType<typeof gridFrame>;
export const fmt = (value: number) => {
  if (!Number.isFinite(value)) throw new Error("LandXML requires finite coordinates and lengths.");
  return String(Number(value.toFixed(9)));
};
const property = (name: string, value: string | undefined) => value ? ' ' + name + '="' + escapeXml(value) + '"' : "";

export function documentStart(site?: SiteFrame, project?: string, at?: Date): string[] {
  const stamp = at?.toISOString() ?? "2026-01-01T00:00:00Z";
  const crs = site?.crs;
  const epsg = crs?.crsCode?.match(/^(?:EPSG:)?(\d+)$/i)?.[1];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="' + stamp.slice(0, 10) + '" time="' + stamp.slice(11, 19) + 'Z">',
    '<Units><Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" diameterUnit="millimeter" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>',
    '<CoordinateSystem' + property("name", crs?.crsLabel ?? crs?.crsCode ?? (site ? "Shared" : "Local")) +
      property("epsgCode", epsg) + property("horizontalDatum", crs?.horizontalDatum) + property("verticalDatum", crs?.verticalDatum) + '>' +
      '<Feature code="MutinyBIM.Frame.v1"><Property label="coordinates" value="' + (site ? "shared" : "local") + '"/></Feature></CoordinateSystem>',
    ...(project ? ['<Project name="' + escapeXml(project) + '"/>'] : []),
    '<Application name="MutinyBIM"/>',
  ];
}

function ne(frame: Frame, p: Vec2) {
  const { x, y } = frame.toGrid({ x: p.x, y: p.y, z: 0 });
  return fmt(y) + " " + fmt(x);
}

function nez(frame: Frame, p: SitePoint) {
  const { x, y, z } = frame.toGrid(p);
  return fmt(y) + " " + fmt(x) + " " + fmt(z);
}

function nameAttributes(name: string, referenced: boolean) {
  const key = referenced ? roadwayRef(name) : name;
  return property("name", key) + (key !== name ? property("desc", "MutinyBIM label: " + name) : "");
}

function surface(name: string, vertices: readonly string[], faces: readonly TinFace[], source = "", referenced = false) {
  return [
    "<Surface" + nameAttributes(name, referenced) + ">" + source + '<Definition surfType="TIN"><Pnts>',
    ...vertices.map((p, i) => '<P id="' + (i + 1) + '">' + p + "</P>"),
    "</Pnts><Faces>",
    ...faces.map(({ a, b, c }) => "<F>" + [a + 1, b + 1, c + 1].join(" ") + "</F>"),
    "</Faces></Definition></Surface>",
  ].join("\n");
}

export function gradingSurfaceXml(frame: Frame, ground: GradingSurface) {
  return surface(ground.name, surfacePointsMm(ground).map(p => nez(frame, p)), ground.faces);
}

/** Preserve the actual section seams of the finished TIN, including grade changes at widening stations. */
export function finishedSurfaceXml(frame: Frame, design: CorridorDesign, g: CorridorGeometry, referenced = false) {
  const rows = g.sections.map(r => r.points.map(p => nez(frame, p)));
  const breaks = design.template.map((point, index) => {
    const role = index === 0 ? "Right edge" : index === design.template.length - 1 ? "Left edge"
      : point.offsetMm === 0 ? (point.target ? "Crown" : "Centreline") : "Template " + (index + 1);
    return '<Breakline brkType="standard" name="' + escapeXml(design.name + " - " + role) + '"><PntList3D>' +
      rows.map(r => r[index]).join(" ") + "</PntList3D></Breakline>";
  });
  return surface(design.name, rows.flat(), g.faces, "<SourceData><Breaklines>" + breaks.join("\n") + "</Breaklines></SourceData>", referenced);
}

interface RoadSection {
  design: CorridorDesign;
  geometry: CorridorGeometry;
  withSurface: boolean;
}

export function roadwayXml(frame: Frame, { design, geometry, withSurface }: RoadSection) {
  const ref = roadwayRef(design.name);
  const station = (mm: number) => fmt(mm * frame.scale / 1000);
  return "<Roadway" + property("name", design.name) + property("alignmentRefs", ref) +
    property("surfaceRefs", withSurface ? ref : undefined) + property("staStart", station(design.startStationMm)) +
    property("staEnd", station(design.startStationMm + geometry.lengthMm)) + "/>";
}

/** Sample the actual finished surface, including widened and clipped tie sections.
 * MutinyBIM stores positive-left offsets. Civil 3D reads negative-left, looking up-station.
 * The open design string is the top only. Kerbs are independent geometry and may have gaps.
 */
function sectionsXml(frame: Frame, { design, geometry, withSurface }: RoadSection) {
  const ref = escapeXml(roadwayRef(design.name));
  const metres = (mm: number) => fmt(mm * frame.scale / 1000);
  const rows = geometry.sections.map(row => {
    const points = [...row.points].reverse();
    const pairs = points.map(p => metres(-p.offsetMm) + " " + fmt(frame.toGrid(p).z));
    const left = points[0], right = points.at(-1);
    if (!left || !right) throw new Error("Missing section edges.");
    // Preserve the exact grid ray even for fixed, skew and mitred sections. The schema
    // does not define the reference direction or positive sense for angleSkew.
    const bearing = Math.atan2(right.x - left.x, right.y - left.y) * 180 / Math.PI - frame.rotationDeg;
    const azimuth = Number(fmt((bearing % 360 + 360) % 360)) % 360;
    return '<CrossSect sta="' + metres(row.stationMm) + '">' +
      (withSurface ? '<CrossSectSurf name="' + ref + '" state="proposed"><PntList2D>' +
        pairs.join(" ") + "</PntList2D></CrossSectSurf>" : "") +
      '<DesignCrossSectSurf name="Pavement top" state="proposed" closedArea="false">' +
      pairs.map(pair => '<CrossSectPnt dataFormat="Offset Elevation">' + pair + "</CrossSectPnt>").join("") +
      '</DesignCrossSectSurf><Feature code="MutinyBIM.SectionAxis.v1">' +
      '<Property label="right-azimuth-deg" value="' + azimuth + '"/>' +
      '<Property label="left-right-NEZ-m" value="' + nez(frame, left) + ' ' + nez(frame, right) + '"/></Feature></CrossSect>';
  });
  return ['<CrossSects name="' + ref + '">', ...rows, "</CrossSects>"].join("\n");
}

/** The section feature uses millimetres on the exchange grid. A relative
 * level is a distance and must never acquire the grid height translation. */
export function transformTarget(target: TemplateTarget, scale: number, absolute: (z: number) => number): TemplateTarget {
  const { horizontalSource, verticalSource, vertical } = target;
  const link = (t: TargetLink) => t.adjustMm === undefined ? t : { ...t, adjustMm: t.adjustMm * scale };
  return {
    ...target,
    ...(horizontalSource && { horizontalSource: link(horizontalSource) }),
    ...(verticalSource && { verticalSource: link(verticalSource) }),
    ...(vertical && { vertical: {
      mode: vertical.mode,
      controls: vertical.controls.map(({ stationMm, levelMm }) => ({
        stationMm: stationMm * scale,
        levelMm: vertical.mode === "relative" ? levelMm * scale : absolute(levelMm),
      })),
    } }),
  };
}

/** A detached section must reconstruct the source geometry in the same
 * coordinate frame as the receiving road. Face indices and bulges are invariant. */
export function transformSource(source: TargetSource, scale: number, xyz: (p: SitePoint) => SitePoint): TargetSource {
  if (source.kind !== "alignment") return { ...source, points: source.points.map(xyz) };
  return {
    ...source, startStationMm: source.startStationMm * scale,
    alignment: source.alignment.map(({ xMm, yMm, bulge, transition: t }) => {
      const { x, y } = xyz({ x: xMm, y: yMm, z: 0 });
      return {
        xMm: x, yMm: y, ...(bulge !== undefined && { bulge }),
        ...(t && { transition: { lengthMm: t.lengthMm * scale,
          startCurvaturePerM: t.startCurvaturePerM / scale, endCurvaturePerM: t.endCurvaturePerM / scale } }),
      };
    }),
    profile: source.profile.map(p => ({
      stationMm: p.stationMm * scale, elevationMm: xyz({ x: 0, y: 0, z: p.elevationMm }).z,
      ...(p.curveLengthMm !== undefined && { curveLengthMm: p.curveLengthMm * scale }),
    })),
  };
}

type Axis = Pick<CorridorDesign, "name" | "alignment" | "profile" | "startStationMm" | "superelevation">;

export function axisXml(frame: Frame, design: Axis, lengthMm: number, parent?: string, road?: RoadSection, section = road?.design) {
  const metres = (mm: number) => fmt(mm * frame.scale / 1000);
  const name = escapeXml(design.name);
  const xml = ["<Alignment" + nameAttributes(design.name, !!road) + ' staStart="' + metres(design.startStationMm) + '" length="' + metres(lengthMm) + '"><CoordGeom>'];
  // Offset strings can have 2,000 sampled points. Return axes keep their analytic arcs.
  const positions = design.alignment;
  if (parent && !positions[0]?.bulge) {
    for (const [i, p] of positions.entries()) {
      const a = positions[i - 1];
      if (!a) continue;
      xml.push('<Line length="' + metres(Math.hypot(p.xMm - a.xMm, p.yMm - a.yMm)) + '"><Start>' +
        ne(frame, { x: a.xMm, y: a.yMm }) + '</Start><End>' + ne(frame, { x: p.xMm, y: p.yMm }) + '</End></Line>');
    }
  } else for (const piece of corridorPieces(positions)) {
    const start = "<Start>" + ne(frame, piece.from) + "</Start>";
    const end = "<End>" + ne(frame, piece.to) + "</End>";
    const length = ' length="' + metres(piece.lengthMm) + '"';
    if (piece.kind === "spiral") {
      const radius = (k: number) => k === 0 ? "INF" : metres(1000 / Math.abs(k));
      const t = piece.transition;
      xml.push('<Spiral spiType="clothoid"' + length + ' radiusStart="' + radius(t.startCurvaturePerM) +
        '" radiusEnd="' + radius(t.endCurvaturePerM) + '" rot="' + (piece.sweep > 0 ? "ccw" : "cw") + '">'
        + start + "<PI>" + ne(frame, spiralPI(piece)) + "</PI>" + end + "</Spiral>");
      continue;
    }
    xml.push(piece.kind === "line" ? "<Line" + length + ">" + start + end + "</Line>"
      : "<Curve" + length + ' radius="' + metres(piece.radiusMm) + '" rot="' + (piece.sweep > 0 ? "ccw" : "cw") + '">'
        + start + "<Center>" + ne(frame, piece.center) + "</Center>" + end + "</Curve>");
  }
  xml.push('</CoordGeom><Profile name="' + name + '"><ProfAlign name="' + name + '">');
  for (const p of design.profile) {
    const values = metres(p.stationMm) + " " + fmt(frame.toGrid({ x: 0, y: 0, z: p.elevationMm }).z);
    xml.push(p.curveLengthMm ? '<ParaCurve length="' + metres(p.curveLengthMm) + '">' + values + "</ParaCurve>" : "<PVI>" + values + "</PVI>");
  }
  xml.push("</ProfAlign></Profile>");
  if (road) xml.push(sectionsXml(frame, road));
  if (design.superelevation) {
    const controls = design.superelevation.map(p => ({ ...p, stationMm: p.stationMm * frame.scale }));
    xml.push('<Feature code="MutinyBIM.Superelevation.v1"><Property label="controls-mm-pct" value="' +
      escapeXml(JSON.stringify(controls)) + '"/></Feature>');
  }
  if (section) {
    const { scale, rotationDeg } = frame;
    const elevation = (z: number) => frame.toGrid({ x: 0, y: 0, z }).z * 1000;
    const settings = {
      facility: section.facility,
      template: section.template.map(p => ({
        offsetMm: p.offsetMm * scale, deltaMm: p.deltaMm * scale,
        ...(p.target && { target: transformTarget(p.target, scale, elevation) }),
      })),
      targetSources: section.targetSources?.map(source => transformSource(source, scale, point => {
        const { x, y, z } = frame.toGrid(point);
        return { x: x * 1000, y: y * 1000, z: z * 1000 };
      })),
      depthMm: section.depthMm * scale, intervalMm: section.intervalMm * scale,
      widths: section.widths?.map(p => ({ stationMm: p.stationMm * scale, leftMm: p.leftMm * scale, rightMm: p.rightMm * scale })),
      // Include the source schedules even when the caller omits derived axes.
      offsets: section.offsets?.map(o => ({ ...o,
        controls: o.controls.map(c => ({ stationMm: c.stationMm * scale, offsetMm: c.offsetMm * scale })) })),
      sectionDirectionDeg: section.sectionDirectionDeg === undefined ? undefined : section.sectionDirectionDeg + rotationDeg,
      kerb: section.kerb && { widthMm: section.kerb.widthMm * scale, upstandMm: section.kerb.upstandMm * scale },
    };
    xml.push('<Feature code="MutinyBIM.Section.v1"><Property label="section-mm" value="' + escapeXml(JSON.stringify(settings)) + '"/></Feature>');
  }
  if (parent) xml.push('<Feature code="MutinyBIM.Offset.v1"><Property label="parent" value="' + escapeXml(parent) + '"/></Feature>');
  xml.push("</Alignment>");
  return xml.join("\n");
}

/** Re-station offsets along their own plan length. Exact horizontal returns take heights from the solved seam. */
export function offsetAxesXml(frame: Frame, design: CorridorDesign, g: CorridorGeometry) {
  return offsetAlignments(design, g).map(path => {
    const name = design.name + " - " + path.name;
    const alignment = path.points.map(p => ({ xMm: p.x, yMm: p.y, bulge: p.bulge }));
    let distance = 0;
    const profile = path.kind === "return"
      ? corridorReturnPvis(design, g, (path.points[0]?.bulge ?? 0) > 0 ? "left" : "right")
      : path.points.map((p, i) => {
        const prior = path.points[i - 1];
        if (prior) distance += Math.hypot(p.x - prior.x, p.y - prior.y);
        return { stationMm: distance, elevationMm: p.z };
      });
    return { name, xml: axisXml(frame, { name, startStationMm: 0, alignment, profile }, profile.at(-1)?.stationMm ?? 0, design.name) };
  });
}

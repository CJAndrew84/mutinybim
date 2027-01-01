// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { SiteFrame } from "@permitzip/bim-kernel";
import { landXmlSpiral } from "./clothoid";
import { buildCorridor, corridorPieces } from "./corridor-geometry";
import { corridorDesignSchema, targetLinkSchema, targetSourceSchema, type CorridorDesign } from "./corridor-types";
import { gridFrame } from "./landxml-frame";
import { type LandXmlAlignment, type LandXmlProfile, parseLandXmlAlignments } from "./landxml-networks";
import type { LandXmlPlacement } from "./landxml";
import { axisXml, documentStart, finishedSurfaceXml, transformSource, transformTarget } from "./landxml-write";

/** LandXML 1.2, model-local coordinates. Preserve the analytic elements as well as the sampled finished TIN. */
export function corridorLandXml(input: CorridorDesign, generatedAt?: Date): string {
  const design = corridorDesignSchema.parse(input);
  const geometry = buildCorridor(design);
  const frame = gridFrame();
  return [
    ...documentStart(undefined, undefined, generatedAt),
    "<Surfaces>", finishedSurfaceXml(frame, design, geometry), "</Surfaces>",
    '<Alignments name="Corridors">', axisXml(frame, design, geometry.lengthMm, undefined, undefined,
      design.facility || design.offsets?.length || design.targetSources?.length || design.template.some(t => t.target) ? design : undefined), "</Alignments></LandXML>",
  ].join("\n");
}

const offsetName = z.string().trim().min(1).max(80);
const side = z.enum(["left", "right"]);
const offsetSchedule = z.array(z.strictObject({ stationMm: z.number(), offsetMm: z.number() })).min(1).max(500);
const sectionSchema = z.strictObject({
  facility: z.enum(["road","rail"]).optional(),
  targetSources: z.array(targetSourceSchema).max(16).optional(),
  template: z.array(z.strictObject({
    offsetMm: z.number(), deltaMm: z.number(),
    target: z.strictObject({
      horizontalSource: targetLinkSchema.optional(), verticalSource: targetLinkSchema.optional(),
      horizontal: offsetName.optional(),
      vertical: z.strictObject({
        mode: z.enum(["relative", "absolute"]),
        controls: z.array(z.strictObject({ stationMm: z.number(), levelMm: z.number() })).min(1).max(500),
      }).optional(),
    }).optional(),
  })).max(64),
  widths: z.array(z.strictObject({ stationMm: z.number(), leftMm: z.number(), rightMm: z.number() })).max(500).optional(),
  offsets: z.array(z.strictObject({ name: offsetName, pointControl: side.optional(), controls: offsetSchedule })).max(40).optional(),
  // Previous section features stored only the active edge schedules.
  pointControls: z.array(z.strictObject({
    name: offsetName, pointControl: side, controls: offsetSchedule,
  })).min(1).max(2).optional(),
  kerb: z.strictObject({ widthMm: z.number(), upstandMm: z.number() }).optional(),
  depthMm: z.number(), intervalMm: z.number(), sectionDirectionDeg: z.number().optional(),
});
const bankSchema = z.array(z.strictObject({ stationMm: z.number(), leftPct: z.number(), rightPct: z.number() })).max(500);

function feature<T>(value: string, schema: z.ZodType<T>, label: string) {
  try { return schema.parse(JSON.parse(value)); }
  catch { throw new Error("Malformed LandXML " + label + " controls."); }
}

function sectionDefaults(route: LandXmlAlignment, defaults: CorridorDesign, frame: ReturnType<typeof gridFrame>) {
  // An alignment import is a new design. Never inherit identifiers, links, assets or caches from either model.
  if (!route.sectionJson) return {
    template: defaults.template.map(({ offsetMm, deltaMm }) => ({ offsetMm, deltaMm })),
    intervalMm: defaults.intervalMm, depthMm: defaults.depthMm, facility: defaults.facility,
  };
  const section = feature(route.sectionJson, sectionSchema, "section");
  if (section.offsets && section.pointControls) throw new Error("Ambiguous LandXML offset schedules.");
  const offsets = section.offsets ?? section.pointControls;
  const { scale } = frame;
  const elevation = (z: number) => frame.toLocal({ x: 0, y: 0, z: z / 1000 }).z;
  const direction = section.sectionDirectionDeg === undefined ? undefined : (section.sectionDirectionDeg - frame.rotationDeg) % 360;
  return {
    template: section.template.map(p => ({
      offsetMm: p.offsetMm / scale, deltaMm: p.deltaMm / scale,
      ...(p.target && { target: transformTarget(p.target, 1 / scale, elevation) }),
    })),
    ...(section.targetSources && { targetSources: section.targetSources.map(source =>
      transformSource(source, 1 / scale, p => frame.toLocal({ x: p.x / 1000, y: p.y / 1000, z: p.z / 1000 }))) }),
    depthMm: section.depthMm / scale, intervalMm: section.intervalMm / scale, facility: section.facility,
    widths: section.widths?.map(p => ({ stationMm: p.stationMm / scale, leftMm: p.leftMm / scale, rightMm: p.rightMm / scale })),
    ...(offsets ? { offsets: offsets.map(o => ({ ...o,
      controls: o.controls.map(c => ({ stationMm: c.stationMm / scale, offsetMm: c.offsetMm / scale })),
    })) } : {}),
    sectionDirectionDeg: direction,
    kerb: section.kerb && { widthMm: section.kerb.widthMm / scale, upstandMm: section.kerb.upstandMm / scale },
  };
}

export function readCorridorAxis(route: LandXmlAlignment, vertical: LandXmlProfile, defaults: CorridorDesign, site?: SiteFrame) {
  const frame = gridFrame(site);
  const { scale } = frame;
  const local = (p: { x: number, y: number }) => {
    const pt = frame.toLocal({ x: p.x / 1000, y: p.y / 1000, z: 0 });
    return { xMm: pt.x, yMm: pt.y };
  };
  const alignment = route.coordGeom.map((part, i): CorridorDesign["alignment"][number] => {
    const previous = route.coordGeom[i - 1];
    if (previous && Math.hypot(previous.end.x - part.start.x, previous.end.y - part.start.y) > scale) {
      throw new Error("Gap before horizontal segment " + (i + 1) + ".");
    }
    if (part.kind === "spiral") {
      const t = landXmlSpiral(part).transition;
      return { ...local(part.start), transition: {
        lengthMm: t.lengthMm / scale, startCurvaturePerM: t.startCurvaturePerM * scale, endCurvaturePerM: t.endCurvaturePerM * scale,
      } };
    }
    if (part.kind === "curve") {
      const radius = (p: typeof part.start) => Math.hypot(p.x - part.center.x, p.y - part.center.y);
      if ([part.start, part.end].some(p => Math.abs(radius(p) - part.radiusMm) > scale)) throw new Error("Inconsistent circular arc radius.");
    }
    return { ...local(part.start), ...(part.kind === "curve" ? { bulge: part.bulge } : {}) };
  });
  const end = route.coordGeom.at(-1)?.end;
  if (!end) throw new Error("Missing end point.");
  alignment.push(local(end));
  const profile = vertical.elements.map(p => ({
    stationMm: p.stationMm / scale,
    elevationMm: frame.toLocal({ x: 0, y: 0, z: p.elevationMm / 1000 }).z,
    ...(p.kind === "para_curve" ? { curveLengthMm: p.lengthMm / scale } : {}),
  }));
  const superelevation = route.superelevationJson === undefined ? undefined :
    feature(route.superelevationJson, bankSchema, "superelevation").map(p => ({ ...p, stationMm: p.stationMm / scale }));
  const parsed = corridorDesignSchema.safeParse({
    ...sectionDefaults(route, defaults, frame), name: route.name, startStationMm: route.staStartMm / scale,
    alignment, profile, superelevation,
  });
  if (!parsed.success) throw new Error("Invalid LandXML design. Check " + parsed.error.issues[0]?.path.join("."));
  const geometry = buildCorridor(parsed.data);
  if (Math.abs(geometry.lengthMm - route.lengthMm / scale) > 1) throw new Error("LandXML alignment length disagrees with its geometry.");
  for (const [i, piece] of corridorPieces(parsed.data.alignment).entries()) {
    const part = route.coordGeom[i];
    if (!part || Math.abs(piece.lengthMm - part.lengthMm / scale) > 1) throw new Error("Inconsistent length of segment " + (i + 1) + ".");
  }
  return parsed.data;
}

export function alignmentDocument(xml: string, site?: SiteFrame) {
  if (xml.length > 12_000_000) throw new Error("Choose a LandXML alignment file below 12 million characters.");
  const result = parseLandXmlAlignments(xml);
  if (result.problems.length) throw new Error((/<(?:\w+:)?Spiral\b/i.test(xml) ? "Spiral alignment. " : "") + result.problems[0]);
  const skipped = result.notes.find(s => s.includes("skipped"));
  if (skipped) throw new Error(skipped);
  checkPlacement(result.placement, site);
  return result;
}

export function checkPlacement(location?: LandXmlPlacement, site?: SiteFrame) {
  const mode = site ? "shared" : "local";
  if (location?.coordinates && location.coordinates !== mode) throw new Error("LandXML coordinates are " + location.coordinates + ". Change the project exchange coordinate space.");
  const epsg = location?.epsgCode?.trim().toUpperCase().replace(/^EPSG:/, "");
  if (epsg && (!site || site.crs?.crsCode?.trim().toUpperCase().replace(/^EPSG:/, "") !== epsg)) {
    throw new Error("LandXML EPSG:" + epsg + " requires matching shared coordinates. Reprojection is unsupported.");
  }
  const vertical = location?.verticalDatum?.trim();
  if (vertical && site?.crs?.verticalDatum && vertical.toLowerCase() !== site.crs.verticalDatum.trim().toLowerCase()) {
    throw new Error("Vertical datum mismatch. Convert the elevations before import.");
  }
}

/** Import one unambiguous, continuous centreline. Never approximate transition spirals as circular arcs. */
export function corridorFromLandXml(xml: string, defaults: CorridorDesign): CorridorDesign {
  const result = alignmentDocument(xml);
  const route = result.alignments[0];
  const vertical = route?.profiles[0];
  if (result.alignments.length !== 1 || !route || !vertical || !route.coordGeom.length || route.profiles.length !== 1) {
    throw new Error("Supply one alignment with one vertical design profile.");
  }
  return readCorridorAxis(route, vertical, defaults);
}

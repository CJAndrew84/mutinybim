// SPDX-License-Identifier: Apache-2.0
import { landXmlSpiral, spiralPI } from "./clothoid";
import { buildCorridor, corridorPieces } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign } from "./corridor-types";
import { escapeXml, parseLandXmlAlignments } from "./landxml-networks";

const metres = (mm: number) => String(Number((mm / 1000).toFixed(9)));
const ne = (p: { x: number; y: number }) => metres(p.y) + " " + metres(p.x);

/** LandXML 1.2, model-local coordinates. Preserve the analytic elements as well as the sampled finished TIN. */
export function corridorLandXml(input: CorridorDesign, generatedAt?: Date): string {
  // Keep script reads reproducible, matching the pack's network exporter. The interactive host supplies the issue time.
  const stamp = generatedAt?.toISOString() ?? "2026-01-01T00:00:00Z";
  const design = corridorDesignSchema.parse(input);
  const geometry = buildCorridor(design);
  const name = escapeXml(design.name);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="' + stamp.slice(0, 10) + '" time="' + stamp.slice(11, 19) + 'Z">',
    '<Units><Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" diameterUnit="millimeter" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>',
    '<Surfaces><Surface name="' + name + '"><Definition surfType="TIN"><Pnts>',
  ];
  let id = 0;
  for (const section of geometry.sections) {
    for (const p of section.points) xml.push('<P id="' + (++id) + '">' + ne(p) + " " + metres(p.z) + "</P>");
  }
  xml.push("</Pnts><Faces>");
  for (const { a, b, c } of geometry.faces) xml.push("<F>" + [a + 1, b + 1, c + 1].join(" ") + "</F>");
  xml.push("</Faces></Definition></Surface></Surfaces>", '<Alignments name="Corridors">',
    '<Alignment name="' + name + '" staStart="' + metres(design.startStationMm) + '" length="' + metres(geometry.lengthMm) + '"><CoordGeom>');
  for (const piece of corridorPieces(design.alignment)) {
    const start = "<Start>" + ne(piece.from) + "</Start>";
    const end = "<End>" + ne(piece.to) + "</End>";
    const length = ' length="' + metres(piece.lengthMm) + '"';
    if (piece.kind === "spiral") {
      const radius = (k: number) => k === 0 ? "INF" : metres(1000 / Math.abs(k));
      const t = piece.transition;
      xml.push('<Spiral spiType="clothoid"' + length + ' radiusStart="' + radius(t.startCurvaturePerM) +
        '" radiusEnd="' + radius(t.endCurvaturePerM) + '" rot="' + (piece.sweep > 0 ? "ccw" : "cw") + '">'
        + start + "<PI>" + ne(spiralPI(piece)) + "</PI>" + end + "</Spiral>");
      continue;
    }
    xml.push(piece.kind === "line" ? "<Line" + length + ">" + start + end + "</Line>"
      : "<Curve" + length + ' radius="' + metres(piece.radiusMm) + '" rot="' + (piece.sweep > 0 ? "ccw" : "cw") + '">'
        + start + "<Center>" + ne(piece.center) + "</Center>" + end + "</Curve>");
  }
  xml.push('</CoordGeom><Profile name="' + name + '"><ProfAlign name="' + name + '">');
  for (const p of design.profile) {
    const values = metres(p.stationMm) + " " + metres(p.elevationMm);
    xml.push(p.curveLengthMm ? '<ParaCurve length="' + metres(p.curveLengthMm) + '">' + values + "</ParaCurve>" : "<PVI>" + values + "</PVI>");
  }
  xml.push("</ProfAlign></Profile>");
  if (design.superelevation) {
    xml.push('<Feature code="MutinyBIM.Superelevation.v1"><Property label="controls-mm-pct" value="' +
      escapeXml(JSON.stringify(design.superelevation)) + '"/></Feature>');
  }
  xml.push("</Alignment></Alignments></LandXML>");
  return xml.join("\n");
}

/** Import one unambiguous, continuous centreline. Never approximate transition spirals as circular arcs. */
export function corridorFromLandXml(xml: string, defaults: CorridorDesign): CorridorDesign {
  if (xml.length > 12_000_000) throw new Error("Choose a LandXML alignment file below 12 million characters.");
  if (/<(?:\w+:)?(?:StaEquation|CircCurve|AsymParaCurve)\b/i.test(xml)) {
    throw new Error("Station equations and non-parabolic or asymmetric vertical curves are unsupported.");
  }
  const result = parseLandXmlAlignments(xml);
  if (result.problems.length) throw new Error((/<(?:\w+:)?Spiral\b/i.test(xml) ? "Spiral alignment. " : "") + result.problems[0]);
  const skipped = result.notes.find(s => s.includes("skipped"));
  if (skipped) throw new Error(skipped);
  const route = result.alignments[0];
  if (result.alignments.length !== 1 || !route || !route.coordGeom.length || route.profiles.length !== 1) {
    throw new Error("Supply one alignment with one vertical design profile.");
  }
  const alignment = route.coordGeom.map((part, i): CorridorDesign["alignment"][number] => {
    const previous = route.coordGeom[i - 1];
    if (previous && Math.hypot(previous.end.x - part.start.x, previous.end.y - part.start.y) > 1) {
      throw new Error("Gap before horizontal segment " + (i + 1) + ".");
    }
    if (part.kind === "spiral") {
      const { transition } = landXmlSpiral(part);
      return { xMm: part.start.x, yMm: part.start.y, transition };
    }
    if (part.kind === "curve") {
      const radius = (p: typeof part.start) => Math.hypot(p.x - part.center.x, p.y - part.center.y);
      if ([part.start, part.end].some(p => Math.abs(radius(p) - part.radiusMm) > 1)) throw new Error("Inconsistent circular arc radius.");
    }
    return { xMm: part.start.x, yMm: part.start.y, ...(part.kind === "curve" ? { bulge: part.bulge } : {}) };
  });
  const end = route.coordGeom.at(-1)?.end;
  const vertical = route.profiles[0];
  if (!end || !vertical) throw new Error("Missing end point or vertical profile.");
  alignment.push({ xMm: end.x, yMm: end.y });
  const profile = vertical.elements.map(p => ({
    stationMm: p.stationMm, elevationMm: p.elevationMm, ...(p.kind === "para_curve" ? { curveLengthMm: p.lengthMm } : {}),
  }));
  let superelevation: unknown;
  if (route.superelevationJson) {
    try { superelevation = JSON.parse(route.superelevationJson); }
    catch { throw new Error("Malformed LandXML superelevation controls."); }
  }
  // A new alignment cannot inherit links or station controls from the open road.
  const parsed = corridorDesignSchema.safeParse({ ...defaults, name: route.name, startStationMm: route.staStartMm, alignment, profile,
    superelevation, offsets: undefined, junction: undefined, tie: undefined, openings: undefined, kerb: undefined,
  });
  if (!parsed.success) throw new Error("Invalid LandXML design: " + parsed.error.issues[0]?.path.join("."));
  const geometry = buildCorridor(parsed.data);
  if (Math.abs(geometry.lengthMm - route.lengthMm) > 1) throw new Error("LandXML alignment length disagrees with its geometry.");
  return parsed.data;
}

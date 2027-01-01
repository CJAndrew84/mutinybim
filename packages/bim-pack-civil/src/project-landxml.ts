// SPDX-License-Identifier: Apache-2.0
import { siteOf, type ModelState, type SiteFrame } from "@permitzip/bim-kernel";
import { buildCorridor } from "./corridor-geometry";
import { alignmentDocument, readCorridorAxis } from "./corridor-landxml";
import { listCorridors } from "./corridor-model";
import { corridorDesignSchema, type CorridorDesign } from "./corridor-types";
import { gridFrame } from "./landxml-frame";
import { roadwayRef } from "./landxml";
import { axisXml, documentStart, finishedSurfaceXml, gradingSurfaceXml, offsetAxesXml, roadwayXml } from "./landxml-write";
import { listCivilNetworks, type NetworkSummary } from "./network-design";
import { projectNetworksXml } from "./project-landxml-networks";
import { readGradingSurfaces, type GradingSurface } from "./surfaces";

export { surfacesFromLandXml } from "./project-landxml-surfaces";
export { networksFromLandXml } from "./project-landxml-networks";
export { gridFrame } from "./landxml-frame";

export interface DesignLandXmlOptions {
  /** Omit for model-local coordinates. With a site, transform all geometry onto the shared grid. */
  readonly site?: SiteFrame;
  readonly projectName?: string;
  readonly surfaces?: readonly GradingSurface[];
  readonly networks?: readonly NetworkSummary[];
  readonly generatedAt?: Date;
  readonly includeOffsets?: boolean;
  readonly includeSurfaces?: boolean;
}

export interface ProjectLandXmlOptions {
  readonly coordinates?: "shared" | "local";
  readonly includeNetworks?: boolean;
  readonly generatedAt?: Date;
  readonly includeOffsets?: boolean;
  readonly includeSurfaces?: boolean;
}

function uniqueName(names: Set<string>, name: string) {
  const key = name.trim().toLowerCase();
  if (names.has(key)) throw new Error("Duplicate LandXML name “" + name + "”. Rename the conflicting alignment or surface.");
  names.add(key);
}

/** Check both the readable label and the machine reference to keep re-import unambiguous. */
function reserveRoadName(names: Set<string>, label: string) {
  uniqueName(names, label);
  if (label !== roadwayRef(label)) uniqueName(names, roadwayRef(label));
}

/** Metric LandXML 1.2 for roadways, section strings, alignments, breaklines, TINs and networks. */
export function designsLandXml(designs: readonly CorridorDesign[], options: DesignLandXmlOptions = {}): string {
  const frame = gridFrame(options.site);
  const axes: string[] = [], surfaces: string[] = [], roads: string[] = [];
  const alignmentNames = new Set<string>(), surfaceNames = new Set<string>();
  for (const item of designs) {
    const design = corridorDesignSchema.parse(item);
    reserveRoadName(alignmentNames, design.name);
    const g = buildCorridor(design);
    const road = { design, geometry: g, withSurface: options.includeSurfaces !== false };
    axes.push(axisXml(frame, design, g.lengthMm, undefined, road, design.facility ? design : undefined));
    roads.push(roadwayXml(frame, road));
    if (road.withSurface) {
      reserveRoadName(surfaceNames, design.name);
      surfaces.push(finishedSurfaceXml(frame, design, g, true));
    }
    if (options.includeOffsets !== false) {
      for (const axis of offsetAxesXml(frame, design, g)) {
        uniqueName(alignmentNames, axis.name);
        axes.push(axis.xml);
      }
    }
  }
  if (options.includeSurfaces !== false) {
    for (const terrain of options.surfaces ?? []) {
      uniqueName(surfaceNames, terrain.name);
      surfaces.push(gradingSurfaceXml(frame, terrain));
    }
  }
  const networks = projectNetworksXml(options.networks ?? [], frame);
  if (!axes.length && !surfaces.length && !networks.length) throw new Error("Apply at least one alignment, surface or network before exporting.");
  return [
    ...documentStart(options.site, options.projectName, options.generatedAt),
    ...(axes.length ? ['<Alignments name="Corridors">', ...axes, "</Alignments>"] : []),
    ...(surfaces.length ? ["<Surfaces>", ...surfaces, "</Surfaces>"] : []),
    ...(roads.length ? ["<Roadways>", ...roads, "</Roadways>"] : []),
    ...networks, "</LandXML>",
  ].join("\n");
}

export function projectLandXml(model: ModelState, options: ProjectLandXmlOptions = {}): string {
  const ground = options.includeSurfaces === false ? undefined : readGradingSurfaces(model.elements);
  if (ground?.problems.length) throw new Error(ground.problems.join(" "));
  return designsLandXml(listCorridors(model).map(r => r.design), {
    ...options, projectName: model.modelId, site: options.coordinates === "local" ? undefined : siteOf(model),
    surfaces: ground?.surfaces, networks: options.includeNetworks === false ? [] : listCivilNetworks(model),
  });
}

export interface ImportDesignOptions {
  readonly site?: SiteFrame;
  readonly alignmentName?: string;
  readonly profileName?: string;
}

export interface ImportedLandXmlDesign {
  readonly alignmentName: string;
  readonly profileName: string;
  readonly design: CorridorDesign;
}

/** Each pair is a new independent design. Return the alternatives for inspection, never silently pick the first. */
export function designsFromLandXml(xml: string, defaults: CorridorDesign, options: ImportDesignOptions = {}) {
  const result = alignmentDocument(xml, options.site);
  const notes = [...result.notes];
  if (options.site && !result.placement?.epsgCode) notes.push("No EPSG code in the file. Check the source and project grid before creating a design.");
  if (result.placement?.verticalDatum && !options.site?.crs?.verticalDatum) notes.push("Confirm the source vertical datum “" + result.placement.verticalDatum + "” before creating a design.");
  const choices: ImportedLandXmlDesign[] = [];
  const names = new Set<string>();
  const strings: string[] = [];
  for (const route of result.alignments) {
    if (options.alignmentName !== undefined && options.alignmentName !== route.name) continue;
    if (route.offsetParent && options.alignmentName === undefined) {
      strings.push(route.name);
      continue;
    }
    uniqueName(names, route.name);
    if (!route.profiles.length) notes.push(route.name + " has no ProfAlign design profile and was skipped.");
    const profiles = new Set<string>();
    for (const profile of route.profiles) {
      if (options.profileName !== undefined && options.profileName !== profile.name) continue;
      uniqueName(profiles, profile.name);
      if (choices.length >= 128) throw new Error("Select an alignment or profile by name to limit this exchange to 128 designs.");
      try {
        choices.push({ alignmentName: route.name, profileName: profile.name, design: readCorridorAxis(route, profile, defaults, options.site) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid geometry.";
        throw new Error(route.name + " / " + profile.name + " — " + message);
      }
    }
  }
  if (!choices.length) throw new Error("No matching alignment with a design profile. " + notes.join(" "));
  if (strings.length) notes.push(strings.length + " derived strings in this file. Template targets are read from the parent section feature. Use the source JSON to keep junction links.");
  if (choices.some(c => c.design.targetSources?.some(s => !s.id.startsWith("import:"))))
    notes.push("Linked template targets keep their source IDs. Check matching model elements or reselect the sources before applying.");
  return { choices, notes };
}

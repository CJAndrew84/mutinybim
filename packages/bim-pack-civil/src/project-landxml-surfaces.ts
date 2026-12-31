// SPDX-License-Identifier: Apache-2.0
import type { SiteFrame } from "@permitzip/bim-kernel";
import { qty } from "@permitzip/bim-units";
import { surfacePointsMm } from "./contours";
import { checkPlacement } from "./corridor-landxml";
import { importLandXml } from "./landxml";
import { gridFrame } from "./landxml-frame";
import { documentStart, gradingSurfaceXml } from "./landxml-write";
import type { GradingSurface } from "./surfaces";

/** Convert TIN points into a one-surface local document accepted by the existing grading command. */
export function surfacesFromLandXml(xml: string, site?: SiteFrame) {
  if (xml.length > 12_000_000) throw new Error("Choose a smaller LandXML terrain file.");
  const result = importLandXml(xml);
  checkPlacement(result.placement, site);
  if (result.problems.length) throw new Error(result.problems.join(" "));
  const frame = gridFrame(site);
  const surfaces = result.surfaces.map(s => {
    const points = surfacePointsMm(s).map((p, i) => {
      const local = frame.toLocal({ x: p.x / 1000, y: p.y / 1000, z: p.z / 1000 });
      return { id: String(i + 1), easting: qty("length", local.x, "mm"), northing: qty("length", local.y, "mm"), elevation: qty("length", local.z, "mm") };
    });
    const ground: GradingSurface = { ...s, points, linearUnit: "mm", sourceLinearUnit: "millimeter" };
    const landXml = [...documentStart(), "<Surfaces>", gradingSurfaceXml(gridFrame(), ground), "</Surfaces></LandXML>"].join("\n");
    return { name: s.name, role: s.role, faceCount: s.faces.length, landXml };
  });
  return { surfaces, notes: result.notes };
}

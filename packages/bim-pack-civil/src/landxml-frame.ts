// SPDX-License-Identifier: Apache-2.0
import { siteMapConversion, DEFAULT_SITE, type SiteFrame, type SitePoint } from "@permitzip/bim-kernel";

/**
 * One similarity transform for IFC, project LandXML and survey exchange.
 * Local points are model millimetres. Grid points are E, N and height in metres.
 * No CRS reprojection. The IFC scale acts on distances from the internal origin,
 * including vertical distances, and never on the shared origin's translation.
 */
export function gridFrame(site: SiteFrame = DEFAULT_SITE) {
  const { eastings, northings, orthogonalHeight, xAxisAbscissa: c, xAxisOrdinate: s, scale } = siteMapConversion(site);
  if (!(scale > 0) || ![c, s, eastings, northings, orthogonalHeight, scale].every(Number.isFinite)) {
    throw new Error("Check the project grid scale, rotation and origin before exchange.");
  }
  return {
    scale, rotationDeg: site.trueNorthDeg,
    toGrid({ x, y, z }: SitePoint): SitePoint {
      return {
        x: eastings + (c * x - s * y) * scale / 1000,
        y: northings + (s * x + c * y) * scale / 1000,
        z: orthogonalHeight + z * scale / 1000,
      };
    },
    toLocal({ x, y, z }: SitePoint): SitePoint {
      const dx = x - eastings, dy = y - northings;
      return {
        x: (c * dx + s * dy) * 1000 / scale,
        y: (c * dy - s * dx) * 1000 / scale,
        z: (z - orthogonalHeight) * 1000 / scale,
      };
    },
  };
}

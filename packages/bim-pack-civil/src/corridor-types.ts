import { z } from "zod";

/** World X east, Y north and Z above project zero, all in mm. Positive offsets are left looking ahead. */
export interface CorridorDesign {
  readonly name: string;
  readonly startStationMm: number;
  /** Bulge on the outgoing segment is tan(signed sweep / 4), positive anticlockwise. */
  readonly alignment: readonly { readonly xMm: number; readonly yMm: number; readonly bulge?: number }[];
  /** Absolute chainages and PVI elevations. Curve lengths define symmetric vertical parabolas. */
  readonly profile: readonly { readonly stationMm: number; readonly elevationMm: number; readonly curveLengthMm?: number }[];
  readonly intervalMm: number;
  readonly template: readonly { readonly offsetMm: number; readonly deltaMm: number }[];
  /** Each side scales in offset and height. Interpolate by chainage and hold outside the control range. */
  readonly widths?: readonly { readonly stationMm: number; readonly leftMm: number; readonly rightMm: number }[];
  /** Optional fixed section ray toward the left, anticlockwise from world +X in degrees. */
  readonly sectionDirectionDeg?: number;
  /** Constant vertical thickness from finished surface to formation. */
  readonly depthMm: number;
}

const coordinate = z.number().min(-1e10).max(1e10);
const halfWidth = z.number().min(1).max(1e6);
export const corridorDesignSchema: z.ZodType<CorridorDesign> = z.strictObject({
  name: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f]+$/u, "Use a single-line corridor name."),
  startStationMm: coordinate,
  alignment: z.array(z.strictObject({ xMm: coordinate, yMm: coordinate, bulge: z.number().min(-10).max(10).optional() })).min(2).max(500),
  profile: z.array(z.strictObject({
    stationMm: coordinate, elevationMm: coordinate, curveLengthMm: z.number().min(0).max(1e8).optional(),
  })).min(2).max(500),
  intervalMm: z.number().min(1).max(1e7),
  template: z.array(z.strictObject({
    offsetMm: z.number().min(-1e6).max(1e6), deltaMm: z.number().min(-1e6).max(1e6),
  })).min(3).max(64),
  widths: z.array(z.strictObject({ stationMm: coordinate, leftMm: halfWidth, rightMm: halfWidth })).min(1).max(500).optional(),
  sectionDirectionDeg: z.number().min(-360).max(360).optional(),
  depthMm: z.number().min(1).max(1e5),
});

export interface CorridorSection {
  readonly stationMm: number;
  readonly directionDeg: number;
  readonly gradePct: number;
  /** Signed offset along the actual section, including taper and any mitre extension. */
  readonly points: readonly { readonly x: number; readonly y: number; readonly z: number; readonly offsetMm: number }[];
}

export interface CorridorGeometry {
  readonly lengthMm: number;
  readonly planAreaM2: number;
  readonly surfaceAreaM2: number;
  readonly volumeM3: number;
  readonly sections: readonly CorridorSection[];
  readonly faces: readonly { readonly a: number; readonly b: number; readonly c: number }[];
}

export interface CorridorReport extends CorridorGeometry {
  readonly earthwork?: {
    readonly cutM3: number;
    readonly fillM3: number;
    readonly overlapM2: number;
    readonly issues: readonly string[];
  };
  readonly groundMm?: readonly (readonly (number | null)[])[];
}

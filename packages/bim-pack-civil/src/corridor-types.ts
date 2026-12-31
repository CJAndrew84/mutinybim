import { assemblyDefinitionsSchema, assemblyPlacementsSchema, type AssemblyDefinition, type AssemblyPlacement } from "./assembly-types";
import { roadAssetSchema, type RoadAsset } from "./road-assets-rules";
import { kerbReturnDesignSchema, type KerbReturnDesign } from "./kerb-return";
import { z } from "zod";

/** World X east, Y north and Z above project zero, all in mm. Positive offsets are left looking ahead. */
export interface TemplateTarget {
  /** Name of a signed offset alignment on this corridor. */
  readonly horizontal?: string;
  /** Elevations in model coordinates or signed heights above the design profile. */
  readonly vertical?: {
    readonly mode: "relative" | "absolute";
    readonly controls: readonly { readonly stationMm: number; readonly levelMm: number }[];
  };
}

export interface CorridorDesign {
  readonly name: string;
  readonly startStationMm: number;
  /** Bulge on the outgoing segment is tan(signed sweep / 4), positive anticlockwise. */
  readonly alignment: readonly { readonly xMm: number; readonly yMm: number; readonly bulge?: number; readonly transition?: { readonly lengthMm: number; readonly startCurvaturePerM: number; readonly endCurvaturePerM: number } }[];
  /** Absolute chainages and PVI elevations. Curve lengths define symmetric vertical parabolas. */
  readonly profile: readonly { readonly stationMm: number; readonly elevationMm: number; readonly curveLengthMm?: number }[];
  readonly intervalMm: number;
  readonly template: readonly { readonly offsetMm: number; readonly deltaMm: number; readonly target?: TemplateTarget }[];
  /** Each side scales in offset and height. Interpolate by chainage and hold outside the control range. */
  readonly widths?: readonly { readonly stationMm: number; readonly leftMm: number; readonly rightMm: number }[];
  /** Optional fixed section ray toward the left, anticlockwise from world +X in degrees. */
  readonly sectionDirectionDeg?: number;
  /** Signed offsets are positive to the left. The optional legacy edge link is
   * retained for reopening older models. Author new targets on template vertices. */
  readonly offsets?: readonly { readonly name: string; readonly pointControl?: "left" | "right"; readonly controls: readonly { readonly stationMm: number; readonly offsetMm: number }[] }[];
  readonly kerb?: { readonly widthMm: number; readonly upstandMm: number };
  /** The side road starts at the mainline axis. Radii are relative to travel along the side road. */
  readonly junction?: {
    readonly mainId: string; readonly stationMm: number; readonly side: "left" | "right";
    readonly leftRadiusMm: number; readonly rightRadiusMm: number;
    readonly leftReturn?: KerbReturnDesign; readonly rightReturn?: KerbReturnDesign;
  };
  /** Solved by the corridor command. These cached values keep a detached solid reproducible. */
  readonly tie?: { readonly mainKerb?: CorridorDesign["kerb"]; readonly setbackMm: number; readonly grade: number; readonly backGrade?: number; readonly aheadGrade?: number; readonly levelMm: number };
  readonly openings?: readonly { readonly side: "left" | "right"; readonly fromMm: number; readonly toMm: number; readonly stationMm?: number }[];

  readonly superelevation?: readonly { readonly stationMm: number; readonly leftPct: number; readonly rightPct: number }[];
  readonly criteria?: {
    readonly minRadiusMm: number; readonly maxGradePct: number; readonly minCrestK: number; readonly minSagK: number;
    readonly maxCrossfallPct: number; readonly maxRunoffPct: number; readonly maxKinkDeg: number;
    /** Kerb return radius is independent of centreline radius. Taper = 100 × |change in half width| / run. */
    readonly minReturnRadiusMm?: number; readonly maxLeftTaperPct?: number; readonly maxRightTaperPct?: number;
  };
  readonly assemblyLibrary?: readonly AssemblyDefinition[];
  readonly assemblies?: readonly AssemblyPlacement[];
  readonly assets?: readonly RoadAsset[];
  /** Constant vertical thickness from finished surface to formation. */
  readonly depthMm: number;
}

const coordinate = z.number().min(-1e10).max(1e10);
const templateTarget = z.strictObject({
  horizontal: z.string().trim().min(1).max(80).optional(),
  vertical: z.strictObject({
    mode: z.enum(["relative", "absolute"]),
    controls: z.array(z.strictObject({ stationMm: coordinate, levelMm: coordinate })).min(1).max(500),
  }).optional(),
}).refine(t => !!(t.horizontal || t.vertical), "Choose at least one template target.");
const kerb = z.strictObject({ widthMm: z.number().min(1).max(2000), upstandMm: z.number().min(1).max(2000) });
const halfWidth = z.number().min(1).max(1e6);
export const corridorDesignSchema: z.ZodType<CorridorDesign> = z.strictObject({
  name: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f]+$/u, "Use a single-line corridor name."),
  startStationMm: coordinate,
  alignment: z.array(z.strictObject({ xMm: coordinate, yMm: coordinate, bulge: z.number().min(-10).max(10).optional(),
    transition: z.strictObject({ lengthMm: z.number().positive().max(1e8), startCurvaturePerM: z.number().min(-1000).max(1000),
      endCurvaturePerM: z.number().min(-1000).max(1000) }).optional() })).min(2).max(500),
  profile: z.array(z.strictObject({
    stationMm: coordinate, elevationMm: coordinate, curveLengthMm: z.number().min(0).max(1e8).optional(),
  })).min(2).max(500),
  intervalMm: z.number().min(1).max(1e7),
  template: z.array(z.strictObject({
    offsetMm: z.number().min(-1e6).max(1e6), deltaMm: z.number().min(-1e6).max(1e6), target: templateTarget.optional(),
  })).min(3).max(64),
  widths: z.array(z.strictObject({ stationMm: coordinate, leftMm: halfWidth, rightMm: halfWidth })).min(1).max(500).optional(),
  sectionDirectionDeg: z.number().min(-360).max(360).optional(),
  superelevation: z.array(z.strictObject({ stationMm: coordinate, leftPct: z.number().min(-100).max(100), rightPct: z.number().min(-100).max(100) })).min(1).max(500).optional(),
  criteria: z.strictObject({
    minRadiusMm: z.number().nonnegative(), maxGradePct: z.number().nonnegative(), minCrestK: z.number().nonnegative(), minSagK: z.number().nonnegative(),
    maxCrossfallPct: z.number().nonnegative(), maxRunoffPct: z.number().nonnegative(), maxKinkDeg: z.number().nonnegative(),
    minReturnRadiusMm: z.number().nonnegative().optional(), maxLeftTaperPct: z.number().nonnegative().optional(),
    maxRightTaperPct: z.number().nonnegative().optional(),
  }).optional(),
  offsets: z.array(z.strictObject({ name: z.string().trim().min(1).max(80), pointControl: z.enum(["left", "right"]).optional(), controls: z.array(z.strictObject({
    stationMm: coordinate, offsetMm: z.number().min(-1e6).max(1e6),
  })).min(1).max(500) })).max(40).optional(),
  kerb: kerb.optional(),
  junction: z.strictObject({ mainId: z.string().min(1).max(120), side: z.enum(["left", "right"]), stationMm: coordinate,
    leftRadiusMm: z.number().min(100).max(1e6), rightRadiusMm: z.number().min(100).max(1e6),
    leftReturn: kerbReturnDesignSchema.optional(), rightReturn: kerbReturnDesignSchema.optional(),
  }).optional(),
  tie: z.strictObject({ mainKerb: kerb.optional(), setbackMm: halfWidth, grade: z.number(), backGrade: z.number().optional(), aheadGrade: z.number().optional(), levelMm: coordinate }).optional(),
  openings: z.array(z.strictObject({ side: z.enum(["left", "right"]), fromMm: coordinate, toMm: coordinate, stationMm: coordinate.optional() })).max(500).optional(),
  assemblyLibrary: assemblyDefinitionsSchema.optional(),
  assemblies: assemblyPlacementsSchema.optional(),
  assets: z.array(roadAssetSchema).max(256).optional(),
  depthMm: z.number().min(1).max(1e5),
});

export interface CorridorSection {
  /** Authored alignment and profile position when the surface has template targets. */
  readonly axis?: { readonly x: number; readonly y: number; readonly z: number };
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
  readonly axisGroundMm?: readonly (number | null)[];
  readonly groundMm?: readonly (readonly (number | null)[])[];
}

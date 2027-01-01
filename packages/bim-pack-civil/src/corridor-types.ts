import { assemblyDefinitionsSchema, assemblyPlacementsSchema, type AssemblyDefinition, type AssemblyPlacement } from "./assembly-types";
import { roadAssetSchema, type RoadAsset } from "./road-assets-rules";
import { kerbReturnDesignSchema, type KerbReturnDesign } from "./kerb-return";
import { z } from "zod";

export type TargetLink = {
  readonly kind: "alignment" | "terrain" | "string";
  readonly id: string;
  /** Signed left offset for plan or upward increment for height. */
  readonly adjustMm?: number;
};
type XYZ = { readonly x: number; readonly y: number; readonly z: number };
/** Referenced records are materialised for drawing a detached solid. The
 * command resolves them again from their IDs. Only import: data is authored. */
export type TargetSource = { readonly id: string; readonly name: string } & (
  | { readonly kind: "alignment"; readonly startStationMm: number;
      readonly alignment: CorridorDesign["alignment"]; readonly profile: CorridorDesign["profile"] }
  | { readonly kind: "string"; readonly points: readonly XYZ[] }
  | { readonly kind: "terrain"; readonly points: readonly XYZ[];
      readonly faces: readonly { readonly a: number; readonly b: number; readonly c: number }[] }
);

/** World X east, Y north and Z above project zero, all in mm. Positive offsets are left looking ahead. */
export interface TemplateTarget {
  readonly horizontalSource?: TargetLink;
  readonly verticalSource?: TargetLink;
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
  /** Facility type for concept formation and IFC4.3 spatial grouping. Defaults to road for earlier models. */
  readonly facility?: "road" | "rail";
  readonly startStationMm: number;
  /** Bulge on the outgoing segment is tan(signed sweep / 4), positive anticlockwise. */
  readonly alignment: readonly { readonly xMm: number; readonly yMm: number; readonly bulge?: number; readonly transition?: { readonly lengthMm: number; readonly startCurvaturePerM: number; readonly endCurvaturePerM: number } }[];
  /** Absolute chainages and PVI elevations. Curve lengths define symmetric vertical parabolas. */
  readonly profile: readonly { readonly stationMm: number; readonly elevationMm: number; readonly curveLengthMm?: number }[];
  readonly intervalMm: number;
  readonly targetSources?: readonly TargetSource[];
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
const alignmentSchema = z.array(z.strictObject({ xMm: coordinate, yMm: coordinate, bulge: z.number().min(-10).max(10).optional(),
    transition: z.strictObject({ lengthMm: z.number().positive().max(1e8), startCurvaturePerM: z.number().min(-1000).max(1000),
      endCurvaturePerM: z.number().min(-1000).max(1000) }).optional() })).min(2).max(500);
const profileSchema = z.array(z.strictObject({
    stationMm: coordinate, elevationMm: coordinate, curveLengthMm: z.number().min(0).max(1e8).optional(),
  })).min(2).max(500);
const label = z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f]+$/u);
const sourceId = z.string().trim().min(1).max(260).regex(/^[^\u0000-\u001f]+$/u);
const identity = { id: sourceId, name: label };
const xyz = z.strictObject({ x: coordinate, y: coordinate, z: coordinate });
const corner = z.number().int().nonnegative().max(4095);
export const targetLinkSchema = z.strictObject({
  kind: z.enum(["alignment", "terrain", "string"]), id: sourceId, adjustMm: z.number().min(-1e6).max(1e6).optional(),
});
export const targetSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...identity, kind: z.literal("alignment"), startStationMm: coordinate, alignment: alignmentSchema, profile: profileSchema }),
  z.strictObject({ ...identity, kind: z.literal("string"), points: z.array(xyz).min(2).max(4096) }),
  z.strictObject({ ...identity, kind: z.literal("terrain"), points: z.array(xyz).min(3).max(4096),
    faces: z.array(z.strictObject({ a: corner, b: corner, c: corner })).min(1).max(8000) }),
]).superRefine((source, ctx) => {
  if (source.id.startsWith("import:") && source.kind === "alignment")
    ctx.addIssue({ code: "custom", message: "Select an existing alignment." });
  if (source.kind === "terrain" && source.faces.some(({ a, b, c }) => {
    const p = source.points[a], q = source.points[b], r = source.points[c];
    return !p || !q || !r || Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) < 1e-6;
  })) ctx.addIssue({ code: "custom", message: "Check the terrain triangle indices and plan areas." });
  if (source.kind === "string" && source.points.some((p, i) => {
    const prev = source.points[i - 1];
    return prev && p.x === prev.x && p.y === prev.y;
  })) ctx.addIssue({ code: "custom", message: "Remove consecutive points at the same plan location." });
});
const templateTarget = z.strictObject({
  horizontalSource: targetLinkSchema.optional(), verticalSource: targetLinkSchema.optional(),
  horizontal: z.string().trim().min(1).max(80).optional(),
  vertical: z.strictObject({
    mode: z.enum(["relative", "absolute"]),
    controls: z.array(z.strictObject({ stationMm: coordinate, levelMm: coordinate })).min(1).max(500),
  }).optional(),
}).refine(t => !!(t.horizontal || t.vertical || t.horizontalSource || t.verticalSource), "Choose at least one template target.")
  .refine(t => !(t.horizontal && t.horizontalSource || t.vertical && t.verticalSource), "Choose one target per direction.")
  .refine(t => t.horizontalSource?.kind !== "terrain", "A terrain supplies elevation only.");
const kerb = z.strictObject({ widthMm: z.number().min(1).max(2000), upstandMm: z.number().min(1).max(2000) });
const halfWidth = z.number().min(1).max(1e6);
export const corridorDesignSchema: z.ZodType<CorridorDesign> = z.strictObject({
  name: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f]+$/u, "Use a single-line corridor name."),
  facility: z.enum(["road", "rail"]).optional(),
  startStationMm: coordinate,
  alignment: alignmentSchema,
  profile: profileSchema,
  targetSources: z.array(targetSourceSchema).max(16).refine(items =>
    new Set(items.map(s => s.id)).size === items.length, "Duplicate target source ID.").optional(),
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

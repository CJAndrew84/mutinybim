// SPDX-License-Identifier: Apache-2.0
import type { PackCommand } from "@permitzip/bim-kernel";
import { measureIn, type Measure } from "@permitzip/bim-units";
import { ScriptRunError, type ScriptContext } from "./context";
import type { PlanPoint } from "./kit-building";
import { onCompleteWorking } from "./working";
import { levelOf } from "./levels";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";
import { refuseExtraUnit } from "./length-option";

/** `civil.alignment`, `civil.road`, `civil.junction` and what they read back: commands and reads of the civil add-on, in lengths. */

export type RoadStripUse = "lane" | "shoulder" | "parking" | "cycle_lane" | "median" | "gutter" | "curb" | "sidewalk" | "verge";

/** One strip as it is now. A figure is null when it can't be read, never zero. */
export interface RoadStripQuantity {
  readonly elementId: string; readonly name: string; readonly use: RoadStripUse; readonly side: "left" | "right";
  readonly widthMm: number;
  /** % down away from the centreline. */
  readonly fallPct: number;
  readonly materialId: string | null; readonly materialName: string | null;
  /** Along the strip's middle, in plan. */
  readonly lengthM: number | null;
  readonly areaM2: number | null;
  readonly depthMm: number | null;
  readonly volumeM3: number | null;
}
/** One point across a road. Offsets are + left of travel. near is the edge next to the centreline. */
export interface RoadSectionPoint {
  readonly offsetMm: number; readonly elevationMm: number; readonly x: number; readonly y: number;
  readonly elementId: string; readonly edge: "near" | "far";
}
export interface RoadReport {
  readonly roadId: string; readonly name: string; readonly alignmentId: string;
  readonly fromStationMm: number | null; readonly toStationMm: number | null;
  /** Along the centreline, in plan. */
  readonly lengthM: number | null;
  /** From the far left to the far right. */
  readonly strips: readonly RoadStripQuantity[];
  readonly sections: readonly { readonly stationMm: number; readonly station: string; readonly points: readonly RoadSectionPoint[] }[];
  readonly problems: readonly {
    readonly problem: "not_drawn" | "gap" | "overlap" | "uneven_ends" | "runs_over_itself" | "no_profile" | "profile_short" | "no_material" | "unknown_material" | "no_depth";
    readonly elementIds: readonly string[]; readonly message: string;
  }[];
  readonly notChecked: readonly string[];
}

/** One centreline, for `civil.alignment`. */
export interface AlignmentSpec {
  /** With an existing id, edit that axis on the same level. Requires reads.all. Omitted profile and start station are retained. */
  readonly replace?: boolean;
  readonly name: string;
  readonly id?: string;
  readonly level: string;
  /** At a rounded corner, transitionLength is the length of each entry and exit clothoid. */
  readonly points: readonly (PlanPoint & { readonly radius?: Measure; readonly transitionLength?: Measure })[];
  /** Station of the first point. Default 0. */
  readonly startStation?: Measure;
  /** Tangent intersections above the level. Optional symmetric parabolic curve length at interior points. */
  readonly profile?: readonly { readonly station: Measure; readonly elevation: Measure; readonly curveLength?: Measure }[];
}

/** One strip of a road, for `civil.road`. */
export interface RoadStripSpec {
  readonly use: RoadStripUse;
  readonly width: Measure;
  readonly name?: string;
  /** % down away from the centreline. Negative rises. Default 0. */
  readonly fall?: number;
  /** Step up at the near edge, such as a curb face. Negative steps down. Default 0. */
  readonly step?: Measure;
  /** Thickness, measured straight down. Without it the strip has no volume. */
  readonly depth?: Measure;
  readonly material?: string;
}

/** One road along a centreline, for `civil.road`. Strips are listed outward from the centreline. */
export interface RoadSpec {
  readonly alignment: string;
  readonly name: string;
  readonly id?: string;
  /** The same strips on both sides. Give this, or `left` and `right`. */
  readonly both?: readonly RoadStripSpec[];
  readonly left?: readonly RoadStripSpec[];
  readonly right?: readonly RoadStripSpec[];
  /** Stations the road runs between. Default: the whole centreline. */
  readonly from?: Measure;
  readonly to?: Measure;
  /** Change the strips of a road with this id. Default false: an existing road is refused. */
  readonly replace?: boolean;
}

/** `civil.roadReport`: a road's id, and stations to cut a section at. */
export interface RoadReportSpec {
  readonly road: string;
  readonly stations?: readonly Measure[];
}

/** A road against a ground surface, for `civil.roadGround`. */
export interface RoadGroundSpec {
  readonly road: string;
  /** A grading surface's id. */
  readonly ground: string;
  /** Compare the underside of the road's layers, or its finished top. Default: underside. */
  readonly at?: "underside" | "finish";
  /** Side slopes from the road's edges, as the run for a rise of 1. Default: none, so only the ground under the road counts. */
  readonly slopes?: { readonly cut: number; readonly fill: number; readonly maxDistance: Measure };
  /** Spacing of the sections. Default: 10 m, or 25 ft. */
  readonly every?: Measure;
}

/** `civil.gradeRoad`: the same question, and the surface to make from it. */
export interface GradeRoadSpec extends RoadGroundSpec {
  readonly name: string;
  readonly id?: string;
  /** Grade a surface this made before again, with the same id. Default false: an existing one is refused. */
  readonly replace?: boolean;
}

export interface RoadGroundSide {
  readonly edgeMm: number; readonly mode: "cut" | "fill" | "level" | "none";
  /** From the road's edge to where the slope meets the ground, in plan. Null when it doesn't, or there is no slope. */
  readonly reachMm: number | null;
  readonly landingMm: number | null;
}
export interface RoadGroundReport {
  readonly roadId: string; readonly name: string; readonly groundId: string; readonly groundName: string; readonly at: "underside" | "finish"; readonly everyMm: number;
  /** groundMm, cutM2 and fillM2 are null where the ground surface doesn't reach. */
  readonly stations: readonly { readonly stationMm: number; readonly station: string; readonly finishMm: number; readonly groundMm: number | null; readonly cutM2: number | null; readonly fillM2: number | null; readonly left: RoadGroundSide; readonly right: RoadGroundSide }[];
  /** Null when any of the road can't be compared. */
  readonly cutM3: number | null;
  readonly fillM3: number | null;
  readonly notCompared: readonly { readonly fromStationMm: number; readonly toStationMm: number; readonly why: "no_ground" | "no_landing" | "folded"; readonly message: string }[];
  /** Surfaces graded from this road, and whether each still fits the road and ground. */
  readonly surfaces: readonly { readonly surfaceId: string; readonly name: string; readonly fits: boolean; readonly message: string }[];
  readonly notChecked: readonly string[];
}

const GROUND_KEYS = knownOptionKeys<RoadGroundSpec>({ road: true, ground: true, at: true, slopes: true, every: true });
const GRADE_KEYS = knownOptionKeys<GradeRoadSpec>({ road: true, ground: true, at: true, slopes: true, every: true, name: true, id: true, replace: true });
const SLOPE_KEYS = knownOptionKeys<NonNullable<RoadGroundSpec["slopes"]>>({ cut: true, fill: true, maxDistance: true });
/** Where a side road ends on a through road, for `civil.junction`. */
export interface JunctionSpec {
  readonly name: string;
  readonly id?: string;
  /** The road that runs on. Its lanes aren't touched. */
  readonly through: string;
  /** The road that ends. Its centreline runs to the through road's. */
  readonly side: string;
  /** Which end of the side road is at the junction. Default: the nearer one. */
  readonly end?: "start" | "end";
  /** Radius of the lane edge at each corner, or one for each, looking from the side road toward the through road. */
  readonly radius: Measure | { readonly left: Measure; readonly right: Measure };
  /** From the through tangent to the side tangent. Optional exit radius creates two tangent arcs.
   * Split is the entry share of the turn (1 to 99%, default 50). Lift is measured vertically from
   * the chord at half length. Depth overrides only the kerb strip, measured down from its top. */
  readonly leftReturn?: {
    readonly exitRadius?: Measure; readonly splitPct?: number; readonly lift?: Measure; readonly depth?: Measure;
    /** Entry and exit taper lengths are percentages of arc length. Omit depth above when using an assembly. */
    readonly assembly?: { readonly inPct: number; readonly outPct: number; readonly kerbWidth?: Measure; readonly upstand?: Measure; readonly depth?: Measure; readonly footwayWidth?: Measure };
  };
  readonly rightReturn?: JunctionSpec["leftReturn"];
  /** The mouth's paving. Default: the side road's lane beside its centreline. */
  readonly depth?: Measure;
  readonly material?: string;
  /** Change the junction with this id. Default false: an existing one is refused. */
  readonly replace?: boolean;
}

/** One element of a junction. A figure is null when it can't be read, never zero. */
export interface RoadJunctionPart {
  readonly elementId: string; readonly name: string; readonly corner: "left" | "right" | null; readonly use: RoadStripUse | "mouth";
  readonly materialId: string | null; readonly materialName: string | null;
  readonly areaM2: number | null; readonly depthMm: number | null; readonly volumeM3: number | null;
}
export interface RoadJunctionReport {
  readonly junctionId: string; readonly name: string; readonly throughRoadId: string; readonly sideRoadId: string; readonly sideEnd: "start" | "end";
  /** Where the centrelines meet. Null, like the figures below, when the junction can't be worked out. */
  readonly at: { readonly x: number; readonly y: number } | null;
  readonly throughStationMm: number | null;
  /** Station where the side road's lanes stop. */
  readonly mouthStationMm: number | null;
  /** 90 when square. */
  readonly angleDeg: number | null;
  /** From the through road's lane edge into the side road, + up. */
  readonly mouthGradePct: number | null;
  readonly corners: readonly {
    readonly corner: "left" | "right"; readonly radiusMm: number; readonly throughStationMm: number; readonly sideStationMm: number;
    readonly exitRadiusMm?: number; readonly splitPct?: number; readonly liftMm?: number; readonly depthMm?: number; readonly assembly?: { readonly inPct: number; readonly outPct: number; readonly kerbWidthMm?: number; readonly upstandMm?: number; readonly depthMm?: number; readonly footwayWidthMm?: number };
    readonly lengthMm: number; readonly turnDeg: number; readonly startElevationMm: number; readonly endElevationMm: number;
  }[];
  readonly parts: readonly RoadJunctionPart[];
  readonly problems: readonly string[];
  readonly notChecked: readonly string[];
}

/** How the roads in a model join. */
export interface RoadNetwork {
  readonly nodes: readonly { readonly nodeId: string; readonly kind: "junction" | "end"; readonly name: string; readonly x: number; readonly y: number; readonly roadIds: readonly string[] }[];
  /** One stretch by station. For a corridor use corridorId to find its record. Otherwise roadId identifies native strips. */
  readonly edges: readonly { readonly edgeId: string; readonly roadId: string; readonly corridorId?: string; readonly name: string; readonly fromNode: string; readonly toNode: string; readonly fromStationMm: number; readonly toStationMm: number; readonly lengthM: number }[];
  /** Roads that touch or cross in plan with no junction between them. */
  readonly unjoined: readonly { readonly roadIds: readonly [string, string]; readonly x: number; readonly y: number; readonly message: string }[];
  readonly notRead: readonly { readonly id: string; readonly message: string }[];
}

const JUNCTION_KEYS = knownOptionKeys<JunctionSpec>({ name: true, id: true, through: true, side: true, end: true, radius: true, leftReturn: true, rightReturn: true, depth: true, material: true, replace: true });
const RETURN_KEYS = knownOptionKeys<NonNullable<JunctionSpec["leftReturn"]>>({ exitRadius: true, splitPct: true, lift: true, depth: true, assembly: true });
const TAPER_KEYS = knownOptionKeys<NonNullable<NonNullable<JunctionSpec["leftReturn"]>["assembly"]>>({
  inPct: true, outPct: true, kerbWidth: true, upstand: true, depth: true, footwayWidth: true,
});
const RADIUS_KEYS = knownOptionKeys<{ readonly left: Measure; readonly right: Measure }>({ left: true, right: true });
const ALIGNMENT_KEYS = knownOptionKeys<AlignmentSpec>({ replace: true, name: true, id: true, level: true, points: true, startStation: true, profile: true });
const POINT_KEYS = knownOptionKeys<AlignmentSpec["points"][number]>({ x: true, y: true, radius: true, transitionLength: true });
const PROFILE_KEYS = knownOptionKeys<NonNullable<AlignmentSpec["profile"]>[number]>({ station: true, elevation: true, curveLength: true });
const ROAD_KEYS = knownOptionKeys<RoadSpec>({ alignment: true, name: true, id: true, both: true, left: true, right: true, from: true, to: true, replace: true });
const STRIP_KEYS = knownOptionKeys<RoadStripSpec>({ use: true, width: true, name: true, fall: true, step: true, depth: true, material: true });
const REPORT_KEYS = knownOptionKeys<RoadReportSpec>({ road: true, stations: true });

function mm(value: Measure, what: string): number {
  if (value?.kind !== "length") throw new ScriptRunError(`${what} must be a length, such as units.m(3.5).`);
  refuseExtraUnit(value, what);
  return measureIn(value, "mm");
}

export function drawAlignment(ctx: ScriptContext, spec: AlignmentSpec): string {
  const helper = "civil.alignment";
  assertKnownOptions(spec, ALIGNMENT_KEYS, helper);
  if (spec.replace !== undefined && typeof spec.replace !== "boolean") throw new ScriptRunError("civil.alignment: replace must be true or false.");
  if (spec.replace && !spec.id) throw new ScriptRunError("civil.alignment: give the id of the alignment to replace.");
  const id = spec.id ?? ctx.id("align");
  const levelId = levelOf(ctx, spec.level);
  const geometry = {
    name: spec.name,
    points: spec.points.map((p, i) => {
      assertKnownOptions(p, POINT_KEYS, `${helper} point ${i + 1}`);
      return {
        x: mm(p.x, `${helper}: point ${i + 1} x`), y: mm(p.y, `${helper}: point ${i + 1} y`),
        ...(p.radius !== undefined ? { radiusMm: mm(p.radius, `${helper}: point ${i + 1} radius`) } : {}),
        ...(p.transitionLength !== undefined ? { transitionLengthMm: mm(p.transitionLength, `${helper}: point ${i + 1} transitionLength`) } : {}),
      };
    }),
    ...(spec.startStation ? { startStationMm: mm(spec.startStation, `${helper}: startStation`) } : {}),
    ...(spec.profile ? {
      profile: spec.profile.map((p, i) => {
        assertKnownOptions(p, PROFILE_KEYS, `${helper} profile point ${i + 1}`);
        return {
          stationMm: mm(p.station, `${helper}: profile station ${i + 1}`), elevationMm: mm(p.elevation, `${helper}: profile elevation ${i + 1}`),
          ...(p.curveLength !== undefined ? { curveLengthMm: mm(p.curveLength, `${helper}: profile curveLength ${i + 1}`) } : {}),
        };
      }),
    } : {}),
  };
  if (spec.replace) {
    const edit = onCompleteWorking(ctx, helper, model => {
      const axis = model.elements[id];
      if (axis?.kind !== "component" || axis.placement?.kind !== "path" || axis.placement.levelId !== levelId)
        throw new ScriptRunError("civil.alignment: choose an existing alignment on its current level.");
      return {
        ...geometry, type: "civil.edit_alignment", alignmentId: id, expectedRevision: model.revision,
        startStationMm: geometry.startStationMm ?? axis.placement.startStationMm ?? 0,
        profile: geometry.profile ?? axis.placement.profile?.map(p => ({ ...p })) ?? [],
      } as PackCommand;
    });
    ctx.edit(edit);
  } else {
    ctx.edit({ type: "civil.create_alignment", id, levelId, ...geometry } as PackCommand);
  }
  return id;
}

export function layRoad(ctx: ScriptContext, spec: RoadSpec): string {
  const helper = "civil.road";
  assertKnownOptions(spec, ROAD_KEYS, helper);
  if (spec.both && (spec.left || spec.right)) throw new ScriptRunError(`${helper}: give both, or left and right.`);
  const strips = (all: readonly RoadStripSpec[] | undefined, side: string) => (all ?? []).map((s, i) => {
    const what = `${helper}: ${side} strip ${i + 1}`;
    assertKnownOptions(s, STRIP_KEYS, what);
    return {
      use: s.use, widthMm: mm(s.width, `${what} width`),
      ...(s.name !== undefined ? { name: s.name } : {}), ...(s.fall !== undefined ? { fallPct: s.fall } : {}),
      ...(s.step ? { stepMm: mm(s.step, `${what} step`) } : {}), ...(s.depth ? { depthMm: mm(s.depth, `${what} depth`) } : {}),
      ...(s.material !== undefined ? { materialId: s.material } : {}),
    };
  });
  const roadId = spec.id ?? ctx.id("road");
  ctx.edit({
    type: "civil.layout_road", roadId, name: spec.name, alignmentId: spec.alignment,
    left: strips(spec.both ?? spec.left, "left"), right: strips(spec.both ?? spec.right, "right"),
    ...(spec.from ? { fromStationMm: mm(spec.from, `${helper}: from`) } : {}), ...(spec.to ? { toStationMm: mm(spec.to, `${helper}: to`) } : {}),
    ...(spec.replace !== undefined ? { replace: spec.replace } : {}),
  } as PackCommand);
  return roadId;
}

export function reportRoad(ctx: ScriptContext, spec: RoadReportSpec): RoadReport {
  const helper = "civil.roadReport";
  assertKnownOptions(spec, REPORT_KEYS, helper);
  const stationsMm = spec.stations?.map((s, i) => mm(s, `${helper}: station ${i + 1}`));
  return ctx.read<RoadReport>("civil.road_report", { roadId: spec.road, ...(stationsMm ? { stationsMm } : {}) });
}

function groundAsk(spec: RoadGroundSpec, helper: string): object {
  const { slopes } = spec;
  if (slopes) assertKnownOptions(slopes, SLOPE_KEYS, `${helper} slopes`);
  return {
    roadId: spec.road, groundId: spec.ground, ...(spec.at !== undefined ? { at: spec.at } : {}), ...(spec.every ? { everyMm: mm(spec.every, `${helper}: every`) } : {}),
    ...(slopes ? { slopes: { cutRun: slopes.cut, fillRun: slopes.fill, maxDistanceMm: mm(slopes.maxDistance, `${helper}: slopes.maxDistance`) } } : {}),
  };
}

export function compareRoadWithGround(ctx: ScriptContext, spec: RoadGroundSpec): RoadGroundReport {
  assertKnownOptions(spec, GROUND_KEYS, "civil.roadGround");
  return ctx.read<RoadGroundReport>("civil.road_ground", groundAsk(spec, "civil.roadGround"));
}

export function gradeRoadSurface(ctx: ScriptContext, spec: GradeRoadSpec): string {
  assertKnownOptions(spec, GRADE_KEYS, "civil.gradeRoad");
  const surfaceId = spec.id ?? ctx.id("graded");
  ctx.edit({ type: "civil.grade_road", surfaceId, name: spec.name, ...groundAsk(spec, "civil.gradeRoad"), ...(spec.replace !== undefined ? { replace: spec.replace } : {}) } as PackCommand);
  return surfaceId;
}

export function joinRoads(ctx: ScriptContext, spec: JunctionSpec): string {
  const helper = "civil.junction";
  assertKnownOptions(spec, JUNCTION_KEYS, helper);
  const r = spec.radius;
  const paired = r && typeof r === "object" && !("kind" in r);
  if (paired) assertKnownOptions(r, RADIUS_KEYS, `${helper} radius`);
  const [left, right] = paired ? [r.left, r.right] : [r, r];
  const design = (d: NonNullable<JunctionSpec["leftReturn"]>, side: string) => {
    const label = `${helper} ${side} return`;
    if (!d || typeof d !== "object" || Array.isArray(d)) throw new ScriptRunError(label + " must be an object.");
    assertKnownOptions(d, RETURN_KEYS, label);
    const a = d.assembly;
    if (a !== undefined) {
      if (!a || typeof a !== "object" || Array.isArray(a)) throw new ScriptRunError(label + " assembly must be an object.");
      assertKnownOptions(a, TAPER_KEYS, label + " assembly");
    }
    return {
      ...(a && { assembly: {
        inPct: a.inPct, outPct: a.outPct,
        ...(a.kerbWidth !== undefined ? { kerbWidthMm: mm(a.kerbWidth, label + " kerb width") } : {}),
        ...(a.upstand !== undefined ? { upstandMm: mm(a.upstand, label + " upstand") } : {}),
        ...(a.depth !== undefined ? { depthMm: mm(a.depth, label + " taper depth") } : {}),
        ...(a.footwayWidth !== undefined ? { footwayWidthMm: mm(a.footwayWidth, label + " footway width") } : {}),
      } }),
      ...(d.exitRadius !== undefined ? { exitRadiusMm: mm(d.exitRadius, label + " exit radius") } : {}),
      ...(d.splitPct !== undefined ? { splitPct: d.splitPct } : {}),
      ...(d.lift !== undefined ? { liftMm: mm(d.lift, label + " lift") } : {}),
      ...(d.depth !== undefined ? { depthMm: mm(d.depth, label + " depth") } : {}),
    };
  };
  const junctionId = spec.id ?? ctx.id("junction");
  ctx.edit({
    type: "civil.layout_junction", junctionId, name: spec.name, throughRoadId: spec.through, sideRoadId: spec.side,
    leftRadiusMm: mm(left, `${helper}: radius`), rightRadiusMm: mm(right, `${helper}: radius`),
    ...(spec.leftReturn !== undefined ? { leftReturn: design(spec.leftReturn, "left") } : {}),
    ...(spec.rightReturn !== undefined ? { rightReturn: design(spec.rightReturn, "right") } : {}),
    ...(spec.end !== undefined ? { sideEnd: spec.end } : {}), ...(spec.depth !== undefined ? { depthMm: mm(spec.depth, `${helper}: depth`) } : {}),
    ...(spec.material !== undefined ? { materialId: spec.material } : {}), ...(spec.replace !== undefined ? { replace: spec.replace } : {}),
  } as PackCommand);
  return junctionId;
}

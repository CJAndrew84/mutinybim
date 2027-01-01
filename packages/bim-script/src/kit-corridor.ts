// SPDX-License-Identifier: Apache-2.0
import type { ScriptContext } from "./context";
import { levelOf } from "./levels";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";

export type CivilAsset = {
  id: string; stage: "existing" | "proposed" | "remove" | "as-built"; stationMm: number; offsetMm: number;
} & (
  | { kind: "lighting"; heightMm: number; endStationMm: number; spacingMm: number; armMm: number; powerW: number; foundation?: CivilBase }
  | { kind: "signal"; controller: string; phase: string; cycleSeconds: number; greenStartSeconds: number; greenSeconds: number; amberSeconds: number; stopStationMm: number; heightMm: number; foundation?: CivilBase }
  | { kind: "sign"; legend: string; widthMm: number; heightMm: number; clearanceMm: number; foundation?: CivilBase }
  | { kind: "barrier"; heightMm: number; endStationMm: number; widthMm: number }
  | { kind: "marking"; widthMm: number; endStationMm: number; dashMm: number; gapMm: number }
);
export interface CivilBase { widthMm: number; lengthMm: number; depthMm: number }
export interface CivilNetworkDesign {
  name: string; service: "storm" | "sanitary" | "water" | "fire_water" | "gas" | "electric" | "telecom";
  material: "concrete" | "pvc" | "hdpe" | "ductile"; diameterMm: number; minCoverMm?: number; flowLps?: number;
  nodes: { name: string; xMm: number; yMm: number; rimMm: number; invertMm: number }[];
}
export interface CivilNetworkSpec { id: string; level: string; design: CivilNetworkDesign | null; expectedRevision?: number }
/** Grid eastings, northings, absolute levels and distances in metres. */
export interface CivilDrainagePoint { x: number; y: number; z: number }
export interface CivilUtilityRoute {
  Id: string; Kind: string; Diameter: number; Points: CivilDrainagePoint[]; Source?: string;
}
export type CivilDrainageCondition = "Unknown" | "Good" | "Poor" | "Failed";
/** Use survey metres, including absolute rim and invert levels. Mark terminal chambers as boundaries. */
export interface CivilExistingNetwork {
  name: string; source: string; crs: "EPSG:27700"; verticalDatum: string; nativeSystemId?: string;
  nodes: { id: string; kind: "Gully" | "Manhole" | "Outfall"; x: number; y: number; rim: number; invert: number;
    boundary?: boolean; diameter?: number; areaM2?: number; offsiteLps?: number; limitLps?: number; condition?: CivilDrainageCondition }[];
  pipes: { id: string; from: string; to: string; diameter: number; us: number; ds: number;
    outer?: number; n?: number; condition?: CivilDrainageCondition }[];
}
export interface CivilExistingStudy {
  network: CivilExistingNetwork; strategy: "auto" | "separate" | "connect"; connection?: string;
  objective: "balanced" | "cost" | "carbon" | "excavation" | "reuse";
  rates: { pipeCostM: number; pipeCarbonM: number; trenchCostM3: number; trenchCarbonM3: number; nodeCost: number; nodeCarbon: number };
  decisions: { id: string; action: "Retain" | "Reuse" | "Adjust" | "Extend" | "Divert" | "Replace" | "Abandon" | "Remove"; note: string }[];
  replaceRoad: boolean; reuseGullies: boolean; divert?: boolean;
}
export interface CivilDrainageSettings {
  existing?: CivilExistingStudy;
  /** Rain in mm/h, duration in minutes, discharge in L/s, slope in percent. */
  rain: number; duration: number; runoff: number; discharge: number; slope: number;
  n: number; utilisation: number; spacing: number; cover: number; clearance: number; maxDepth: number;
  objective: "balanced" | "length" | "chambers"; material: string; bed: number; workingSpace: number;
  outlet: CivilDrainagePoint & { rim: number };
  catalogue?: { diameter: number; suppliedlength?: number; outsideDiameter?: number }[];
  overrides: { HostId: string; Type: "Gully" | "Manhole"; Side?: string; ChainageM: number; InvertLevel: number }[];
}
export interface CivilDrainageBasis {
  sourceFingerprint: string; systemVersion: number; systemId?: string;
  stale: boolean; conflict?: string; unsupported?: string;
  settings?: CivilDrainageSettings; utilities?: CivilUtilityRoute[]; rank?: number;
}
export type CivilDrainageSpec =
  | { action: "apply"; sourceFingerprint: string; systemVersion: number;
      settings: CivilDrainageSettings; utilities: CivilUtilityRoute[]; rank: number }
  | { action: "remove"; systemVersion: number };
export interface CivilSystems {
  revision: number;
  networks: { id: string; name: string; version: number; design?: CivilNetworkDesign; serviceKind: string;
    nodes: { id: string; name: string; xMm: number; yMm: number; invertMm?: number; rimMm?: number }[];
    pipes: { id: string; name: string; diameterMm: number; capacityLps?: number; gradientPct?: number; lengthMm: number }[] }[];
  crossings: { systemAId: string; systemBId: string; status: string; verticalClearanceMm: number; horizontalClearanceMm: number; requiredMm: number }[];
}
export interface CivilVehicleOptions {
  vehicle: "car" | "su_30" | "refuse_truck" | "fire_apparatus" | "wb_50" | "wb_67";
  offsetMm: number; clearanceMm: number; reverseRoute: boolean; turnRadiusMm?: number;
}
export interface CivilTrackingReport {
  steerSaturated: boolean; maxSteerAngleUsedDeg: number; conflicts: { message: string }[];
  bodyEnvelopeMm: { x: number; y: number }[]; clearanceEnvelopeMm: { x: number; y: number }[];
}
export type CivilExchangeFormat = "json" | "alignments" | "assets" | "landxml" | "csv" | "dxf";
export interface CivilComponent {
  id: string; name: string; kind: "kerb" | "slab" | "post" | "marking" | "panel"; material: string;
  side: "near" | "far"; anchor: "edge" | "back" | "axis" | "span";
  fromMm: number; toMm: number; offsetMm: number; widthMm: number; heightMm: number; levelMm: number;
  outerLevelMm?: number; taperMm?: number;
}
export interface CivilAssemblyDefinition {
  id: string; name: string; category: string; revision: number; description: string; components: readonly CivilComponent[];
}
export interface CivilAssemblyPlacement {
  id: string; stationMm: number; side: "left" | "right"; definition: CivilAssemblyDefinition;
}
export interface CivilAssemblyItem {
  placementId: string; definitionId: string; revision: number; assembly: string; componentId: string; name: string;
  kind: CivilComponent["kind"]; material: string; side: "left" | "right"; fromM: number; toM: number;
  lengthM: number; planAreaM2: number; surfaceAreaM2: number; volumeM3: number;
}
export interface CivilImportedRoad { design: CivilCorridorDesign; profileName: string; declaredGrid: boolean }

/** Link by model ID or by the stable import: ID of an attached survey. Positive adjustments go left or up. */
export interface CivilTargetLink {
  readonly id: string;
  readonly kind: "alignment" | "string" | "terrain";
  readonly adjustMm?: number;
}
export type CivilTargetSource = {
  readonly id: string;
  readonly name: string;
} & (
  | { readonly kind: "alignment"; readonly startStationMm: number;
      readonly alignment: CivilCorridorDesign["alignment"]; readonly profile: CivilCorridorDesign["profile"] }
  | { readonly kind: "string"; readonly points: readonly { readonly x: number; readonly y: number; readonly z: number }[] }
  | { readonly kind: "terrain"; readonly points: readonly { readonly x: number; readonly y: number; readonly z: number }[];
      readonly faces: readonly { readonly a: number; readonly b: number; readonly c: number }[] }
);

/** Numeric millimetres throughout. East is +x, north is +y and elevations use project zero. */
export interface CivilCorridorDesign {
  readonly assemblyLibrary?: readonly CivilAssemblyDefinition[];
  readonly assemblies?: readonly CivilAssemblyPlacement[];
  readonly assets?: readonly CivilAsset[];
  readonly name: string;
  readonly startStationMm: number;
  /** Set bulge = tan(signed sweep / 4) for an arc or transition for a clothoid on the outgoing segment.
   * Positive curvature turns left. Spiral lengths are in mm and curvatures in inverse metres. */
  readonly alignment: readonly { readonly xMm: number; readonly yMm: number; readonly bulge?: number; readonly transition?: { readonly lengthMm: number; readonly startCurvaturePerM: number; readonly endCurvaturePerM: number } }[];
  /** Absolute chainages from start to end. Optional parabolic curve lengths at interior grade intersections. */
  readonly profile: readonly { readonly stationMm: number; readonly elevationMm: number; readonly curveLengthMm?: number }[];
  readonly intervalMm: number;
  /** Local XYZ in mm and zero-based TIN faces. Supply imported strings and surfaces here.
   * Linked project sources are resolved again on save. */
  readonly targetSources?: readonly CivilTargetSource[];
  /** Increasing nominal offsets from right to left, including (0,0). Any vertex can carry one or both template targets.
   * Horizontal names a signed offset alignment. Vertical levels are local elevations or differences above the profile.
   * Use increasing stations in mm. Values interpolate linearly and hold at either end. */
  readonly template: readonly {
    readonly offsetMm: number; readonly deltaMm: number;
    readonly target?: {
      /** Choose a separate alignment or string instead of a local offset. */
      readonly horizontalSource?: CivilTargetLink;
      /** Choose an alignment profile, string level or terrain instead of a level schedule. */
      readonly verticalSource?: CivilTargetLink;
      readonly horizontal?: string;
      readonly vertical?: {
        readonly mode: "relative" | "absolute";
        readonly controls: readonly { readonly stationMm: number; readonly levelMm: number }[];
      };
    };
  }[];
  /** Optional station controls for left and right half widths in mm. Scale the template, preserving crossfall. */
  readonly widths?: readonly { readonly stationMm: number; readonly leftMm: number; readonly rightMm: number }[];
  /** Outward axis-to-edge slopes in percent. Negative falls away from the centreline. */
  readonly superelevation?: readonly { readonly stationMm: number; readonly leftPct: number; readonly rightPct: number }[];
  /** Project inputs. K in m/%, runoff in % relative to the centreline. Omit to disable screening. */
  readonly criteria?: {
    readonly minRadiusMm: number; readonly maxGradePct: number; readonly minCrestK: number; readonly minSagK: number;
    readonly maxCrossfallPct: number; readonly maxRunoffPct: number; readonly maxKinkDeg: number;
    /** Kerb return radius is independent of centreline radius. Taper = 100 × |change in half width| / run. */
    readonly minReturnRadiusMm?: number; readonly maxLeftTaperPct?: number; readonly maxRightTaperPct?: number;
  };
  /** Fixed section direction towards the left, degrees anticlockwise from east. Omit for normal sections. */
  readonly sectionDirectionDeg?: number;
  /** Use positive offsets to the left and negative to the right. Reference the name in template[].target.horizontal to drive that vertex. */
  readonly offsets?: readonly { readonly name: string; readonly pointControl?: "left" | "right"; readonly controls: readonly { readonly stationMm: number; readonly offsetMm: number }[] }[];
  /** Nominal kerb strip on each unobstructed road edge. */
  readonly kerb?: { readonly widthMm: number; readonly upstandMm: number };
  /** The side road starts at the mainline axis. Radii are relative to travel along the side road. */
  readonly junction?: {
    readonly mainId: string; readonly stationMm: number; readonly side: "left" | "right";
    readonly leftRadiusMm: number; readonly rightRadiusMm: number;
    /** Optional second radius, share of turn on first arc, signed rise above chord and total kerb depth. */
    readonly leftReturn?: { readonly exitRadiusMm?: number; readonly splitPct?: number; readonly liftMm?: number; readonly depthMm?: number };
    readonly rightReturn?: { readonly exitRadiusMm?: number; readonly splitPct?: number; readonly liftMm?: number; readonly depthMm?: number };
  };
  /** Solved by the corridor command. These cached values keep a detached solid reproducible. */
  readonly tie?: { readonly setbackMm: number; readonly grade: number; readonly backGrade?: number; readonly aheadGrade?: number; readonly levelMm: number };
  readonly openings?: readonly { readonly side: "left" | "right"; readonly fromMm: number; readonly toMm: number; readonly stationMm?: number }[];
  readonly depthMm: number;
}

export interface CivilAlignmentOptions {
  /** Full circular-arc bank after plan edits, positive magnitude. Replace controls over both runs and arc. */
  readonly bank?: { index: number; ratePct: number; runInMm: number; runOutMm: number };
  readonly startStationMm?: number;
  /** Zero-based vertices and outgoing segments. Clockwise grid bearings from north. */
  readonly horizontal?: readonly (
    | { kind: "move"; index: number; xMm: number; yMm: number }
    | { kind: "remove" | "line"; index: number }
    | { kind: "split"; index: number; distanceMm: number }
    | { kind: "setSpiral"; index: number; startCurvaturePerM: number; endCurvaturePerM: number }
    /** Trim a PI or refit an arc with symmetric transitions of lengthMm each. */
    | { kind: "spiral"; index: number; radiusMm: number; lengthMm: number }
    | { kind: "extendSpiral"; turn: "left" | "right"; radiusMm: number; lengthMm: number; reverse?: boolean }
    | { kind: "fillet"; index: number; radiusMm: number }
    | { kind: "arc"; index: number; radiusMm: number; turn: "left" | "right"; major?: boolean }
    | { kind: "set"; index: number; bearingDeg: number; lengthMm: number }
    | { kind: "append"; bearingDeg: number; lengthMm: number }
    | { kind: "extendArc"; radiusMm: number; lengthMm: number; turn: "left" | "right" }
  )[];
  /** Apply after horizontal edits. Grades in percent, K in metres per percent. */
  readonly vertical?: readonly (
    | { kind: "insert"; stationMm: number; elevationMm?: number }
    | { kind: "remove"; index: number }
    | { kind: "edit"; index: number; patch: {
        stationMm?: number; elevationMm?: number; inGradePct?: number; outGradePct?: number; curveLengthMm?: number; k?: number;
      } }
  )[];
  /** Optional exact section at this absolute chainage, independent of the sampling interval. */
  readonly stationMm?: number;
}

export interface CivilAlignmentResult {
  readonly design: CivilCorridorDesign;
  readonly lengthMm: number;
  readonly horizontal: readonly {
    readonly index: number; readonly startStationMm: number; readonly endStationMm: number; readonly lengthMm: number;
    readonly startBearingDeg: number; readonly endBearingDeg: number; readonly deflectionDeg: number;
    readonly transition?: { readonly lengthMm: number; readonly startCurvaturePerM: number; readonly endCurvaturePerM: number };
    readonly sweepDeg: number; readonly radiusMm: number;
  }[];
  readonly vertical: readonly {
    readonly stationMm: number; readonly elevationMm: number; readonly kind: "start" | "end" | "crest" | "sag" | "break" | "tangent";
    readonly inGradePct: number | null; readonly outGradePct: number | null; readonly lengthMm: number; readonly k: number | null;
    readonly beginMm: number; readonly endMm: number; readonly beginLevelMm: number; readonly endLevelMm: number;
    readonly turningStationMm: number | null; readonly turningLevelMm: number | null;
  }[];
  /** Exceedances under the supplied criteria only. */
  readonly checks: readonly {
    readonly kind: string; readonly stationMm: number; readonly actual: number;
    readonly limit: number; readonly unit: string; readonly message: string;
  }[];
  readonly section?: CivilCorridorReport["sections"][number];
}

export interface CivilCorridorSpec {
  readonly id: string;
  readonly level: string;
  readonly design: CivilCorridorDesign;
  /** Omit to create. Supply the version you read to replace an existing design. */
  readonly expectedVersion?: number;
}

export interface CivilCorridorRecord {
  readonly id: string;
  readonly levelId: string;
  readonly version: number;
  readonly design: CivilCorridorDesign;
}

export interface CivilCorridorReport extends CivilCorridorRecord {
  /** Edge and custom offsets use parent chainage. Each kerb return starts at zero, with outgoing arc bulge. */
  readonly offsetAlignments: readonly {
    readonly name: string; readonly kind: "edge" | "return" | "offset";
    readonly controlName?: string; readonly pointControl?: "left" | "right";
    readonly points: readonly { readonly x: number; readonly y: number; readonly z: number; readonly stationMm: number; readonly bulge?: number }[];
  }[];
  readonly lengthMm: number;
  readonly planAreaM2: number;
  readonly surfaceAreaM2: number;
  readonly volumeM3: number;
  readonly sections: readonly {
    readonly stationMm: number;
    readonly directionDeg: number;
    readonly gradePct: number;
    /** Alignment reference in mm when the nominal centre vertex follows a template target. */
    readonly axis?: { readonly x: number; readonly y: number; readonly z: number };
    /** World coordinates in mm, ordered as in the template. Offset includes any width variation. */
    readonly points: readonly { readonly x: number; readonly y: number; readonly z: number; readonly offsetMm: number }[];
  }[];
  /** Zero-based indices into the flattened section points. */
  readonly faces: readonly { readonly a: number; readonly b: number; readonly c: number }[];
  readonly earthwork?: {
    readonly cutM3: number;
    readonly fillM3: number;
    readonly overlapM2: number;
    readonly issues: readonly string[];
  };
  /** Ground by section and template point. A null sample lies outside the TIN. */
  readonly groundMm?: readonly (readonly (number | null)[])[];
}

const stormApplyKeys = knownOptionKeys<Extract<CivilDrainageSpec, { action: "apply" }>>({
  action: true, sourceFingerprint: true, systemVersion: true, settings: true, utilities: true, rank: true,
});
const stormRemoveKeys = knownOptionKeys<Extract<CivilDrainageSpec, { action: "remove" }>>({ action: true, systemVersion: true });
const networkKeys = knownOptionKeys<CivilNetworkSpec>({ id: true, level: true, design: true, expectedRevision: true });
const specKeys = knownOptionKeys<CivilCorridorSpec>({ id: true, level: true, design: true, expectedVersion: true });

/** All geometry and validity rules stay with the Civil command and its reads. */
/** Local engineering coordinates in mm; no implicit CRS conversion. */
export interface CivilRouteStudy {
  start:{x:number;y:number}; finish:{x:number;y:number}; via:{x:number;y:number}[];
  constraints:{min:{x:number;y:number};max:{x:number;y:number};weight:number;exclude:boolean}[];
  stepMm:number; marginMm:number; radiusMm:number; gradePct:number; widthMm:number; depthMm:number; groundIds:string[];
  vertical?: {knotSpacingMm:number; minCurveMm:number; maxDepartureMm:number; startLevelMm?:number; finishLevelMm?:number; crossings:{id:string;kind:"road"|"rail"|"water"|"utility"|"other";min:{x:number;y:number};max:{x:number;y:number};levelMm:number;clearanceMm:number;deckMm:number;direction:"over"|"under"|"auto"}[]};
}
export interface CivilAlignFinderTransfer {
  evidenceJson:string; controls:[{longitude:number;latitude:number;xMm:number;yMm:number},{longitude:number;latitude:number;xMm:number;yMm:number},{longitude:number;latitude:number;xMm:number;yMm:number}];
  datumOffsetMm:number; toleranceMm:number; widthMm:number; depthMm:number; maxGradePct:number; groundIds:string[];
}
export interface CivilAlignFinderResult {design:CivilCorridorDesign; errorMm:number;scale:number;lengthM:number;cutM3:number;fillM3:number;sourceLengthM:number;qualification:string;}
export interface CivilRouteCandidate {
  name:string; points:readonly {x:number;y:number}[]; score:number; lengthM:number;
  issues:readonly string[]; design:CivilCorridorDesign|null; cutM3:number|null; fillM3:number|null; crossings:number;
  crossingAudit?:readonly {id:string;kind:string;direction:"over"|"under";minimumClearanceMm:number;requiredMm:number;pass:boolean}[];
}
export const corridorKit = {
  alignFinderNative(ctx:ScriptContext, study:CivilAlignFinderTransfer): CivilAlignFinderResult {
    return ctx.read("civil.alignfinder_native",study);
  },
  routeOptions(ctx: ScriptContext, study: CivilRouteStudy): readonly CivilRouteCandidate[] {
    return ctx.read("civil.route_options",study);
  },
  assemblyLibrary(ctx: ScriptContext, search?: string): readonly CivilAssemblyDefinition[] {
    return ctx.read("civil.assembly_library", search === undefined ? {} : { search });
  },

  placeAssembly(_ctx: ScriptContext, design: CivilCorridorDesign, placement: CivilAssemblyPlacement): CivilCorridorDesign {
    const definition = { ...placement.definition, components: placement.definition.components.map(c => ({ ...c })) };
    if (design.assemblies?.some(p => p.id.toLowerCase() === placement.id.toLowerCase())) throw new Error("Duplicate assembly id " + placement.id);
    const addKerb = !design.kerb && definition.components.some(c => c.kind === "kerb");
    return { ...design, ...(addKerb ? { kerb: { widthMm: 150, upstandMm: 125 } } : {}),
      assemblies: [...design.assemblies ?? [], { ...placement, definition }] };
  },

  assemblySchedule(ctx: ScriptContext, id: string): readonly CivilAssemblyItem[] {
    return ctx.read("civil.assembly_schedule", { id });
  },

  highwayDrainageBasis(ctx: ScriptContext): CivilDrainageBasis {
    return ctx.read("civil.storm_basis");
  },

  designHighwayDrainage(ctx: ScriptContext, spec: CivilDrainageSpec): void {
    assertKnownOptions(spec, spec.action === "remove" ? stormRemoveKeys : stormApplyKeys, "civil.designHighwayDrainage");
    ctx.edit({ ...spec, type: "civil.design_storm" });
  },

  saveNetwork(ctx: ScriptContext, spec: CivilNetworkSpec): string {
    assertKnownOptions(spec, networkKeys, "civil.saveNetwork");
    const id = spec.id.trim();
    ctx.edit({ type: "civil.save_network", id, levelId: levelOf(ctx, spec.level), design: spec.design,
      ...(spec.expectedRevision === undefined ? {} : { expectedRevision: spec.expectedRevision }) });
    return id;
  },

  networks(ctx: ScriptContext, verticalMm = 300, horizontalMm = 500): CivilSystems {
    return ctx.read("civil.networks", { verticalMm, horizontalMm });
  },

  exchange(ctx: ScriptContext, format: CivilExchangeFormat): string {
    return ctx.read("civil.exchange", { format });
  },

  readAlignments(ctx: ScriptContext, text: string, defaults: CivilCorridorDesign, levels?: { startLevelMm: number; endLevelMm: number }): CivilImportedRoad[] {
    return ctx.read("civil.alignment_records", { text, defaults, ...(levels ? { levels } : {}) });
  },

  roadTracking(ctx: ScriptContext, id: string, options: CivilVehicleOptions, branchId?: string): CivilTrackingReport {
    return ctx.read("civil.road_tracking", { id, options, ...(branchId ? { branchId } : {}) });
  },

  designAlignment(ctx: ScriptContext, design: CivilCorridorDesign, options: CivilAlignmentOptions = {}): CivilAlignmentResult {
    return ctx.read("civil.design_alignment", { design, options });
  },

  saveCorridor(ctx: ScriptContext, spec: CivilCorridorSpec): string {
    assertKnownOptions(spec, specKeys, "civil.saveCorridor");
    const id = spec.id.trim();
    ctx.edit({
      type: "civil.save_corridor", id, levelId: levelOf(ctx, spec.level), design: spec.design,
      ...(spec.expectedVersion !== undefined ? { expectedVersion: spec.expectedVersion } : {}),
    });
    return id;
  },

  corridors(ctx: ScriptContext): readonly CivilCorridorRecord[] {
    return ctx.read("civil.corridors");
  },

  corridor(ctx: ScriptContext, id: string, groundId?: string): CivilCorridorReport {
    return ctx.read("civil.corridor", { id, ...(groundId !== undefined ? { groundId } : {}) });
  },

  corridorFromLandXml(ctx: ScriptContext, xml: string, defaults: CivilCorridorDesign): CivilCorridorDesign {
    return ctx.read("civil.corridor_from_landxml", { xml, defaults });
  },

  corridorLandXml(ctx: ScriptContext, id: string): string {
    return ctx.read("civil.corridor_landxml", { id });
  },
};

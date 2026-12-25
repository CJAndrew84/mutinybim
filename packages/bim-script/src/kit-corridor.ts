// SPDX-License-Identifier: Apache-2.0
import type { ScriptContext } from "./context";
import { levelOf } from "./levels";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";

/** Numeric millimetres throughout. East is +x, north is +y and elevations use project zero. */
export interface CivilCorridorDesign {
  readonly name: string;
  readonly startStationMm: number;
  /** An outgoing circular arc has bulge = tan(signed sweep / 4), positive anticlockwise. */
  readonly alignment: readonly { readonly xMm: number; readonly yMm: number; readonly bulge?: number }[];
  /** Absolute chainages from start to end. Optional parabolic curve lengths at interior grade intersections. */
  readonly profile: readonly { readonly stationMm: number; readonly elevationMm: number; readonly curveLengthMm?: number }[];
  readonly intervalMm: number;
  /** Increasing offsets from right to left, including the origin (0,0). Heights are relative to the profile. */
  readonly template: readonly { readonly offsetMm: number; readonly deltaMm: number }[];
  /** Optional station controls for left and right half widths in mm. Scale the template, preserving crossfall. */
  readonly widths?: readonly { readonly stationMm: number; readonly leftMm: number; readonly rightMm: number }[];
  /** Fixed section direction towards the left, degrees anticlockwise from east. Omit for normal sections. */
  readonly sectionDirectionDeg?: number;
  readonly depthMm: number;
}

export interface CivilAlignmentOptions {
  readonly startStationMm?: number;
  /** Zero-based vertices and outgoing segments. Clockwise grid bearings from north. */
  readonly horizontal?: readonly (
    | { kind: "move"; index: number; xMm: number; yMm: number }
    | { kind: "remove" | "line"; index: number }
    | { kind: "split"; index: number; distanceMm: number }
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
    readonly sweepDeg: number; readonly radiusMm: number;
  }[];
  readonly vertical: readonly {
    readonly stationMm: number; readonly elevationMm: number; readonly kind: "start" | "end" | "crest" | "sag" | "break" | "tangent";
    readonly inGradePct: number | null; readonly outGradePct: number | null; readonly lengthMm: number; readonly k: number | null;
    readonly beginMm: number; readonly endMm: number; readonly beginLevelMm: number; readonly endLevelMm: number;
    readonly turningStationMm: number | null; readonly turningLevelMm: number | null;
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
  readonly lengthMm: number;
  readonly planAreaM2: number;
  readonly surfaceAreaM2: number;
  readonly volumeM3: number;
  readonly sections: readonly {
    readonly stationMm: number;
    readonly directionDeg: number;
    readonly gradePct: number;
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

const specKeys = knownOptionKeys<CivilCorridorSpec>({ id: true, level: true, design: true, expectedVersion: true });

/** All geometry and validity rules stay with the Civil command and its reads. */
export const corridorKit = {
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

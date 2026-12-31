// SPDX-License-Identifier: Apache-2.0
import { ScriptRunError, type ScriptContext } from "./context";
import { levelOf } from "./levels";
import { assertKnownOptions, knownOptionKeys } from "./option-keys";
import { onWorking } from "./working";

/** Project millimetres. Heights are absolute. A bulge belongs to the outgoing
 * segment and equals tan(signed sweep / 4), positive for a left turn. */
export interface CivilConstructionString {
  readonly name: string;
  readonly points: readonly { readonly x: number; readonly y: number; readonly z: number; readonly bulge?: number }[];
  /** Zero-based segment. Positive offsets are left in authored vertex order, even when travel reverses. */
  readonly segment: number;
  readonly offsetMm: number;
  readonly reverse: boolean;
}
export interface CivilStringReturnDesign {
  readonly name: string;
  readonly entry: CivilConstructionString;
  readonly exit: CivilConstructionString;
  readonly radiusMm: number;
  readonly kerbWidthMm: number;
  readonly upstandMm: number;
  readonly depthMm: number;
  /** Zero omits the footway. Kerb and footway share the section's total depth. */
  readonly footwayWidthMm: number;
  readonly design?: {
    readonly exitRadiusMm?: number; readonly splitPct?: number; readonly liftMm?: number;
    /** A constant depth override and an assembly transition are mutually exclusive. */
    readonly depthMm?: number;
    readonly assembly?: {
      readonly inPct: number; readonly outPct: number; readonly kerbWidthMm?: number;
      readonly upstandMm?: number; readonly depthMm?: number; readonly footwayWidthMm?: number;
    };
  };
}
export interface CivilStringReturnSpec {
  readonly levelId: string;
  readonly design: CivilStringReturnDesign;
  readonly id?: string;
  /** Provide the saved id and the complete design to replace one standalone return. */
  readonly replace?: boolean;
}

const keys = knownOptionKeys<CivilStringReturnSpec>({ id: true, levelId: true, design: true, replace: true });

export function stringReturn(ctx: ScriptContext, spec: CivilStringReturnSpec): string {
  const helper = "civil.stringReturn";
  assertKnownOptions(spec, keys, helper);
  if (spec.replace && !spec.id?.trim()) throw new ScriptRunError("Give the id of the string return to replace.");
  const id = spec.id?.trim() ?? ctx.id("string-return");
  const expectedRevision = onWorking(ctx, helper, model => model.revision);
  ctx.edit({
    type: "civil.save_string_return", id, levelId: levelOf(ctx, spec.levelId), design: spec.design, expectedRevision,
    ...(spec.replace === undefined ? {} : { replace: spec.replace }),
  });
  return id;
}

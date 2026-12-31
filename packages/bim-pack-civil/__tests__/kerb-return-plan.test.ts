// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { junctionPlan } from "../src/junction-plan";
import { kerbReturnPlan, kerbLiftAt, kerbReturnDesignSchema } from "../src/kerb-return";

describe("tangential kerb return geometry", () => {
  it("reproduces the Mill Lane square opening and keeps both original tangent points", () => {
    const r = { widthMm: 3400, radiusMm: 6200 };
    const p = junctionPlan({ stationMm: 1200000, throughSide: "left", throughWidthMm: 5000, sin: 1, cos: 0, left: r, right: r });
    expect(p.opening).toEqual({ fromMm: 1190400, toMm: 1209600 });
    expect(p.mouthDistanceMm).toEqual(11200);
    expect(p.left.curve.lengthMm).toBeCloseTo(3100 * Math.PI, 9);
  });
  it("solves the two independent tangent distances and retains a common tangent at the join", () => {
    const p = kerbReturnPlan(6000, Math.PI / 2, { exitRadiusMm: 10000, splitPct: 50 });
    expect(p.entryMm).toBeCloseTo(10000 - 2000 * Math.SQRT2, 8);
    expect(p.exitMm).toBeCloseTo(6000 + 2000 * Math.SQRT2, 8);
    expect(p.lengthMm).toBeCloseTo(4000 * Math.PI, 8);
    const join = 1500 * Math.PI;
    expect(p.pointAt(join - 1e-5).heading).toBeCloseTo(Math.PI / 4, 7);
    expect(p.pointAt(join + 1e-5).heading).toBeCloseTo(Math.PI / 4, 7);
    for (let i = 0; i <= 200; i++) {
      const s = p.lengthMm * i / 200;
      expect(p.atRun(p.pointAt(s).y).stationMm).toBeCloseTo(s, 7);
    }
  });
  it.each([15, 38, 90, 137, 165])("closes the tangent polygon at %d degrees", degrees => {
    const turn = degrees * Math.PI / 180;
    const p = kerbReturnPlan(7800, turn, { exitRadiusMm: 4800, splitPct: 37 });
    const end = p.pointAt(p.lengthMm);
    expect(end.x).toBeCloseTo(p.entryMm + p.exitMm * Math.cos(turn), 7);
    expect(end.y).toBeCloseTo(p.exitMm * Math.sin(turn), 7);
    expect(end.heading).toBeCloseTo(turn, 12);
    expect(p.entryMm).toBeGreaterThan(0);
    expect(p.exitMm).toBeGreaterThan(0);
  });
  it("holds the ends of a signed vertical edit and rejects incomplete compound inputs", () => {
    expect([0, .25, .5, .75, 1].map(f => kerbLiftAt({ liftMm: -40 }, f) + 0)).toEqual([0, -30, -40, -30, 0]);
    for (const v of [{ splitPct: 40 }, { liftMm: Infinity }, { depthMm: 0 }, { exitRadiusMm: 0 }, { exitRadiusMm: 1000, splitPct: 100 }, { damage: true }])
      expect(kerbReturnDesignSchema.safeParse(v).success).toBe(false);
    expect(() => kerbReturnPlan(6000, Math.PI)).toThrow();
  });
});

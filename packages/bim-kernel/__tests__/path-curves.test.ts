// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import {
  asElementId, evaluateHorizontalSegment, evaluateVertical, pathLength, pathPieces, pointAtStation,
  profileAt, profileCurveProblem, profileElevationAt, stationOfPoint,
  type HorizontalAlignmentSegment, type PathPlacement, type ProfilePoint,
} from "../src";
import { translatedPlacement } from "../src/placement/line-face";

describe("stationed transitions", () => {
  // Use the independent 3D segment evaluator to supply the endpoint, intermediate positions and bearings.
  it.each([[0, 170000], [-170000, 0], [300000, 150000]])("measures from signed radius %i to %i", (r0, r1) => {
    const spec: HorizontalAlignmentSegment = {
      kind: "clothoid", lengthMm: 12000, startPoint: { x: 20100, y: 17340 },
      startDirectionRad: 1.57, startRadiusMm: r0, endRadiusMm: r1,
    };
    const { lengthMm } = spec;
    const transition = { lengthMm, startCurvaturePerM: r0 ? 1000 / r0 : 0, endCurvaturePerM: r1 ? 1000 / r1 : 0 };
    const { x, y } = evaluateHorizontalSegment(spec, lengthMm);
    const path: PathPlacement = {
      kind: "path", levelId: asElementId("level"), start: spec.startPoint, offsetMm: 0, lateral: "center", startStationMm: 1200000,
      segments: [{ kind: "spiral", transition, to: { x, y } }],
    };
    expect(pathLength(path)).toBe(lengthMm);
    expect(pathPieces(path)[0]).toMatchObject({ kind: "spiral", lengthMm, transition });
    for (const s of [0, 3750, 6000, lengthMm]) {
      const expected = evaluateHorizontalSegment(spec, s);
      const actual = pointAtStation(path, 1200000 + s);
      expect(actual?.point.x).toBeCloseTo(expected.x, 7);
      expect(actual?.point.y).toBeCloseTo(expected.y, 7);
      expect(actual?.directionDeg).toBeCloseTo(expected.directionRad * 180 / Math.PI, 8);
      const nearest = stationOfPoint(path, {
        x: expected.x - Math.sin(expected.directionRad) * 1500,
        y: expected.y + Math.cos(expected.directionRad) * 1500,
      });
      expect(nearest.stationMm).toBeCloseTo(1200000 + s, 5);
      expect(nearest.offsetMm).toBeCloseTo(1500, 6);
    }
    const moved = translatedPlacement(path, { x: 23000.5859, y: -1500.1234 });
    if (moved.kind !== "path") throw new Error("Expected a translated path.");
    expect(pathLength(moved)).toBe(lengthMm);
    expect(pointAtStation(moved, 1212000)?.point.x).toBeCloseTo(x + 23000.5859, 8);
    expect(pointAtStation(moved, 1212001)).toBeNull();
  });

  it("refuses a chord inconsistent with its prescribed length and curvature", () => {
    const transition = { lengthMm: 20000, startCurvaturePerM: 0, endCurvaturePerM: 0.01 };
    expect(() => pathPieces({ start: { x: 0, y: 0 }, segments: [{ kind: "spiral", transition, to: { x: 20000, y: 0 } }] })).toThrow(/endpoints/);
  });
});

describe("symmetric parabolic path profiles", () => {
  const profile: ProfilePoint[] = [
    { stationMm: 1000000, elevationMm: 0 },
    { stationMm: 1050000, elevationMm: 1000, curveLengthMm: 20000 },
    { stationMm: 1100000, elevationMm: -1000 },
  ];
  it.each([1, -1])("uses tangent grades and actual finished levels at a crest or sag (%i)", sign => {
    const path = { profile: profile.map(p => ({ ...p, elevationMm: sign * p.elevationMm })), offsetMm: 70 };
    expect(profileCurveProblem(path.profile)).toBeNull();
    for (const station of [1000000, 1030000, 1040000, 1046666.67, 1050000, 1058000, 1060000, 1100000]) {
      const expected = evaluateVertical([{
        kind: "parabolic_arc", startDistMm: 1040000, horizontalLengthMm: 20000, startHeightMm: sign * 800,
        startGradient: sign * 0.02, endGradient: -sign * 0.04,
      }], station);
      expect(profileElevationAt(path, station)).toBeCloseTo(expected.elevationMm, 8);
      expect(profileAt(path, station).gradePct).toBeCloseTo(expected.gradient * 100, 9);
    }
    expect(profileElevationAt(path, 1050000)).toBeCloseTo(sign * 850, 8);
    expect(profileAt(path, 1100001)).toEqual({ elevationMm: -sign * 1000, gradePct: 0 });
  });

  it("allows touching curves and refuses overlaps and endpoint curves", () => {
    const second = { stationMm: 1070000, elevationMm: 500, curveLengthMm: 20000 };
    const points = [...profile.slice(0, 2), second, ...profile.slice(-1)];
    expect(profileCurveProblem(points)).toBeNull();
    expect(profileAt({ profile: points, offsetMm: 0 }, 1060000)).toEqual({ elevationMm: 750, gradePct: -2.5 });
    expect(profileCurveProblem(points.map(p => p === second ? { ...p, curveLengthMm: 20001 } : p))).toMatch(/overlap/);
    expect(profileCurveProblem(profile.slice(1))).toMatch(/interior/);
    expect(profileCurveProblem(profile.slice(0, 2))).toMatch(/interior/);
  });
});

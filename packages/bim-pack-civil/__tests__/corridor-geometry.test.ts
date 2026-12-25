/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { buildCorridor, corridorLengthMm, corridorPath } from "../src/corridor-geometry";
import { corridorDesignSchema, type CorridorDesign } from "../src/corridor-types";

const point = (xMm: number, yMm: number, bulge = 0) => ({ xMm, yMm, bulge });
const pvi = (stationMm: number, elevationMm = 0, curveLengthMm = 0) => ({ stationMm, elevationMm, curveLengthMm });
const flat = (alignment: CorridorDesign["alignment"]): CorridorDesign => ({
  name: "Survey line", startStationMm: 0, intervalMm: 10000, depthMm: 350,
  alignment, profile: [pvi(0), pvi(corridorLengthMm(alignment))],
  template: [-3000, 0, 3000].map((offsetMm) => ({ offsetMm, deltaMm: 0 })),
});
const road = flat([point(0, 0), point(100000, 0)]);

describe("corridor geometry", () => {
  it("uses absolute chainages, positive offsets to the left and the vertical depth under the triangulated top", () => {
    const g = buildCorridor({
      ...road, startStationMm: 120000, intervalMm: 30000,
      profile: [pvi(120000, -2000), pvi(220000, -1000)],
      template: road.template.map(({ offsetMm }) => ({ offsetMm, deltaMm: -0.025 * Math.abs(offsetMm) })),
    });
    expect(g.sections.map(s => s.stationMm)).toEqual([120000, 150000, 180000, 210000, 220000]);
    expect(g.sections[1]).toEqual({
      stationMm: 150000, gradePct: 1, directionDeg: 0,
      points: [
        { x: 30000, y: -3000, z: -1775, offsetMm: -3000 },
        { x: 30000, y: 0, z: -1700, offsetMm: 0 },
        { x: 30000, y: 3000, z: -1775, offsetMm: 3000 },
      ],
    });
    expect(g.planAreaM2).toBeCloseTo(600, 9);
    expect(g.volumeM3).toBeCloseTo(210, 9);
    expect(g.surfaceAreaM2).toBeCloseTo(600 * Math.sqrt(1 + 0.01 ** 2 + 0.025 ** 2), 9);
    expect(g.faces).toHaveLength(16);
  });

  it.each([1, -1])("uses signed stationing on a tangent and a quarter circle (sign %d)", (sign) => {
    const alignment = [point(0, 0), point(10000, 0, sign * Math.tan(Math.PI / 8)), point(40000, sign * 30000)];
    expect(corridorPath(alignment).segments[1]?.kind).toBe("arc");
    const length = 10000 + 15000 * Math.PI;
    const g = buildCorridor({ ...flat(alignment), profile: [pvi(0), pvi(Math.round(length))] });
    expect(g.lengthMm).toBeCloseTo(length, 8);
    expect(g.sections.at(-1)?.stationMm).toBeCloseTo(length, 8);
    expect(g.sections.at(-1)?.directionDeg).toBeCloseTo(90 * sign, 8);
    expect(g.sections.at(-1)?.points[2]?.x).toBeCloseTo(40000 - sign * 3000, 8);
    expect(g.sections.filter(s => s.stationMm === 10000)).toHaveLength(1);
    expect(g.sections.length).toBeGreaterThan(30);
    expect(Math.abs(g.planAreaM2 - 6 * length / 1000)).toBeLessThan(0.13);
  });

  it("samples a vertical parabola, its tangent points and its true crest separately from the PVI", () => {
    const g = buildCorridor({ ...road, intervalMm: 100000, profile: [pvi(0), pvi(50000, 1000, 30000), pvi(100000, 500)] });
    const section = (s: number) => g.sections.find(r => r.stationMm === s);
    expect(section(35000)?.points[1]?.z).toBeCloseTo(700);
    expect(section(50000)?.points[1]?.z).toBeCloseTo(887.5);
    expect(section(55000)?.points[1]?.z).toBeCloseTo(900);
    expect(section(55000)?.gradePct).toBeCloseTo(0);
    expect(section(65000)?.points[1]?.z).toBeCloseTo(850);
    expect(section(65000)?.gradePct).toBeCloseTo(-1);
    expect(section(100000)?.gradePct).toBeCloseTo(-1);
  });

  it("mitres a right angle and prevents overlapping grid samples beside the join", () => {
    const g = buildCorridor({ ...flat([point(0, 0), point(10000, 0), point(10000, 10000)]), intervalMm: 2000 });
    const join = g.sections.find(s => s.stationMm === 10000);
    expect(join?.directionDeg).toBeCloseTo(45);
    expect(join?.points[0]?.x).toBeCloseTo(13000);
    expect(join?.points[0]?.y).toBeCloseTo(-3000);
    expect(join?.points[2]?.x).toBeCloseTo(7000);
    expect(join?.points[2]?.y).toBeCloseTo(3000);
    expect(join?.points[2]?.offsetMm).toBeCloseTo(3000 * Math.SQRT2);
    expect(g.planAreaM2).toBeCloseTo(120, 9);
  });

  it("preserves the exact strip area on a translated survey grid with adjacent crest and sag curves", () => {
    const g = buildCorridor({
      ...road, startStationMm: -50000, intervalMm: 25000,
      alignment: [point(430000000, 371000000), point(430060000, 371080000)],
      profile: [pvi(-50000), pvi(-25000, 500, 50000), pvi(25000, -500, 50000), pvi(50000)],
    });
    expect(g.planAreaM2).toBeCloseTo(600, 5);
    expect(g.sections.filter(s => s.stationMm === 0)).toHaveLength(1);
    expect(g.sections.find(s => s.stationMm === 0)?.gradePct).toBeCloseTo(-2);
    expect(g.sections.at(-1)?.points[1]).toEqual({ x: 430060000, y: 371080000, z: 0, offsetMm: 0 });
  });

  it("interpolates independent widths at absolute stations, preserves crossfalls and holds both ends", () => {
    const g = buildCorridor(corridorDesignSchema.parse({
      ...road, startStationMm: 20000, profile: [pvi(20000), pvi(120000)],
      template: [-3000, -1500, 0, 3000].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) / 40 })),
      widths: [{ stationMm: 25000, leftMm: 3400, rightMm: 3000 }, { stationMm: 45000, leftMm: 3000, rightMm: 3800 }],
    }));
    expect(g.sections.slice(0, 5).map(s => s.stationMm)).toEqual([20000, 25000, 30000, 40000, 45000]);
    expect(g.sections[0]?.points[3]?.offsetMm).toBeCloseTo(3400);
    expect(g.sections[2]?.points.map(p => p.offsetMm)).toEqual([-3200, -1600, 0, 3300]);
    expect(g.sections[2]?.points[1]?.z).toBeCloseTo(-40);
    expect(g.sections[2]?.points[3]?.z).toBeCloseTo(-82.5);
    expect(g.sections.at(-1)?.points[0]?.offsetMm).toBeCloseTo(-3800);
    expect(g.planAreaM2).toBeCloseTo(5 * 6.4 + 20 * 6.6 + 75 * 6.8, 8);
  });

  it("keeps fixed grid sections through a curve and tangent, with no mitre or rotation at either end", () => {
    const arc = flat([point(0, 0, -0.05), point(2000, 20000), point(5000, 30000)]);
    const g = buildCorridor({ ...arc, sectionDirectionDeg: 180 });
    for (const { points } of g.sections) {
      expect(points[2]?.y).toBeCloseTo(points[0]?.y ?? NaN, 8);
      expect(points[2]?.x).toBeCloseTo((points[0]?.x ?? NaN) - 6000, 8);
    }
    expect(g.sections.at(-1)?.points[2]?.y).toBeCloseTo(30000, 9);
    expect(g.planAreaM2).toBeCloseTo(180, 8);
    expect(() => buildCorridor({ ...arc, sectionDirectionDeg: 0 })).toThrow(/left/);
    expect(() => buildCorridor({ ...road, sectionDirectionDeg: 180 })).toThrow(/left/);
  });

  it("rejects invalid controls, collapsed arc tapers and width changes off the alignment", () => {
    const row = { stationMm: 4000, leftMm: 5000, rightMm: 3000 };
    expect(() => buildCorridor({ ...road, widths: [row, row] })).toThrow(/increase/);
    expect(() => buildCorridor({ ...road, widths: [{ ...row, stationMm: -1 }] })).toThrow(/alignment/);
    expect(() => buildCorridor({ ...road, widths: [{ ...row, rightMm: 0 }] })).toThrow(/positive/);
    expect(() => buildCorridor({ ...flat([point(0, 0, 1), point(10000, 0)]), widths: [row] })).toThrow(/radius/);
  });

  it("rejects bad stations, overlapping vertical curves, missing centreline and excessive work", () => {
    expect(() => buildCorridor({ ...road, profile: [pvi(0), pvi(99998)] })).toThrow(/span stations/);
    expect(() => buildCorridor({ ...road, profile: [pvi(0), pvi(50000), pvi(40000), pvi(100000)] })).toThrow(/increase/);
    expect(() => buildCorridor({ ...road, profile: [pvi(0), pvi(40000, 200, 30000), pvi(60000, 0, 30000), pvi(100000)] })).toThrow(/overlap/);
    expect(() => buildCorridor({ ...road, template: road.template.map(t => ({ ...t, deltaMm: 1 })) })).toThrow(/centreline/);
    expect(() => buildCorridor({ ...road, template: [...road.template].reverse() })).toThrow(/increase/);
    expect(() => buildCorridor({ ...road, template: [{ offsetMm: -0.00001, deltaMm: 0 }, ...road.template.slice(1)] })).toThrow(/triangle/);
    expect(() => buildCorridor({ ...road, intervalMm: 1 })).toThrow(/2,000/);
    expect(() => buildCorridor({ ...road, intervalMm: 100, template: Array.from({length: 15}, (_, i) => ({offsetMm: i - 7, deltaMm: 0})) })).toThrow(/8,000/);
  });

  it("rejects collapsed offsets, reversals, local folds and non-adjacent overlap", () => {
    expect(() => buildCorridor(flat([point(0, 0), point(0, 0)]))).toThrow(/length/);
    expect(() => buildCorridor(flat([point(0, 0, 1), point(6000, 0)]))).toThrow(/radius/);
    expect(() => buildCorridor(flat([point(0, 0), point(20000, 0), point(0, 0)]))).toThrow(/mitre/);
    expect(() => buildCorridor(flat([point(0, 0), point(2000, 0), point(2000, 20000)]))).toThrow(/folds/);
    expect(() => buildCorridor(flat([point(0, 0), point(60000, 60000), point(0, 60000), point(60000, 0)]))).toThrow(/footprint/);
  });
});

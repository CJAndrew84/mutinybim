/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { offsetAlignments } from "../src/offset-alignments";
import { kerbStrips } from "../src/kerb-solids";
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";

const main: CorridorDesign = {
  name: "Mainline", startStationMm: 1080000, intervalMm: 1000, depthMm: 475,
  alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
  profile: [{ stationMm: 1080000, elevationMm: 1132.5 }, { stationMm: 1200000, elevationMm: -67.5, curveLengthMm: 90000 },
    { stationMm: 1320000, elevationMm: -547.5 }],
  template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -.025 * Math.abs(offsetMm) })),
  kerb: { widthMm: 150, upstandMm: 125 },
  widths: [[1140, 3500], [1178, 5000], [1247, 5000], [1270, 3500]].map(([ch = 0, width = 0]) =>
    ({ stationMm: ch * 1000, leftMm: width, rightMm: width })),
};
const junction = { mainId: "thru", side: "left", stationMm: 1200000, leftRadiusMm: 6200, rightRadiusMm: 6200 } as const;
const side: CorridorDesign = {
  ...main, name: "Approach", startStationMm: 0, junction,
  alignment: [{ xMm: 120, yMm: 120 }, { xMm: 120, yMm: 60120 }],
  profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 8000, elevationMm: -200, curveLengthMm: 6000 },
    { stationMm: 60000, elevationMm: 1204 }],
  widths: [{ stationMm: 25000, leftMm: 3400, rightMm: 3400 }, { stationMm: 45000, leftMm: 3000, rightMm: 3000 }],
};
function fixture() {
  const base = commit(syntheticSiteModel("junction-test"), corridorCommand("thru", "lvl-site", main));
  return commit(base, corridorCommand("spur", "lvl-site", side));
}

it("keeps full chainage, trims the overlapping pavement, and creates exact circular kerb returns", () => {
  const model = fixture();
  const d = readCorridor(model.elements.thru).design, q = readCorridor(model.elements.spur).design;
  const g = buildCorridor(d), h = buildCorridor(q);
  expect(g.lengthMm).toBe(240000);
  expect(g.planAreaM2).toBeCloseTo(1978.5, 6);
  expect(q.alignment[0]).toEqual({ xMm: 0, yMm: 0 });
  expect(q.profile[0]?.elevationMm).toBeCloseTo(0);
  expect(h.sections[0]?.stationMm).toBe(5000);
  expect(h.planAreaM2).toBeCloseTo(20 * 6.8 + 20 * 6.4 + 15 * 6 + 2 * 6.2 ** 2 * (1 - Math.PI / 4), 1);
  expect(kerbStrips(d, g)).toHaveLength(3);
  expect(kerbStrips(q, h)).toHaveLength(2);
  const offsets = offsetAlignments(q, h);
  expect(offsets).toHaveLength(4);
  const arc = offsets[0];
  expect(arc?.points[0]?.bulge).toBeCloseTo(Math.tan(Math.PI / 8), 8);
  expect(arc?.points[0]?.x).toBeCloseTo(-9600);
  expect(arc?.points[1]?.x).toBeCloseTo(-3400);
  expect(arc?.points[1]?.y).toBeCloseTo(11200);
  expect(arc?.points[1]?.stationMm).toBeCloseTo(3100 * Math.PI, 5);
});

it("moves the side road in one mainline edit, protects stale edits, rejects overlapping openings and heals on detach", () => {
  const model = fixture();
  const parent = readCorridor(model.elements.thru), previous = readCorridor(model.elements.spur);
  const shifted = { ...main, alignment: main.alignment.map(p => ({ ...p, yMm: p.yMm + 1800 })) };
  const moved = commit(model, corridorCommand("thru", "lvl-site", shifted, parent.version));
  const saved = readCorridor(moved.elements.spur);
  expect(saved.design.alignment[0]?.yMm).toBeCloseTo(1800);
  expect(saved.version).toBeGreaterThan(previous.version);
  expect(() => commit(moved, corridorCommand("spur", "lvl-site", side, previous.version))).toThrow(/changed/);
  expect(() => commit(moved, corridorCommand("next", "lvl-site", side))).toThrow(/overlap/);
  const free = commit(moved, corridorCommand("spur", "lvl-site", { ...saved.design, junction: undefined }, saved.version));
  expect(readCorridor(free.elements.thru).design.openings).toBeUndefined();
  expect(readCorridor(free.elements.spur).design.tie).toBeUndefined();
});

it("edits a single return independently and carries station-based tapers into offset geometry", () => {
  const model = fixture();
  const r = readCorridor(model.elements.spur);
  const updated = commit(model, corridorCommand("spur", "lvl-site", { ...r.design,
    junction: { ...junction, leftRadiusMm: 7200, stationMm: 1201000 },
    offsets: [{ name: "Verge", controls: [{ stationMm: 10000, offsetMm: -4000 }, { stationMm: 50000, offsetMm: -6000 }] }],
  }, r.version));
  expect(readCorridor(updated.elements.thru).design.openings?.[0]).toMatchObject({ fromMm: 1190400, toMm: 1210600 });
  const child = readCorridor(updated.elements.spur).design;
  const found = offsetAlignments(child, buildCorridor(child)).find(o => o.name === "Verge");
  expect(found?.points.find(p => p.stationMm === 30000)?.x).toBeCloseTo(6000);
});

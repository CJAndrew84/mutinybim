/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { asElementId, type ModelState } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { WHOLE_MODEL_READ_SCOPE } from "@permitzip/bim-pack";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { corridorCommand, readCorridor } from "../src/corridor-model";
import { CIVIL_ROAD_NETWORK_READ, roadNetwork } from "../src/road-junction-report";
import { stripNetwork } from "../src/road-network";
import type { CorridorDesign } from "../src/corridor-types";

const main: CorridorDesign = {
  name: "Dale Road", startStationMm: 1080000, intervalMm: 1000, depthMm: 475,
  alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
  profile: [{ stationMm: 1080000, elevationMm: 0 }, { stationMm: 1320000, elevationMm: 0 }],
  template: [-5000, 0, 5000].map(offsetMm => ({ offsetMm, deltaMm: 0 })),
};
const junction = { mainId: "dale", stationMm: 1200000, side: "left", leftRadiusMm: 6200, rightRadiusMm: 6200 } as const;
const side: CorridorDesign = {
  ...main, name: "Mill Lane", startStationMm: 0,
  alignment: [{ xMm: 0, yMm: 0 }, { xMm: 0, yMm: 60000 }],
  profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 60000, elevationMm: 0 }],
  template: [-3400, 0, 3400].map(offsetMm => ({ offsetMm, deltaMm: 0 })),
  junction,
};
function tee() {
  const m = commit(syntheticSiteModel("mixed-roads"), corridorCommand("dale", "lvl-site", main));
  return commit(m, corridorCommand("mill", "lvl-site", side));
}
const graph = (m: ModelState) => withModelStatePacks(m, () => roadNetwork(m));

it("uses the full centreline through the setback and exposes identical kit and editor reads", () => {
  const m = tee(), before = JSON.stringify(m);
  const net = graph(m);
  expect(net.notRead).toEqual([]);
  expect(net.unjoined).toEqual([]);
  expect(net.nodes.filter(n => n.kind === "junction")).toMatchObject([{ x: 0, y: 0 }]);
  expect(net.edges.map(e => [e.corridorId, e.fromStationMm, e.toStationMm, e.lengthM])).toEqual([
    ["dale", 1080000, 1200000, 120], ["dale", 1200000, 1320000, 120], ["mill", 0, 60000, 60],
  ]);
  withModelStatePacks(m, () => {
    expect(CIVIL_ROAD_NETWORK_READ.run(m, {}, WHOLE_MODEL_READ_SCOPE)).toEqual(net);
    const scope = { ...WHOLE_MODEL_READ_SCOPE, complete: false, holdsAll: (kind: string) => kind !== "civil.corridor" };
    expect(CIVIL_ROAD_NETWORK_READ.run(m, {}, scope)).toMatchObject({ refused: expect.stringContaining("civil.corridor") });
    expect(stripNetwork(m).edges).toEqual([]);
  });
  expect(JSON.stringify(m)).toBe(before);
});

it.each(["dale", "corridor/dale"])("does not join or overwrite a crossing native road named %s", roadId => {
  const m = commit(tee(), { type: "civil.create_alignment", levelId: "lvl-site", id: "axis", name: "Vertical",
    points: [{ x: 60000, y: -50000 }, { x: 60000, y: 50000 }] });
  const strips = [{ use: "lane", widthMm: 3500 }];
  const mixed = commit(m, { type: "civil.layout_road", alignmentId: "axis", roadId, name: "Crossing", left: strips, right: strips });
  const net = graph(mixed);
  expect(net.notRead).toEqual([]);
  expect(new Set(net.edges.map(e => e.roadId)).size).toBe(3);
  expect(net.edges.filter(e => !e.corridorId)).toMatchObject([{ roadId, lengthM: 100 }]);
  expect(net.unjoined).toMatchObject([{ roadIds: [roadId, net.edges.find(e => e.corridorId === "dale")?.roadId] }]);
  expect(net.nodes.filter(n => n.kind === "junction")).toHaveLength(1);
});

it("does not invent a connection for a stale return, or a second node for opposite approaches", () => {
  const m = tee(), mill = m.elements.mill;
  if (!mill) throw new Error("Missing side road fixture.");
  const design = readCorridor(mill).design;
  const changed = { ...mill, corridor: { ...design, junction: { ...junction, leftRadiusMm: 7200 } } };
  const stale: ModelState = { ...m, elements: { ...m.elements, mill: changed } };
  expect(graph(stale).notRead).toMatchObject([{ id: "mill", message: expect.stringContaining("out of date") }]);
  expect(graph(stale).nodes.every(n => n.kind === "end")).toBe(true);
  const extra = { ...mill, id: asElementId("extra"), corridor: design };
  const duplicate: ModelState = { ...m, elements: { ...m.elements, extra } };
  expect(graph(duplicate).notRead.map(r => r.id).sort()).toEqual(["extra", "mill"]);
  expect(graph(duplicate).nodes.every(n => n.kind === "end")).toBe(true);
  const opposite = commit(m, corridorCommand("other", "lvl-site", {
    ...side, name: "Opposite", junction: { ...junction, side: "right" },
  }));
  const net = graph(opposite);
  expect(net.notRead).toEqual([]);
  expect(net.nodes.filter(n => n.kind === "junction")).toHaveLength(1);
  expect(net.edges.map(e => e.lengthM)).toEqual([120, 120, 60, 60]);
});

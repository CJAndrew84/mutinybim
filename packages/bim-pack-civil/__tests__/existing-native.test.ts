/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { civilExchange } from "../src/civil-exchange";
import { networkCommand } from "../src/network-design-command";
import { nativeStormSurvey, verifyNativeSurvey } from "../src/existing-native";
import { downstreamPath } from "../src/existing-hydraulics";
import { CIVIL_CLASS, CIVIL_PARAM } from "../src/ids";

function site() {
  const base = commit(syntheticSiteModel("existing-native"), {
    type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
  });
  const grid = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const withRim = commit(grid, {
    type: "set_element_values", elementIds: ["OF1"], values: { [CIVIL_PARAM.rimElevation]: 31500 },
  });
  return civilExchange(commit(withRim, networkCommand("carrier", "lvl-site", {
    name: "Carrier", service: "storm", material: "concrete", diameterMm: 300,
    nodes: [
      { name: "G1", xMm: -5000, yMm: 4500, rimMm: 0, invertMm: -1400 },
      { name: "MH1", xMm: 3000, yMm: 10500, rimMm: 0, invertMm: -1500 },
      { name: "Outfall", xMm: 28000, yMm: 10500, rimMm: 0, invertMm: -1800 },
    ],
  })));
}

const road = site();
const carrier = road.networks.find(s => s.id === "carrier");
if (!carrier) throw Error("Expected Civil storm network.");
const system = carrier;

test("uses connected structures and individual pipe inverts in model grid metres", () => {
  const survey = nativeStormSurvey(road, "carrier");
  expect(survey.nativeSystemId).toBe("carrier");
  expect(survey.nodes[0]).toMatchObject({ id: "carrier:n:0", kind: "Gully", x: 424995, y: 370004.5, rim: 100, invert: 98.6 });
  expect(survey.pipes[0]).toMatchObject({ from: "carrier:n:0", to: "carrier:n:1", diameter: 0.3, us: 98.6, ds: 98.5 });
  const reversed = nativeStormSurvey(road, "sys-storm");
  // The native P102 runs from MH1 to I2 in drawing order.
  expect(downstreamPath(reversed, "I2").filter(id => ["I2", "MH1", "OF1"].includes(id))).toEqual(["I2", "MH1", "OF1"]);
});

test("a terminal chamber without an outfall remains a manhole with a study boundary", () => {
  const nodes = system.nodes.map(n => n.classId === CIVIL_CLASS.outfall ? { ...n, classId: CIVIL_CLASS.manhole } : n);
  const survey = nativeStormSurvey({ ...road, networks: [{ ...system, nodes }] }, system.id);
  expect(survey.nodes.at(-1)).toMatchObject({ kind: "Manhole", boundary: true });
});

test("does not infer connections or missing levels and excludes services and owned design", () => {
  const read = (s: typeof system) => nativeStormSurvey({ ...road, networks: [s] }, s.id);
  expect(() => read({ ...system, pipes: system.pipes.map(p => ({ ...p, endId: undefined })) })).toThrow(/connections/);
  expect(() => read({ ...system, pipes: system.pipes.map(p => ({ ...p, endInvertM: undefined })) })).toThrow(/inverts/);
  expect(() => read({ ...system, nodes: system.nodes.map(n => ({ ...n, rimM: undefined })) })).toThrow(/levels/);
  expect(() => read({ ...system, serviceKind: "civil.water" })).toThrow(/independent/);
  expect(() => read({ ...system, id: "highway-sw-sys-highway-drainage-review-only" })).toThrow(/independent/);
  expect(() => nativeStormSurvey(road, "absent")).toThrow(/independent/);
});

test("accepts survey refinements but detects moved, resized, reconnected or deleted native assets", () => {
  const survey = nativeStormSurvey(road, system.id);
  survey.nodes.reverse();
  survey.pipes.reverse();
  for (const node of survey.nodes) {
    node.areaM2 = 75;
    node.offsiteLps = 1;
    node.condition = "Good";
    if (node.kind === "Outfall") node.limitLps = 9;
  }
  for (const pipe of survey.pipes) {
    pipe.n = 0.015;
    pipe.condition = "Poor";
  }
  verifyNativeSurvey(road, survey);
  const check = (s: typeof system) => verifyNativeSurvey({ ...road, networks: [s] }, survey);
  expect(() => check({ ...system, nodes: system.nodes.map(n => ({ ...n, x: n.x + 0.001 })) })).toThrow(/changed/);
  expect(() => check({ ...system, pipes: system.pipes.map(p => ({ ...p, diameterM: 0.45 })) })).toThrow(/changed/);
  expect(() => check({ ...system, pipes: system.pipes.map(p => ({ ...p, startInvertM: 99 })) })).toThrow(/changed/);
  expect(() => check({ ...system, pipes: system.pipes.map(p => ({ ...p, id: p.id + "-new" })) })).toThrow(/changed/);
  expect(() => check({ ...system, pipes: system.pipes.map(p => ({ ...p, endId: "carrier:n:2" })) })).toThrow(/changed/);
  expect(() => verifyNativeSurvey({ ...road, networks: [] }, survey)).toThrow(/independent/);
  verifyNativeSurvey({ ...road, networks: [] }, { ...survey, nativeSystemId: undefined });
});

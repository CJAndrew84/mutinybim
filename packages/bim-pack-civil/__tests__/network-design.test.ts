/** @jest-environment node */
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { designsLandXml, networksFromLandXml } from "../src/project-landxml";
import { networkCommand } from "../src/network-design-command";
import { networkClearances } from "../src/network-clearances";
import { listCivilNetworks, previewNetwork, type NetworkDesign } from "../src/network-design";
import { exportLandXmlPipeNetworks, parseLandXmlPipeNetworks } from "../src/landxml-networks";

const design: NetworkDesign = {
  name: "Carrier", service: "storm", diameterMm: 300, material: "concrete", minCoverMm: 1250, flowLps: 180,
  nodes: [
    { name: "G1", xMm: -5000, yMm: 4500, rimMm: 0, invertMm: -1400 },
    { name: "MH1", xMm: 3000, yMm: 10500, rimMm: 0, invertMm: -1500 },
    { name: "Outfall", xMm: 28000, yMm: 10500, rimMm: 0, invertMm: -1800 },
  ],
};
const site = syntheticSiteModel("network-design-test");
const save = (d: NetworkDesign | null, revision?: number) => networkCommand("carrier", "lvl-site", d, revision);
const carrier = (m: typeof site) => listCivilNetworks(m).find(n => n.id === "carrier");

test.each(["storm", "sanitary", "water", "fire_water", "gas", "electric", "telecom"] as const)("creates skew graded native %s runs", service => {
  const actual = carrier(commit(site, save({ ...design, service })));
  expect(actual?.design).toEqual({ ...design, service });
  expect(actual?.pipes[0]).toMatchObject({ start: { x: -5000, y: 4500, z: -1250 }, end: { x: 3000, y: 10500, z: -1350 }, gradientPct: 1 });
  expect(actual?.pipes).toHaveLength(2);
  if (!actual) throw new Error("Expected a saved network.");
  const xml = designsLandXml([], { networks: [actual] });
  expect(networksFromLandXml(xml).networks[0]).toEqual({ ...design, service });
});
test("capacity, head loss and minimum cover use the physical run", () => {
  const check = previewNetwork(design);
  expect(check.pipes[0]?.capacityLps).toBeCloseTo(Math.PI * .15 ** 2 * .075 ** (2 / 3) * .1 / .013 * 1000);
  expect(check.findings.join(" ")).toMatch(/cover.*capacity/);
  const water = previewNetwork({ ...design, service: "water", flowLps: 10 });
  expect(water.pipes[0]?.frictionLossM).toBeGreaterThan(0);
  expect(water.pipes[0]?.capacityLps).toBeUndefined();
});
test("updates stable model IDs, exports invert values and refuses stale removal", () => {
  const first = commit(site, save(design));
  const second = commit(first, save({ ...design, diameterMm: 375 }, first.revision));
  const n = carrier(second)!;
  expect(n.design?.diameterMm).toBe(375);
  expect(n.pipes[0]?.id).toBe(carrier(first)?.pipes[0]?.id);
  const xml = exportLandXmlPipeNetworks(second.elements, { linearUnit: "meter", networkIds: [n.id] }).xml;
  const net = parseLandXmlPipeNetworks(xml).networks[0];
  expect(net?.pipes[0]).toMatchObject({ nominalDiameterMm: 375, startInvertMm: -1400, endInvertMm: -1500 });
  expect(() => commit(second, save(null, first.revision))).toThrow(/changed/);
  const last = commit(second, save(null, second.revision));
  expect(Object.keys(last.elements).sort()).toEqual(Object.keys(site.elements).sort());
});

test("cross-service and same-service crossings interpolate both centreline levels and re-evaluate thresholds", () => {
  const a = commit(site, save({ ...design, nodes: [
    { name: "A", xMm: -40000, yMm: -30000, rimMm: 0, invertMm: -2000 },
    { name: "B", xMm: -20000, yMm: -30000, rimMm: 0, invertMm: -2200 },
  ] }));
  const b = (inv: number, service: NetworkDesign["service"] = "water") => commit(a, networkCommand("cross", "lvl-site", {
    ...design, service, diameterMm: 200, nodes: [
      { name: "C", xMm: -30000, yMm: -40000, rimMm: 0, invertMm: inv },
      { name: "D", xMm: -30000, yMm: -20000, rimMm: 0, invertMm: inv },
    ],
  }));
  const meet = (m: typeof site, v = 300) => networkClearances(m, v, 500).find(r => r.systemAId === "cross" || r.systemBId === "cross");
  const m = b(-1550);
  expect(meet(m)).toMatchObject({ kind: "crossing", stationAMm: 10000, stationBMm: 10000, pointMm: { x: -30000, y: -30000 },
    status: "vertical_clearance", verticalClearanceMm: 250, requiredMm: 300 });
  expect(meet(m, 250)?.status).toBe("clear");
  expect(meet(b(-1900, "storm"))?.status).toBe("clash");
  expect(() => networkClearances(m, -10)).toThrow();
  const parallel = commit(a, networkCommand("near", "lvl-site", { ...design, service: "gas", nodes: [
    { name: "E", xMm: -40000, yMm: -29400, rimMm: 0, invertMm: -1500 },
    { name: "F", xMm: -20000, yMm: -29400, rimMm: 0, invertMm: -1500 },
  ] }));
  expect(networkClearances(parallel)).toContainEqual(expect.objectContaining({ kind: "parallel", status: "horizontal_clearance", horizontalClearanceMm: 300 }));
});

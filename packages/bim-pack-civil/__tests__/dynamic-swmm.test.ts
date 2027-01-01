/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { civilExchange } from "../src/civil-exchange";
import { corridorCommand } from "../src/corridor-model";
import { exampleSettings, roadCatchments } from "../src/drainage-planner";
import { generateHighwayDrainage } from "../src/existing-drainage";
import { existingStudy, type ExistingNetwork } from "../src/existing-types";
import { buildDynamicInput, defaultDynamicSettings, type DynamicInput } from "../src/dynamic-swmm";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

function fixture() {
  const base = commit(syntheticSiteModel("dynamic-study"), { type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } });
  const site = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const road = civilExchange(commit(site, corridorCommand("road", "lvl-site", {
    name: "Study road", startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) / 50 })),
  })));
  const g = roadCatchments(road, exampleSettings).find(q => q.area > 0);
  if (!g) throw Error("Missing gully.");
  const network: ExistingNetwork = {
    name: "Survey", source: "Synthetic", crs: "EPSG:27700", verticalDatum: "Newlyn",
    nodes: [
      { id: "G", kind: "Gully", x: g.x, y: g.y, rim: g.z, invert: g.z - 1.5, areaM2: 30, offsiteLps: 1 },
      { id: "B", kind: "Manhole", x: g.x, y: g.y + 12, rim: g.z, invert: g.z - 1.8, boundary: true },
      { id: "H", kind: "Manhole", x: 425140, y: 370008, rim: 99.35, invert: 96.65, offsiteLps: 2 },
      { id: "O", kind: "Outfall", x: 425170, y: 370008, rim: 99, invert: 96.35 },
    ],
    pipes: [
      { id: "L", from: "G", to: "B", diameter: 0.225, us: g.z - 1.5, ds: g.z - 1.8 },
      { id: "P", from: "H", to: "O", diameter: 0.45, us: 96.65, ds: 96.45, n: 0.014 },
    ],
  };
  const choices = generateHighwayDrainage(road, { ...exampleSettings,
    existing: { ...existingStudy(network), strategy: "connect", connection: "H", replaceRoad: true } });
  const job = choices.find(q => q.Assessment?.reused.length);
  if (!job || !job.Assessment) throw Error("Expected a connection and reuse.");
  return { job, network };
}
const { job, network } = fixture();

function section(input: DynamicInput, name: string) {
  const body = input.inp.split("[" + name + "]\n")[1];
  if (!body) throw Error("Missing section " + name);
  return (body.split("\n\n")[0] ?? "").split("\n").map(row => row.split(" "));
}
function key(input: DynamicInput, id: string) {
  const match = Object.entries(input.ids).find(([, label]) => label === id);
  if (!match) throw Error("Missing ID " + id);
  return match[0];
}

test("three scenarios conserve road areas and external inflows without duplicate discharge injection", () => {
  const existing = buildDynamicInput(job, "existing");
  const proposed = buildDynamicInput(job, "proposed");
  const combined = buildDynamicInput(job, "combined");
  expect(existing.areaM2).toBeCloseTo(30);
  expect(proposed.areaM2).toBeCloseTo(job.Summary.area);
  expect(combined.areaM2).toBeCloseTo(840);
  expect([existing.offsiteLps, proposed.offsiteLps, combined.offsiteLps]).toEqual([3, 0, 3]);
  expect(section(combined, "INFLOWS").reduce((total, r) => total + Number(r[5]), 0)).toBeCloseTo(12.6);
  expect(section(combined, "INFLOWS").find(r => r[0] === key(combined, "H"))?.slice(-2)).toEqual(["0", "2"]);
  expect(Object.values(combined.ids)).not.toContain("OF001");
  expect(Object.values(proposed.ids)).toContain("OF001");
  const terminal = job.Pipes.find(p => p.DSNode === "OF001");
  if (!terminal) throw Error("Missing new pipe.");
  const links = section(combined, "CONDUITS");
  expect(links.find(r => r[0] === key(combined, terminal.Id))?.[2]).toBe(key(combined, "H"));
  expect(links.find(r => r[0] === key(combined, "P"))?.slice(3, 7)).toEqual(["30", "0.014", "96.65", "96.45"]);
  expect(section(combined, "JUNCTIONS").some(r => r[0] === key(combined, "B"))).toBe(true);
  for (const [id] of section(combined, "OUTFALLS")) expect(links.filter(r => r[2] === id)).toHaveLength(1);
});

test("uses the connected diversion instead of the superseded run and preserves safe SWMM identifiers", () => {
  const replacement = "Diversion / a long pipe identifier longer than 31 characters";
  const diverted = { ...job, Diversions: {
    network: { ...network, pipes: network.pipes.map(p => p.id === "P" ? { ...p, id: replacement } : p) },
    pipes: [replacement], nodes: [], rows: [], warnings: [], blocked: [],
  } };
  const existing = buildDynamicInput(diverted, "existing");
  const combined = buildDynamicInput(diverted, "combined");
  expect(Object.values(existing.ids)).toContain("P");
  expect(Object.values(existing.ids)).not.toContain(replacement);
  expect(Object.values(combined.ids)).not.toContain("P");
  expect(key(combined, replacement)).toMatch(/^P\d+$/);
});

test("applies controlled storage only at the generated outlet and a fixed stage at physical boundaries", () => {
  const settings = { ...defaultDynamicSettings, profile: "triangular" as const, tailwaterM: 0.2, storageM3: 20 };
  const existing = buildDynamicInput(job, "existing", settings);
  const combined = buildDynamicInput(job, "combined", settings);
  expect(existing.inp).not.toContain("[STORAGE]");
  expect(combined.inp).toContain("LINK_OFFSETS ELEVATION");
  expect(combined.inp).toContain("FLOW_ROUTING DYNWAVE");
  expect(combined.inp).toContain("FUNCTIONAL 0 1 20");
  expect(section(combined, "TIMESERIES").map(r => r[3])).toEqual(["0", "2", "0", "0"]);
  expect(section(combined, "OUTLETS")[0]?.slice(1, 3)).toEqual([key(combined, "Trial storage"), key(combined, "H")]);
  expect(section(combined, "OUTFALLS").find(r => r[0] === key(combined, "O"))?.slice(2)).toEqual(["FIXED", "96.55", "NO"]);
  expect(section(combined, "JUNCTIONS").find(r => r[0] === key(combined, "B"))?.[3]).toBe("0.2");
  expect(section(combined, "JUNCTIONS").find(r => r[0] === key(combined, "H"))?.[3]).toBe("0");
  expect(() => buildDynamicInput({ ...job, Settings: { ...job.Settings, discharge: 0 } }, "combined", settings)).toThrow(/target/);
  expect(() => buildDynamicInput(job, "existing", { ...settings, tailwaterM: NaN })).toThrow(/tailwater/);
});

test("refuses missing ties and disconnected reaches instead of silently creating another outlet", () => {
  const assessment = job.Assessment;
  if (!assessment) throw Error("Missing assessment.");
  expect(() => buildDynamicInput({ ...job, Assessment: { ...assessment, connection: "lost" } }, "combined")).toThrow(/receiving/);
  expect(() => buildDynamicInput({ ...job, Pipes: job.Pipes.slice(1) }, "combined")).toThrow(/disconnected/);
});

test("preserves a shared outlet, both incoming conduits and unreplaced local runoff", () => {
  const assessment = job.Assessment, existing = job.Settings.existing;
  if (!assessment || !existing) throw Error("Missing assessment.");
  const shared = buildDynamicInput({ ...job,
    Settings: { ...job.Settings, existing: { ...existing, replaceRoad: false } },
    Assessment: { ...assessment, connection: "O" },
  }, "combined");
  expect(shared.areaM2).toBeCloseTo(870);
  const links = section(shared, "CONDUITS");
  expect(links.filter(r => r[2] === key(shared, "O"))).toHaveLength(2);
  const virtual = key(shared, "Boundary after O");
  expect(links.filter(r => r[2] === virtual)).toHaveLength(1);
  expect(section(shared, "OUTFALLS").some(r => r[0] === virtual)).toBe(true);
});

test("bounds saved node and link samples for extended storms without coarsening routing", () => {
  const large = buildDynamicInput({ ...job, Settings: { ...job.Settings, duration: 1440 } }, "combined",
    { ...defaultDynamicSettings, storageM3: 10000 });
  const interval = large.inp.match(/REPORT_STEP (\d+):(\d+):(\d+)/);
  if (!interval) throw Error("Missing report step.");
  const seconds = Number(interval[1]) * 3600 + Number(interval[2]) * 60 + Number(interval[3]);
  expect(seconds).toBeGreaterThan(30);
  expect((Math.ceil(48 * 3600 / seconds) + 1) * Object.keys(large.ids).length).toBeLessThanOrEqual(100000);
  expect(large.inp).toContain("ROUTING_STEP 0.5");
  expect(large.notes.join(" ")).toContain("Save results every " + seconds + " s");
  expect(buildDynamicInput(job, "existing").inp).toContain("REPORT_STEP 00:00:30");
});

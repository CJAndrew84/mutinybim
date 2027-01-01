/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { proposeDiversions } from "../src/drainage-diversions";
import { exampleSettings, type DrainageJob, type DrainageRoad } from "../src/drainage-planner";
import { assessHydraulics, downstreamPath } from "../src/existing-hydraulics";
import { existingNetworkSchema, existingStudy, type ExistingNetwork } from "../src/existing-types";

const road = { corridors: [{
  sections: [-20, 50].map(x => ({ points: [-20, 20].map(y => ({ x, y, z: 10 })) })),
  faces: [{ a: 0, b: 1, c: 2 }, { a: 1, b: 2, c: 3 }],
}] } as unknown as DrainageRoad;

function fixture(...required: string[]) {
  const survey: ExistingNetwork = {
    name: "Survey", source: "Synthetic", crs: "EPSG:27700", verticalDatum: "Newlyn",
    nodes: [
      { id: "A", kind: "Gully", x: 0, y: 0, invert: 8, rim: 10, areaM2: 50 },
      { id: "B", kind: "Manhole", x: 20, y: 0, invert: 7.5, rim: 10 },
      { id: "C", kind: "Outfall", x: 40, y: 0, invert: 7, rim: 10, limitLps: 100 },
    ],
    pipes: [
      { id: "P", from: "A", to: "B", us: 8, ds: 7.6, diameter: 0.225, outer: 0.26, condition: "Good" },
      { id: "Q", from: "B", to: "C", us: 7.5, ds: 7, diameter: 0.3 },
    ],
  };
  const study = existingStudy(survey);
  const job = {
    Settings: { ...exampleSettings, existing: study },
    Assessment: { impact: { rows: required.map(id => ({ id, action: "Divert", reason: "Clearance" })) } },
    Nodes: [{ Id: "new", Type: "Manhole", Easting: 10, Northing: 0, CoverLevel: 10, InvertLevel: 7,
      Diameter: 1.2, SumpDepth: 0.1 }],
    Pipes: [],
    Utilities: [{ Id: "Water", Diameter: 0.3, Points: [{ x: 8, y: 2, z: 7.9 }, { x: 12, y: 2, z: 7.9 }] }],
  } as unknown as DrainageJob;
  return { job, study, survey };
}

test("routes round new works and a service, retaining the exact surveyed drops and the downstream flow path", () => {
  const { job, survey } = fixture("P");
  const original = structuredClone(survey);
  const plan = proposeDiversions(road, job);
  expect(plan.blocked).toEqual([]);
  expect(plan.rows).toHaveLength(1);
  expect(plan.rows[0]?.minGap).toBeGreaterThanOrEqual(exampleSettings.clearance);
  expect(plan.rows[0]?.minCover).toBeCloseTo(10 - 8 - (0.225 + 0.26) / 2);
  expect(plan.nodes.length).toBeGreaterThan(0);
  expect(plan.pipes.length).toBe(plan.nodes.length + 1);
  expect(plan.network.pipes.some(p => p.id === "P")).toBe(false);
  const links = plan.network.pipes.filter(p => plan.pipes.includes(p.id));
  expect(links[0]).toMatchObject({ from: "A", us: 8 });
  expect(links.at(-1)).toMatchObject({ to: "B", ds: 7.6 });
  for (const [i, p] of links.entries()) {
    expect(p.us).toBeGreaterThan(p.ds);
    expect(p).toMatchObject({ condition: "Good", diameter: 0.225, outer: 0.26 });
    if (i) expect(links[i - 1]).toMatchObject({ to: p.from, ds: p.us });
  }
  const checked = existingNetworkSchema.parse(plan.network);
  expect(downstreamPath(checked, "A").slice(-3)).toEqual(["B", "Q", "C"]);
  const audit = assessHydraulics(checked, exampleSettings, { replaced: [], additions: [] });
  expect(audit.blocked).toEqual([]);
  expect(audit.combined).toBeCloseTo(0.75);
  expect(survey).toEqual(original);
  expect(proposeDiversions(road, job)).toEqual(plan);
});

test("moves selected structures with their catchments and reconnects every incident run without claiming another asset", () => {
  const { job, survey } = fixture("B", "A");
  const plan = proposeDiversions(road, job);
  expect(plan.blocked).toEqual([]);
  expect(plan.rows.filter(r => !r.required).map(r => r.id).sort()).toEqual(["P", "Q"]);
  expect(plan.rows.filter(r => r.required).map(r => r.id)).toEqual(["B", "A"]);
  expect(plan.network.nodes.find(n => n.id === "A")).toMatchObject({ invert: 8, areaM2: 50 });
  expect(plan.network.nodes.find(n => n.id === "B")).not.toEqual(survey.nodes[1]);
  expect(plan.network.nodes.find(n => n.id === "C")).toEqual(survey.nodes[2]);
  expect(downstreamPath(plan.network, "A")).toContain("B");
  expect(downstreamPath(plan.network, "A").at(-1)).toBe("C");
});

test("protects the receiving interface and locked incident links, and refuses adverse connections", () => {
  const { job, study, survey } = fixture("B");
  study.decisions.push({ id: "P", action: "Reuse", note: "Keep lateral." });
  const locked = proposeDiversions(road, job);
  expect(locked.blocked.join(" ")).toMatch(/protected/);
  expect(locked.network).toEqual(survey);
  study.decisions = [];
  if (!job.Assessment) throw Error("Missing assessment.");
  job.Assessment.connection = "B";
  expect(proposeDiversions(road, job).blocked.join(" ")).toMatch(/protected/);
  const bad = fixture("P");
  bad.survey.pipes[0]!.us = 7;
  expect(proposeDiversions(road, bad.job).blocked.join(" ")).toMatch(/falling/);
});

test("reports incomplete ground and unavoidable overlap without suppressing either, and never invents diversion work", () => {
  const { job, survey } = fixture();
  expect(proposeDiversions(road, job)).toMatchObject({ network: survey, rows: [], nodes: [], pipes: [] });
  const blocked = fixture("P").job;
  blocked.Utilities.push({ Id: "Bank", Kind: "Utilities", Diameter: 1,
    Points: [{ x: 10, y: -25, z: 7.9 }, { x: 10, y: 25, z: 7.9 }] });
  const plan = proposeDiversions({ ...road, corridors: [] }, blocked);
  expect(plan.rows[0]?.minGap).toBeLessThan(0);
  expect(plan.rows[0]?.minCover).toBeUndefined();
  expect(plan.rows[0]?.issues.join(" ")).toMatch(/coverage.*overlaps/i);
});

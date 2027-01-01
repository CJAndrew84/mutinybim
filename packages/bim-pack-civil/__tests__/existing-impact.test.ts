/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { assessImpact, roadLevel } from "../src/existing-impact";
import { exampleSettings } from "../src/drainage-planner";
import type { DrainageJob, DrainageRoad } from "../src/drainage-planner";
import type { ExistingNetwork, HydraulicReport, Rates } from "../src/existing-types";

const settings = exampleSettings;
const rates: Rates = { pipeCostM: 100, trenchCostM3: 20, nodeCost: 500,
  pipeCarbonM: 10, trenchCarbonM3: 3, nodeCarbon: 60 };
const hydraulic: HydraulicReport = { rows: [{ id: "P", kind: "Pipe", existing: 1,
  proposed: 0, combined: 1, overload: false, path: ["P", "M"] }], warnings: [], blocked: [],
  existing: 1, proposed: 0, combined: 1, removed: 0 };
const network: ExistingNetwork = {
  name: "Existing", source: "Synthetic", crs: "EPSG:27700", verticalDatum: "Newlyn",
  nodes: [
    { id: "G", kind: "Gully", x: 0, y: 0, rim: 10, invert: 8.5, diameter: 0.45 },
    { id: "M", kind: "Manhole", x: 10, y: 0, rim: 10, invert: 8, diameter: 1.2, boundary: true },
  ],
  pipes: [{ id: "P", from: "G", to: "M", us: 8.5, ds: 8, diameter: 0.3, outer: 0.34 }],
};

// Narrow dip at 4.93 m between whole-metre sampling locations.
function road(dip = 10, xmax = 11) {
  const sections = [[-1, 10], [4.92, 10], [4.93, dip], [4.94, 10], [xmax, 10]].map(([x, z]) => ({
    points: [-1, 1].map(y => ({ x, y, z })),
  }));
  const faces = [0, 2, 4, 6].flatMap(a => [{ a, b: a + 1, c: a + 2 }, { a: a + 1, b: a + 2, c: a + 3 }]);
  return { corridors: [{ sections, faces }] } as unknown as DrainageRoad;
}
function job(x: number, y: number, z: number) {
  return {
    Nodes: [
      { Id: "A", Type: "Manhole", Easting: x, Northing: -4, InvertLevel: z + 0.1, CoverLevel: 10, Diameter: 1.2, SumpDepth: 0.1 },
      { Id: "B", Type: "Outfall", Easting: x, Northing: y, InvertLevel: z, CoverLevel: 10, Diameter: 0.45, SumpDepth: 0 },
    ],
    Pipes: [{ Id: "New", USNode: "A", DSNode: "B", Diameter: 0.1, OutsideDiameterM: 0.14,
      USInvert: z + 0.1, DSInvert: z, Length: y + 4, GrossTrenchM3: 12 }],
    Utilities: [],
  } as unknown as DrainageJob;
}

test("detects the exact cover minimum and re-evaluates edited road and geometry without revision bumps", () => {
  const surface = road(9.1);
  const local = structuredClone(network);
  const assess = () => assessImpact(local, surface, settings, undefined, hydraulic, [], rates, []);
  expect(roadLevel(surface, 4.93, 0)).toBeCloseTo(9.1);
  const p = assess().rows.find(r => r.id === "P");
  expect(p?.existingCover).toBeCloseTo(1.18);
  expect(p?.proposedCover).toBeCloseTo(9.1 - (8.5 - 0.05 * 4.93) - 0.32);
  expect(p?.levelDelta).toBeCloseTo(-0.9);
  expect(p?.action).toBe("Divert");
  for (const section of surface.corridors[0]?.sections ?? []) {
    for (const q of section.points) q.z = 10;
  }
  expect(assess().rows.at(-1)?.action).toBe("Retain");
  local.nodes[0]!.rim = 10.05;
  expect(assess().rows[0]?.action).toBe("Adjust");
  expect(assess().rows[0]?.levelDelta).toBeCloseTo(-0.05);
  local.pipes[0]!.outer = 0.46;
  expect(assess().rows.at(-1)?.proposedCover).toBeCloseTo(1.12);
});

test("does not extrapolate beyond the proposed road or silently bridge gaps in the mesh", () => {
  const surface = road(10, 6);
  const impact = assessImpact(network, surface, settings, undefined, hydraulic, [], rates, []);
  expect(roadLevel(surface, 10, 0)).toBeUndefined();
  expect(impact.rows[1]?.proposedCover).toBeUndefined();
  expect(impact.rows.at(-1)?.reason).toMatch(/partial/i);
  expect(impact.warnings.join(" ")).toMatch(/outside road faces/i);
  const original = road();
  const gap = { ...original, corridors: original.corridors.map(c => ({ ...c, faces: c.faces.filter((_, i) => i < 2 || i > 3) })) };
  expect(assessImpact(network, gap, settings, undefined, hydraulic, [], rates, []).rows.at(-1)?.reason).toMatch(/partial/i);
});

test("screens 3D crossings, excluding owned services, and prices gross excavation and intervention allowances once", () => {
  const plan = job(5, 4, 8.3);
  const assess = () => assessImpact(network, road(), settings, plan, hydraulic, [], rates, []);
  const impact = assess();
  expect(impact.rows.at(-1)?.gap).toBeCloseTo(-0.24);
  expect(impact.rows.at(-1)?.action).toBe("Divert");
  const trench = 12 + 10 * (0.34 + 0.6) * (1.75 + 0.02 + 0.15);
  expect(impact.excavation).toBeCloseTo(trench);
  expect(impact.newLength).toBeCloseTo(18);
  expect(impact.cost).toBeCloseTo(18 * 100 + trench * 20 + 2 * 500);
  expect(impact.carbon).toBeCloseTo(18 * 10 + trench * 3 + 2 * 60);

  const deep = job(5, 4, 6);
  const route = { Id: "Civil-P", Diameter: 0.34, Kind: "Drainage",
    Points: [{ x: 0, y: 0, z: 8.65 }, { x: 10, y: 0, z: 8.15 }] };
  deep.Utilities = [route];
  const other = () => assessImpact(network, road(), settings, deep, hydraulic, [], rates, []);
  expect(other().rows.every(r => !r.conflict)).toBe(true);
  expect(other().newLength).toBe(8);
  route.Id = "Water";
  expect(other().rows.at(-1)?.reason).toContain("Water");
});

test("exempts the intended tie and prices a boundary connection once, while an independent coincident outlet conflicts", () => {
  const plan = job(10, 0, 8);
  const tied = assessImpact(network, road(), settings, plan, hydraulic, [], rates, ["M"]);
  expect(tied.rows[1]).toMatchObject({ action: "Extend", conflict: false });
  expect(tied.rows[1]?.reason).toMatch(/boundary/i);
  expect(tied.blocked).toEqual([]);
  expect(tied.cost).toBe(4 * 100 + 12 * 20 + 2 * 500);
  const separate = assessImpact(network, road(), settings, plan, hydraulic, [], rates, []);
  expect(separate.rows[1]?.conflict).toBe(true);
});

test("preserves lock notes and surfaces conflicts when decisions, condition or loading invalidate a route", () => {
  const impact = assessImpact(network, road(9.1), settings, undefined, hydraulic,
    [{ id: "P", action: "Retain", note: "Owner request" }, { id: "old", action: "Reuse", note: "" }], rates, []);
  expect(impact.rows.at(-1)).toMatchObject({ locked: true, action: "Retain", conflict: true });
  expect(impact.rows.at(-1)?.reason).toContain("Owner request");
  expect(impact.blocked).toHaveLength(2);
  const reused = ["G", "P", "M"];
  const ok = assessImpact(network, road(), settings, undefined, hydraulic, [], rates, reused);
  expect(ok.reusedLength).toBe(10);
  expect(ok.newLength).toBe(0);
  expect(ok.cost).toBe(0);
  const failed = structuredClone(network);
  failed.pipes[0]!.condition = "Failed";
  const bad = assessImpact(failed, road(), settings, undefined, hydraulic, [], rates, reused);
  expect(bad.rows.at(-1)?.action).toBe("Replace");
  expect(bad.blocked.length).toBeGreaterThan(0);
  for (const action of ["Remove", "Abandon"] as const) {
    const lost = assessImpact(network, road(), settings, undefined, hydraulic, [{ id: "P", action, note: "" }], rates, []);
    expect(lost.warnings.join(" ")).toMatch(/unpriced/i);
    expect(lost.blocked.join(" ")).toMatch(/flow path/i);
  }
});

test("flags original cover shortfalls without assuming unnecessary diversions or releasing unverified reuse", () => {
  const raised = structuredClone(network);
  raised.pipes[0]!.us = 9;
  const review = (surface: DrainageRoad, reused: string[] = []) =>
    assessImpact(raised, surface, settings, undefined, hydraulic, [], rates, reused);
  const flat = review(road());
  expect(flat.rows.at(-1)).toMatchObject({ action: "Retain", conflict: true });
  expect(flat.rows.at(-1)?.reason).toMatch(/Pre-existing/);
  expect(flat.newLength).toBe(0);
  expect(flat.blocked).toEqual([]);
  expect(review(road(), ["G", "P", "M"]).blocked.join(" ")).toMatch(/reuse/);
  expect(review(road(9.1)).rows.at(-1)?.action).toBe("Divert");
});

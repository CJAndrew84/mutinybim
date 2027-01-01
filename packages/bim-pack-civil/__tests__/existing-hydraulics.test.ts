/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { exampleSettings } from "../src/drainage-planner";
import type { ExistingNetwork, LoadCase } from "../src/existing-types";
import { assessHydraulics, downstreamPath } from "../src/existing-hydraulics";

const settings = { ...exampleSettings, rain: 60, runoff: 0.9, n: 0.013, utilisation: 0.85 };
const noChange: LoadCase = { replaced: [], additions: [] };
const change: LoadCase = { replaced: ["A"], additions: [{ id: "M", flowLps: 5 }, { id: "M", flowLps: 1 }] };

function site(diameter = 0.225): ExistingNetwork {
  return {
    name: "Tributaries", source: "Synthetic gravity network", crs: "EPSG:27700", verticalDatum: "Newlyn",
    nodes: [
      { id: "M", x: 10, y: 0, rim: 100, invert: 98.5, kind: "Manhole", offsiteLps: 1 },
      { id: "O", x: 20, y: 0, rim: 100, invert: 98.4, kind: "Outfall", limitLps: 15 },
      { id: "A", x: 0, y: 0, rim: 100, invert: 98.6, kind: "Gully", areaM2: 200, offsiteLps: 2 },
      { id: "B", x: 10, y: 10, rim: 100, invert: 98.6, kind: "Gully", areaM2: 400 },
      { id: "C", x: 0, y: 50, rim: 100, invert: 98.6, kind: "Gully", areaM2: 200 },
      { id: "X", x: 10, y: 50, rim: 100, invert: 98.5, kind: "Manhole", boundary: true },
    ],
    pipes: [
      { id: "MO", from: "M", to: "O", diameter, us: 98.5, ds: 98.4, n: 0.013 },
      { id: "CX", from: "C", to: "X", diameter: 0.15, us: 98.6, ds: 98.5 },
      { id: "AM", from: "A", to: "M", diameter: 0.15, us: 98.6, ds: 98.5 },
      { id: "BM", from: "B", to: "M", diameter: 0.15, us: 98.6, ds: 98.5 },
    ],
  };
}

test("replaces road runoff only, conserving external and independent contributions through each confluence", () => {
  const network = site();
  const result = assessHydraulics(network, settings, change);
  // At this storm, 200 m² contributes 3 L/s. A's additional 2 L/s stays.
  expect(result.existing).toBeCloseTo(15);
  expect(result.removed).toBeCloseTo(3);
  expect(result.proposed).toBeCloseTo(6);
  expect(result.combined).toBeCloseTo(18);
  expect(result.rows).toHaveLength(6);
  const row = (id: string) => result.rows.find(r => r.id === id);
  expect(row("AM")?.combined).toBeCloseTo(2);
  expect(row("BM")?.combined).toBeCloseTo(6);
  expect(row("MO")?.combined).toBeCloseTo(15);
  expect(row("MO")?.existing).toBeCloseTo(12);
  expect(row("MO")?.proposed).toBeCloseTo(6);
  expect(row("O")?.combined).toBeCloseTo(15);
  expect(row("X")?.combined).toBeCloseTo(3);
  expect(row("X")?.capacity).toBeUndefined();
  expect(result.blocked).toEqual([]);
  expect(result.warnings.join(" ")).toMatch(/X.*boundary.*onward.*discharge limit/);
  expect(network).toEqual(site());
});

test("paths include every intermediate asset and finish at the correct terminal", () => {
  const network = site();
  expect(downstreamPath(network, "A")).toEqual(["A", "AM", "M", "MO", "O"]);
  expect(downstreamPath(network, "CX")).toEqual(["CX", "X"]);
  expect(downstreamPath(network, "O")).toEqual(["O"]);
  expect(() => downstreamPath(network, "old")).toThrow(/Unknown/);
  const report = assessHydraulics(network, settings, noChange);
  expect(report.rows.find(r => r.id === "BM")?.path).toEqual(["BM", "M", "MO", "O"]);
});

test("checks headroom separately from overload, carrying unmet demand through a downstream bottleneck", () => {
  // 150 mm bore at 1 in 100 and n 0.013 carries 15.2294 L/s at full flow.
  const network = site(0.15);
  const screen = assessHydraulics(network, { ...settings, n: 0.014 }, change);
  const row = screen.rows.find(r => r.id === "MO");
  expect(row?.capacity).toBeCloseTo(15.2294, 4);
  expect(row?.gradient).toBeCloseTo(0.01);
  expect(row?.length).toBe(10);
  expect(row?.overload).toBe(false);
  expect(screen.blocked).toEqual([expect.stringMatching(/MO.*headroom/)]);
  const overload = assessHydraulics(network, settings, { replaced: [], additions: [{ id: "A", flowLps: 5 }] });
  expect(overload.rows.filter(r => r.overload).map(r => r.id)).toEqual(["MO", "O"]);
  expect(overload.rows.find(r => r.id === "O")?.combined).toBeCloseTo(17);
  expect(overload.blocked.join(" ")).toMatch(/MO.*capacity.*O.*discharge limit/);
});

test("checks boundary loads and does not treat a zero discharge limit as absent", () => {
  const network = site();
  network.nodes = network.nodes.map(n => n.id === "X" ? { ...n, limitLps: 0 } : n);
  const isolated = assessHydraulics(network, settings, { replaced: ["C"], additions: [] });
  expect(isolated.warnings.join(" ")).toMatch(/X already exceeds/);
  expect(isolated.blocked).toEqual([]);
  const direct = assessHydraulics(network, settings, { replaced: ["C"], additions: [{ id: "X", flowLps: 1 }] });
  expect(direct.blocked).toEqual([expect.stringMatching(/X.*discharge limit/)]);
  expect(direct.rows.find(r => r.id === "CX")?.combined).toBe(0);
});

test("retains adverse grades as diagnostics without inventing gravity capacity", () => {
  const network = site();
  network.pipes = network.pipes.map(p => p.id === "AM" ? { ...p, ds: 98.65 } : p);
  const report = assessHydraulics(network, settings, noChange);
  expect(report.blocked.join(" ")).toMatch(/AM.*adverse/);
  expect(report.rows.find(r => r.id === "AM")).toMatchObject({ capacity: 0, overload: true });
  expect(report.rows.find(r => r.id === "MO")?.combined).toBeCloseTo(12);
});

test("rejects cyclic or ambiguous routing and broken references before aggregating", () => {
  const network = site();
  const { pipes, nodes } = network;
  const link = { id: "new", from: "A", to: "O", diameter: 0.15, us: 98.6, ds: 98.4 };
  const check = (data: Partial<ExistingNetwork>) => assessHydraulics({ ...network, ...data }, settings, noChange);
  expect(() => check({ pipes: [...pipes, link] })).toThrow(/Multiple/);
  expect(() => check({ pipes: [...pipes, { ...link, from: "missing" }] })).toThrow(/connections/);
  expect(() => check({ pipes: [...pipes, { ...link, from: "X" }] })).toThrow(/boundary/);
  expect(() => check({ pipes: [...pipes, { ...link, id: "a" }] })).toThrow(/Duplicate/);
  expect(() => check({ pipes: pipes.map(p => p.id === "MO" ? { ...p, to: "A" } : p) })).toThrow(/Cycle/);
  expect(() => check({ pipes: pipes.filter(p => p.id !== "MO") })).toThrow(/missing downstream/);
  expect(() => check({ nodes: nodes.map(n => n.id === "A" ? { ...n, x: 10 } : n) })).toThrow(/length/);
});

test("rejects untraceable, negative or non-finite proposed contributions", () => {
  const check = (id: string, flowLps: number) => assessHydraulics(site(), settings, { replaced: [], additions: [{ id, flowLps }] });
  expect(() => check("M", NaN)).toThrow(/flow/);
  expect(() => check("M", -1)).toThrow(/flow/);
  expect(() => check("MO", 1)).toThrow(/connection/);
  expect(() => assessHydraulics(site(), settings, { replaced: ["unknown"], additions: [] })).toThrow(/catchment/);
});

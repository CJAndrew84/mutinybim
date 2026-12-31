// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { installFirstPartyAddOns } from "@permitzip/bim-first-party";
import { DEFAULT_SETTINGS, withUpgradePolicy, type ModelState, type Revision } from "@permitzip/bim-kernel";
import { building, civil, defineScript, runScript, sliceModel, units, type JunctionSpec, type ScriptDefinition, type ScriptOutput } from "@permitzip/bim-script";
import { serverProtocol } from "@permitzip/bim-sync";
import { searchReference } from "../src/reference";
import example from "../examples/road-junction";

installFirstPartyAddOns();
const empty: ModelState = { modelId: "junction-kit", revision: 0 as Revision, elements: {}, connections: [], settings: DEFAULT_SETTINGS };
async function run(script: ScriptDefinition): Promise<ScriptOutput> {
  const slice = sliceModel(empty, script.manifest.reads, [], serverProtocol().features);
  return withUpgradePolicy(() => true, () => runScript(script, { slice, values: { sheet: "C-130" }, scriptHash: "sha256:junction-kit" }));
}

describe("civil.junction, civil.junctionReport and civil.roadNetwork", () => {
  it.each([["join a side road to a road", "civil.junction"], ["road junction paving area", "civil.junctionReport"], ["street network of roads and junctions", "civil.roadNetwork"], ["compound kerb radius", "civil.junction"]])("finds %s", (query, name) => {
    expect(searchReference(query, 5).map((h) => h.name)).toContain(name);
  });

  it("runs its example", async () => {
    const [before, after] = ((await run(example)).report ?? []).map((r) => r.value as { unjoined: unknown; lanesStopAtM: number; parts: string[]; stretches: string[]; problems: string[] });
    expect(before?.unjoined).toEqual(["High Street and Well Lane touch or cross in plan with no junction."]);
    // The larger corner is 8 m, from a lane edge 3.5 m off the centreline: 45 - 3.5 - 8.
    expect(after?.lanesStopAtM).toBeCloseTo(33.5, 6);
    // Left flare area by integrating the width left to the side tangent over
    // each 45° sector. Right flare is a square less a quarter circle.
    const q = Math.SQRT1_2;
    const left = 6 * (7 - q) * (1 - q) - 36 * (Math.PI / 8 - 0.25) + 49 * (q - Math.PI / 8 - 0.25);
    expect(after?.parts[0]).toContain(`${(48 + left + (1 - Math.PI / 4) * 64).toFixed(2)} m²`);
    expect(after).toMatchObject({ returns: [{ radiusMm: 6000, exitRadiusMm: 7000, liftMm: 40, depthMm: 500 }, { radiusMm: 8000, assembly: { inPct: 20, outPct: 30, kerbWidthMm: 200, upstandMm: 80, depthMm: 335, footwayWidthMm: 1800 } }] });
    expect([...(after?.stretches ?? [])].sort()).toEqual(["High Street, 45.0 m", "High Street, 45.0 m", "Well Lane, 45.0 m"]);
    expect(after).toMatchObject({ unjoined: 0, problems: [] });
  });

  it("refuses in plain words", async () => {
    const asking = (spec: object) => defineScript({
      kind: "layout", reads: { all: true }, parameters: {},
      run(ctx) {
        const level = building.level(ctx, { name: "Road", elevation: units.m(0) });
        const line = (name: string, a: [number, number], b: [number, number]) => civil.road(ctx, { alignment: civil.alignment(ctx, { name, level, points: [a, b].map(([x, y]) => ({ x: units.m(x), y: units.m(y) })) }), name, both: [{ use: "lane", width: units.m(3) }] });
        civil.junction(ctx, { name: "Corner", through: line("A", [0, 0], [60, 0]), side: line("B", [30, -30], [30, 0]), ...spec } as JunctionSpec);
      },
    });
    await expect(run(asking({ radius: 5 }))).rejects.toThrow(/radius must be a length/);
    await expect(run(asking({ radius: units.m(5), depth: 0 }))).rejects.toThrow(/depth must be a length/);
    await expect(run(asking({}))).rejects.toThrow(/radius must be a length/);
    await expect(run(asking({ radius: { left: units.m(5) } }))).rejects.toThrow(/radius must be a length/);
    await expect(run(asking({ radius: units.m(5), speed: 30 }))).rejects.toThrow(/speed/);
    await expect(run(asking({ radius: units.m(5), leftReturn: { split: 30 } }))).rejects.toThrow(/split/);
    await expect(run(asking({ radius: units.m(5), rightReturn: { lift: 20 } }))).rejects.toThrow(/lift must be a length/);
    await expect(run(asking({ radius: units.m(40) }))).rejects.toThrow(/Use a smaller radius/);
    await expect(run(asking({ radius: units.m(5) }))).resolves.toBeDefined();
  });
});

it("edits an existing civil.alignment, retaining the datum, grade and dependent road", async () => {
  const change = (omitId = false) => defineScript({
    kind: "layout", reads: { all: true }, parameters: {},
    run(ctx) {
      const m = units.m;
      const level = building.level(ctx, { name: "Site", elevation: m(0) });
      const points = (x: number) => [{ x: m(0), y: m(0) }, { x: m(x), y: m(0) }];
      const id = civil.alignment(ctx, {
        name: "A", points: points(60), level, startStation: m(10),
        profile: [{ station: m(10), elevation: m(0) }, { station: m(70), elevation: m(1) }],
      });
      const road = civil.road(ctx, { name: "A", alignment: id, both: [{ use: "lane", width: m(3) }] });
      const revised = civil.alignment(ctx, { ...(omitId ? {} : { id }), replace: true, name: "Revised", points: points(80), level });
      const report = civil.roadReport(ctx, { road });
      if (revised !== id || report.lengthM !== 80 || report.fromStationMm !== 10000 || report.toStationMm !== 90000)
        throw new Error("The edited axis did not drive the road.");
    },
  });
  await expect(run(change())).resolves.toBeDefined();
  await expect(run(change(true))).rejects.toThrow(/give the id/);
});

it("lays out a native spiral pair and measures a parabolic crest before and after refitting it", async () => {
  const example = defineScript({
    kind: "layout", reads: { all: true }, parameters: {},
    run(ctx) {
      const m = units.m;
      const level = building.level(ctx, { name: "Site", elevation: m(0) });
      const design = (transition: number) => ({
        level, name: "Curve",
        points: [{ x: m(0), y: m(0) }, { x: m(60), y: m(0), radius: m(30), transitionLength: m(transition) }, { x: m(60), y: m(50) }],
      });
      const id = civil.alignment(ctx, { ...design(8), profile: [
        { station: m(0), elevation: m(0) }, { station: m(40), elevation: m(.8), curveLength: m(20) }, { station: m(90), elevation: m(.3) },
      ] });
      const road = civil.road(ctx, { name: "Street", alignment: id, both: [{ use: "lane", width: m(3) }] });
      const section = () => civil.roadReport(ctx, { road, stations: [m(40)] });
      const initial = section();
      civil.alignment(ctx, { ...design(12), replace: true, id });
      const revised = section();
      if (!initial.lengthM || !revised.lengthM || initial.lengthM <= revised.lengthM) throw new Error("The road length did not follow the spiral.");
      for (const report of [initial, revised]) {
        const centre = report.sections[0]?.points.find(p => p.offsetMm === 0);
        // PVI + (g2 - g1) L / 8 = 800 - 75 mm.
        if (!centre || Math.abs(centre.elevationMm - 725) > .001) throw new Error("Incorrect finished crest level.");
      }
    },
  });
  await expect(run(example)).resolves.toBeDefined();
});

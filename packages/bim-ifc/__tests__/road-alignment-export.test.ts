/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { civilAssemblies, corridorCommand, editHorizontal, type CorridorDesign } from "@permitzip/bim-pack-civil";
import { danglingReferences, readIfcSource, type ReadEntity, type StepFile } from "../src";
import { twoLevels } from "../../bim-kernel/__tests__/a13a-fixtures";
import { exported, num, ofType, ref, refs, text } from "./a13a-ifc-support";

const through: CorridorDesign = {
  name: "Through", startStationMm: 100000, intervalMm: 2500, depthMm: 250,
  alignment: [{ xMm: -30000, yMm: 0 }, { xMm: 30000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 1000 }, { stationMm: 160000, elevationMm: 1000 }],
  template: [{ offsetMm: -3000, deltaMm: -75 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3000, deltaMm: -75 }],
};

function parameter(file: StepFile, axis: string, type: "HORIZONTAL" | "VERTICAL") {
  const root = ofType(file, "IFCALIGNMENT").find(p => text(p, 2) === axis)!;
  const nested = (e: ReadEntity) => ofType(file, "IFCRELNESTS")
    .filter(n => ref(n, 4) === e.id).flatMap(n => refs(n, 5)).map(i => file.entities.get(i)!);
  const layout = nested(root).find(e => e.type === "IFCALIGNMENT" + type)!;
  return nested(layout).map(s => file.entities.get(ref(s, 7))!);
}

function measure(e: ReadEntity, index: number) {
  const t = e.args[index];
  return t?.kind === "typed" && t.value.kind === "number" ? t.value.value : null;
}

it("positions one physical product by an analytic axis with separate project stationing and relative vertical distances", () => {
  const m = twoLevels("curved");
  const arc = Math.PI * 10000;
  m.ok(corridorCommand("a", "L2", {
    ...through,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 10000, yMm: 0, bulge: -Math.tan(Math.PI / 8) }, { xMm: 30000, yMm: -20000 }],
    profile: [
      { stationMm: 100000, elevationMm: 1000 }, { stationMm: 120000, elevationMm: 1800, curveLengthMm: 12000 },
      { stationMm: 110000 + arc, elevationMm: 1800 - (arc - 10000) * .02 },
    ],
  }));
  const out = exported(m.head), f = out.file;
  expect(danglingReferences(f)).toEqual([]);
  expect(exported(m.head).text).toBe(out.text);
  const road = ofType(f, "IFCROAD")[0]!, axis = ofType(f, "IFCALIGNMENT")[0]!, pavement = ofType(f, "IFCGEOGRAPHICELEMENT")[0]!;
  expect(text(road, 2)).toBe("Through");
  const children = (type: string) => ofType(f, "IFCRELAGGREGATES")
    .filter(r => ref(r, 4) === ofType(f, type)[0]!.id).flatMap(r => refs(r, 5));
  expect(children("IFCPROJECT")).toContain(axis.id);
  expect(children("IFCSITE")).toContain(road.id);
  expect(ofType(f, "IFCRELCONTAINEDINSPATIALSTRUCTURE").map(r => [ref(r, 5), refs(r, 4)])).toEqual([[road.id, [pavement.id]]]);
  const position = ofType(f, "IFCRELPOSITIONS")[0]!;
  expect([ref(position, 4), refs(position, 5)]).toEqual([axis.id, [pavement.id]]);
  const station = ofType(f, "IFCPROPERTYSINGLEVALUE").find(p => text(p, 0) === "Station")!;
  expect(measure(station, 2)).toBe(100000);
  const h = parameter(f, "Through", "HORIZONTAL"), v = parameter(f, "Through", "VERTICAL");
  expect(h.map(p => text(p, 8))).toEqual(["LINE", "CIRCULARARC", "LINE"]);
  expect(num(h[1], 3)).toBeCloseTo(0);
  expect(num(h[1], 4)).toBeCloseTo(-20000);
  expect(num(h[1], 6)).toBeCloseTo(arc);
  expect(num(h[2], 6)).toBe(0);
  expect(v.map(p => text(p, 8))).toEqual(["CONSTANTGRADIENT", "PARABOLICARC", "CONSTANTGRADIENT", "CONSTANTGRADIENT"]);
  expect(v.map(p => num(p, 2))).toEqual([0, 14000, 26000, expect.closeTo(10000 + arc)]);
  expect(num(v[1], 3)).toBe(12000);
  expect(num(v[1], 4)).toBeCloseTo(1560);
  expect(num(v[1], 5)).toBeCloseTo(.04);
  expect(num(v[1], 6)).toBeCloseTo(-.02);
  expect(num(v[3], 3)).toBe(0);
  const gradient = ofType(f, "IFCGRADIENTCURVE")[0]!;
  expect(ref(gradient, 2)).toBe(ofType(f, "IFCCOMPOSITECURVE")[0]!.id);
  expect(refs(gradient, 0)).toHaveLength(v.length);
  const segments = ofType(f, "IFCCURVESEGMENT");
  expect(segments).toHaveLength(h.length + v.length);
  expect(measure(segments[1]!, 3)).toBeCloseTo(-arc);
  expect(measure(segments[4]!, 3)).toBeCloseTo(12002.3994723);
  expect(ofType(f, "IFCPOLYNOMIALCURVE")).toHaveLength(1);
  const back = readIfcSource(out.text, { sourceId: "road", label: "Road", disciplines: ["civil"] });
  expect(back.products.map(p => p.entity)).toEqual(["IfcGeographicElement"]);
  expect(back.unreadable).toEqual([]);
});

it("uses signed clothoid constants and correct parameter offsets on entry and exit", () => {
  const m = twoLevels("transition");
  const spiral = { kind: "extendSpiral", radiusMm: 100000, turn: "left", lengthMm: 40000 } as const;
  const first = editHorizontal(through.alignment, spiral);
  const second = editHorizontal(first, { ...spiral, reverse: true });
  m.ok(corridorCommand("spirals", "L1", { ...through, alignment: second, profile: [
    { stationMm: 100000, elevationMm: 0 }, { stationMm: 240000, elevationMm: 0 },
  ] }));
  const f = exported(m.head).file;
  const c = ofType(f, "IFCCLOTHOID"), h = parameter(f, "Through", "HORIZONTAL");
  expect(c).toHaveLength(2);
  expect(num(c[0], 1)).toBeCloseTo(Math.sqrt(100000 * 40000));
  expect(num(c[1], 1)).toBeCloseTo(-Math.sqrt(100000 * 40000));
  expect([num(h[1], 4), num(h[1], 5), num(h[2], 4), num(h[2], 5)]).toEqual([0, 100000, 100000, 0]);
  expect(measure(ofType(f, "IFCCURVESEGMENT")[2]!, 2)).toBeCloseTo(-40000);
});

it("keeps a continuous through axis, places the branch at the junction and exports signed returns with sampled edge levels", () => {
  const m = twoLevels("junction");
  m.ok(corridorCommand("through", "L1", through));
  m.ok(corridorCommand("branch", "L1", {
    ...through, name: "Side", startStationMm: 0,
    junction: { mainId: "through", stationMm: 130000, side: "left", leftRadiusMm: 6000, rightRadiusMm: 7000 },
    offsets: [{ name: "Taper", controls: [{ stationMm: 15000, offsetMm: 3000 }, { stationMm: 30000, offsetMm: 4500 }] }],
    profile: [{ stationMm: 0, elevationMm: 1000 }, { stationMm: 60000, elevationMm: 800 }],
  }));
  const f = exported(m.head).file;
  expect(danglingReferences(f)).toEqual([]);
  expect(ofType(f, "IFCROAD")).toHaveLength(2);
  expect(ofType(f, "IFCALIGNMENT")).toHaveLength(10);
  const main = parameter(f, "Through", "HORIZONTAL");
  expect(main).toHaveLength(2);
  expect(num(main[0], 6)).toBe(60000);
  const side = parameter(f, "Side", "HORIZONTAL");
  const point = f.entities.get(ref(side[0]!, 2))!;
  expect(point.args[0]).toMatchObject({ items: [{ value: 0 }, { value: 0 }] });
  expect(num(parameter(f, "Side", "VERTICAL")[0], 4)).toBe(1000);
  for (const [name, r] of [["Left kerb return", 6000], ["Right kerb return", -7000]] as const) {
    const h = parameter(f, name, "HORIZONTAL"), v = parameter(f, name, "VERTICAL");
    expect(num(h[0], 4)).toBeCloseTo(r);
    expect(num(h[0], 6)).toBeCloseTo(Math.abs(r) * Math.PI / 2);
    expect(v.length).toBeGreaterThan(30);
    expect(num(v.at(-1), 2)).toBeCloseTo(Math.abs(r) * Math.PI / 2);
  }
  expect(ofType(f, "IFCINDEXEDPOLYCURVE").length).toBeGreaterThanOrEqual(6);
  expect(ofType(f, "IFCALIGNMENT").some(p => text(p, 2) === "Taper")).toBe(true);
});

it("exports the complete corridor body with a bus stop, crossing and vehicle access under one road", () => {
  const m = twoLevels("road-assemblies");
  const assemblies = ["bus-stop", "marked-crossing", "vehicle-access"].map((id, i) => {
    const definition = civilAssemblies.find(p => p.id === id);
    if (!definition) throw new Error("Missing civil assembly " + id);
    return { id, definition, stationMm: 110000 + i * 20000, side: "left" as const };
  });
  m.ok(corridorCommand("corr", "L1", { ...through, kerb: { widthMm: 150, upstandMm: 125 }, assemblies }));
  const out = exported(m.head), f = out.file;
  expect(danglingReferences(f)).toEqual([]);
  expect(ofType(f, "IFCROAD")).toHaveLength(1);
  expect(ofType(f, "IFCGEOGRAPHICELEMENT")).toHaveLength(1);
  // Kerb tapers have independent base and top slopes, requiring a tessellated body.
  const sets = ofType(f, "IFCTRIANGULATEDFACESET");
  expect(sets.length).toBeGreaterThan(0);
  expect(sets.every(s => text(s, 2) === "T")).toBe(true);
  const back = readIfcSource(out.text, { sourceId: "road", label: "Road", disciplines: ["civil"] });
  expect(back.unreadable).toEqual([]);
  expect(back.products.map(p => p.entity)).toEqual(["IfcGeographicElement"]);
  // Far-side ramp, drive tie-in and top of the bus pole all survive STEP export.
  const bounds = back.products[0]?.geometry.bounds;
  expect(bounds?.min).toEqual({ x: -30000, y: -6150, z: 675 });
  expect(bounds?.max).toMatchObject({ x: 30000, y: 8650 });
  // Road-edge elevation + platform height at the inside of the pole + post height.
  expect(bounds?.max.z).toBeCloseTo(925 + 160 - 35 * 550 / 3000 + 2700, 2);
});

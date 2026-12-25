/** @jest-environment node */
import { DEFAULT_SITE, type SiteFrame } from "@permitzip/bim-kernel";
import { type CorridorDesign } from "../src/corridor-types";
import { corridorLandXml, corridorFromLandXml } from "../src/corridor-landxml";
import { parseLandXmlAlignments } from "../src/landxml-networks";
import { designsLandXml, designsFromLandXml, gridFrame, surfacesFromLandXml, networksFromLandXml, projectLandXml } from "../src/project-landxml";
import { importLandXml } from "../src/landxml";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { listCivilNetworks, type NetworkDesign } from "../src/network-design";
import { networkCommand } from "../src/network-design-command";

const site: SiteFrame = {
  ...DEFAULT_SITE, trueNorthDeg: 90, crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: .9996 },
  basePoint: { x: 2000, y: 3000, z: 4000 },
  basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
};
const road: CorridorDesign = {
  name: "Main & East", startStationMm: 100000, intervalMm: 4000, depthMm: 370,
  alignment: [{ xMm: -5000, yMm: 10000 }, { xMm: 0, yMm: 10000, bulge: -Math.tan(Math.PI / 8) }, { xMm: 10000, yMm: 0 }],
  profile: [{ stationMm: 100000, elevationMm: 500 }, { stationMm: 110000, elevationMm: 1000, curveLengthMm: 5000 },
    { stationMm: 105000 + Math.PI * 5000, elevationMm: 500 }],
  template: [{ offsetMm: -3250, deltaMm: -80 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3250, deltaMm: -80 }],
  widths: [{ stationMm: 100000, leftMm: 3400, rightMm: 3250 }, { stationMm: 118000, leftMm: 3250, rightMm: 3250 }],
  kerb: { widthMm: 150, upstandMm: 125 },
  superelevation: [{ stationMm: 105000, leftPct: -2.5, rightPct: 2.5 }],
};

test("the site map origin stays fixed under scale and rotation in both directions", () => {
  const frame = gridFrame(site);
  expect(frame.toGrid({ x: 0, y: 0, z: 0 })).toEqual({ x: 425003, y: 369998, z: 96 });
  const point = frame.toGrid({ x: -5000, y: 10000, z: 500 });
  expect(point.x).toBeCloseTo(424993.004, 8);
  expect(point.y).toBeCloseTo(369993.002, 8);
  expect(point.z).toBeCloseTo(96.4998, 8);
  expect(frame.toLocal(point).x).toBeCloseTo(-5000, 6);
  expect(() => gridFrame({ ...site, crs: { gridScaleFactor: 0 } })).toThrow(/scale/);
});

test("one project preserves independent alignment stations, arc radii, vertical curves, section metadata and grid coordinates", () => {
  const xml = designsLandXml([road, { ...road, name: "Another" }], { site });
  expect(xml).toContain('<Start>369993.002 424993.004</Start>');
  expect(xml).toContain('radius="9.996"');
  expect(xml).toContain('<PVI>99.96 96.4998</PVI>');
  expect(xml.match(/<Breakline /g)).toHaveLength(6);
  expect(importLandXml(xml).surfaces).toHaveLength(2);
  expect(parseLandXmlAlignments(xml).alignments).toHaveLength(6);
  const defaults = { ...road, template: [], widths: undefined, kerb: undefined, superelevation: undefined, depthMm: 1 };
  const result = designsFromLandXml(xml, defaults, { site });
  expect(result.choices.map(r => r.alignmentName)).toEqual([road.name, "Another"]);
  const d = result.choices[0]!.design;
  expect(d.alignment[1]?.bulge).toBeCloseTo(-Math.tan(Math.PI / 8), 8);
  expect(d.alignment[0]?.xMm).toBeCloseTo(-5000, 5);
  expect(d.profile[1]?.curveLengthMm).toBeCloseTo(5000, 6);
  expect(d.profile[1]?.elevationMm).toBeCloseTo(1000, 6);
  expect(d.depthMm).toBeCloseTo(370, 7);
  expect(d.widths?.[0]?.leftMm).toBeCloseTo(3400, 7);
  expect(d.kerb?.upstandMm).toBeCloseTo(125, 7);
  expect(d.superelevation?.[0]?.stationMm).toBeCloseTo(105000, 6);
  expect(d.template[0]?.deltaMm).toBeCloseTo(-80, 7);
  expect(() => designsFromLandXml(xml, road)).toThrow(/coordinate/);
  expect(() => designsFromLandXml(xml, road, { site: { ...site, crs: { crsCode: "EPSG:4326" } } })).toThrow(/EPSG/);
  expect(() => designsFromLandXml(xml.replace("Newlyn", "NAVD88"), road, { site })).toThrow(/datum/);
  expect(() => designsFromLandXml(xml.replace("section-mm", "bad"), road, { site })).toThrow(/section/);
});

test("roadways link real design samples and finished TINs with Civil 3D offset signs, stationing and grid levels", () => {
  const straight: CorridorDesign = {
    ...road, intervalMm: 5000, widths: undefined, superelevation: undefined,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 10000, yMm: 0 }],
    profile: [{ stationMm: 100000, elevationMm: 500 }, { stationMm: 110000, elevationMm: 500 }],
    template: [{ offsetMm: -3000, deltaMm: -60 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 4000, deltaMm: 100 }],
  };
  const xml = designsLandXml([straight], { site });
  expect(xml).toContain('<Roadway name="Main &amp; East" alignmentRefs="Main_&amp;_East" surfaceRefs="Main_&amp;_East" staStart="99.96" staEnd="109.956"/>');
  expect(xml).toContain('<Alignment name="Main_&amp;_East"');
  expect(xml).toContain('<Surface name="Main_&amp;_East"');
  expect(xml.match(/<CrossSect sta="[^"]+"/g)).toEqual(['<CrossSect sta="99.96"', '<CrossSect sta="104.958"', '<CrossSect sta="109.956"']);
  expect(xml).toContain('<PntList2D>-3.9984 96.59976 0 96.4998 2.9988 96.439824</PntList2D>');
  expect(xml).toContain('<CrossSectPnt dataFormat="Offset Elevation">-3.9984 96.59976</CrossSectPnt>');
  expect(xml.match(/<CrossSectPnt /g)).toHaveLength(9); // no implied kerb faces
  expect(xml).toContain('<Property label="right-azimuth-deg" value="90"/>');
  expect(xml).toContain('<Property label="left-right-NEZ-m" value="369998 424999.0016 96.59976 369998 425005.9988 96.439824"/>');
  expect(designsFromLandXml(xml, road, { alignmentName: road.name, site }).choices[0]?.design.name).toBe(road.name);
  expect(importLandXml(xml).surfaces[0]?.name).toBe(road.name);
  const skew = designsLandXml([{ ...straight, sectionDirectionDeg: 120 }], { site, includeSurfaces: false });
  expect(skew).not.toContain("surfaceRefs=");
  expect(skew).not.toContain("<CrossSectSurf ");
  expect(skew.match(/<DesignCrossSectSurf /g)).toHaveLength(3);
  expect(skew).toContain('<Property label="right-azimuth-deg" value="60"/>');
  expect(designsFromLandXml(skew, road, { site }).choices[0]?.design.sectionDirectionDeg).toBe(120);
  expect(() => designsLandXml([straight, { ...straight, name: "Main_&_East" }])).toThrow(/Duplicate/);
});

test("profile selection handles US survey feet and excludes any inherited links or controls", () => {
  const xml = '<LandXML><Units><Imperial linearUnit="USSurveyFoot"/></Units><Alignments><Alignment name="Highway" length="100" staStart="50">' +
    '<CoordGeom><Line><Start>0 0</Start><End>0 100</End></Line></CoordGeom><Profile>' +
    '<ProfAlign name="Option 1"><PVI>50 0</PVI><PVI>150 0</PVI></ProfAlign>' +
    '<ProfAlign name="Option 2"><PVI>50 0</PVI><PVI>150 10</PVI></ProfAlign></Profile></Alignment></Alignments></LandXML>';
  const defaults: CorridorDesign = { ...road, offsets: [{ name: "Old", controls: [] }], openings: [], sectionDirectionDeg: 20 };
  expect(designsFromLandXml(xml, defaults).choices).toHaveLength(2);
  const filtered = designsFromLandXml(xml, defaults, { alignmentName: "Highway", profileName: "Option 2" });
  expect(filtered.choices).toHaveLength(1);
  const d = filtered.choices[0]!.design;
  expect(d.profile[1]?.elevationMm).toBeCloseTo(10 * 1200000 / 3937, 6);
  for (const key of ["offsets", "widths", "openings", "sectionDirectionDeg", "kerb", "assets"]) expect(d).not.toHaveProperty(key);
  expect(() => designsFromLandXml(xml.replace("Option 2", "Option 1"), road)).toThrow(/Duplicate/);
  expect(() => designsFromLandXml(xml.replace("<Profile>", "<StaEquation/><Profile>"), road)).toThrow(/station equations/);
  expect(() => designsFromLandXml(xml.replace("<PVI>", "<UnsymParaCurve/><PVI>"), road)).toThrow(/vertical geometry/);
  expect(() => designsFromLandXml(xml.replace("<Line>", '<Line length="103">'), road)).toThrow(/length/);
  expect(() => corridorFromLandXml(xml, road)).toThrow(/one vertical/);
  expect(() => designsFromLandXml(corridorLandXml(road), road, { site })).toThrow(/coordinate/);
  expect(() => designsLandXml([road, road])).toThrow(/Duplicate/);
});

test("terrain can be converted into a local grading command without a second grid translation", () => {
  const xml = designsLandXml([road], { site });
  const local = surfacesFromLandXml(xml, site).surfaces[0]!;
  const tin = importLandXml(local.landXml).surfaces[0]!;
  expect(tin.points[0]?.easting).toBeCloseTo(-5, 7);
  expect(tin.points[0]?.northing).toBeCloseTo(6.75, 7);
  expect(local.faceCount).toEqual(tin.faces.length);
  expect(() => surfacesFromLandXml(xml)).toThrow(/coordinate/);
});

test("all seven native linear network services preserve topology, independent inverts, material, nominal size and flow", () => {
  const source = syntheticSiteModel("site-landxml");
  const design: NetworkDesign = {
    name: "Drainage", service: "storm", material: "concrete", diameterMm: 375, flowLps: 25, minCoverMm: 900,
    nodes: [
      { name: "G1", xMm: 0, yMm: 10000, invertMm: -1500, rimMm: 0 },
      { name: "J1", xMm: 20000, yMm: 10000, invertMm: -1700, rimMm: 120 },
      { name: "O1", xMm: 31000, yMm: 20000, invertMm: -1800, rimMm: 35 },
    ],
  };
  const services = ["storm", "sanitary", "water", "fire_water", "gas", "electric", "telecom"] as const;
  let model = source;
  for (const service of services) model = commit(model, networkCommand("net-" + service, "lvl-site", { ...design, name: service + " network", service }));
  const networks = listCivilNetworks(model).filter(n => n.id.startsWith("net-"));
  const xml = designsLandXml([], { site, networks });
  expect(xml).toContain('diameter="375"');
  expect(xml).toContain('<Center>369998 424993.004</Center>');
  expect(xml).toContain('elevSump="94.5006"');
  expect(xml).toContain('mannings="0.013"');
  const imported = networksFromLandXml(xml, site).networks;
  expect(imported).toHaveLength(7);
  expect(imported.map(n => n.service).sort()).toEqual([...services].sort());
  for (const n of imported) {
    expect(n.nodes[1]?.name).toBe("J1");
    expect(n.nodes[1]?.xMm).toBeCloseTo(20000, 5);
    expect(n.nodes[1]?.invertMm).toBeCloseTo(-1700, 5);
    expect(n.nodes[1]?.rimMm).toBeCloseTo(120, 5);
    expect(n.material).toBe("concrete");
    expect(n.flowLps).toBe(25);
    expect(n.minCoverMm).toBe(900);
  }
  expect(() => networksFromLandXml(xml, { ...site, crs: { crsCode: "4326" } })).toThrow(/EPSG/);
  expect(() => networksFromLandXml(xml.replaceAll('refStart="storm network / G1"', 'refStart="lost"'), site)).toThrow(/refStart/);
  expect(() => networksFromLandXml(xml.replace('diameter="375"', 'diameter="400"'), site)).toThrow(/bore/);
  const full = projectLandXml(model, { coordinates: "local" });
  expect(full.match(/<PipeNetwork /g)).toHaveLength(8);
  expect(() => networksFromLandXml(full)).toThrow(/branched/);
});

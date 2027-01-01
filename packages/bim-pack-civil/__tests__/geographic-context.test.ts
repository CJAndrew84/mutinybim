// SPDX-License-Identifier: Apache-2.0
import { geographicContextCategory } from "../src/geographic-context";
import { corridorLandXml, corridorFromLandXml } from "../src/corridor-landxml";
import { buildCorridor } from "../src/corridor-geometry";
import type { CorridorDesign } from "../src/corridor-types";

test("mapped classes distinguish development, transport and utility evidence",()=>{
  expect(geographicContextCategory({building:"yes"})).toBe(3);
  expect(geographicContextCategory({landuse:"residential"})).toBe(7);
  expect(geographicContextCategory({landuse:"industrial"})).toBe(8);
  expect(geographicContextCategory({landuse:"commercial"})).toBe(9);
  expect(geographicContextCategory({highway:"primary"})).toBe(10);
  expect(geographicContextCategory({railway:"rail"})).toBe(11);
  expect(geographicContextCategory({power:"line"})).toBe(12);
  expect(geographicContextCategory({natural:"water"})).toBe(4);
  expect(geographicContextCategory({boundary:"protected_area"})).toBe(5);
  expect(geographicContextCategory({name:"Unknown"})).toBeNull();
});
test("rail formation is a native corridor and retains its facility in LandXML",()=>{
  const d:CorridorDesign={name:"Rail formation",facility:"rail",startStationMm:0,alignment:[{xMm:0,yMm:0},{xMm:100000,yMm:0}],profile:[{stationMm:0,elevationMm:10000},{stationMm:100000,elevationMm:11000}],intervalMm:10000,template:[{offsetMm:-7500,deltaMm:-300},{offsetMm:0,deltaMm:0},{offsetMm:7500,deltaMm:-300}],depthMm:600};
  expect(buildCorridor(d).volumeM3).toBeCloseTo(900);
  const restored=corridorFromLandXml(corridorLandXml(d),{...d,facility:undefined});
  expect(restored.facility).toBe("rail");
  expect(restored.template).toEqual(d.template);
});

// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SETTINGS, asRevision, type ModelState } from "@permitzip/bim-kernel";
import { generateRouteOptions, routeGround, type RouteStudy } from "../src/route-optioneering";
const ground = { id:"ground",kind:"civil.corridor_ground",classId:"civil.corridor_ground",name:"Synthetic plane",version:0,authoredRev:{},
  hostIds:["road"],points:[{x:-60000,y:-60000,z:0},{x:60000,y:-60000,z:0},{x:60000,y:60000,z:0},{x:-60000,y:60000,z:0}],faces:[[0,1,2],[0,2,3]] };
const model={modelId:"test",revision:asRevision(0),elements:{ground},connections:[],settings:DEFAULT_SETTINGS} as unknown as ModelState;
const study:RouteStudy={start:{x:-40000,y:0},finish:{x:40000,y:0},via:[],constraints:[],stepMm:5000,marginMm:20000,radiusMm:5000,gradePct:5,widthMm:4000,depthMm:300,groundIds:["ground"]};
test("straight route respects local model units and measures formation",()=>{
  const before=JSON.stringify(model);
  const route=generateRouteOptions(model,study)[0]!;
  expect(route.design).not.toBeNull();expect(route.lengthM).toBeCloseTo(80,5);expect(route.cutM3).toBeCloseTo(96,5);expect(route.fillM3).toBeCloseTo(0,5);
  expect(JSON.stringify(model)).toBe(before);
});
test("exclusion blocks direct route and fits independently screened alternatives",()=>{
  const routes=generateRouteOptions(model,{...study,constraints:[{min:{x:-10000,y:-5000},max:{x:10000,y:5000},exclude:true,weight:1}]});
  expect(routes.some(r=>r.design&&r.lengthM>80)).toBe(true);
  expect(routes.every(r=>r.lengthM>=80)).toBe(true);
});
test("blocked endpoint, unmeasured ground and oversized grid refuse safely",()=>{
  expect(routeGround(model,["ground"])(90000,0)).toBeNull();
  expect(generateRouteOptions(model,{...study,constraints:[{min:{x:-45000,y:-5000},max:{x:-35000,y:5000},exclude:true,weight:1}]})).toEqual([]);
  expect(()=>generateRouteOptions(model,{...study,stepMm:1000,marginMm:200000})).toThrow(/30,000 cells/);
});

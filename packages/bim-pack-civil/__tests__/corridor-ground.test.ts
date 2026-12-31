// SPDX-License-Identifier: Apache-2.0
import { attachExampleGround, cutGround, groundRecord, GROUND_ROW } from "../src/corridor-ground";
import { corridorCommand } from "../src/corridor-model";
import type { CorridorDesign } from "../src/corridor-types";
import type { ModelState } from "@permitzip/bim-kernel";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";

const points = [{x:0,y:0,z:0},{x:4000,y:0,z:400},{x:4000,y:4000,z:400},{x:0,y:4000,z:0}];
const faces: [number,number,number][] = [[0,1,2],[0,2,3]];
function mask(x0:number,x1:number) {
  const a={x:x0,y:0},b={x:x1,y:0},c={x:x1,y:4000},d={x:x0,y:4000};
  return [[a,b,c],[a,c,d]];
}
function cut(...ranges: [number,number][]) {
  const ts=ranges.flatMap(([a,b])=>mask(a,b));
  return cutGround(points,faces,new Map([["0:0",ts],["0:1",ts],["1:0",ts],["1:1",ts]]));
}
function area(mesh: ReturnType<typeof cutGround>) {
  const {indices,positionsMm:p}=mesh;
  let sum=0;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]!*3,b=indices[i+1]!*3,c=indices[i+2]!*3;
    sum+=((p[b]!-p[a]!)*(p[c+1]!-p[a+1]!)-(p[b+1]!-p[a+1]!)*(p[c]!-p[a]!))/2;
  }
  for(let i=0;i<p.length;i+=3) expect(p[i+2]).toBeCloseTo(p[i]!/10,5);
  return sum;
}
test("recomputes the cut from the uncut surface, restoring former road area on narrowing or moving",()=>{
  expect(area(cut([0,2000]))).toBeCloseTo(8e6);
  expect(area(cut([2000,3000]))).toBeCloseTo(12e6);
  expect(area(cut())).toBeCloseTo(16e6);
  expect(area(cut([0,2000]))).toBeCloseTo(8e6);
});
test("overlapping kerb, carriageway and footway masks are unioned once",()=>{
  expect(area(cut([0,1500],[1000,3000]))).toBeCloseTo(4e6);
});

test("an older saved example attaches ground without altering its revised host; body follows successive applied revisions",()=>{
  const empty=syntheticSiteModel("ground-link");
  const design: CorridorDesign = {
    name:"Test road", startStationMm:0, depthMm:200, intervalMm:500,
    alignment:[{xMm:0,yMm:2000},{xMm:4000,yMm:2000}],
    profile:[{stationMm:0,elevationMm:0},{stationMm:4000,elevationMm:400}],
    template:[{offsetMm:-500,deltaMm:0},{offsetMm:0,deltaMm:0},{offsetMm:500,deltaMm:0}],
  };
  const before=commit(empty,corridorCommand("road","lvl-site",design));
  const host=before.elements.road;
  if(!host) throw new Error("Missing test road.");
  const ground=groundRecord(host,"ground","Ground",["road"],points,faces,"test-reference","199JOYEjXJXu0QcIditDKu");
  const seed={...before,elements:{...before.elements,ground}};
  const attached=attachExampleGround(before,seed);
  expect(attached.elements.road).toBe(host);
  function mesh(model: ModelState) {
    const result=GROUND_ROW.solid?.(ground,{elements:model.elements,floorMm:0,whole:false});
    if(result?.form!=="mesh") throw new Error("Missing ground mesh.");
    return {positionsMm:Array.from(result.positionsMm),indices:Array.from(result.indices)};
  }
  expect(area(mesh(attached))).toBeCloseTo(12e6);
  const changed=commit(attached,corridorCommand("road","lvl-site",{
    ...design,template:[{offsetMm:-1000,deltaMm:0},{offsetMm:0,deltaMm:0},{offsetMm:1000,deltaMm:0}],
  },host.version));
  expect(area(mesh(changed))).toBeCloseTo(8e6);
  expect(area(mesh(attached))).toBeCloseTo(12e6);
  expect(attachExampleGround(changed,seed)).toBe(changed);
});

// SPDX-License-Identifier: Apache-2.0
import engine from "../src/alignfinder-shared/engine.js";
import { applyGeographicPolicy, defaultContextPolicy, geographicRouteAnalysis, validateGeographicControls } from "../src/geographic-policy";
import { geographicStudy, geographicWorkerInput, type GeographicRoute } from "../src/geographic-optioneering";
import { rasterizeGeographicContext } from "../src/geographic-context";
import benchmarks from "../src/alignfinder-shared/benchmarks.js";
import { readFileSync } from "node:fs";
import path from "node:path";
function fixture(){const b=benchmarks.studies[0]!;return geographicStudy(b,JSON.parse(readFileSync(path.join(__dirname,"../../bim-editor/demo/civil-static/geographic-data",b.id+".json"),"utf8")),false);}
test("overlapping mapped classifications score strongest and hard exclusion reaches the worker",()=>{
  const s=fixture(),i=s.g.index(s.a),m=Array(s.g.n).fill(0);m[i]=(1<<7)|(1<<12);
  const policy=defaultContextPolicy();policy[7]={weight:25,exclude:false};policy[12]={weight:70,exclude:false};
  applyGeographicPolicy(s,policy,{mask:m,source:"Synthetic overlapping regression"});
  expect(s.g.screenFactors![i]).toBe(70);
  policy[7]!.exclude=true;applyGeographicPolicy(s,policy,{mask:m,source:"Synthetic overlapping regression"});
  expect(geographicWorkerInput(s).g.blocked[i]).toBe(1);
  expect(()=>validateGeographicControls(s)).toThrow("Start is in an excluded cell");
});
test("AlignFinder route search changes path for a mapped barrier and for expensive cells",()=>{
  const g=engine.gridFor([0,0],[1000,0],500,50),a:[number,number]=[0,0],b:[number,number]=[1000,0];
  const v=engine.variants[0]!,cfg={radius:1,grade:.1,factors:[1,1,1,1,1,1,1]},prior=new Float32Array(g.n);
  const base=engine.search(g,a,b,cfg,v,prior)!;g.screenFactors=new Float32Array(g.n).fill(1);
  const barrier=(i:number)=>{const p=g.point(i);return Math.abs(p[0]-500)<=100&&Math.abs(p[1])<=100;};
  for(let i=0;i<g.n;i++)if(barrier(i))g.screenFactors[i]=100;
  const weighted=engine.search(g,a,b,cfg,v,prior)!;expect(base.ids.some(barrier)).toBe(true);expect(weighted.ids.some(barrier)).toBe(false);
  for(let i=0;i<g.n;i++)if(barrier(i))g.blocked[i]=1;
  const excluded=engine.search(g,a,b,cfg,v,prior)!;expect(excluded.ids.some(barrier)).toBe(false);
});
test("mapped transport lines and water areas are passed to shared crossing engine; analysis measures overlap",()=>{
  const s=fixture(),p=s.p.ll(s.a),q=s.p.ll([s.a[0]+100,s.a[1]+100]);
  const raw={type:"FeatureCollection",features:[{type:"Feature",properties:{highway:"primary"},geometry:{type:"LineString",coordinates:[[p[1],p[0]],[q[1],q[0]]]}}]};
  const overlay=rasterizeGeographicContext(s,raw,"Synthetic road");
  expect(overlay.crossings).toHaveLength(1);expect(overlay.crossings[0]!.kind).toBe("road");applyGeographicPolicy(s,defaultContextPolicy(),overlay);
  expect(geographicWorkerInput(s).g.crossingFeatures).toHaveLength(1);
  const r={stations:[{p:s.a,s:0,z:0,design:0},{p:[s.a[0]+100,s.a[1]+100],s:Math.SQRT2*100,z:0,design:0}],cut:2,fill:3} as GeographicRoute;
  const analysis=geographicRouteAnalysis(s,r);expect(analysis.exposureM[10]).toBeGreaterThan(0);expect(analysis.cutProxyM3).toBe(24);
});

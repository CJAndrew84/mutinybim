// SPDX-License-Identifier: Apache-2.0
// Exact source benchmark inputs, tested on intentionally synthetic flat terrain.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import benchmarks from "../packages/bim-pack-civil/src/alignfinder-shared/benchmarks.js";
import engine from "../packages/bim-pack-civil/src/alignfinder-shared/engine.js";

const [local, rail] = benchmarks.studies;
assert.deepEqual([local.start,...local.via,local.end],["53.253361, -1.416107","53.255185, -1.415991","53.270902, -1.353920","53.271173, -1.353641"]);
assert.deepEqual([rail.start,...rail.via,rail.end],["52.4780, -1.8900","53.7950, -1.5480"]);
assert.equal(local.tieIns,true);assert.equal(local.preset,"local");
assert.equal(rail.tieIns,false);assert.equal(rail.preset,"hsr");
assert.equal(benchmarks.get("unknown"),undefined);

// Exercise the actual browser benchmark registration and launch code with
// a minimal DOM adapter (not a claim of interactive browser/GPU acceptance).
const source=readFileSync(new URL("../packages/bim-editor/demo/civil-static/alignfinder-workbench/app.js",import.meta.url),"utf8");
const registry=readFileSync(new URL("../packages/bim-pack-civil/src/alignfinder-shared/benchmarks.js",import.meta.url),"utf8");
const launch=source.slice(source.indexOf("function benchmark(id)"),source.indexOf("window.AlignmentState"));
for(const definition of benchmarks.studies){
  const inputs=new Map();
  const $=id=>{if(!inputs.has(id))inputs.set(id,{value:"",checked:false,disabled:false,closest:()=>({open:false}),onchange:()=>{}});return inputs.get(id);};
  const context=createContext({$,URLSearchParams,location:{search:"?embedded=1&benchmark="+definition.id},renderNodes(){},reviewed:new Set(),savedSections:new Set(),updateScale(){},setMarkers(){},fit(){},status(){},study:null,viaNodes:[],refinement:null,strategicParent:null,bounds:null});
  runInContext(registry,context);runInContext(launch,context);
  for(const key of ["start","end","scale","accessPolicy","preset","margin","step","finishVerticalMode"])assert.equal($(key).value,definition[key],key);
  assert.equal($("tieIns").checked,definition.tieIns);
  assert.deepEqual(Array.from(context.viaNodes),Array.from(definition.via));
  $("benchmarkLocal").onclick();assert.equal($("start").value,local.start);
  $("benchmarkStrategic").onclick();assert.equal($("start").value,rail.start);
  // Exact geographic controls; only the test terrain/constraints are synthetic.
  const ll=s=>s.split(",").map(Number);
  const projection=engine.projection(ll(definition.start),ll(definition.end));
  const a=projection.xy(ll(definition.start)),b=projection.xy(ll(definition.end)),via=definition.via.map(v=>projection.xy(ll(v)));
  const nodes=[a,...via,b],distance=nodes.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-nodes[i][0],p[1]-nodes[i][1]),0);
  const strategic=distance>80000;assert.equal(strategic,definition.preset==="hsr");
  const g=engine.gridFor(a,b,strategic?20000:2000,strategic?500:50,via);g.strategic=strategic;g.tieTerrain=definition.tieIns;g.z.fill(100);g.land.fill(1);
  const cfg={preset:definition.preset,radius:strategic?4000:180,grade:strategic?.025:.07,width:strategic?15:12,base:strategic?35000000:5000000,earthRate:20,factors:[1,1,1,1,1,1,1],via,terminalTieIns:definition.tieIns,finishVerticalMode:definition.finishVerticalMode,preferFinishDescent:true};
  if(!strategic)cfg.engineering={maxConceptCut:15,maxConceptFill:15,profileSmoothing:true,elementRule:true,coordinateCurves:true,speed:60,lateral:1.2,compensation:5,jerk:.6,transition:25,crestK:20,sagK:20,minVertical:30,verticalTolerance:1};
  const options=engine.solve(g,a,b,cfg);
  assert.equal(options.length,3);assert.ok(options.every(r=>r.feasible&&Number.isFinite(r.length)));
  if(definition.tieIns)assert.ok(options.every(r=>r.terminalTieIns?.start&&r.terminalTieIns?.finish));
  console.log(definition.label,strategic?"strategic":"local","synthetic flat terrain",options.map(r=>({name:r.name,lengthM:Math.round(r.length),gradeFeasible:r.feasible,unfitted:r.unfitted})));
}
console.log("PASS: benchmark presets, original controls, browser launch, and shared solver");

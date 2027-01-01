// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geographicStudy, solveGeographicStudy, alignFinderBenchmarks } from "../packages/bim-pack-civil/src/ui";
import { geographicProject } from "../packages/bim-editor/demo/civil-static/geographic-project";
import { bindPinnedPacks } from "../packages/bim-editor/src/contracts/building-model/installed-packs";
import { nativeAlignmentPaths } from "../packages/bim-viewer-3d/src/native-alignment-paths";
import { modelSolids } from "../packages/bim-viewer-3d/src/native-geometry";
import { InMemoryBranchHost } from "../packages/bim-sync/src/index";
async function run(){
 for(const b of alignFinderBenchmarks.studies){
  const s=geographicStudy(b,JSON.parse(readFileSync("packages/bim-editor/demo/civil-static/geographic-data/"+b.id+".json","utf8")),false);
  const routes=solveGeographicStudy(s);const p=await geographicProject(s,routes,"qa-project-"+b.id,"qa");
  assert.equal(p.branches.length,3);assert.equal(Object.values(p.main.elements).filter(e=>e.kind==="component").length,0);
  const snapshot=await p.host.snapshot();const reopened=await InMemoryBranchHost.start(p.main,undefined,null,{},snapshot);
  for(const b of p.branches){const line=await reopened.open(b.branch.modelId);assert.ok(line);const head=await line.store.head();bindPinnedPacks(head);const components=Object.values(head.elements).filter(e=>e.kind==="component");assert.equal(components.length,b.count);const paths=nativeAlignmentPaths(head);assert.equal(paths.length,b.count);assert.ok(paths.every(p=>p.points.length>=2&&p.points.every(v=>v.every(Number.isFinite))));assert.equal(new Set(paths.map(p=>p.option)).size,1);console.log(p.main.modelId,b.branch.name,components.length,"native alignment parts",modelSolids(head).length,"native terrain solids");}
  const comparison=await reopened.open(p.comparison.modelId);assert.ok(comparison);const head=await comparison.store.head();bindPinnedPacks(head);
  const paths=nativeAlignmentPaths(head);assert.equal(paths.length,p.branches.reduce((n,b)=>n+b.count,0));assert.equal(new Set(paths.map(p=>p.option)).size,3);assert.equal(new Set(paths.map(p=>p.color)).size,3);
  for(const route of routes){const parts=paths.filter(p=>p.option===route.name);assert.ok(parts.length);const start=parts[0]!.points[0]!;const q=route.stations[0]!;assert.ok(Math.abs(start[0]-q.p[0])<0.001&&Math.abs(start[1]-q.design)<0.001&&Math.abs(start[2]+q.p[1])<0.001);const end=parts.at(-1)!.points.at(-1)!;const last=route.stations.at(-1)!;assert.ok(Math.abs(end[0]-last.p[0])<0.001&&Math.abs(end[1]-last.design)<0.001&&Math.abs(end[2]+last.p[1])<0.001);for(let i=1;i<parts.length;i++)assert.deepEqual(parts[i-1]!.points.at(-1),parts[i]!.points[0]);}
  assert.ok(modelSolids(head).some(s=>s.mesh));console.log(p.main.modelId,"comparison:",paths.length,"native 3D paths, all 3 alternatives, terrain retained");
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});

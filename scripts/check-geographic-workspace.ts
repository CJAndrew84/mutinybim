// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geographicStudy, solveGeographicStudy, alignFinderBenchmarks } from "../packages/bim-pack-civil/src/ui";
import { geographicProject } from "../packages/bim-editor/demo/civil-static/geographic-project";
import { bindPinnedPacks } from "../packages/bim-editor/src/contracts/building-model/installed-packs";
import { modelSolids } from "../packages/bim-viewer-3d/src/native-geometry";
import { InMemoryBranchHost } from "../packages/bim-sync/src/index";
async function run(){
 for(const b of alignFinderBenchmarks.studies){
  const s=geographicStudy(b,JSON.parse(readFileSync("packages/bim-editor/demo/civil-static/geographic-data/"+b.id+".json","utf8")),false);
  const routes=solveGeographicStudy(s);const p=await geographicProject(s,routes,"qa-project-"+b.id,"qa");
  assert.equal(p.branches.length,3);assert.equal(Object.values(p.main.elements).filter(e=>e.kind==="component").length,0);
  const snapshot=await p.host.snapshot();const reopened=await InMemoryBranchHost.start(p.main,undefined,null,{},snapshot);
  for(const b of p.branches){const line=await reopened.open(b.branch.modelId);assert.ok(line);const head=await line.store.head();bindPinnedPacks(head);const components=Object.values(head.elements).filter(e=>e.kind==="component");assert.equal(components.length,b.count);console.log(p.main.modelId,b.branch.name,components.length,"native alignment parts",modelSolids(head).length,"native terrain solids");}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});

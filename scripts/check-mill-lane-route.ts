// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readModelSnapshot, canonicalJson } from "../packages/bim-kernel/src/index";
import { bindPinnedPacks } from "../packages/bim-editor/src/contracts/building-model/installed-packs";
import { InMemoryBranchHost } from "../packages/bim-sync/src/index";
import { generateRouteOptions, routeGroundOptions, corridorCommand, listCorridors } from "../packages/bim-pack-civil/src/ui";
import { exportIfc, readStep, danglingReferences } from "../packages/bim-ifc/src/index";
async function run(){
  const source=process.argv[2];if(!source)throw Error("Supply the R08 seed.");
  const model=readModelSnapshot(await readFile(source,"utf8"),"R08");
  bindPinnedPacks(model);
  const study={start:{x:-95000,y:-50000},finish:{x:95000,y:-50000},via:[],constraints:[{min:{x:-15000,y:-55000},max:{x:15000,y:-45000},weight:1,exclude:true}],stepMm:5000,marginMm:20000,radiusMm:5000,gradePct:6,widthMm:6000,depthMm:350,groundIds:routeGroundOptions(model).map(g=>g.id)};
  const before=canonicalJson(model);
  const candidates=generateRouteOptions(model,study);
  console.log(candidates.map(({name,lengthM,design,issues,cutM3,fillM3,points})=>({name,lengthM,fit:!!design,issues,cutM3,fillM3,points})));
  assert.equal(canonicalJson(model),before);
  const chosen=candidates.find(c=>c.design);
  assert.ok(chosen?.design,"At least one native corridor must fit.");
  const host=await InMemoryBranchHost.start(model);
  const actor={id:"qa",name:"QA",kind:"human" as const};
  const branch=await host.registry.create({baseModelId:model.modelId,baseRevision:model.revision,name:"AlignFinder R08",createdBy:actor.id});
  const line=await host.open(branch.modelId);assert.ok(line);
  const result=await line.sequencer.submit({actor,baseRevision:model.revision,idempotencyKey:"qa-route",command:corridorCommand("qa-option-route","site-datum",chosen.design)});
  assert.equal(result.status,"committed",JSON.stringify(result));
  const edited=await line.store.head();
  assert.equal(listCorridors(edited).length,listCorridors(model).length+1);
  assert.equal(canonicalJson(await host.main.store.head()),before);
  bindPinnedPacks(edited);
  const a=exportIfc({model,project:{name:"Mill Lane R08 base"},timeStamp:"2027-01-01T00:00:00"}),b=exportIfc({model:edited,project:{name:"Mill Lane R08 route option"},timeStamp:"2027-01-01T00:00:00"});
  assert.equal(danglingReferences(readStep(a.text)).length,0);assert.equal(danglingReferences(readStep(b.text)).length,0);
  console.log("IFC face counts",a.text.match(/=IFCTRIANGULATEDFACESET/g)?.length,b.text.match(/=IFCTRIANGULATEDFACESET/g)?.length,"route product",b.text.includes(chosen.design.name),b.report.warnings);
  assert.ok(b.text.includes(chosen.design.name));
  assert.notEqual(a.text.match(/=IFCTRIANGULATEDFACESET[^;]+;/g)?.join("\n"),b.text.match(/=IFCTRIANGULATEDFACESET[^;]+;/g)?.join("\n"));
  console.log("PASS: routed, fitted, committed isolated native corridor and independent IFC",a.report.warnings.length,b.report.warnings.length);
}
run().catch(e=>{console.error(e);process.exitCode=1});

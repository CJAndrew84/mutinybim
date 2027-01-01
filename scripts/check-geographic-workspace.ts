// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geographicStudy, solveGeographicStudy, alignFinderBenchmarks, listCorridors, corridorCommand, rasterizeGeographicContext, geographicContextCategory } from "../packages/bim-pack-civil/src/ui";
import { geographicProject } from "../packages/bim-editor/demo/civil-static/geographic-project";
import { geographicLiveHeads } from "../packages/bim-editor/demo/civil-static/geographic-live";
import { bindPinnedPacks } from "../packages/bim-editor/src/contracts/building-model/installed-packs";
import { nativeAlignmentPaths } from "../packages/bim-viewer-3d/src/native-alignment-paths";
import { modelSolids } from "../packages/bim-viewer-3d/src/native-geometry";
import { InMemoryBranchHost } from "../packages/bim-sync/src/index";
import { CORRIDOR_IFC } from "../packages/bim-pack-civil/src/corridor-ifc";
async function run(){
 for(const b of alignFinderBenchmarks.studies){
  const s=geographicStudy(b,JSON.parse(readFileSync("packages/bim-editor/demo/civil-static/geographic-data/"+b.id+".json","utf8")),false);
  const routes=solveGeographicStudy(s);const p=await geographicProject(s,routes,"qa-project-"+b.id,"qa");
  assert.equal(p.branches.length,3);assert.equal(listCorridors(p.main).length,0);
  const snapshot=await p.host.snapshot();const reopened=await InMemoryBranchHost.start(p.main,undefined,null,{},snapshot);
  const live=await geographicLiveHeads(reopened,p.main.modelId);assert.equal(live.sources.length,3);assert.equal(live.comparisonId,p.comparison.modelId);
  for(const [i,src] of live.sources.entries()){
    const parts=listCorridors(src.model);assert.ok(parts.length);assert.ok(parts.every(c=>c.design.facility===(s.strategic?"rail":"road")));
    const paths=nativeAlignmentPaths(src.model),solids=modelSolids(src.model).filter(s=>s.elementId.startsWith("geographic-corridor-"));
    assert.equal(paths.length,parts.length);assert.ok(solids.length>=parts.length);assert.ok(paths.every(a=>a.points.length>=2&&a.points.every(v=>v.every(Number.isFinite))));
    const route=routes.find(r=>r.name===src.name)!;assert.ok(route);const first=paths[0]!.points[0]!,last=paths.at(-1)!.points.at(-1)!;
    const start=route.stations[0]!,end=route.stations.at(-1)!;
    assert.ok(Math.abs(first[0]-start.p[0])<.01&&Math.abs(first[1]-start.design)<.01&&Math.abs(first[2]+start.p[1])<.01);
    assert.ok(Math.abs(last[0]-end.p[0])<.01&&Math.abs(last[1]-end.design)<.01&&Math.abs(last[2]+end.p[1])<.01);
    const facility=CORRIDOR_IFC.relations(src.model.elements[parts[0]!.id]!,{} as never)?.facility;
    assert.equal(facility?.entity,s.strategic?"IfcRailway":"IfcRoad");
    console.log(b.id,src.name,parts.length,"editable corridors",solids.length,"3D mesh bodies");
    if(i===0){
      const line=await reopened.open(src.model.modelId);assert.ok(line);const prev=parts[0]!;
      const edited={...prev.design,profile:prev.design.profile.map(v=>({...v,elevationMm:v.elevationMm+1000}))};
      const result=await line.sequencer.submit({actor:{id:"qa",name:"QA",kind:"human"},baseRevision:src.model.revision,idempotencyKey:"qa-change-formation",command:corridorCommand(prev.id,prev.levelId,edited,prev.version)});
      assert.equal(result.status,"committed");const refreshed=await geographicLiveHeads(reopened,p.main.modelId);
      const newPath=nativeAlignmentPaths(refreshed.sources.find(v=>v.name===src.name)!.model)[0]!;
      assert.ok(Math.abs(newPath.points[0]![1]-first[1]-1)<.001);
      assert.equal(refreshed.sources[1]!.model.revision,live.sources[1]!.model.revision);
      console.log("Live source edit reflected +1m; sibling revision preserved.");
    }
  }
  const marker=await reopened.open(p.comparison.modelId);assert.ok(marker);assert.equal(listCorridors(await marker.store.head()).length,0);
  const here=s.p.ll([s.g.minX+s.g.step*2,s.g.minY+s.g.step*2]);const mapped=rasterizeGeographicContext(s,{type:"FeatureCollection",features:[{type:"Feature",properties:{landuse:"industrial"},geometry:{type:"Point",coordinates:[here[1],here[0]]}},{type:"Feature",properties:{power:"line"},geometry:{type:"Point",coordinates:[here[1],here[0]]}}]},"synthetic classification test");
  assert.ok(mapped.mask.some(m=>(m&(1<<8))&&(m&(1<<12))));assert.equal(geographicContextCategory({landuse:"commercial"}),9);assert.ok(s.g.land.some(c=>c===3));
  console.log("Real cached land data; overlapping industry/utility test masks; comparison marker no duplicate corridors.");
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});

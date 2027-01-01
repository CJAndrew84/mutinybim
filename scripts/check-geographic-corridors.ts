// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { alignFinderBenchmarks, geographicStudy, solveGeographicStudy, geographicCorridors, applyGeographicPolicy, defaultContextPolicy, geographicRouteAnalysis, validateGeographicControls } from "../packages/bim-pack-civil/src/ui";
for(const b of alignFinderBenchmarks.studies){
 const s=geographicStudy(b,JSON.parse(readFileSync("packages/bim-editor/demo/civil-static/geographic-data/"+b.id+".json","utf8")),false);
 applyGeographicPolicy(s,defaultContextPolicy());validateGeographicControls(s);
 for(const r of solveGeographicStudy(s)){const p=geographicCorridors(s,r);console.log(b.id,r.name,p.designs.length,p.joins,p.lengthMm/1000, geographicRouteAnalysis(s,r).weightedM);}
}

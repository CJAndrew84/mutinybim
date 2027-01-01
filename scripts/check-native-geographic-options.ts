// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { geographicStudy, solveGeographicStudy, geographicEvidence } from "../packages/bim-pack-civil/src/geographic-optioneering";
import benchmarks from "../packages/bim-pack-civil/src/alignfinder-shared/benchmarks.js";
import { readAlignFinderEvidence } from "../packages/bim-pack-civil/src/alignfinder-evidence";
for(const benchmark of benchmarks.studies) {
  const raw=JSON.parse(readFileSync("packages/bim-editor/demo/civil-static/geographic-data/"+benchmark.id+".json","utf8"));
  const s=geographicStudy(benchmark,raw,false);
  console.log(benchmark.id,s.g.n,"cells", Math.min(...s.data.elevations),Math.max(...s.data.elevations),"elevation range", s.data.landSource);
  const routes=solveGeographicStudy(s);
  if(routes.length<2)throw Error("Expected multiple native alternatives");
  for(const r of routes){
    const evidence=readAlignFinderEvidence(geographicEvidence(s,r));
    console.log(r.name,Math.round(r.length),r.stations.length,"stations",r.feasible,"grade",r.maxDesign,"unfitted",r.unfitted,"geographic points",evidence.alignment.length);
  }
}

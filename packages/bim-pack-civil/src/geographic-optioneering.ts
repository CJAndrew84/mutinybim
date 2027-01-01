// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import engine, { type Point, type Grid, type SearchConfig, type ConceptRoute } from "./alignfinder-shared/engine.js";
import { geographicRouteAnalysis, type ContextScreen } from "./geographic-policy";
import type { AlignFinderBenchmark } from "./alignfinder-shared/benchmarks.js";

const terrainSchema=z.object({id:z.string(),w:z.number().int().positive(),h:z.number().int().positive(),step:z.number().positive(),minX:z.number(),minY:z.number(),source:z.string(),retrieved:z.string(),zoom:z.number().int(),tiles:z.array(z.string()),elevations:z.array(z.number()).max(60000),landSource:z.string(),landSampling:z.string(),land:z.array(z.number().int().min(0).max(6)).max(60000),masks:z.array(z.number().int().min(0).max(127)).max(60000),weights:z.array(z.number().min(1).max(8)).max(60000)});
export type GeographicTerrain=z.infer<typeof terrainSchema>;
export type GeographicRoute=ConceptRoute & {maxDesign:number;cut:number;fill:number;vertical?:{issues:unknown[]};requirements?:unknown;crossings?:{events:{kind:string;cls:string;action:string;status:string;s:number;point:[number,number]}[];unresolved:number;reprofile:number}};
export type GeographicStudy=ReturnType<typeof geographicStudy>;
function coords(s:string):Point {const [lat,lon]=s.split(",").map(Number);if(lat===undefined||lon===undefined||!Number.isFinite(lat)||!Number.isFinite(lon))throw Error("Invalid benchmark coordinates");return [lat,lon];}
export function geographicStudy(study:AlignFinderBenchmark,raw:unknown,avoidBuilt:boolean) {
  const data=terrainSchema.parse(raw),p=engine.projection(coords(study.start),coords(study.end)),a=p.xy(coords(study.start)),b=p.xy(coords(study.end)),via=study.via.map(s=>p.xy(coords(s))),strategic=study.preset==="hsr";
  const g=engine.gridFor(a,b,strategic?20000:2000,strategic?500:50,via);
  if(data.id!==study.id||data.w!==g.w||data.h!==g.h||Math.abs(data.step-g.step)>.0001||Math.abs(data.minX-g.minX)>.0001||Math.abs(data.minY-g.minY)>.0001||[data.elevations,data.land,data.masks,data.weights].some(v=>v.length!==g.n))throw Error("Geographic snapshot grid does not match the selected benchmark.");
  g.z.set(data.elevations);g.land.set(data.land);g.mask.set(data.masks);
  g.screenFactors=Float32Array.from(data.weights);g.strategic=strategic;g.tieTerrain=study.tieIns;
  for(let i=0;i<g.n;i++) if(avoidBuilt&&((g.mask[i]??0)&8))g.blocked[i]=1;
  const cfg:SearchConfig={preset:study.preset,radius:strategic?4000:180,grade:strategic?.025:.07,factors:[1.2,1,2.1,8,4,6,2.5],via,width:strategic?15:12,base:0,earthRate:0,terminalTieIns:study.tieIns,finishVerticalMode:"auto",preferFinishDescent:true,engineering:strategic?{speed:360,lateral:.7,compensation:10,jerk:.35,transition:150,crestK:250,sagK:250,minVertical:150,verticalTolerance:4}:{speed:60,lateral:1.2,compensation:5,jerk:.6,transition:25,crestK:20,sagK:20,minVertical:30,verticalTolerance:1,maxConceptCut:12,maxConceptFill:12},performance:{verticalMs:4000,beam:16,recoveryPasses:7}};
  return {data,g,p,a,b,cfg,strategic,study,avoidBuilt,buildingSource:undefined as import('./geographic-osm').OsmCollection|undefined,screen:undefined as ContextScreen|undefined};
}
export function geographicWorkerInput(s:GeographicStudy) {
  const {point:_point,index:_index,...g}=s.g;
  return {g,a:s.a,b:s.b,cfg:s.cfg};
}
export function solveGeographicStudy(s:GeographicStudy):GeographicRoute[] {
  return engine.solve(s.g,s.a,s.b,s.cfg) as GeographicRoute[];
}
export function geographicEvidence(s:GeographicStudy,r:GeographicRoute) {
  return JSON.stringify({concept_only:true,strategic:s.strategic,source:{terrain:s.data.source,terrainTiles:s.data.tiles,land:s.data.landSource,landSampling:s.data.landSampling,retrieved:s.data.retrieved,avoidBuilt:s.avoidBuilt,limitations:"Mapping is incomplete. Verify tie-ins, building heights, crossings, flood risk and constraints against survey records."},context:s.screen?{policy:s.screen.policy,source:s.screen.overlay?.source,blockedCells:s.screen.blockedCells,crossings:r.crossings,analysis:geographicRouteAnalysis(s,r)}:undefined,preset:s.study.preset,projection:"Approximate local equirectangular, not engineering CRS",alignment:r.stations.map(q=>{const [lat,lon]=s.p.ll(q.p);return [lon,lat,q.design];}),length_m:r.length,grade_feasible:r.feasible,issues:[...r.issues,...(r.vertical?.issues??[]),...(r.unfitted?[{reason:r.unfitted+" unfitted bends"}]:[])]});
}
export type GeographicGrid=Grid;

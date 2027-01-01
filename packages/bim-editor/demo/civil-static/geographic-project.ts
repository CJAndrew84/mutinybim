// SPDX-License-Identifier: Apache-2.0
import { asRevision, DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type ModelState, type Command } from "@permitzip/bim-kernel";
import { geographicEvidence, type GeographicStudy, type GeographicRoute } from "@permitzip/bim-pack-civil/ui";
import { InMemoryBranchHost, peerHas, serverProtocol } from "@permitzip/bim-sync";
import { bindPinnedPacks } from "@permitzip/bim-editor/contracts/building-model/installed-packs";

const levelId="site-level";
export const GEOGRAPHIC_COMPARISON = "All alternatives · concept comparison";
function terrainXml(s:GeographicStudy) {
  const g=s.g,stride=Math.max(1,Math.ceil(Math.max(g.w,g.h)/38));
  const xs=Array.from({length:Math.ceil((g.w-1)/stride)+1},(_,i)=>Math.min(i*stride,g.w-1));
  const ys=Array.from({length:Math.ceil((g.h-1)/stride)+1},(_,i)=>Math.min(i*stride,g.h-1));
  const points:string[]=[],faces:string[]=[];
  for(const y of ys)for(const x of xs) {
    const z=g.z[y*g.w+x];if(z===undefined||!Number.isFinite(z))throw Error("Invalid terrain elevation.");
    points.push('<P id="'+(points.length+1)+'">'+(g.minY+y*g.step)+' '+(g.minX+x*g.step)+' '+z+'</P>');
  }
  for(let y=0;y<ys.length-1;y++)for(let x=0;x<xs.length-1;x++){const n=y*xs.length+x+1;faces.push('<F>'+n+' '+(n+1)+' '+(n+xs.length)+'</F>','<F>'+(n+1)+' '+(n+xs.length+1)+' '+(n+xs.length)+'</F>');}
  return '<LandXML version="1.2"><Units><Metric linearUnit="meter"/></Units><Surfaces><Surface name="Existing approximate DEM"><Definition surfType="TIN"><Pnts>'+points.join("")+'</Pnts><Faces>'+faces.join("")+'</Faces></Definition></Surface></Surfaces></LandXML>';
}
/** Every original station is retained; very long routes are split into adjoining
 * native path elements to respect the Civil command point limit. No implicit
 * conversion to road or rail corridor solids. */
export function geographicAlignmentCommands(s:GeographicStudy,r:GeographicRoute):Command[] {
  const pts:{x:number;y:number;z:number;station:number}[]=[];
  let station=0;
  for(const q of r.stations){
    const x=q.p[0]*1000,y=q.p[1]*1000,z=q.design*1000;
    if(![x,y,z].every(Number.isFinite))throw Error("Invalid alignment station.");
    const prev=pts.at(-1);
    if(prev){const run=Math.hypot(x-prev.x,y-prev.y);if(run<1){if(Math.abs(z-prev.z)>.01)throw Error("Coincident plan stations have different levels.");continue;}station+=run;}
    pts.push({x,y,z,station});
  }
  if(pts.length<2)throw Error("At least two distinct stations are required.");
  const commands:Command[]=[];
  const mode=s.strategic?"Strategic rail concept":"Road concept";
  for(let at=0;at<pts.length-1;at+=1499){
    const chunk=pts.slice(at,at+1500),first=chunk[0]!;
    commands.push({type:"civil.create_alignment",id:"geographic-route-"+(commands.length+1),levelId,name:r.name+" · "+mode+" · "+(commands.length+1),startStationMm:first.station,points:chunk.map(p=>({x:p.x,y:p.y})),profile:chunk.map(p=>({stationMm:p.station,elevationMm:p.z}))});
  }
  return commands;
}
const execute=(m:ModelState,cmd:Command)=>{
  const result=withUpgradePolicy(feature=>peerHas(serverProtocol(),feature),()=>executeCommand(m,cmd));
  if(!result.ok)throw Error(result.error.message);
  bindPinnedPacks(result.model);return result.model;
};
export async function geographicProject(s:GeographicStudy,routes:readonly GeographicRoute[],id:string,userId:string) {
  if(!routes.length||routes.length>4)throw Error("Select one to four route options.");
  let main:ModelState={modelId:s.study.id+"-concept-"+id.slice(0,8),revision:asRevision(0),elements:{},connections:[],settings:{...DEFAULT_SETTINGS,unitSystem:"metric"}};
  bindPinnedPacks(main);
  main=execute(main,{type:"create_level",levelId,name:"Geographic concept datum",elevationMm:0});
  main=execute(main,{type:"civil.import_landxml_surfaces",levelId,landXml:terrainXml(s),roles:{"Existing approximate DEM":"existing"}});
  const host=await InMemoryBranchHost.start(main);
  const base=await host.registry.saveVersion({modelId:main.modelId,revision:main.revision,name:"Approximate existing terrain",savedBy:userId});
  const branches=[];
  for(const [i,r] of routes.entries()){
    const commands=geographicAlignmentCommands(s,r);
    // Preflight every native command before creating the branch.
    let checked=main;for(const cmd of commands)checked=execute(checked,cmd);
    const branch=await host.registry.create({baseModelId:main.modelId,baseRevision:main.revision,name:r.name+" · concept only",createdBy:userId});
    const line=await host.open(branch.modelId);if(!line)throw Error("Could not open new concept option.");
    for(const [j,command] of commands.entries()){
      const current=await line.store.head();
      const result=await line.sequencer.submit({actor:{id:userId,name:"Local designer",kind:"human"},baseRevision:current.revision,idempotencyKey:id+"-"+i+"-"+j,command});
      if(result.status!=="committed")throw Error("Concept alignment command was refused: "+JSON.stringify(result));
    }
    const head=await line.store.head();
    const version=await host.registry.saveVersion({modelId:branch.modelId,revision:head.revision,name:r.name+" · sampled concept",savedBy:userId});
    branches.push({branch,version,evidence:geographicEvidence(s,r),count:commands.length});
  }
  // A separate visual comparison branch never changes the common terrain or
  // mutually exclusive option branches. Each candidate retains its own IDs there.
  let comparison = branches[0]!.branch;
  if(routes.length>1){
    comparison=await host.registry.create({baseModelId:main.modelId,baseRevision:main.revision,name:GEOGRAPHIC_COMPARISON,createdBy:userId});
    const line=await host.open(comparison.modelId);if(!line)throw Error("Could not open the comparison.");
    for(const [i,r] of routes.entries())for(const [j,cmd] of geographicAlignmentCommands(s,r).entries()){
      const command={...cmd,id:"geographic-route-"+(i+1)+"-"+(j+1)};
      const current=await line.store.head();
      const result=await line.sequencer.submit({actor:{id:userId,name:"Local designer",kind:"human"},baseRevision:current.revision,idempotencyKey:id+"-comparison-"+i+"-"+j,command});
      if(result.status!=="committed")throw Error("Comparison alignment was refused: "+JSON.stringify(result));
    }
  }
  await host.drain();
  return {host,main,base,branches,comparison};
}

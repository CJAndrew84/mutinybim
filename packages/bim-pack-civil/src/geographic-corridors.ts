// SPDX-License-Identifier: Apache-2.0
import { buildCorridor } from "./corridor-geometry";
import { corridorCommand } from "./corridor-model";
import type { CorridorDesign } from "./corridor-types";
import type { GeographicStudy, GeographicRoute } from "./geographic-optioneering";

/** Use the native corridor's own editable horizontal/vertical alignment.
 * The source profile is uniformly sampled for a physical loft. Segments are split at
 * native limits and where a sharp concept bend refuses a continuous loft.
 * No unsupported geometry is silently omitted. */
export function geographicCorridors(study: GeographicStudy, route: GeographicRoute) {
  const input: {xMm:number;yMm:number;z:number;station:number}[]=[];
  let station=0;
  for(const q of route.stations) {
    const here={xMm:q.p[0]*1000,yMm:q.p[1]*1000,z:q.design*1000};
    if(![here.xMm,here.yMm,here.z].every(Number.isFinite))throw Error("Non-finite geographic station.");
    const prev=input.at(-1);
    if(prev){const ds=Math.hypot(here.xMm-prev.xMm,here.yMm-prev.yMm);if(ds<1){if(Math.abs(here.z-prev.z)>.01)throw Error("Coincident stations have different levels.");continue;}station+=ds;}
    input.push({...here,station});
  }
  if(input.length<2)throw Error("No usable geographic path.");
  const rail=study.strategic;
  // Uniform concept stations remove the sub-millimetre tessellation chords
  // which are unsuitable for a full-width physical loft. Retain endpoints,
  // sample the solved elevation and record the source separately.
  const count=Math.max(1,Math.ceil(station/(rail?50000:10000)));
  const samples:typeof input=[];
  let j=0,chain=0;
  for(let i=0;i<=count;i++){
    const at=station*i/count;
    while(j<input.length-2&&input[j+1]!.station<at)j++;
    const a=input[j]!,b=input[j+1]!,t=(at-a.station)/(b.station-a.station);
    const point={xMm:a.xMm+(b.xMm-a.xMm)*t,yMm:a.yMm+(b.yMm-a.yMm)*t,z:a.z+(b.z-a.z)*t};
    const prev=samples.at(-1);if(prev)chain+=Math.hypot(point.xMm-prev.xMm,point.yMm-prev.yMm);
    samples.push({...point,station:chain});
  }
  const template:CorridorDesign["template"]=rail?[
    {offsetMm:-7500,deltaMm:-300},{offsetMm:-5000,deltaMm:-150},{offsetMm:-1000,deltaMm:-150},{offsetMm:0,deltaMm:0},
    {offsetMm:1000,deltaMm:-150},{offsetMm:5000,deltaMm:-150},{offsetMm:7500,deltaMm:-300}
  ]:[{offsetMm:-6000,deltaMm:-150},{offsetMm:0,deltaMm:0},{offsetMm:6000,deltaMm:-150}];
  const designs:CorridorDesign[]=[];
  let joins=0;
  const add=(from:number,to:number)=>{
    const chunk=samples.slice(from,to+1),first=chunk[0]!,last=chunk.at(-1)!;
    const design:CorridorDesign={name:route.name+" · "+(rail?"Rail formation":"Road corridor")+" · "+(designs.length+1),
      facility:rail?"rail":"road",startStationMm:first.station,
      alignment:chunk.map(({xMm,yMm})=>({xMm,yMm})),profile:chunk.map(p=>({stationMm:p.station,elevationMm:p.z})),
      intervalMm:Math.max(rail?50000:5000,(last.station-first.station)/180),template,depthMm:rail?600:450};
    try{buildCorridor(design);designs.push(design);}
    catch(e){if(to-from<2)throw Error("Cannot create full native concept corridor: "+(e instanceof Error?e.message:String(e)));joins++;const mid=Math.floor((from+to)/2);add(from,mid);add(mid,to);}
  };
  // Bound both PVI/plan complexity and triangle count (including the rail template).
  const cap=rail?260:420;
  for(let start=0;start<samples.length-1;start+=cap-1)add(start,Math.min(samples.length-1,start+cap-1));
  return {designs,joins,lengthMm:chain,sourceLengthMm:station,commands: (levelId:string)=>designs.map((d,i)=>corridorCommand("geographic-corridor-"+(i+1),levelId,d))};
}

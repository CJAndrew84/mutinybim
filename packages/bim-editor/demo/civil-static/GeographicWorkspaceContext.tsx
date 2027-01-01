// SPDX-License-Identifier: Apache-2.0
import { useEffect,useState, type ReactNode } from "react";
import { z } from "zod";
import { alignFinderBenchmarks, geographicStudy, rasterizeGeographicContext, type GeographicStudy } from "@permitzip/bim-pack-civil/ui";
import { GeographicReviewContext, type GeographicReviewData } from "../../src/editor/civil/NativeConceptView";
import { geographicLiveHeads } from "./geographic-live";
import type { openLocal } from "./store";

type Session=Awaited<ReturnType<typeof openLocal>>;
const overlaySchema=z.object({mask:z.array(z.number().int().min(0).max(8191)).max(60000),source:z.string().max(2000)});
type Overlay=z.infer<typeof overlaySchema>;
let sourceLoading:Promise<void>|undefined;
function loadSource(){
  return sourceLoading??=(async()=>{
    for(const filename of ["runtime.js","range-reader.js","cloud.js"]){
      await new Promise<void>((resolve,reject)=>{const s=document.createElement("script");s.src="/alignfinder/"+filename;s.onload=()=>resolve();s.onerror=()=>reject(Error("Could not load the shared AlignFinder mapping module."));document.head.append(s);});
    }
  })().catch(e=>{sourceLoading=undefined;throw e;});
}
async function mappedSource(study:GeographicStudy,progress:(s:string)=>void){
  await loadSource();
  const cloud=(window as unknown as {CloudSource?:{fetchStudy:(b:number[],progress:(s:string)=>void,opts:{raster:boolean;transferMiB:number})=>Promise<unknown>}}).CloudSource;
  if(!cloud)throw Error("Shared mapping module unavailable.");
  const g=study.g,a=study.p.ll([g.minX-g.step/2,g.minY-g.step/2]),b=study.p.ll([g.minX+(g.w-.5)*g.step,g.minY+(g.h-.5)*g.step]);
  return cloud.fetchStudy([a[1],a[0],b[1],b[0]],progress,{raster:true,transferMiB:80});
}
export function GeographicWorkspaceContext({session,children}:{session:Session;children:ReactNode}){
  const [study,setStudy]=useState<GeographicStudy>(),[overlay,setOverlay]=useState<Overlay>(),[live,setLive]=useState<Awaited<ReturnType<typeof geographicLiveHeads>>>(),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
  const key="mutiny-geographic-context-v2:"+session.slot;
  const benchmark=alignFinderBenchmarks.studies.find(b=>session.model.modelId.startsWith(b.id+"-concept-"));
  useEffect(()=>{
    if(!benchmark)return;
    let active=true;
    void fetch("/geographic-data/"+benchmark.id+".json").then(async r=>{if(!r.ok)throw Error("Geographic context snapshot not available.");return geographicStudy(benchmark,await r.json(),false);}).then(s=>{
      if(!active)return;setStudy(s);
      try{const json=localStorage.getItem(key);if(json){const saved=overlaySchema.parse(JSON.parse(json));if(saved.mask.length!==s.g.n)throw Error("Mapped context no longer matches this grid.");setOverlay(saved);}}catch(e){setStatus("Saved mapped context not loaded: "+String(e));}
    }).catch(e=>{if(active)setStatus(String(e));});
    return()=>{active=false;};
  },[benchmark,key]);
  useEffect(()=>{
    if(!benchmark)return;
    let active=true,timer:ReturnType<typeof setTimeout>|undefined,request=0;
    async function refresh(){const ticket=++request;try{const result=await geographicLiveHeads(session.host,session.model.modelId);if(active&&ticket===request)setLive(old=>old&&old.comparisonId===result.comparisonId&&old.sources.length===result.sources.length&&old.sources.every((s,i)=>s.model.modelId===result.sources[i]?.model.modelId&&s.model.revision===result.sources[i]?.model.revision&&s.name===result.sources[i]?.name)?old:result);}catch(e){if(active)setStatus(String(e));}}
    const off=session.host.onChange(()=>{clearTimeout(timer);timer=setTimeout(()=>void refresh(),150);});
    void refresh();
    return()=>{active=false;clearTimeout(timer);off();};
  },[benchmark,session]);
  async function apply(raw:unknown,name:string){
    if(!study)return;
    const result=rasterizeGeographicContext(study,raw,name);
    if(!result.mask.some(Boolean))throw Error("No classified features intersect the study grid.");
    const merged={mask:result.mask.map((m,i)=>m|(overlay?.mask[i]??0)),source:[...new Set([overlay?.source,result.source].filter(Boolean))].join(" + ").slice(0,2000)};
    setOverlay(merged);
    try{localStorage.setItem(key,JSON.stringify(merged));setStatus("Mapped context loaded; unmapped cells are not verified clear.");}
    catch{setStatus("Context loaded for this session; local storage quota prevented saving.");}
  }
  async function run(task:()=>Promise<void>){setBusy(true);try{await task();}catch(e){setStatus(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
  const data:GeographicReviewData|undefined=benchmark?{
    comparisonId:live?.comparisonId,sources:live?.sources??[],study,overlay,status,busy,
    loadMapped:()=>void run(async()=>{if(!study)return;const raw=await mappedSource(study,setStatus);await apply(raw,"Overture Maps");}),
    importMapped:(file:File)=>void run(async()=>{if(file.size>25*1024*1024)throw Error("Use a WGS84 GeoJSON file below 25 MiB.");await apply(JSON.parse(await file.text()),file.name);}),
    clearMapped:()=>{localStorage.removeItem(key);setOverlay(undefined);setStatus("Mapped layers cleared; cached land cover retained.");}
  }:undefined;
  return <GeographicReviewContext.Provider value={data}>{children}</GeographicReviewContext.Provider>;
}

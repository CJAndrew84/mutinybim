// SPDX-License-Identifier: Apache-2.0
import { useEffect,useState, type ReactNode } from "react";
import { z } from "zod";
import { workspaceBuildings } from "./osm-storage";
import { importExtracts, regionalMap } from "../../src/editor/civil/osm-extract";
import { buildingFeatures, mergeOsm, type OsmCollection } from "@permitzip/bim-pack-civil/ui";
import { mappedSource } from "./geographic-mapped-source";
import { alignFinderBenchmarks, geographicStudy, rasterizeGeographicContext, contextOverlaySchema, contextPolicySchema, applyGeographicPolicy, type ContextOverlay, type GeographicStudy } from "@permitzip/bim-pack-civil/ui";
import { GeographicReviewContext, type GeographicReviewData } from "../../src/editor/civil/NativeConceptView";
import { geographicLiveHeads } from "./geographic-live";
import type { openLocal } from "./store";

type Session=Awaited<ReturnType<typeof openLocal>>;
type Overlay=ContextOverlay;
const savedRules=z.object({policy:contextPolicySchema,avoidBuilt:z.boolean(),source:z.string()});
export function GeographicWorkspaceContext({session,children}:{session:Session;children:ReactNode}){
  const [study,setStudy]=useState<GeographicStudy>(),[overlay,setOverlay]=useState<Overlay>(),[live,setLive]=useState<Awaited<ReturnType<typeof geographicLiveHeads>>>(),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
  const key="mutiny-geographic-context-v2:"+session.slot;
  const benchmark=alignFinderBenchmarks.studies.find(b=>session.model.modelId.startsWith(b.id+"-concept-"));
  useEffect(()=>{
    if(!benchmark)return;
    let active=true;
    void fetch("/geographic-data/"+benchmark.id+".json").then(async r=>{if(!r.ok)throw Error("Geographic context snapshot not available.");return geographicStudy(benchmark,await r.json(),false);}).then(async s=>{
      if(!active)return;
      try{let mapped:Overlay|undefined;const json=localStorage.getItem(key);if(json){const saved=contextOverlaySchema.parse(JSON.parse(json));if(saved.mask.length!==s.g.n)throw Error("Mapped context no longer matches this grid.");setOverlay(saved);mapped=saved;}const rules=localStorage.getItem("mutiny-geographic-policy-v1:"+session.slot);if(rules){const r=savedRules.parse(JSON.parse(rules));s.avoidBuilt=r.avoidBuilt;applyGeographicPolicy(s,r.policy,mapped);}}catch(e){setStatus("Saved mapped context not loaded: "+String(e));}
      try{s.buildingSource=await workspaceBuildings(session.slot);}catch{if(active)setStatus("Saved building layer unavailable. Reload the regional extract.");}
      if(active)setStudy(s);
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
  async function apply(raw:unknown,name:string,footprints?:OsmCollection,grid?:number[]){
    if(!study)return;
    const result=rasterizeGeographicContext(study,raw,name);
    if(grid)result.mask=result.mask.map((m,i)=>m|(grid[i]??0));
    if(!result.mask.some(Boolean))throw Error("No classified features intersect the study grid.");
    const merged={mask:result.mask.map((m,i)=>m|(overlay?.mask[i]??0)),source:[...new Set([overlay?.source,result.source].filter(Boolean))].join(" + ").slice(0,2000)};
    if(footprints?.features.length){
      const buildings=mergeOsm(study.buildingSource?[study.buildingSource,footprints]:[footprints]);
      await workspaceBuildings(session.slot,buildings);
      setStudy({...study,buildingSource:buildings});
    }
    setOverlay(merged);
    try{localStorage.setItem(key,JSON.stringify(merged));setStatus("Mapped context loaded for review only. Regenerate options to use changed layers; unmapped cells are not verified clear.");}
    catch{setStatus("Context loaded for this session; local storage quota prevented saving.");}
  }
  async function run(task:()=>Promise<void>){setBusy(true);try{await task();}catch(e){setStatus(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
  const data:GeographicReviewData|undefined=benchmark?{
    comparisonId:live?.comparisonId,sources:live?.sources??[],study,overlay,status,busy,
    loadMapped:()=>void run(async()=>{if(!study)return;const raw=await mappedSource(study,setStatus);await apply(raw,"Overture Maps");}),
    loadRegional:()=>void run(async()=>{if(!study)return;setStatus("Opening regional OSM…");const {file,grid}=await regionalMap(study);await apply(file,"OpenStreetMap",buildingFeatures(file),grid);}),
    importMapped:(files:File[])=>void run(async()=>{setStatus("Reading imported features…");const file=await importExtracts(files);await apply(file,files.map(f=>f.name).join(", ").slice(0,250),buildingFeatures(file));}),
    clearMapped:()=>void run(async()=>{await workspaceBuildings(session.slot,null);localStorage.removeItem(key);setOverlay(undefined);if(study)setStudy({...study,buildingSource:undefined});setStatus("Review layers cleared. Original generation controls retained.");})
  }:undefined;
  return <GeographicReviewContext.Provider value={data}>{children}</GeographicReviewContext.Provider>;
}

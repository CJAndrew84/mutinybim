// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from "react";
import { modelSolids, nativeAlignmentPaths, type Vec3Tuple } from "@permitzip/bim-viewer-3d";
import type { ModelSelector, ModelStore } from "../model-store";
import { useModelSelector } from "../use-model-selector";
import type { ModelState } from "@permitzip/bim-kernel";

const selectConcept: ModelSelector<ModelState|null> = s => s.model?.modelId.includes("-concept-") ? s.model : null;

/** Native model-derived fallback, not the solver's pre-transfer view. */
export function NativeConceptView({store,fallback}:{store:ModelStore;fallback:boolean}) {
  const model=useModelSelector(store,selectConcept);
  const [yaw,setYaw]=useState(40), [pitch,setPitch]=useState(47), [zoom,setZoom]=useState(1);
  const paths=useMemo(()=>model?nativeAlignmentPaths(model):[],[model]);
  const terrain=useMemo(()=>fallback&&model?modelSolids(model).filter(s=>s.mesh):[],[model,fallback]);
  const drawing=useMemo(()=>{
    if(!fallback||!paths.length)return null;
    let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity,ymin=Infinity;
    const bound=(p:Vec3Tuple)=>{xmin=Math.min(xmin,p[0]);xmax=Math.max(xmax,p[0]);zmin=Math.min(zmin,p[2]);zmax=Math.max(zmax,p[2]);ymin=Math.min(ymin,p[1]);};
    for(const p of paths)for(const v of p.points)bound(v);
    for(const s of terrain){bound([s.center[0]-s.size[0]/2,s.center[1]-s.size[1]/2,s.center[2]-s.size[2]/2]);bound([s.center[0]+s.size[0]/2,s.center[1]+s.size[1]/2,s.center[2]+s.size[2]/2]);}
    const a=yaw*Math.PI/180,b=pitch*Math.PI/180,scale=650*zoom/Math.max(1,xmax-xmin,zmax-zmin);
    const project=(v:Vec3Tuple)=>{const x=v[0]-(xmin+xmax)/2,z=v[2]-(zmin+zmax)/2,y=v[1]-ymin;const u=x*Math.cos(a)-z*Math.sin(a),w=x*Math.sin(a)+z*Math.cos(a);return {x:500+u*scale,y:300+(w*Math.sin(b)-y*Math.cos(b))*scale,depth:w*Math.cos(b)+y*Math.sin(b)};};
    const polygon:{points:string;depth:number;shade:string}[]=[];
    const fmt=(v:{x:number;y:number})=>v.x.toFixed(2)+","+v.y.toFixed(2);
    for(const s of terrain){
      const m=s.mesh!; const vertex=(i:number)=>project([s.center[0]+m.positions[i*3]!,s.center[1]+m.positions[i*3+1]!,s.center[2]+m.positions[i*3+2]!]);
      for(let i=0;i<m.indices.length;i+=3){const a=vertex(m.indices[i]!),b=vertex(m.indices[i+1]!),c=vertex(m.indices[i+2]!);polygon.push({points:[a,b,c].map(fmt).join(" "),depth:(a.depth+b.depth+c.depth)/3,shade:i%2?"#526b50":"#597456"});}
    }
    polygon.sort((a,b)=>b.depth-a.depth);
    return {polygon,lines:paths.map(p=>({...p,projected:p.points.map(v=>fmt(project(v))).join(" ")}))};
  },[fallback,paths,terrain,yaw,pitch,zoom]);
  if(!paths.length)return null;
  const legend=[...new Map(paths.map(p=>[p.option,p.color])).entries()];
  return <div className={fallback?"absolute inset-0 z-10 flex flex-col bg-[#17252c] text-white":"pointer-events-none absolute bottom-4 left-4 z-10 rounded border bg-background/95 p-2"} data-testid="native-concept-3d">
    {fallback&&<><svg viewBox="0 0 1000 600" role="img" aria-label="Native 3D concept alignments on existing terrain" className="min-h-0 flex-1 w-full">
      {drawing?.polygon.map((p,i)=><polygon key={i} points={p.points} fill={p.shade} stroke="#344838" strokeWidth=".4"/>)}
      {drawing?.lines.map(p=><polyline key={p.id} data-option={p.option} points={p.projected} stroke={p.color} strokeWidth="4" vectorEffect="non-scaling-stroke" fill="none"/>)}
    </svg><div className="flex flex-wrap gap-3 p-2 text-xs">
      <label>Rotate <input type="range" min="0" max="360" value={yaw} onChange={e=>setYaw(+e.target.value)}/></label>
      <label>Tilt <input type="range" min="15" max="85" value={pitch} onChange={e=>setPitch(+e.target.value)}/></label>
      <label>Zoom <input type="range" min=".5" max="3" step=".1" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label>
    </div></>}
    <div className="flex flex-wrap items-center gap-3 p-2 text-xs"><strong>{legend.length} concept alternatives</strong>{legend.map(([name,color])=><span key={name} className="flex items-center gap-1"><span style={{background:color}} className="inline-block size-3 rounded-full"/>{name}</span>)}<span>{fallback?"Software 3D · ":""}Centreline overlay (not corridor solids)</span></div>
  </div>;
}

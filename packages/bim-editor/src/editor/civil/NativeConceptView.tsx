// SPDX-License-Identifier: Apache-2.0
import { createContext,useContext,useEffect,useMemo,useRef,useState } from "react";
import { modelSolids, nativeAlignmentPaths, conceptColor, type Vec3Tuple, type ModelViewer3D, type Solid } from "@permitzip/bim-viewer-3d";
import { osmImportTypes, contextCategories, geographicPalette, geographicPriority, type GeographicStudy } from "@permitzip/bim-pack-civil/ui";
import type { ModelSelector, ModelStore } from "../model-store";
import { useModelSelector } from "../use-model-selector";
import type { ModelState } from "@permitzip/bim-kernel";
import { Button } from "@permitzip/bim-ui";
import { Box3, Vector3 } from "three";
import { EnvironmentControls, useGeographicEnvironment } from "./GeographicEnvironment";
import { SoftwareContext } from "./SoftwareContext";
import { GeographicStreetMap } from "./GeographicStreetMap";

const selectConcept: ModelSelector<ModelState|null> = s => s.model?.modelId.includes("-concept-") ? s.model : null;
export interface GeographicReviewData {
  comparisonId?:string; sources:readonly {name:string;model:ModelState}[];
  study?:GeographicStudy;overlay?:{mask:readonly number[];source:string};
  status:string;busy:boolean;loadMapped:()=>void;loadRegional:()=>void;importMapped:(f:File[])=>void;clearMapped:()=>void;
}
export const GeographicReviewContext=createContext<GeographicReviewData|undefined>(undefined);
const palette=geographicPalette,priority=geographicPriority;
type Triangle={a:Vec3Tuple;b:Vec3Tuple;c:Vec3Tuple;color:string};
export function geographicReviewTriangles(study:GeographicStudy,overlay:readonly number[]|undefined,filter:number,maxSide:number):Triangle[]{
  const g=study.g,stride=Math.max(1,Math.ceil(Math.max(g.w,g.h)/maxSide)),out:Triangle[]=[];
  const vertex=(x:number,y:number):Vec3Tuple=>[g.minX+x*g.step,g.z[y*g.w+x]??0,-g.minY-y*g.step];
  for(let y=0;y<g.h-1;y+=stride)for(let x=0;x<g.w-1;x+=stride){
    const x2=Math.min(x+stride,g.w-1),y2=Math.min(y+stride,g.h-1);
    let mapped=0,base=0,blocked=false;const counts=Array<number>(7).fill(0);
    for(let j=y;j<y2;j++)for(let i=x;i<x2;i++){
      const index=j*g.w+i,land=g.land[index]??0;counts[land]=(counts[land]??0)+1;base|=(g.mask[index]??0)|(1<<land);mapped|=overlay?.[index]??0;blocked||=!!g.blocked[index];
    }
    const dominant=counts.indexOf(Math.max(...counts));
    const category=filter===-1?(priority.find(code=>mapped&(1<<code))??dominant):filter;
    const color=filter===-2?(blocked?"#b92d42":"#485b51"):filter===-1||((base|mapped)&(1<<category))?palette[category]??palette[0]:"#485b51";
    const a=vertex(x,y),b=vertex(x2,y),c=vertex(x2,y2),d=vertex(x,y2);
    out.push({a,b,c,color},{a,b:c,c:d,color});
  }
  return out;
}
const hexRgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);

/** Both software layers use the same indexed, centre-relative mesh. A missing
 * coordinate or incomplete face cannot be projected as a triangle. */
function forEachFace(solid:Solid, draw:(a:Vec3Tuple,b:Vec3Tuple,c:Vec3Tuple)=>void) {
  if(!solid.mesh)return;
  const {positions,indices}=solid.mesh;
  const vertex=(index:number|undefined):Vec3Tuple|undefined=>{
    if(index===undefined)return;
    const x=positions[index*3],y=positions[index*3+1],z=positions[index*3+2];
    if(x===undefined||y===undefined||z===undefined)return;
    return [solid.center[0]+x,solid.center[1]+y,solid.center[2]+z];
  };
  for(let i=0;i+2<indices.length;i+=3){
    const a=vertex(indices[i]),b=vertex(indices[i+1]),c=vertex(indices[i+2]);
    if(a&&b&&c)draw(a,b,c);
  }
}

/** The same native corridor bodies feed the GPU and software projections.
 * No copies in the comparison branch, nor fabricated collision/export bodies. */
export function NativeConceptView({store,fallback,viewer}:{store:ModelStore;fallback:boolean;viewer:ModelViewer3D|null}) {
  const model=useModelSelector(store,selectConcept),data=useContext(GeographicReviewContext);
  const [yaw,setYaw]=useState(40),[pitch,setPitch]=useState(47),[zoom,setZoom]=useState(1),[filter,setFilter]=useState(-1),[heat,setHeat]=useState(true),[lines,setLines]=useState(true),[hidden,setHidden]=useState<string[]>([]);
  const file=useRef<HTMLInputElement>(null);
  const [street,setStreet]=useState(false);
  const [minimised,setMinimised]=useState(false);
  const comparison=!!model&&model.modelId===data?.comparisonId;
  const isSource=!!model&&data?.sources.some(s=>s.model.modelId===model.modelId);
  const options=useMemo(()=>{
    const sources=comparison?(data?.sources??[]):model&&isSource?[{name:data?.sources.find(s=>s.model.modelId===model.modelId)?.name??"Option",model}]:[];
    return sources.map(source=>({name:source.name,color:conceptColor(source.name),revision:source.model.revision,
      paths:nativeAlignmentPaths(source.model),solids:modelSolids(source.model).filter(s=>s.elementId.startsWith("geographic-corridor-"))}));
  },[comparison,model,isSource,data?.sources]);
  const shown=useMemo(()=>options.filter(o=>!hidden.includes(o.name)),[options,hidden]);
  const study=data?.study;
  const paths=useMemo(()=>shown.map(o=>({name:o.name,points:o.paths.flatMap(p=>p.points.map(v=>[v[0],-v[2]] as const))})).filter(o=>o.points.length),[shown]);
  const env=useGeographicEnvironment(study,!street,fallback,false,paths,heat);
  const focus=env.focus;
  const focused=useRef(false);
  useEffect(()=>{
    if(!viewer||fallback||street)return;
    if(focus){
      const {x,y,elevation,radius:r}=focus;
      focused.current=true;
      void viewer.frame(new Box3(new Vector3(x-r,elevation-r*.15,-y-r),new Vector3(x+r,elevation+r*.15,-y+r)),false).catch(console.error);
    }else if(focused.current){
      focused.current=false;
      void viewer.frame(undefined,false).catch(console.error);
    }
  },[viewer,focus,fallback,street]);
  const triangles=useMemo(()=>study&&heat?geographicReviewTriangles(study,data?.overlay?.mask,filter,fallback?45:120):[],[study,heat,data?.overlay?.mask,filter,fallback]);
  const mesh=useMemo(()=>{
    if(!triangles.length)return undefined;
    const positions=new Float32Array(triangles.length*9),colors=new Float32Array(positions.length);
    triangles.forEach((t,i)=>{positions.set([...t.a,...t.b,...t.c],i*9);const c=hexRgb(t.color);colors.set([...c,...c,...c],i*9);});
    return {positions,colors};
  },[triangles]);
  useEffect(()=>{
    if(!viewer||!model||fallback||street)return;
    viewer.setGeographicReview({context:mesh,buildings:env.mesh,tiles:env.tiles,mapOpacity:env.opacity,options:shown.map(o=>({color:o.color,solids:o.solids,paths:lines?o.paths.map(p=>p.points):[]}))});
    return()=>viewer.setGeographicReview(null);
  },[viewer,model,fallback,mesh,shown,lines,street,env.mesh,env.tiles,env.opacity]);
  const terrain=useMemo(()=>fallback&&model&&!triangles.length?modelSolids(model).filter(s=>s.mesh&&!s.elementId.startsWith("geographic-corridor-")):[],[model,fallback,triangles.length]);
  const drawing=useMemo(()=>{
    if(!fallback||!model)return null;
    let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity,ymin=Infinity;
    const bound=(p:Vec3Tuple)=>{xmin=Math.min(xmin,p[0]);xmax=Math.max(xmax,p[0]);zmin=Math.min(zmin,p[2]);zmax=Math.max(zmax,p[2]);ymin=Math.min(ymin,p[1]);};
    for(const t of triangles){bound(t.a);bound(t.b);bound(t.c);}
    for(const o of shown)for(const p of o.paths)for(const v of p.points)bound(v);
    for(const s of terrain){bound([s.center[0]-s.size[0]/2,s.center[1]-s.size[1]/2,s.center[2]-s.size[2]/2]);bound([s.center[0]+s.size[0]/2,s.center[1]+s.size[1]/2,s.center[2]+s.size[2]/2]);}
    if(!Number.isFinite(xmin))return null;
    const a=yaw*Math.PI/180,b=pitch*Math.PI/180,scale=focus?220*zoom/focus.radius:650*zoom/Math.max(1,xmax-xmin,zmax-zmin);
    const project=(v:Vec3Tuple)=>{const x=v[0]-(focus?.x??(xmin+xmax)/2),z=v[2]-(focus?-focus.y:(zmin+zmax)/2),y=v[1]-(focus?.elevation??ymin);const u=x*Math.cos(a)-z*Math.sin(a),w=x*Math.sin(a)+z*Math.cos(a);return {x:500+u*scale,y:300+(w*Math.sin(b)-y*Math.cos(b))*scale,depth:w*Math.cos(b)+y*Math.sin(b)};};
    const polygon:{points:string;depth:number;shade:string}[]=[];
    const fmt=(v:{x:number;y:number})=>v.x.toFixed(1)+","+v.y.toFixed(1);
    const tri=(a:Vec3Tuple,b:Vec3Tuple,c:Vec3Tuple,shade:string)=>{const p=[a,b,c].map(project);return {points:p.map(fmt).join(" "),depth:p.reduce((n,q)=>n+q.depth,0)/3,shade};};
    for(const t of triangles)polygon.push(tri(t.a,t.b,t.c,t.color));
    for(const s of terrain)forEachFace(s,(a,b,c)=>polygon.push(tri(a,b,c,"#597456")));
    polygon.sort((a,b)=>b.depth-a.depth);
    const corridors=shown.map(o=>{
      let path="";
      for(const s of o.solids)forEachFace(s,(a,b,c)=>{
        path+="M"+fmt(project(a))+"L"+fmt(project(b))+"L"+fmt(project(c))+"Z";
      });
      return {...o,path};
    });
    return {polygon,corridors,project:(x:number,h:number,z:number)=>project([x,h,z]),lines:shown.flatMap(o=>o.paths.map(p=>({...p,projected:p.points.map(v=>fmt(project(v))).join(" ")})))};
  },[fallback,model,shown,terrain,triangles,yaw,pitch,zoom,focus]);
  if(!model)return null;
  if(!data&&!options.length&&!fallback)return null;
  const counts=contextCategories.map((_,code)=>{
    if(!study)return 0;
    let count=0;for(let i=0;i<study.g.n;i++)if(((study.g.mask[i]??0)|(1<<(study.g.land[i]??0))|(data?.overlay?.mask[i]??0))&(1<<code))count++;
    return count;
  });
  const exposure=filter>=0&&study&&counts[filter]?shown.map(o=>{
    let metres=0;
    for(const path of o.paths)for(let i=1;i<path.points.length;i++){
      const a=path.points[i-1],b=path.points[i];
      if(!a||!b)continue;
      const distance=Math.hypot(b[0]-a[0],b[2]-a[2]),n=Math.max(1,Math.ceil(distance/(study.g.step/2)));
      for(let j=0;j<n;j++){const t=(j+.5)/n,idx=study.g.index([a[0]+(b[0]-a[0])*t,-a[2]-(b[2]-a[2])*t]);if(idx>=0&&(((study.g.mask[idx]??0)|(1<<(study.g.land[idx]??0))|(data?.overlay?.mask[idx]??0))&(1<<filter)))metres+=distance/n;}
    }
    return {name:o.name,km:metres/1000};
  }):[];
  const screen=study?.screen;
  const panel=<div className="rounded border bg-background/95 text-foreground p-2 text-xs shadow-sm max-h-[44dvh] overflow-y-auto overscroll-contain max-w-[min(75vw,420px)]" data-testid="geographic-context-panel">
    {!street&&<Button size="sm" className="float-right h-7 px-2" variant="outline" aria-label="Minimise comparison controls" title="Minimise comparison controls" onClick={()=>setMinimised(true)}>−</Button>}
    <div className="flex flex-wrap gap-x-3 gap-y-1 items-center"><strong>{comparison?"Live comparison":options.length?"Native option":"Existing context"} · {options.length} alternatives</strong>{options.map(o=><label key={o.name} className="flex items-center gap-1"><input type="checkbox" checked={!hidden.includes(o.name)} onChange={e=>setHidden(old=>e.target.checked?old.filter(v=>v!==o.name):[...old,o.name])}/><span style={{background:o.color}} className="inline-block size-3 rounded-full"/>{o.name} <span className="text-muted-foreground">r{o.revision}</span></label>)}</div>
    <div className="flex flex-wrap gap-2 items-center mt-1">{study&&<Button size="sm" variant="outline" onClick={()=>setStreet(v=>!v)}>{street?"Return to 3D":"Street map (OSM)"}</Button>}<label><input type="checkbox" checked={heat} onChange={e=>setHeat(e.target.checked)}/> Heatmap</label><label><input type="checkbox" checked={lines} onChange={e=>setLines(e.target.checked)}/> Centreline</label>
      <select aria-label="Context layer" className="max-w-full border rounded px-1 bg-background text-foreground" value={filter} onChange={e=>setFilter(+e.target.value)} disabled={!heat||!study}><option value="-1">All context</option>{study?.screen&&<option value="-2">Generation exclusions</option>}{contextCategories.map((c,i)=><option key={c} value={i}>{c} · {counts[i]?counts[i]+" cells":"not mapped"}</option>)}</select>
    </div>
    {!street&&study&&<EnvironmentControls env={env}/>}
    {exposure.length>0&&<p className="mt-1">Mapped centreline exposure (approx.): {exposure.map(e=>e.name+" "+e.km.toFixed(2)+" km").join(" · ")}. Not clearance or land take.</p>}
    <details className="mt-1"><summary>Context layers &amp; evidence</summary>
      <div className="mt-2 grid grid-cols-2 gap-1 max-h-32 overflow-auto">{contextCategories.map((c,i)=><span key={c} className="flex gap-1 items-center"><span className="inline-block size-3 shrink-0 rounded-sm" style={{background:palette[i]}}/>{c}{counts[i]?"":" · no mapped data"}</span>)}</div>
      <p className="mt-2">{study?.data.landSource??"Land-cover snapshot loading"} · {study?.data.landSampling}. Mapped cells are screening proxies, not surveyed boundaries.</p>
      {data?.overlay&&<p className="mt-1">Mapped source: {data.overlay.source} · © OpenStreetMap contributors / Overture where applicable.</p>}
      {data&&<div className="mt-2 flex flex-wrap gap-1"><Button size="sm" variant="outline" disabled={data.busy||!study} onClick={data.loadRegional}>Load regional OSM</Button><Button size="sm" variant="outline" disabled={data.busy||!study} onClick={data.loadMapped}>Load Overture</Button><Button size="sm" variant="outline" disabled={data.busy||!study} onClick={()=>file.current?.click()}>Import OSM / GIS</Button>{data.overlay&&<Button size="sm" variant="ghost" onClick={data.clearMapped}>Clear mapped layers</Button>}<input ref={file} type="file" className="hidden" multiple accept={osmImportTypes} onChange={e=>{const f=Array.from(e.target.files??[]);if(f.length)data.importMapped(f);e.target.value="";}}/></div>}
      {screen&&<div className="mt-2"><strong>Generation rules · {screen.blockedCells} excluded cells</strong><div className="grid grid-cols-2 gap-1 max-h-28 overflow-auto">{contextCategories.map((c,i)=>{
        const rule=screen.policy[i];
        return <span key={c}>{c}: {!rule?"Unavailable":rule.exclude?"Excluded":rule.weight+"×"}</span>;
      })}</div><p>Original generation constraints; additional loaded data is review-only until a new study is generated.</p></div>}
      <p role="status" className="mt-1">{data?.status}</p><p className="mt-1">Residential, industrial, commercial, roads and rail need vector mapping. Check mapped utilities against service records. Missing coverage is unknown. Strategic downloads may exceed mobile limits.</p>
    </details>
    <div className="mt-1 text-muted-foreground">{fallback?"Software 3D · ":""}{options.reduce((n,o)=>n+o.solids.length,0)} native corridor mesh bodies · {comparison?"live branch heads · read-only":"edit within individual branch"} · concept formations / visibility through terrain</div>
  </div>;
  if(street&&study)return <div className="absolute inset-0 z-30 overflow-auto bg-background p-2 flex flex-col gap-2" data-testid="native-concept-map">
    {panel}<GeographicStreetMap key={study.study.id} study={study} filter={filter} overlay={data?.overlay?.mask??study.screen?.overlay?.mask} heat={heat} onSection={xy=>{setStreet(false);env.setOsm(true);env.inspect(xy)}} onBuildings={xy=>{setStreet(false);env.atCentre(xy)}} routes={lines?shown.flatMap(o=>o.paths.map(p=>({name:o.name,color:o.color,points:p.points.map(v=>[v[0],-v[2]] as const)}))):[]}/>
  </div>;
  return <div className={fallback?"absolute inset-0 z-30 flex flex-col bg-[#17252c] text-white":"pointer-events-none absolute inset-0 z-30"} data-testid="native-concept-3d">
    {fallback&&<><svg viewBox="0 0 1000 600" role="img" aria-label="Native 3D concept corridors and classified context" className="min-h-0 flex-1 w-full">
      {drawing?.polygon.map((p,i)=><polygon key={i} points={p.points} fill={p.shade} stroke="#344838" strokeWidth=".25"/>)}
      {drawing&&<SoftwareContext tiles={env.tiles} buildings={env.mesh} project={drawing.project} opacity={env.opacity}/>}
      {drawing?.corridors.map(o=><path key={o.name} data-corridor-option={o.name} d={o.path} fill={o.color}/>)}
      {lines&&drawing?.lines.map((p,i)=><polyline key={p.id+"-"+i} data-option={p.option} points={p.projected} stroke={p.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none"/>)}
    </svg><div className="flex flex-wrap gap-2 p-2 pr-24 text-xs"><label>Rotate <input type="range" min="0" max="360" value={yaw} onChange={e=>setYaw(+e.target.value)}/></label><label>Tilt <input type="range" min="15" max="85" value={pitch} onChange={e=>setPitch(+e.target.value)}/></label><label>Zoom <input type="range" min=".5" max="6" step=".1" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label></div></>}
    <div className={fallback?"absolute top-2 left-2 right-2 flex justify-start pointer-events-none":"absolute max-md:top-36 md:top-2 left-2 right-2 flex justify-start pointer-events-none"}><div className="pointer-events-auto">{minimised?<div data-testid="geographic-context-compact" className="flex flex-wrap items-center gap-1 rounded border bg-background/95 p-1 text-xs text-foreground shadow-sm">
      <Button size="sm" variant="outline" onClick={()=>setMinimised(false)}>Show controls</Button>
      <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
    </div>:panel}</div></div>
  </div>;
}

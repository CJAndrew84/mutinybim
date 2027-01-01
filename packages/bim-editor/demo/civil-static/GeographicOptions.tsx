// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@permitzip/bim-ui";
import { alignFinderBenchmarks, geographicStudy, geographicWorkerInput, geographicEvidence, contextCategories, geographicPalette, geographicPriority, geographicCellMask, geographicCellCounts, geographicRouteAnalysis, applyGeographicPolicy, validateGeographicControls, defaultContextPolicy, rasterizeGeographicContext, type ContextOverlay, type ContextPolicy, type AlignFinderBenchmark, type GeographicStudy, type GeographicRoute } from "@permitzip/bim-pack-civil/ui";
import { GeographicStreetMap } from "../../src/editor/civil/GeographicStreetMap";
import { importExtracts, regionalMap } from "../../src/editor/civil/osm-extract";
import { buildingFeatures, mergeOsm, osmImportTypes, type OsmCollection } from "@permitzip/bim-pack-civil/ui";
import { mappedSource } from "./geographic-mapped-source";
import { SoftwareContext } from "../../src/editor/civil/SoftwareContext";
import { EnvironmentControls, useGeographicEnvironment, type GeographicEnvironmentState } from "../../src/editor/civil/GeographicEnvironment";
import { Texture, SRGBColorSpace, MeshBasicMaterial, AmbientLight, BufferGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";

const colours=["#f1bb4b","#40c8e9","#e87cc4","#a6e67e"];
const colour=(i:number)=>colours[i%colours.length]??"#ffffff";
const num=(n:number)=>Number.isFinite(n)?n.toLocaleString("en-GB",{maximumFractionDigits:2}):"Not measured";
type View={yaw:number;pitch:number;zoom:number;vertical:number};

/** CPU-rendered orthographic 3D terrain using the same real elevation grid.
 * Designed for devices without WebGL; bounded mesh and route sample counts. */
function TerrainFallback({study,routes,view,env}:{env:GeographicEnvironmentState;study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[];view:View}) {
  const projected=useMemo(()=>{
    const f=env.focus,g=study.g,extent=f?f.radius*3.2:Math.max(g.w,g.h)*g.step,cx=f?.x??g.minX+(g.w-1)*g.step/2,cy=f?.y??g.minY+(g.h-1)*g.step/2,z0=f?.elevation??Math.min(...study.data.elevations);
    const yaw=view.yaw*Math.PI/180,pitch=view.pitch*Math.PI/180,co=Math.cos(yaw),si=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),scale=740*view.zoom/extent;
    const project=(x:number,y:number,z:number)=>{
      const dx=x-cx,dy=y-cy,dz=(z-z0)*view.vertical;
      return {x:500+(-si*dx+co*dy)*scale,y:300-(-co*sp*dx-si*sp*dy+cp*dz)*scale,depth:co*cp*dx+si*cp*dy+sp*dz};
    };
    const pt=(x:number,y:number)=>project(g.minX+x*g.step,g.minY+y*g.step,g.z[y*g.w+x]??z0);
    const stride=Math.max(1,Math.ceil(Math.max(g.w,g.h)/48)),palette=["#68796d","#506b42","#315335","#88817c","#346a86","#5f7847","#696b6a"];
    const polygons:{id:string;points:string;depth:number;fill:string}[]=[];
    for(let y=0;y<g.h-1;y+=stride)for(let x=0;x<g.w-1;x+=stride){
      const x2=Math.min(x+stride,g.w-1),y2=Math.min(y+stride,g.h-1);
      const p=[pt(x,y),pt(x2,y),pt(x2,y2),pt(x,y2)];
      polygons.push({id:x+":"+y,points:p.map(q=>q.x.toFixed(1)+","+q.y.toFixed(1)).join(" "),depth:p.reduce((t,q)=>t+q.depth,0)/4,fill:palette[g.land[y*g.w+x]??0]??palette[0]!});
    }
    polygons.sort((a,b)=>a.depth-b.depth);
    const lines=routes.map(({route,index})=>{const stride=Math.max(1,Math.ceil(route.stations.length/2500));return {index,points:route.stations.filter((_,i)=>i%stride===0||i===route.stations.length-1).map(q=>{const p=project(q.p[0],q.p[1],q.design);return p.x.toFixed(1)+","+p.y.toFixed(1);}).join(" ")};});
    return {polygons,lines,project:(x:number,elevation:number,south:number)=>project(x,-south,elevation)};
  },[study,routes,view,env.focus]);
  return <svg role="img" aria-label="Native CPU 3D terrain and geographic option comparison" className="h-[min(45dvh,420px)] min-h-52 w-full bg-[#19262d]" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid meet">
    {projected.polygons.map(p=><polygon key={p.id} points={p.points} fill={p.fill} stroke="#293c36" strokeWidth=".6"/>)}
    <SoftwareContext tiles={env.tiles} buildings={env.mesh} project={projected.project} opacity={env.opacity}/>
    {projected.lines.map(line=><polyline key={line.index} points={line.points} fill="none" stroke={colour(line.index)} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>)}
  </svg>;
}
function TerrainView({study,routes,view}:{study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[];view:View}) {
  const el=useRef<HTMLDivElement>(null),renderer=useRef<{camera:OrthographicCamera;paint:()=>void;size:number;scene:Scene;centerX:number;centerY:number;z0:number}|null>(null);
  const [failed,setFailed]=useState(false);
  const paths=useMemo(()=>routes.map(({route})=>({name:route.name,points:route.stations.map(q=>q.p)})),[routes]);
  const env=useGeographicEnvironment(study,true,failed,true,paths);
  useEffect(()=>{
    const host=el.current;if(!host)return;
    if(failed)return;
    let output:WebGLRenderer;
    try{output=new WebGLRenderer({antialias:true,alpha:false});}catch{setFailed(true);return;}
    const g=study.g;
    const scene=new Scene();output.setClearColor("#19262d");output.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));host.append(output.domElement);
    scene.add(new AmbientLight(0xffffff,1.8));const sun=new DirectionalLight(0xffffff,2);sun.position.set(0,-1,2);scene.add(sun);
    const centerX=g.minX+(g.w-1)*g.step/2,centerY=g.minY+(g.h-1)*g.step/2,z0=Math.min(...study.data.elevations);
    const scale=Math.max(g.w,g.h)*g.step, exaggeration=view.vertical;
    const geometries:BufferGeometry[]=[],materials:MeshStandardMaterial[]=[];
    const add=(points:number[],indices:number[],tint:string,vertexColours?:number[])=>{
      const geo=new BufferGeometry();geo.setAttribute("position",new Float32BufferAttribute(points,3));geo.setIndex(indices);geo.computeVertexNormals();
      if(vertexColours)geo.setAttribute("color",new Float32BufferAttribute(vertexColours,3));
      const material=new MeshStandardMaterial({color:tint,vertexColors:!!vertexColours,side:DoubleSide,roughness:.95});
      geometries.push(geo);materials.push(material);const mesh=new Mesh(geo,material);if(!vertexColours){material.depthTest=false;material.transparent=true;mesh.renderOrder=95;}scene.add(mesh);
    };
    const stride=Math.max(1,Math.ceil(Math.max(g.w,g.h)/125)),xs=Array.from({length:Math.ceil((g.w-1)/stride)+1},(_,i)=>Math.min(i*stride,g.w-1)),ys=Array.from({length:Math.ceil((g.h-1)/stride)+1},(_,i)=>Math.min(i*stride,g.h-1));
    const verts:number[]=[],indices:number[]=[],landColours:number[]=[];
    const landPalette=[[.42,.48,.44],[.31,.46,.26],[.20,.34,.20],[.55,.52,.51],[.20,.38,.49],[.37,.45,.28],[.42,.42,.42]];
    for(const y of ys)for(const x of xs){const i=y*g.w+x;verts.push((g.minX+x*g.step-centerX)/scale,(g.minY+y*g.step-centerY)/scale,((g.z[i]??z0)-z0)/scale*exaggeration);landColours.push(...(landPalette[g.land[i]??0]??landPalette[0]!));}
    for(let y=0;y<ys.length-1;y++)for(let x=0;x<xs.length-1;x++){const i=y*xs.length+x;indices.push(i,i+1,i+xs.length,i+1,i+xs.length+1,i+xs.length);}
    add(verts,indices,"#ffffff",landColours);
    for(const {route,index} of routes){
      const points:number[]=[],faces:number[]=[];const width=scale*.003;
      for(let i=0;i<route.stations.length;i++){
        const q=route.stations[i]!,prev=route.stations[Math.max(0,i-1)]!,next=route.stations[Math.min(route.stations.length-1,i+1)]!;
        const dx=next.p[0]-prev.p[0],dy=next.p[1]-prev.p[1],d=Math.hypot(dx,dy)||1;
        const x=(q.p[0]-centerX)/scale,y=(q.p[1]-centerY)/scale,z=(q.design-z0)/scale*exaggeration+.004;
        points.push(x-dy/d*width/scale,y+dx/d*width/scale,z,x+dy/d*width/scale,y-dx/d*width/scale,z);
        if(i){const a=2*i;faces.push(a-2,a-1,a,a-1,a+1,a);}
      }
      add(points,faces,colour(index));
    }
    const camera=new OrthographicCamera(-1,1,1,-1,.001,20);camera.up.set(0,0,1);
    const paint=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),aspect=w/h;output.setSize(w,h,false);camera.left=-.7*Math.max(1,aspect);camera.right=-camera.left;camera.top=.7*Math.max(1,1/aspect);camera.bottom=-camera.top;camera.updateProjectionMatrix();output.render(scene,camera);};
    renderer.current={camera,paint,size:scale,scene,centerX,centerY,z0};camera.position.set(1,-1,1);camera.lookAt(0,0,0);const observer=new ResizeObserver(paint);observer.observe(host);paint();
    return()=>{observer.disconnect();renderer.current=null;geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());output.dispose();output.forceContextLoss();output.domElement.remove();};
  },[study,routes,view.vertical,failed]);
  useEffect(()=>{
    const r=renderer.current;if(!r||failed)return;
    const items:Mesh<BufferGeometry,MeshBasicMaterial>[]=[];
    function addLayer(positions:Float32Array,material:MeshBasicMaterial,order:number,colors?:Float32Array,uv?:Float32Array){
      if(!r||!positions.length)return;
      const v=new Float32Array(positions.length);
      for(let i=0;i<v.length;i+=3){
        v[i]=(positions[i]!-r.centerX)/r.size;
        v[i+1]=(-positions[i+2]!-r.centerY)/r.size;
        v[i+2]=(positions[i+1]!-r.z0)/r.size*view.vertical;
      }
      const g=new BufferGeometry();
      g.setAttribute("position",new Float32BufferAttribute(v,3));
      if(colors)g.setAttribute("color",new Float32BufferAttribute(colors,3));
      if(uv)g.setAttribute("uv",new Float32BufferAttribute(uv,2));
      const m=new Mesh(g,material);if(order===92)m.onBeforeRender=renderer=>renderer.clearDepth();material.forceSinglePass=true;m.renderOrder=order;r.scene.add(m);items.push(m);
    }
    for(const tile of env.tiles){
      const map=new Texture(tile.image);map.colorSpace=SRGBColorSpace;map.needsUpdate=true;
      addLayer(tile.positions,new MeshBasicMaterial({map,opacity:env.opacity,transparent:true,side:DoubleSide,toneMapped:false,depthTest:false,depthWrite:false}),91,undefined,tile.uv);
    }
    if(env.mesh.positions.length)addLayer(env.mesh.positions,new MeshBasicMaterial({vertexColors:true,side:DoubleSide,transparent:true,toneMapped:false}),92,env.mesh.colors);
    r.paint();
    return()=>{for(const m of items){r.scene.remove(m);m.geometry.dispose();m.material.map?.dispose();m.material.dispose();}};
  },[env.mesh,env.tiles,env.opacity,study,routes,view.vertical,failed]);
  useEffect(()=>{
    const r=renderer.current;if(!r)return;
    const yaw=view.yaw*Math.PI/180,pitch=view.pitch*Math.PI/180,f=env.focus;
    const target=f?new Vector3((f.x-r.centerX)/r.size,(f.y-r.centerY)/r.size,(f.elevation-r.z0)/r.size*view.vertical):new Vector3();
    r.camera.position.copy(new Vector3(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch)).multiplyScalar(2)).add(target);
    r.camera.lookAt(target);r.camera.zoom=view.zoom*(f?r.size/(f.radius*2.3):1);r.paint();
  },[view,study,routes,env.focus,failed]);
  return <figure className="rounded border border-(--mutiny-border) overflow-hidden">
    <div className="p-2"><EnvironmentControls env={env}/></div>
    <div ref={el} className={failed?"hidden":"h-[min(45dvh,420px)] min-h-52 w-full"} role="img" aria-label="Native 3D terrain and geographic option comparison"/>
    {failed&&<><TerrainFallback study={study} routes={routes} view={view} env={env}/><p role="status" className="p-2 text-xs">Using CPU 3D terrain projection (no WebGL). Orbit, elevation and zoom remain available.</p></>}
  </figure>;
}
function Plan({study,routes,filter}:{study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[];filter:number}) {
  const g=study.g;
  const image=useMemo(()=>{
    const canvas=document.createElement("canvas");canvas.width=g.w;canvas.height=g.h;const c=canvas.getContext("2d");if(!c)return "";
    for(let i=0;i<g.n;i++){
      const mask=geographicCellMask(study,i,study.screen?.overlay),code=filter>=0?(mask&(1<<filter)?filter:-1):geographicPriority.find(k=>mask&(1<<k))??0;
      c.fillStyle=g.blocked[i]?"#b92d42":code<0?"#39443d":geographicPalette[code]!;c.fillRect(i%g.w,g.h-1-Math.floor(i/g.w),1,1);
    }
    return canvas.toDataURL();
  },[study,filter,g]);
  const features=study.screen?.overlay?.crossings??[];
  const vectorPath=(points:readonly (readonly number[])[])=>points.map((p,i)=>(i?"L":"M")+p[0]+" "+(-p[1]!)).join(" ");
  return <svg role="img" aria-label="Native geographic environment and options plan" className="h-[min(45dvh,400px)] min-h-48 w-full rounded bg-(--mutiny-canvas)" viewBox={[g.minX-g.step/2,-g.minY-(g.h-.5)*g.step,g.w*g.step,g.h*g.step].join(" ")}><image href={image} x={g.minX-g.step/2} y={-g.minY-(g.h-.5)*g.step} width={g.w*g.step} height={g.h*g.step} preserveAspectRatio="none" style={{imageRendering:"pixelated"}}/>{features.filter(f=>filter<0||filter===(f.kind==="road"?10:f.kind==="rail"?11:4)).map((f,i)=><path key={i} d={[...(f.lines??[]).map(vectorPath),...(f.rings??[]).map(p=>vectorPath(p)+"Z")].join(" ")} stroke={geographicPalette[f.kind==="road"?10:f.kind==="rail"?11:4]} strokeWidth=".8" strokeOpacity=".8" fill="none" vectorEffect="non-scaling-stroke"/>)}{routes.map(({route,index})=><polyline key={index} fill="none" stroke={colour(index)} strokeWidth="3" vectorEffect="non-scaling-stroke" points={route.stations.map(q=>q.p[0]+","+(-q.p[1])).join(" ")}/>)}{routes.flatMap(({route,index})=>(route.crossings?.events??[]).map((e,i)=><circle key={index+"-"+i} cx={e.point[0]} cy={-e.point[1]} r={g.step*.18} stroke="white" strokeWidth="1" vectorEffect="non-scaling-stroke" fill={e.status==="unresolved"?"#b92d42":"#e5aa4c"}><title>{route.name} · {e.kind} · {e.action} · {num(e.s/1000)} km</title></circle>))}</svg>;
}
function RouteAnalysis({study,routes}:{study:GeographicStudy;routes:GeographicRoute[]}){
  const [active,setActive]=useState(0),analyses=useMemo(()=>routes.map(r=>geographicRouteAnalysis(study,r)),[study,routes]);
  const counts=useMemo(()=>geographicCellCounts(study,study.screen?.overlay),[study]);
  const r=routes[active]??routes[0];if(!r)return null;
  const zlo=r.stations.reduce((z,q)=>Math.min(z,q.z,q.design),Infinity),zhi=r.stations.reduce((z,q)=>Math.max(z,q.z,q.design),-Infinity);
  const stride=Math.max(1,Math.ceil(r.stations.length/1500)),points=r.stations.filter((_,i)=>i%stride===0||i===r.stations.length-1),line=(key:"z"|"design")=>points.map(q=>[40+q.s/Math.max(1,r.length)*560,175-(q[key]-zlo)/Math.max(1,zhi-zlo)*150].join(",")).join(" ");
  return <section className="grid gap-2 rounded border border-(--mutiny-border) p-2 text-xs"><h4 className="font-semibold">Option comparison · mapped environment</h4>
    <div className="overflow-auto"><table className="w-full text-left whitespace-nowrap"><thead><tr><th className="p-1">Metric</th>{routes.map(r=><th key={r.name} className="p-1">{r.name}</th>)}</tr></thead><tbody>
    {([["Length (km)",routes.map(r=>r.length/1000)],["Formation grade (%)",routes.map(r=>r.maxDesign*100)],["Cut proxy (m³)",analyses.map(a=>a.cutProxyM3)],["Fill proxy (m³)",analyses.map(a=>a.fillProxyM3)],["Weighted distance (km)",analyses.map(a=>a.weightedM/1000)],["Excluded exposure (km)",analyses.map(a=>a.excludedM/1000)]] as [string,number[]][]).map(([label,vals])=><tr key={label}><th className="p-1 font-normal">{label}</th>{vals.map((v,i)=><td key={i} className="p-1">{num(v)}</td>)}</tr>)}
    {contextCategories.map((c,k)=><tr key={c}><th className="p-1 font-normal">{c} (km)</th>{analyses.map((a,i)=><td key={i} className="p-1">{counts[k]?num(a.exposureM[k]!/1000):"Not mapped"}</td>)}</tr>)}</tbody></table></div>
    <label>Longitudinal section <select className="border rounded bg-background" value={active} onChange={e=>setActive(+e.target.value)}>{routes.map((r,i)=><option key={r.name} value={i}>{r.name}</option>)}</select></label>
    <svg viewBox="0 0 630 210" role="img" aria-label="Existing ground and proposed formation longitudinal section" className="w-full"><path d="M40 15V175H600" stroke="currentColor" fill="none"/><text x="4" y="25" fill="currentColor" fontSize="12">{num(zhi)} m</text><text x="4" y="173" fill="currentColor" fontSize="12">{num(zlo)} m</text><polyline points={line("z")} stroke="#8d9957" strokeWidth="2" fill="none"/><polyline points={line("design")} stroke="#40c8e9" strokeWidth="2" fill="none"/><text x="40" y="195" fill="currentColor" fontSize="12">0 km</text><text x="550" y="195" fill="currentColor" fontSize="12">{num(r.length/1000)} km</text></svg>
    {r.crossings&&<details><summary>Infrastructure crossings · {r.crossings.events.length} mapped interfaces · {r.crossings.unresolved} unresolved</summary><div className="max-h-48 overflow-auto"><table className="text-left w-full"><thead><tr><th>Chainage</th><th>Interface</th><th>Concept action</th></tr></thead><tbody>{r.crossings.events.map((e,i)=><tr key={i}><td>{num(e.s/1000)} km</td><td>{e.kind} · {e.cls}</td><td>{e.action} · {e.status}</td></tr>)}</tbody></table></div></details>}
    <p>Green: existing ground · Blue: formation. Exposure overlaps; cut/fill are width × sampled profile proxies, not measured land take or priced quantities.</p>
  </section>;
}
const save=(text:string,name:string)=>{const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
export function GeographicOptions({busy,onEvidence,onCompare,onOpenWorkspace}:{busy:boolean;onEvidence:(json:string)=>void;onCompare:(json:string)=>void;onOpenWorkspace:(study:GeographicStudy,routes:readonly GeographicRoute[])=>void}) {
  const [benchmark,setBenchmark]=useState<AlignFinderBenchmark>(),[study,setStudy]=useState<GeographicStudy>(),[routes,setRoutes]=useState<GeographicRoute[]>([]),[selected,setSelected]=useState<number[]>([]),[avoidBuilt,setAvoidBuilt]=useState(false),[added,setAdded]=useState<number[]>([]),[running,setRunning]=useState(false),[status,setStatus]=useState(""),[mode,setMode]=useState<"plan"|"3d"|"street">("plan"),[view,setView]=useState<View>({yaw:-60,pitch:52,zoom:1,vertical:3});
  const [policy,setPolicy]=useState<ContextPolicy>(defaultContextPolicy),[overlay,setOverlay]=useState<ContextOverlay>(),[filter,setFilter]=useState(-1),[sourceMode,setSourceMode]=useState<"mapped"|"raster"|"osm">("osm");
  const file=useRef<HTMLInputElement>(null);
  const [imports,setImports]=useState<OsmCollection>();
  const [report,setReport]=useState("");
  const task=useRef<{stop:()=>void}|null>(null);
  useEffect(()=>()=>task.current?.stop(),[]);
  const visible=useMemo(()=>routes.map((route,index)=>({route,index})).filter(r=>selected.includes(r.index)),[routes,selected]);
  const select=(b:AlignFinderBenchmark)=>{setBenchmark(b);setStudy(undefined);setOverlay(undefined);setPolicy(defaultContextPolicy());setImports(undefined);setReport("");setSourceMode("osm");setRoutes([]);setSelected([]);setAdded([]);setStatus("");setFilter(-1);setMode("plan");};
  const resetResults=()=>{setRoutes([]);setSelected([]);setAdded([]);};
  async function baseStudy(signal?:AbortSignal){
    if(!benchmark)throw Error("Select a study.");
    const response=await fetch("/geographic-data/"+benchmark.id+".json",{signal});if(!response.ok)throw Error("Geographic snapshot unavailable (HTTP "+response.status+")");
    return geographicStudy(benchmark,await response.json(),avoidBuilt);
  }
  async function loadContext(s:GeographicStudy,files:readonly File[],signal:AbortSignal){
    if(!files.length&&overlay){s.buildingSource=study?.buildingSource??(imports?buildingFeatures(imports):undefined);return overlay;}
    let extra=imports;
    if(files.length){
      const read=await importExtracts(files,signal);
      const test=rasterizeGeographicContext(s,read,"Import");
      if(!test.mask.some(Boolean))throw Error("No classified features intersect the study. Previous layers retained.");
      extra=mergeOsm(imports?[imports,read]:[read]);
    }
    const layers:OsmCollection[]=[];
    let grid:number[]|undefined;
    let label="";
    if(sourceMode==="osm"){
      setStatus("Reading regional OpenStreetMap features…");
      const region=await regionalMap(s,signal);
      grid=region.grid;layers.push(region.file);
      label="© OpenStreetMap contributors via Geofabrik · "+(region.file.source?.snapshot??"OSM")+" · ODbL 1.0";
    }
    if(extra){ layers.push(extra);label+=(label?" + ":"")+"Imported GIS · "+extra.features.length+" features"; }
    let next:ContextOverlay|undefined;
    let info="";
    if(layers.length){
      const combined=mergeOsm(layers);
      const mapped=rasterizeGeographicContext(s,combined,label);
      if(grid)mapped.mask=mapped.mask.map((m,i)=>m|(grid![i]??0));
      if(!mapped.mask.some(Boolean))throw Error("No classified mapping intersects the grid.");
      next=mapped;
      const buildings=buildingFeatures(combined);
      if(buildings.features.length)s.buildingSource=buildings;
      info=combined.features.length.toLocaleString("en-GB")+" features · "+buildings.features.length.toLocaleString("en-GB")+" building polygons · "+combined.skipped+" skipped";
    }
    if(sourceMode==="mapped"){
      const mapped=rasterizeGeographicContext(s,await mappedSource(s,setStatus),"Overture Maps");
      if(!mapped.mask.some(Boolean))throw Error("No Overture features intersect the grid. Choose OSM or raster screening.");
      next={mask:mapped.mask.map((v,i)=>v|(next?.mask[i]??0)),source:[next?.source,mapped.source].filter(Boolean).join(" + ").slice(0,2000),crossings:[...(next?.crossings??[]),...mapped.crossings].map((c,i)=>({...c,id:i+1}))};
    }
    signal.throwIfAborted();setImports(extra);setReport(info);
    return next;
  }
  async function prepare(files:readonly File[]=[]){
    if(!benchmark||running)return;setRunning(true);setStatus("Loading existing environment…");
    const controller=new AbortController();task.current={stop:()=>controller.abort()};
    try{
      const s=await baseStudy(controller.signal);
      const next=await loadContext(s,files,controller.signal);
      controller.signal.throwIfAborted();
      applyGeographicPolicy(s,policy,next);resetResults();setOverlay(next);setStudy(s);
      setStatus("Environment loaded · "+s.screen!.blockedCells+" excluded cells. Change rules then generate.");
    }catch(e){setStatus(controller.signal.aborted?"Import cancelled.":e instanceof Error?e.message:String(e));}
    finally{task.current=null;setRunning(false);}
  }
  function changePolicy(i:number,patch:Partial<ContextPolicy[number]>){
    const next=policy.map((p,k)=>k===i?{...p,...patch}:p);setPolicy(next);resetResults();
    if(study){const s={...study,g:{...study.g,blocked:study.g.blocked.slice()},cfg:{...study.cfg}};applyGeographicPolicy(s,next,overlay);setStudy(s);}
  }
  async function generate(){
    if(!benchmark||running)return;setRunning(true);resetResults();setStatus("Loading geographic snapshot…");
    const abort=new AbortController();let worker:Worker|undefined,watchdog:ReturnType<typeof setTimeout>|undefined;
    task.current={stop:()=>{setStatus("Search cancelled.");abort.abort();worker?.terminate();clearTimeout(watchdog);}};
    try{
      const s=await baseStudy(abort.signal);
      const next=await loadContext(s,[],abort.signal);
      if(abort.signal.aborted)return;
      applyGeographicPolicy(s,policy,next);setOverlay(next);setStudy(s);validateGeographicControls(s);
      setStatus("Searching "+s.g.n.toLocaleString()+" geographic cells · "+s.screen!.blockedCells+" excluded…");
      const options=await new Promise<GeographicRoute[]>((resolve,reject)=>{
        worker=new Worker("/alignfinder/worker.js");const stop=()=>{worker?.terminate();reject(Error("Search cancelled"));};
        const progressTimeout=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>{worker?.terminate();reject(Error("No progress for three minutes. Try a smaller extract or raster screening."));},180000);};
        task.current={stop};progressTimeout();
        worker.onmessage=e=>{if(e.data.progress){progressTimeout();setStatus(String(e.data.progress.candidate)+" · "+String(e.data.progress.phase));return;}if(e.data.error)reject(Error(e.data.error));else if(Array.isArray(e.data.results))resolve(e.data.results);else reject(Error("Routing worker returned invalid data."));};
        worker.onerror=e=>reject(Error(e.message||"Routing worker failed."));worker.postMessage(geographicWorkerInput(s));
      });
      setRoutes(options);setSelected(options.map((_,i)=>i));setStatus(options.length?options.length+" concept alternatives generated. Review geometry and constraints before promotion.":"No route found with the selected exclusions. Try weighted development screening.");
    }catch(e){if(!abort.signal.aborted)setStatus(e instanceof Error?e.message:"Study failed");}finally{worker?.terminate();clearTimeout(watchdog);task.current=null;setRunning(false);}
  }
  return <section className="grid min-w-0 gap-3 rounded-md border border-(--mutiny-border) p-3 text-sm">
    <h3 className="font-semibold">Geographic route options</h3>
    <div className="grid gap-2 sm:grid-cols-2">{alignFinderBenchmarks.studies.map(b=><Button key={b.id} variant={benchmark?.id===b.id?"default":"outline"} disabled={running||busy} onClick={()=>select(b)} className="h-auto min-h-10 whitespace-normal">{b.label}</Button>)}</div>
    {benchmark&&<><p className="font-medium">{benchmark.label} · {benchmark.description}</p>
      <div className="grid gap-1 text-xs sm:grid-cols-2"><span>Start: {benchmark.start}</span><span>Finish: {benchmark.end}</span>{benchmark.via.map((p,i)=><span key={p}>Mandatory node {i+1}: {p}</span>)}<span>{benchmark.preset==="hsr"?"Strategic rail · 500 m search grid":"Local road · 50 m search grid"}</span></div>
      <p className="text-xs text-muted-foreground">Uses cached real AWS Terrarium elevations and ESA WorldCover 2021 v200 (CC BY 4.0). Verify tie-ins, buildings, crossings, flood risk and protected areas independently. Development is weighted by default, not guaranteed avoided. {benchmark.preset==="hsr"?"Illustrative strategic envelope, not the official HS2 alignment or an engineered railway.":""}</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={avoidBuilt} disabled={running} onChange={e=>{setAvoidBuilt(e.target.checked);setRoutes([]);setStudy(undefined);setOverlay(undefined);setSelected([]);setStatus("");}}/> Exclude classified development cells (may block existing terminal nodes)</label>
      <label className="grid gap-1">Existing environment source<select aria-label="Existing environment source" className="border rounded bg-background p-1" disabled={running} value={sourceMode} onChange={e=>{setSourceMode(e.target.value as "mapped"|"raster"|"osm");setReport("");setOverlay(undefined);setStudy(undefined);resetResults();}}><option value="osm">OpenStreetMap regional extract + WorldCover</option><option value="mapped">Overture mapped features + WorldCover terrain context</option><option value="raster">Strategic / raster screening + optional GIS import</option></select></label>
      <div className="flex flex-wrap gap-1"><Button variant="outline" disabled={running||busy} onClick={()=>void prepare()}>Load existing environment</Button><Button variant="outline" disabled={running||busy} onClick={()=>file.current?.click()}>Import OSM / GIS</Button>{imports&&<Button variant="ghost" disabled={running} onClick={()=>{setImports(undefined);setOverlay(undefined);setStudy(undefined);setReport("");setStatus("");resetResults();}}>Remove imports</Button>}<input type="file" multiple ref={file} accept={osmImportTypes} hidden onChange={e=>{const files=Array.from(e.target.files??[]);if(files.length)void prepare(files);e.target.value="";}}/></div>
      <p className="text-xs">{sourceMode==="osm"&&<><a className="underline" target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> via Geofabrik · {benchmark.preset==="hsr"?"OSM screening covers the 500 m study grid. Detailed buildings follow the default options and the study axis. Edited options may leave coverage.":"Local study features and building footprints."} </>}Add clipped OSM PBF, OSM XML, OSM JSON or WGS84 GeoJSON files, up to 64 MiB each. Mapped layers affect the next search. {report}</p>
      {study&&<div className="grid gap-1"><p className="text-xs">{study.data.landSource} · {overlay?.source??"Raster only; detailed land use not verified"} · {study.screen?.blockedCells??0} excluded cells</p><label className="text-xs">Map layer <select aria-label="Environment map layer" className="border rounded bg-background" value={filter} onChange={e=>setFilter(+e.target.value)}><option value="-1">All context and exclusions</option>{contextCategories.map((c,i)=><option key={c} value={i}>{c}</option>)}</select></label>{routes.length===0&&<><div className="flex flex-wrap gap-1"><Button variant={mode==="street"?"outline":"default"} onClick={()=>setMode("plan")}>Classified plan</Button><Button variant={mode==="street"?"default":"outline"} onClick={()=>setMode("street")}>Street map (OSM)</Button></div>{mode==="street"?<GeographicStreetMap key={study.study.id} study={study} filter={filter} overlay={study.screen?.overlay?.mask} routes={[]}/>:<Plan study={study} routes={visible} filter={filter}/>}</>}</div>}
      <details open><summary className="font-medium">Constraint weighting and exclusions</summary><p className="text-xs text-muted-foreground">Costs are relative routing multipliers, not money. Strongest overlapping category wins. Exclusions are hard barriers, including at mandatory nodes. Red cells are excluded.</p><div className="grid gap-1 mt-1">{contextCategories.map((c,i)=><div key={c} className="grid grid-cols-[1fr_5rem_5rem] items-center gap-1 text-xs"><span><span className="inline-block size-3 mr-1 rounded-sm" style={{background:geographicPalette[i]}}/>{c}</span><label><input aria-label={c+" weight"} className="w-14 border rounded bg-background p-1" type="number" min="1" max="100" step=".1" value={policy[i]!.weight} disabled={running} onChange={e=>{const v=+e.target.value;if(v>=1&&v<=100)changePolicy(i,{weight:v});}}/> ×</label><label><input aria-label={"Exclude "+c} type="checkbox" checked={policy[i]!.exclude} disabled={running} onChange={e=>changePolicy(i,{exclude:e.target.checked})}/> Exclude</label></div>)}</div></details>
      <div className="flex flex-wrap gap-2"><Button disabled={busy||running} onClick={()=>void generate()}>Generate geographic options</Button>{running&&<Button variant="outline" onClick={()=>task.current?.stop()}>Cancel search</Button>}</div>
      {status&&<p role="status">{status}</p>}
      {study&&routes.length>0&&<>
        <div className="grid gap-1 rounded border border-(--mutiny-border) p-2"><Button disabled={busy||running||!visible.length} onClick={()=>onOpenWorkspace(study,visible.map(v=>v.route))}>Open selected options in Civil workspace ({visible.length})</Button><p className="text-xs text-muted-foreground">Creates editable native road or rail concept corridor formations, and opens a dynamically linked, read-only comparison. Approximate terrain and land cover are retained; unresolved engineering findings remain.</p></div><div className="flex flex-wrap gap-2"><Button variant={mode==="plan"?"default":"outline"} onClick={()=>setMode("plan")}>Plan</Button><Button variant={mode==="street"?"default":"outline"} onClick={()=>setMode("street")}>Street map (OSM)</Button><Button variant={mode==="3d"?"default":"outline"} onClick={()=>setMode("3d")}>3D comparison</Button></div>
        {mode==="3d"&&<div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">{([["Orbit","yaw",-180,180,5],["Elevation","pitch",10,85,5],["Zoom","zoom",.5,5,.1],["Vertical exaggeration","vertical",1,10,1]] as const).map(([label,key,min,max,step])=><label className="grid gap-1" key={key}>{label}: {view[key]}<input type="range" min={min} max={max} step={step} value={view[key]} onChange={e=>setView(v=>({...v,[key]:Number(e.target.value)}))}/></label>)}</div>}
        {mode==="street"?<GeographicStreetMap key={study.study.id} study={study} filter={filter} overlay={study.screen?.overlay?.mask} routes={visible.map(({route,index})=>({name:route.name,color:colour(index),points:route.stations.map(q=>q.p)}))}/>:mode==="3d"?<TerrainView study={study} routes={visible} view={view}/>:<Plan study={study} routes={visible} filter={filter}/>}
        <div className="grid gap-2 sm:grid-cols-3">{routes.map((r,i)=><article key={i} className="grid min-w-0 gap-1 rounded border border-(--mutiny-border) p-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={selected.includes(i)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(x=>x!==i))}/><span style={{color:colour(i)}}>●</span>{r.name}</label><span>{num(r.length/1000)} km · maximum grade {num(r.maxDesign*100)}%</span><span className="text-xs">{study.strategic?"Strategic concept only":r.feasible&&!r.unfitted&&!r.vertical?.issues.length?"Geometry screen passed; constraints incomplete":"Unresolved geometry"} · {r.unfitted} unfitted bends</span><span className="text-xs">Vertical issues: {r.vertical?.issues.length??"not assessed"}</span><Button size="sm" variant="outline" onClick={()=>save(geographicEvidence(study,r),benchmark.id+"-option-"+(i+1)+".json")}>Export concept evidence</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>{onCompare(geographicEvidence(study,r));setAdded(old=>old.includes(i)?old:[...old,i]);}}>{added.includes(i)?"Evidence added":"Add comparison evidence"}</Button>{!study.strategic&&r.feasible&&!r.unfitted&&!r.vertical?.issues.length&&<Button size="sm" disabled={busy} onClick={()=>onEvidence(geographicEvidence(study,r))}>Validate native transfer</Button>}</article>)}</div>
        <RouteAnalysis study={study} routes={routes}/>
        {added.length>0&&<p role="status" className="text-xs">{added.length} option(s) added to Geographic concept evidence below. This does not create a Civil alignment.</p>}<p className="text-xs text-muted-foreground">{study.data.landSource} · {study.data.landSampling} · Terrain zoom {study.data.zoom}, {study.data.tiles.length} tiles · snapshot {study.data.retrieved}. Terrain colours show dominant land class; routes share projection and scale. 3D ribbons are exaggerated and drawn through terrain for comparison, not corridor solids.</p>
      </>}
    </>}
  </section>;
}

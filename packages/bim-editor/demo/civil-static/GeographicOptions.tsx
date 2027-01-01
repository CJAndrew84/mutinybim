// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@permitzip/bim-ui";
import { alignFinderBenchmarks, geographicStudy, geographicWorkerInput, geographicEvidence, type AlignFinderBenchmark, type GeographicStudy, type GeographicRoute } from "@permitzip/bim-pack-civil/ui";
import { AmbientLight, BufferGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";

const colours=["#f1bb4b","#40c8e9","#e87cc4","#a6e67e"];
const colour=(i:number)=>colours[i%colours.length]??"#ffffff";
const num=(n:number)=>Number.isFinite(n)?n.toLocaleString("en-GB",{maximumFractionDigits:2}):"Not measured";
type View={yaw:number;pitch:number;zoom:number;vertical:number};

/** CPU-rendered orthographic 3D terrain using the same real elevation grid.
 * Designed for devices without WebGL; bounded mesh and route sample counts. */
function TerrainFallback({study,routes,view}:{study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[];view:View}) {
  const projected=useMemo(()=>{
    const g=study.g,extent=Math.max(g.w,g.h)*g.step,cx=g.minX+(g.w-1)*g.step/2,cy=g.minY+(g.h-1)*g.step/2,z0=Math.min(...study.data.elevations);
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
    return {polygons,lines};
  },[study,routes,view]);
  return <svg role="img" aria-label="Native CPU 3D terrain and geographic option comparison" className="h-[min(45dvh,420px)] min-h-52 w-full bg-[#19262d]" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid meet">
    {projected.polygons.map(p=><polygon key={p.id} points={p.points} fill={p.fill} stroke="#293c36" strokeWidth=".6"/>)}
    {projected.lines.map(line=><polyline key={line.index} points={line.points} fill="none" stroke={colour(line.index)} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>)}
  </svg>;
}
function TerrainView({study,routes,view}:{study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[];view:View}) {
  const el=useRef<HTMLDivElement>(null),renderer=useRef<{camera:OrthographicCamera;paint:()=>void;size:number}|null>(null);
  const [failed,setFailed]=useState(false);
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
      geometries.push(geo);materials.push(material);const mesh=new Mesh(geo,material);if(!vertexColours){material.depthTest=false;mesh.renderOrder=1;}scene.add(mesh);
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
    renderer.current={camera,paint,size:scale};camera.position.set(1,-1,1);camera.lookAt(0,0,0);const observer=new ResizeObserver(paint);observer.observe(host);paint();
    return()=>{observer.disconnect();renderer.current=null;geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());output.dispose();output.forceContextLoss();output.domElement.remove();};
  },[study,routes,view.vertical,failed]);
  useEffect(()=>{const r=renderer.current;if(!r)return;const yaw=view.yaw*Math.PI/180,pitch=view.pitch*Math.PI/180;r.camera.position.copy(new Vector3(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch)).multiplyScalar(2));r.camera.lookAt(0,0,0);r.camera.zoom=view.zoom;r.paint();},[view,study,routes]);
  return <figure className="rounded border border-(--mutiny-border) overflow-hidden"><div ref={el} className={failed?"hidden":"h-[min(45dvh,420px)] min-h-52 w-full"} role="img" aria-label="Native 3D terrain and geographic option comparison"/>{failed&&<><TerrainFallback study={study} routes={routes} view={view}/><p role="status" className="p-2 text-xs">Using CPU 3D terrain projection (no WebGL). Orbit, elevation and zoom remain available.</p></>}</figure>;
}
function Plan({study,routes}:{study:GeographicStudy;routes:readonly {route:GeographicRoute;index:number}[]}) {
  const g=study.g;
  return <svg role="img" aria-label="Native geographic options plan" className="h-[min(45dvh,400px)] min-h-48 w-full rounded bg-(--mutiny-canvas)" viewBox={[g.minX,-g.minY-(g.h-1)*g.step,(g.w-1)*g.step,(g.h-1)*g.step].join(" ")}>{routes.map(({route,index})=><polyline key={index} fill="none" stroke={colour(index)} strokeWidth="3" vectorEffect="non-scaling-stroke" points={route.stations.map(q=>q.p[0]+","+(-q.p[1])).join(" ")}/>)}</svg>;
}
const save=(text:string,name:string)=>{const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
export function GeographicOptions({busy,onEvidence,onCompare,onOpenWorkspace}:{busy:boolean;onEvidence:(json:string)=>void;onCompare:(json:string)=>void;onOpenWorkspace:(study:GeographicStudy,routes:readonly GeographicRoute[])=>void}) {
  const [benchmark,setBenchmark]=useState<AlignFinderBenchmark>(),[study,setStudy]=useState<GeographicStudy>(),[routes,setRoutes]=useState<GeographicRoute[]>([]),[selected,setSelected]=useState<number[]>([]),[avoidBuilt,setAvoidBuilt]=useState(false),[added,setAdded]=useState<number[]>([]),[running,setRunning]=useState(false),[status,setStatus]=useState(""),[mode,setMode]=useState<"plan"|"3d">("plan"),[view,setView]=useState<View>({yaw:-60,pitch:52,zoom:1,vertical:3});
  const task=useRef<{stop:()=>void}|null>(null);
  useEffect(()=>()=>task.current?.stop(),[]);
  const visible=useMemo(()=>routes.map((route,index)=>({route,index})).filter(r=>selected.includes(r.index)),[routes,selected]);
  const select=(b:AlignFinderBenchmark)=>{setBenchmark(b);setStudy(undefined);setRoutes([]);setSelected([]);setAdded([]);setStatus("");};
  async function generate(){
    if(!benchmark||running)return;setRunning(true);setRoutes([]);setStudy(undefined);setSelected([]);setAdded([]);setStatus("Loading geographic snapshot…");
    const abort=new AbortController();let worker:Worker|undefined,watchdog:ReturnType<typeof setTimeout>|undefined;
    task.current={stop:()=>{abort.abort();worker?.terminate();clearTimeout(watchdog);}};
    try{
      const response=await fetch("/geographic-data/"+benchmark.id+".json",{signal:abort.signal});if(!response.ok)throw Error("Geographic snapshot unavailable (HTTP "+response.status+")");
      const s=geographicStudy(benchmark,await response.json(),avoidBuilt);if(abort.signal.aborted)return;setStudy(s);setStatus("Searching "+s.g.n.toLocaleString()+" real geographic cells…");
      const options=await new Promise<GeographicRoute[]>((resolve,reject)=>{
        worker=new Worker("/alignfinder/worker.js");const stop=()=>{worker?.terminate();reject(Error("Search cancelled"));};
        task.current={stop};watchdog=setTimeout(()=>{worker?.terminate();reject(Error("Search timed out. No incomplete option was accepted."));},180000);
        worker.onmessage=e=>{if(e.data.progress){setStatus(String(e.data.progress.candidate)+" · "+String(e.data.progress.phase));return;}if(e.data.error)reject(Error(e.data.error));else if(Array.isArray(e.data.results))resolve(e.data.results);else reject(Error("Routing worker returned invalid data."));};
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
      <p className="text-xs text-muted-foreground">Uses cached real AWS Terrarium elevations and ESA WorldCover 2021 v200 (CC BY 4.0). No surveyed tie-ins, individual building footprints, mapped crossings, flood risk or protected-area verification. Development is weighted by default, not guaranteed avoided. {benchmark.preset==="hsr"?"Illustrative strategic envelope, not the official HS2 alignment or an engineered railway.":""}</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={avoidBuilt} disabled={running} onChange={e=>{setAvoidBuilt(e.target.checked);setRoutes([]);setStudy(undefined);setSelected([]);setStatus("");}}/> Exclude classified development cells (may block existing terminal nodes)</label>
      <div className="flex flex-wrap gap-2"><Button disabled={busy||running} onClick={()=>void generate()}>Generate geographic options</Button>{running&&<Button variant="outline" onClick={()=>task.current?.stop()}>Cancel search</Button>}</div>
      {status&&<p role="status">{status}</p>}
      {study&&routes.length>0&&<>
        <div className="grid gap-1 rounded border border-(--mutiny-border) p-2"><Button disabled={busy||running||!visible.length} onClick={()=>onOpenWorkspace(study,visible.map(v=>v.route))}>Open selected options in Civil workspace ({visible.length})</Button><p className="text-xs text-muted-foreground">Creates editable native road or rail concept corridor formations, and opens a dynamically linked, read-only comparison. Approximate terrain and land cover are retained; unresolved engineering findings remain.</p></div><div className="flex flex-wrap gap-2"><Button variant={mode==="plan"?"default":"outline"} onClick={()=>setMode("plan")}>Plan</Button><Button variant={mode==="3d"?"default":"outline"} onClick={()=>setMode("3d")}>3D comparison</Button></div>
        {mode==="3d"&&<div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">{([["Orbit","yaw",-180,180,5],["Elevation","pitch",10,85,5],["Zoom","zoom",.5,5,.1],["Vertical exaggeration","vertical",1,10,1]] as const).map(([label,key,min,max,step])=><label className="grid gap-1" key={key}>{label}: {view[key]}<input type="range" min={min} max={max} step={step} value={view[key]} onChange={e=>setView(v=>({...v,[key]:Number(e.target.value)}))}/></label>)}</div>}
        {mode==="3d"?<TerrainView study={study} routes={visible} view={view}/>:<Plan study={study} routes={visible}/>}
        <div className="grid gap-2 sm:grid-cols-3">{routes.map((r,i)=><article key={i} className="grid min-w-0 gap-1 rounded border border-(--mutiny-border) p-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={selected.includes(i)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(x=>x!==i))}/><span style={{color:colour(i)}}>●</span>{r.name}</label><span>{num(r.length/1000)} km · maximum grade {num(r.maxDesign*100)}%</span><span className="text-xs">{study.strategic?"Strategic concept only":r.feasible&&!r.unfitted&&!r.vertical?.issues.length?"Geometry screen passed; constraints incomplete":"Unresolved geometry"} · {r.unfitted} unfitted bends</span><span className="text-xs">Vertical issues: {r.vertical?.issues.length??"not assessed"}</span><Button size="sm" variant="outline" onClick={()=>save(geographicEvidence(study,r),benchmark.id+"-option-"+(i+1)+".json")}>Export concept evidence</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>{onCompare(geographicEvidence(study,r));setAdded(old=>old.includes(i)?old:[...old,i]);}}>{added.includes(i)?"Evidence added":"Add comparison evidence"}</Button>{!study.strategic&&r.feasible&&!r.unfitted&&!r.vertical?.issues.length&&<Button size="sm" disabled={busy} onClick={()=>onEvidence(geographicEvidence(study,r))}>Validate native transfer</Button>}</article>)}</div>
        {added.length>0&&<p role="status" className="text-xs">{added.length} option(s) added to Geographic concept evidence below. This does not create a Civil alignment.</p>}<p className="text-xs text-muted-foreground">{study.data.landSource} · {study.data.landSampling} · Terrain zoom {study.data.zoom}, {study.data.tiles.length} tiles · snapshot {study.data.retrieved}. Terrain colours show dominant land class; routes share projection and scale. 3D ribbons are exaggerated and drawn through terrain for comparison, not corridor solids.</p>
      </>}
    </>}
  </section>;
}

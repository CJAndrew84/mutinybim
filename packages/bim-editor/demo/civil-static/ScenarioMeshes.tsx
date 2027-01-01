// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from "react";
import { AmbientLight, Box3, BoxGeometry, BufferGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Euler, Float32BufferAttribute, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import { Button } from "@permitzip/bim-ui";
import { modelSolids, solidRotation } from "@permitzip/bim-viewer-3d/light";
import type { ModelState } from "@permitzip/bim-kernel";

type MeshData = { positions: number[], indices: number[], colour:string|number };
type Camera = { yaw: number, pitch: number, zoom: number };
function Pane({name,data,bounds,view}:{name:string,data:readonly MeshData[],bounds:Box3,view:Camera}) {
  const ref=useRef<HTMLDivElement>(null);
  const renderer=useRef<{render:()=>void, camera:OrthographicCamera}|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const el=ref.current;if(!el)return;
    let output:WebGLRenderer;
    try { output=new WebGLRenderer({antialias:true,alpha:true}); } catch {setFailed(true);return;}
    output.setPixelRatio(Math.min(2,window.devicePixelRatio));
    el.appendChild(output.domElement);
    const scene=new Scene();
    scene.add(new AmbientLight(0xffffff,1.6));const sun=new DirectionalLight(0xffffff,2);sun.position.set(2,-3,5);scene.add(sun);
    const camera=new OrthographicCamera(-1,1,1,-1,.01,1000000);camera.up.set(0,0,1);
    const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3()).length()||1;
    const colour=getComputedStyle(el).getPropertyValue("--mutiny-accent").trim();
    const materials=new Map<string|number,MeshStandardMaterial>();
    function materialFor(tint:string|number){
      const key=tint==="accent"?colour||"#558dba":tint;
      let material=materials.get(key);
      if(!material){material=new MeshStandardMaterial({color:key,side:DoubleSide,roughness:0.85});materials.set(key,material);}
      return material;
    }
    const geometries=data.map(d=>{
      const g=new BufferGeometry();g.setAttribute("position",new Float32BufferAttribute(d.positions,3));g.setIndex(d.indices);g.computeVertexNormals();
      const mesh=new Mesh(g,materialFor(d.colour));scene.add(mesh);return g;
    });
    const paint=()=>{const width=Math.max(1,el.clientWidth),height=Math.max(1,el.clientHeight);
      output.setSize(width,height,false);const span=size*.65; const aspect=width/height;
      camera.left=-span*Math.max(1,aspect);camera.right=-camera.left;camera.top=span*Math.max(1,1/aspect);camera.bottom=-camera.top;
      camera.updateProjectionMatrix();output.render(scene,camera);};
    camera.position.copy(center).add(new Vector3(size,-size,size*.7));camera.lookAt(center);
    renderer.current={render:paint,camera};const observer=new ResizeObserver(paint);observer.observe(el);paint();
    return()=>{observer.disconnect();renderer.current=null;geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());output.dispose();output.forceContextLoss();output.domElement.remove();};
  },[data,bounds]);
  useEffect(()=>{
    const r=renderer.current;if(!r)return;
    const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3()).length()||1;
    const yaw=view.yaw*Math.PI/180,pitch=view.pitch*Math.PI/180;
    r.camera.position.copy(center).add(new Vector3(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch)).multiplyScalar(size*2));
    r.camera.lookAt(center);r.camera.zoom=view.zoom;r.camera.updateProjectionMatrix();r.render();
  },[bounds,view,data]);
  return <figure className="rounded border border-(--mutiny-border) bg-(--mutiny-canvas) p-2"><figcaption className="text-xs font-medium">{name}</figcaption>
    <div ref={ref} className="h-48 w-full overflow-hidden" role="img" aria-label={name+" native multidisciplinary 3D view"}/>
    {failed&&<p role="status" className="text-xs">WebGL unavailable. Use the plan comparison.</p>}</figure>;
}
/** All panels use the same origin, scale and camera settings. Native model solids use the same native geometry registry as the full viewer.
 * Linked external IFCs are not loaded by this snapshot comparison. */
export function ScenarioMeshes({rows}:{rows:readonly {name:string,model:ModelState}[]}) {
  const [open,setOpen]=useState(false),[view,setView]=useState<Camera>({yaw:-60,pitch:35,zoom:1});
  const {data,bounds}=useMemo(()=>{
    const bounds=new Box3();
    const positions=open?rows.slice(0,4).map(row=>{
      let vertices=0, omitted=0;
      const meshes:MeshData[]=[];
      const solids=modelSolids(row.model);
      for(const solid of solids){
        if(vertices>=500000||meshes.length>=3000){omitted++;continue;}
        const g=solid.shape==="mesh"&&solid.mesh?new BufferGeometry():solid.shape==="box"?new BoxGeometry(...solid.size):new CylinderGeometry(solid.size[1]/2,solid.size[1]/2,solid.size[0],24);
        if(solid.shape==="mesh"&&solid.mesh){g.setAttribute("position",new Float32BufferAttribute(solid.mesh.positions,3));g.setIndex(Array.from(solid.mesh.indices));}
        const p=g.getAttribute("position");
        if(!p||vertices+p.count>500000){g.dispose();omitted++;continue;}
        const [x,y,z]=solidRotation(solid),rotation=new Euler(x,y,z,"YXZ"),out:number[]=[];
        for(let i=0;i<p.count;i++){const v=new Vector3(p.getX(i),p.getY(i),p.getZ(i)).applyEuler(rotation);
          v.x+=solid.center[0];v.y+=solid.center[1];v.z+=solid.center[2];
          // native viewer uses Y up, this shared comparison uses Z up.
          out.push(v.x,-v.z,v.y);bounds.expandByPoint(new Vector3(v.x,-v.z,v.y));}
        const indices=g.index?Array.from(g.index.array):Array.from({length:p.count},(_,i)=>i);
        meshes.push({positions:out,indices,colour:solid.tint??(String(solid.group)==="terrain"?"#a4ae8f":"accent")});
        vertices+=p.count;g.dispose();
      }
      return {name:row.name,meshes,omitted,count:solids.length};
    }):[];
    if(!bounds.isEmpty()) {
      // Translate once in double precision before creating float buffers.
      const center=bounds.getCenter(new Vector3());
      positions.forEach(row=>row.meshes.forEach(mesh=>{mesh.positions=mesh.positions.map((n,i)=>n-(i%3===0?center.x:i%3===1?center.y:center.z));}));
      bounds.translate(center.negate());
    }
    return {data:positions,bounds};
  },[rows,open]);
  if(!rows.length)return null;
  return <section className="grid gap-2"><Button variant="outline" onClick={()=>setOpen(v=>!v)}>{open?"Close":"Open"} synchronised multidisciplinary 3D comparison</Button>
    {open&&<><div className="flex flex-wrap gap-4 text-xs">
      <label>Orbit <input type="range" min="-180" max="180" value={view.yaw} onChange={e=>setView(v=>({...v,yaw:Number(e.target.value)}))}/></label>
      <label>Elevation <input type="range" min="10" max="85" value={view.pitch} onChange={e=>setView(v=>({...v,pitch:Number(e.target.value)}))}/></label>
      <label>Zoom <input type="range" min=".5" max="5" step=".1" value={view.zoom} onChange={e=>setView(v=>({...v,zoom:Number(e.target.value)}))}/></label>
    </div><div className="grid gap-2 sm:grid-cols-2">{data.map(row=><Pane key={row.name} name={row.name+" · "+(row.count-row.omitted)+"/"+row.count+" solids"} data={row.meshes} bounds={bounds} view={view}/>)}</div>
      <p className="text-xs text-muted-foreground">Native multidisciplinary solids, shared camera, true scale. First four rows; displayed/total solid count reports render budget omissions. Linked IFC references use the existing native Compare workspace.</p></>}
  </section>;
}

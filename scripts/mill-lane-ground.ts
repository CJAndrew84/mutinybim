// SPDX-License-Identifier: Apache-2.0
/** Recover a continuous synthetic substrate from the three pre-cut R08
 * terrain products, preserving their original top triangles exactly. Only the
 * missing road area is interpolated from the nearest source boundary segment.
 * The inferred ground is for this practice model, never surveyed ground. */
import { areaConvexPieces, type BimElement } from "@permitzip/bim-kernel";
import { groundRecord } from "../packages/bim-pack-civil/src/corridor-ground";

type Point = {x:number;y:number;z:number};
type Face = [number,number,number];
type Raw = {tag:string;name:string;guid:string;vertices:number[][];triangles:number[][]};
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function top(raw: Raw) {
  const points: Point[] = [], faces: Face[] = [], lookup = new Map<string,number>();
  const vertex=(p:Point)=>{
    // IFC fragment transforms can differ by submillimetre roundoff.
    const k=[p.x,p.y].map(n=>Math.round(n*10)).join(",");
    const old=lookup.get(k);
    if(old!==undefined) return old;
    const i=points.length;points.push(p);lookup.set(k,i);return i;
  };
  const edges=new Map<string,{a:number;b:number;n:number}>();
  for(const t of raw.triangles) {
    const p=t.map(i=>raw.vertices[i]).map(v=>({x:v?.[0]??NaN,y:v?.[1]??NaN,z:v?.[2]??NaN}));
    const [a,b,c]=p;
    if(!a||!b||!c||cross(a,b,c)<=.01) continue;
    const i=vertex(a),j=vertex(b),k=vertex(c);
    if(new Set([i,j,k]).size!==3) continue;
    faces.push([i,j,k]);
    for(const [u,v] of [[i,j],[j,k],[k,i]] as const){
      const key=Math.min(u,v)+":"+Math.max(u,v);
      const old=edges.get(key);if(old) old.n++;else edges.set(key,{a:u,b:v,n:1});
    }
  }
  const boundary=new Map<number,number>();
  for(const {a,b,n} of edges.values()) if(n===1) {
    if(boundary.has(a)) throw new Error("Non-manifold R08 ground boundary: "+raw.tag);
    boundary.set(a,b);
  }
  const rings: Point[][]=[];
  while(boundary.size){
    const first=boundary.keys().next().value;
    if(first===undefined) break;
    let a=first;const ring: Point[]=[];
    do {
      const p=points[a], b=boundary.get(a);
      if(!p||b===undefined) { ring.length=0; break; }
      ring.push(p);boundary.delete(a);a=b;
    }while(a!==first);
    if(ring.length>=3) rings.push(ring);
  }
  if(!rings.length) throw new Error("Missing R08 ground outline: "+raw.tag);
  const area=(r:Point[])=>Math.abs(r.reduce((sum,p,i)=>sum+p.x*r[(i+1)%r.length]!.y-p.y*r[(i+1)%r.length]!.x,0));
  rings.sort((a,b)=>area(b)-area(a));
  rings.splice(1); // Interior pond/structure edges are not former road cuts.
  return {...raw,points,faces,rings,vertex};
}
export function millLaneGround(raw: Raw[], elements: Record<string,BimElement>, source: string) {
  if(raw.length!==3) throw new Error("Expected three R08 ground surfaces.");
  const tiles=raw.map(top);
  const segments=tiles.flatMap(t=>t.rings.flatMap(r=>r.map((a,i)=>[a,r[(i+1)%r.length]!] as const)));
  function height(x:number,y:number) {
    let best=Infinity,z=0;
    for(const [a,b] of segments){
      const dx=b.x-a.x,dy=b.y-a.y,dd=dx*dx+dy*dy;
      const f=dd?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/dd)):0;
      const d=(x-a.x-f*dx)**2+(y-a.y-f*dy)**2;
      if(d<best){best=d;z=a.z+f*(b.z-a.z);}
    }
    return z;
  }
  const domains: Record<string, readonly [number,number,number,number]> = {
    "TR-W":[-120000,0,0,76000], "TR-E":[0,0,120000,76000], "TR-S":[-120000,-72000,120000,0],
  };
  const host=elements["r08-dale"];
  if(!host) throw new Error("Missing R08 corridor.");
  for(const t of tiles){
    const bounds=domains[t.tag];
    if(!bounds) throw new Error("Unexpected R08 ground tag.");
    const [x0,y0,x1,y1]=bounds;
    const rect=[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
    const areaBefore=t.faces.reduce((sum,[a,b,c])=>sum+cross(t.points[a]!,t.points[b]!,t.points[c]!)/2,0);
    for(const piece of areaConvexPieces(rect,t.rings)){
      const q=piece.map(p=>({...p,z:height(p.x,p.y)}));
      const a=q[0];if(!a) continue;
      for(let i=1;i+1<q.length;i++){
        const b=q[i]!,c=q[i+1]!;
        if(cross(a,b,c)>.01) {
          const f:Face=[t.vertex(a),t.vertex(b),t.vertex(c)];
          if(new Set(f).size===3)t.faces.push(f);
        }
      }
    }
    const area=t.faces.reduce((sum,[a,b,c])=>sum+cross(t.points[a]!,t.points[b]!,t.points[c]!)/2,0);
    const domainArea=(x1-x0)*(y1-y0);
    // South terrain includes source pond/structure holes: retain those, rather
    // than inventing a filled pond. Only extend the outside road cut.
    if(area>domainArea+100000 || area<areaBefore || (t.tag!=="TR-S" && Math.abs(area-domainArea)>100000))
      throw new Error("R08 substrate coverage error "+t.tag+" "+area);
    const id="r08-"+t.tag;
    elements[id]=groundRecord(host,id,t.name+" (corridor clip)",["r08-dale","r08-mill"],t.points,t.faces,source,t.guid);
    console.log(t.tag,"preserved m²",Math.round(areaBefore/1e6),"restored m²",Math.round((area-areaBefore)/1e6));
  }
}

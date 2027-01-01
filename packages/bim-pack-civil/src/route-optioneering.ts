// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { isLiveElement, type ModelState, type Vec2 } from "@permitzip/bim-kernel";
import { filletedPath } from "./roads";
import { buildCorridor, corridorLengthMm } from "./corridor-geometry";
import { corridorDesignSchema, type CorridorDesign, type CorridorGeometry } from "./corridor-types";
import { optimiseRouteProfile, routeProfileSchema, type CrossingAudit } from "./route-profile";
import { designChecks } from "./design-checks";
import { GROUND_KIND } from "./corridor-ground";
import { GRADING_SURFACE_KIND, gradingSurfaceQuery } from "./surfaces";

/** AlignFinder-inspired heading-aware, bounded route search in the actual model
 * frame, in millimetres. No implicit geographical CRS transformation. */
const point = z.strictObject({ x: z.number().min(-1e9).max(1e9), y: z.number().min(-1e9).max(1e9) });
const constraint = z.strictObject({ min: point, max: point, weight: z.number().min(1).max(100), exclude: z.boolean() })
  .refine(c => c.min.x < c.max.x && c.min.y < c.max.y, "Constraint bounds must increase.");
export const routeStudySchema = z.strictObject({
  start: point, finish: point, via: z.array(point).max(6), constraints: z.array(constraint).max(40),
  stepMm: z.number().min(1000).max(50000), marginMm: z.number().min(1000).max(200000),
  radiusMm: z.number().min(1000).max(1e6), gradePct: z.number().positive().max(20),
  widthMm: z.number().min(1000).max(30000), depthMm: z.number().min(50).max(2000),
  groundIds: z.array(z.string().min(1)).min(1).max(12),
  vertical: routeProfileSchema.optional(),
});
export type RouteStudy = z.infer<typeof routeStudySchema>;
export type RouteCandidate = {
  name: string; points: readonly Vec2[]; score: number; lengthM: number;
  issues: readonly string[]; design: CorridorDesign | null;
  cutM3: number | null; fillM3: number | null; crossings: number; crossingAudit?: readonly CrossingAudit[];
};

function item<T>(items: ArrayLike<T>, index: number): T {
  const value=items[index];
  if(value===undefined)throw new Error("Route calculation encountered an invalid index.");
  return value;
}
type GroundSample = (x: number, y: number) => number | null;
const meshPoint = z.object({ x: z.number(), y: z.number(), z: z.number() });
const mesh = z.looseObject({ points: z.array(meshPoint).min(3).max(100000), faces: z.array(z.tuple([z.number().int().nonnegative(),z.number().int().nonnegative(),z.number().int().nonnegative()])).min(1).max(200000) });
/** Sample the uncut source TIN (not the display mesh). Ambiguous overlapping
 * elevations and missing terrain are deliberately unavailable. */
export function routeGround(model: ModelState, ids: readonly string[]): GroundSample {
  const samplers: GroundSample[] = [];
  for (const id of ids) {
    const el = model.elements[id];
    if (!el || !isLiveElement(el)) throw new Error("Ground not found: " + id);
    if (String(el.kind) === GRADING_SURFACE_KIND) {
      const query = gradingSurfaceQuery(el);
      if (!query) throw new Error("Invalid grading TIN: " + id);
      samplers.push((x,y) => query.elevationAt(x,y));
    } else if (String(el.kind) === GROUND_KIND) {
      const {points,faces} = mesh.parse(el);
      const bins = new Map<string, number[]>();
      const cell = 10000;
      let entries = 0;
      for (let i=0;i<faces.length;i++) {
        const f=item(faces,i), a=points[f[0]], b=points[f[1]], c=points[f[2]];
        if (!a || !b || !c) throw new Error("Ground triangle has a missing vertex.");
        for(let x=Math.floor(Math.min(a.x,b.x,c.x)/cell);x<=Math.floor(Math.max(a.x,b.x,c.x)/cell);x++)
          for(let y=Math.floor(Math.min(a.y,b.y,c.y)/cell);y<=Math.floor(Math.max(a.y,b.y,c.y)/cell);y++) {
            if(++entries>400000) throw new Error("Ground indexing budget exceeded; select a smaller TIN.");
            const key=x+":"+y, bin=bins.get(key) ?? []; bin.push(i); bins.set(key,bin);
          }
      }
      samplers.push((x,y)=>{
        let value: number|null = null;
        for(const i of bins.get(Math.floor(x/cell)+":"+Math.floor(y/cell)) ?? []) {
          const f=item(faces,i), a=item(points,f[0]),b=item(points,f[1]),c=item(points,f[2]);
          const det=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
          if(Math.abs(det)<1e-6) continue;
          const u=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det;
          const v=((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x))/det;
          if(u < -1e-8 || v < -1e-8 || u+v > 1+1e-8) continue;
          const z=a.z+u*(b.z-a.z)+v*(c.z-a.z);
          if(value!==null && Math.abs(value-z)>1) return null;
          value=z;
        }
        return value;
      });
    } else throw new Error("Select a Civil ground surface: " + id);
  }
  return (x,y) => {
    let value: number|null=null;
    for(const sample of samplers) { const z=sample(x,y); if(z===null) continue; if(value!==null && Math.abs(value-z)>1) return null; value=z; }
    return value;
  };
}
export function routeGroundOptions(model: ModelState) {
  return Object.values(model.elements).filter(el => isLiveElement(el) && [GROUND_KIND,GRADING_SURFACE_KIND].some(k=>String(el.kind)===k))
    .map(el=>({ id:el.id, name:"name" in el ? String(el.name) : el.id }));
}

const dist = (a:Vec2,b:Vec2)=>Math.hypot(a.x-b.x,a.y-b.y);
const moves = ([[1,0],[2,1],[1,1],[1,2],[0,1],[-1,2],[-1,1],[-2,1],[-1,0],[-2,-1],[-1,-1],[-1,-2],[0,-1],[1,-2],[1,-1],[2,-1]] as const).map(([x,y])=>({x,y,angle:Math.atan2(y,x)}));
class Queue {
  private data: {id:number,priority:number}[]=[];
  push(id:number,priority:number) {
    const a=this.data; let i=a.length; a.push({id,priority});
    while(i>0) {const p=(i-1)>>1; if(item(a,p).priority<=priority)break; a[i]=item(a,p);i=p;} a[i]={id,priority};
  }
  pop() {
    const a=this.data, first=a[0], last=a.pop();
    if(last && a.length){let i=0; while(i*2+1<a.length){let j=i*2+1;if(a[j+1] && item(a,j+1).priority<item(a,j).priority)j++;if(item(a,j).priority>=last.priority)break;a[i]=item(a,j);i=j;}a[i]=last;}
    return first;
  }
}
// Slab intersection, including touching boundary. Bounds are expanded by
// half road width so route centreline cannot graze a prohibited area.
function intersects(a:Vec2,b:Vec2,min:Vec2,max:Vec2) {
  let lo=0,hi=1;
  for(const axis of ["x","y"] as const){const d=b[axis]-a[axis];if(Math.abs(d)<1e-9){if(a[axis]<min[axis]||a[axis]>max[axis])return false;}else{
    const t=(min[axis]-a[axis])/d,u=(max[axis]-a[axis])/d;lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));if(lo>hi)return false;
  }}
  return true;
}
function simplify(points: readonly Vec2[]) {
  const out:Vec2[]=[];
  for(const p of points){const b=out.at(-1),a=out.at(-2);if(b&&dist(b,p)<.01)continue;
    if(a&&b&&Math.abs((b.x-a.x)*(p.y-b.y)-(b.y-a.y)*(p.x-b.x))<.01&&(b.x-a.x)*(p.x-b.x)+(b.y-a.y)*(p.y-b.y)>0)out.pop();out.push(p);
  }return out;
}
/** Sampled cross-section formation volume; no batters or shrink/swell. Throws
 * if any section cannot be supported by the selected terrain. */
export function sampleFormation(geometry: CorridorGeometry, sample: GroundSample, depthMm: number) {
  let cut=0,fill=0,last:{cut:number,fill:number,s:number}|null=null;
      for(const section of geometry.sections){
        const a=item(section.points,0),b=item(section.points,section.points.length-1);
        const levels=section.points.map(q=>{const z=sample(q.x,q.y);if(z===null)throw new Error("Road footprint leaves measured ground at "+Math.round(q.x)+", "+Math.round(q.y)+" mm.");return z-q.z+depthMm;});
        let c=0,f=0;const width=dist(a,b);
        for(let i=1;i<levels.length;i++){const u=item(levels,i-1),v=item(levels,i),dx=dist(item(section.points,i-1),item(section.points,i));const fraction=u*v<0?Math.abs(u)/(Math.abs(u)+Math.abs(v)):1;
          if(u>=0&&v>=0)c+=(u+v)*dx/2;else if(u<=0&&v<=0)f-= (u+v)*dx/2;else if(u>0){c+=u*dx*fraction/2;f-=v*dx*(1-fraction)/2;}else{f-=u*dx*fraction/2;c+=v*dx*(1-fraction)/2;}}
        if(!width)throw new Error("Zero width section.");
        if(last){const ds=section.stationMm-last.s;cut+=(last.cut+c)*ds/2/1e9;fill+=(last.fill+f)*ds/2/1e9;}
        last={cut:c,fill:f,s:section.stationMm};
      }
  return {cutM3:cut,fillM3:fill};
}
export function generateRouteOptions(model: ModelState, input: unknown): readonly RouteCandidate[] {
  const cfg=routeStudySchema.parse(input), sample=routeGround(model,cfg.groundIds), nodes=[cfg.start,...cfg.via,cfg.finish];
  if(nodes.some((p,i)=>i>0&&dist(p,item(nodes,i-1))<cfg.stepMm))throw new Error("Mandatory nodes must be at least one grid step apart.");
  const step=cfg.stepMm, minX=Math.min(...nodes.map(p=>p.x))-cfg.marginMm,minY=Math.min(...nodes.map(p=>p.y))-cfg.marginMm;
  const w=Math.ceil((Math.max(...nodes.map(p=>p.x))+cfg.marginMm-minX)/step)+1,h=Math.ceil((Math.max(...nodes.map(p=>p.y))+cfg.marginMm-minY)/step)+1;
  if(w*h>30000)throw new Error("Study exceeds 30,000 cells. Increase the step or reduce its area.");
  const p=(i:number)=>({x:minX+i%w*step,y:minY+Math.floor(i/w)*step});
  const index=(q:Vec2)=>Math.round((q.y-minY)/step)*w+Math.round((q.x-minX)/step);
  const prohibited=cfg.constraints.filter(c=>c.exclude).map(c=>({min:{x:c.min.x-cfg.widthMm/2,y:c.min.y-cfg.widthMm/2},max:{x:c.max.x+cfg.widthMm/2,y:c.max.y+cfg.widthMm/2}}));
  const safe=(a:Vec2,b:Vec2)=>!prohibited.some(c=>intersects(a,b,c.min,c.max));
  const elevations=Array.from({length:w*h},(_,i)=>{const q=p(i);return safe(q,q)?sample(q.x,q.y):null;});
  const factors=Array.from({length:w*h},(_,i)=>{const q=p(i);return Math.max(1,...cfg.constraints.filter(c=>!c.exclude&&intersects(q,q,c.min,c.max)).map(c=>c.weight));});
  const prior=new Uint16Array(w*h);
  const segmentSafe=(a:Vec2,b:Vec2)=>{
    if(!safe(a,b))return false;
    const n=Math.max(1,Math.ceil(dist(a,b)/(step/2)));
    const length=dist(a,b), ox=length>0?(b.y-a.y)/length*cfg.widthMm/2:0, oy=length>0?-(b.x-a.x)/length*cfg.widthMm/2:0;
    for(let i=0;i<=n;i++){const t=i/n,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;if([0,-1,1].some(k=>sample(x+ox*k,y+oy*k)===null))return false;}
    return true;
  };
  const edgeCache=new Map<number,boolean>();
  function search(start:Vec2,finish:Vec2,terrain:number,turn:number,diversity:number,land:number,initialDir:number|null) {
    const s=index(start),e=index(finish);
    if(elevations[s]==null||elevations[e]==null||!segmentSafe(start,p(s))||!segmentSafe(p(e),finish))return null;
    const costs=new Float64Array(w*h*16).fill(Infinity),parents=new Int32Array(w*h*16).fill(-1),queue=new Queue();
    const heuristic=(i:number)=>dist(p(i),p(e));
    for(let d=0;d<16;d++)if(initialDir===null||d===initialDir){costs[s*16+d]=0;queue.push(s*16+d,heuristic(s));}
    let goal=-1, visits=0;
    for(let entry=queue.pop();entry;entry=queue.pop()){
      const id=entry.id,i=id>>4,heading=id&15,base=item(costs,id);
      if(entry.priority>base+heuristic(i)+1e-5)continue;
      if(i===e){goal=id;break;} if(++visits>350000)throw new Error("Route search budget exceeded. Use a coarser grid.");
      for(let k=0;k<16;k++){
        const m=item(moves,k),x=i%w+m.x,y=Math.floor(i/w)+m.y;
        if(x<0||y<0||x>=w||y>=h)continue;
        const j=y*w+x,z0=elevations[i],z1=elevations[j];if(z0==null||z1==null)continue;
        const key=i*16+k;let ok=edgeCache.get(key);if(ok===undefined){ok=segmentSafe(p(i),p(j));edgeCache.set(key,ok);}if(!ok)continue;
        const l=dist(p(i),p(j)),grade=Math.abs(z1-z0)/l;
        let delta=Math.abs(m.angle-item(moves,heading).angle);delta=Math.min(delta,2*Math.PI-delta);
        if(i===s&&initialDir===null)delta=0;
        if(delta>Math.PI*.51)continue;
        const curve=Math.max(0,cfg.radiusMm*delta/l-1);
        const weight=Math.max(item(factors,i),item(factors,j),...cfg.constraints.filter(c=>!c.exclude&&intersects(p(i),p(j),c.min,c.max)).map(c=>c.weight));
        const score=base+l*(1+land*(weight-1)+terrain*(grade*4+Math.max(0,grade-cfg.gradePct/100)*35)+turn*(delta*.5+curve)+diversity*(item(prior,i)+item(prior,j))/2);
        const next=j*16+k;if(score<item(costs,next)){costs[next]=score;parents[next]=id;queue.push(next,score+heuristic(j));}
      }
    }
    if(goal<0)return null;
    const ids:number[]=[];for(let id=goal;id>=0;id=item(parents,id))ids.push(id>>4);ids.reverse();
    const points=simplify([start,...ids.map(p),finish]);return{points,ids,score:item(costs,goal),heading:goal&15};
  }
  const results:RouteCandidate[]=[];
  for(const variant of [{name:"Balanced",t:1,r:1,d:0,l:1},{name:"Terrain priority",t:5,r:2,d:.3,l:1},{name:"Constraint avoidance",t:1,r:1,d:2,l:3}]){
    let points:Vec2[]=[],ids:number[]=[],score=0,heading:number|null=null,failed=false;
    for(let i=1;i<nodes.length;i++){const leg=search(item(nodes,i-1),item(nodes,i),variant.t,variant.r,variant.d,variant.l,heading);if(!leg){failed=true;break;}points.push(...leg.points);ids.push(...leg.ids);score+=leg.score;heading=leg.heading;}
    if(failed)continue;points=simplify(points);ids.forEach(i=>prior[i]=Math.min(20,item(prior,i)+1));
    if(results.some(r=>JSON.stringify(r.points)===JSON.stringify(points)))continue;
    const issues:string[]=[];let design:CorridorDesign|null=null,cutM3:number|null=null,fillM3:number|null=null,crossingAudit:CrossingAudit[]|undefined;
    let lengthM=points.slice(1).reduce((n,q,i)=>n+dist(q,item(points,i))/1000,0);
    try {
      if(points.length>250)throw new Error("Too many tangent intersections for a native corridor.");
      const path=filletedPath(points.map((q,i)=>({...q,...(i>0&&i<points.length-1?{radiusMm:cfg.radiusMm}:{})})));
      if("refused" in path)throw new Error(path.refused);
      const alignment: {xMm:number,yMm:number,bulge?:number}[]=[{xMm:path.start.x,yMm:path.start.y},...path.segments.map(s=>({xMm:s.to.x,yMm:s.to.y}))];
      path.segments.forEach((s,i)=>{if(s.kind==="arc")alignment[i]={...item(alignment,i),bulge:s.bulge};});
      const z0=sample(cfg.start.x,cfg.start.y),z1=sample(cfg.finish.x,cfg.finish.y);
      if(z0===null||z1===null)throw new Error("Endpoint terrain unavailable.");
      const length=corridorLengthMm(alignment);
      if(!cfg.vertical&&Math.abs(z1-z0)/length>cfg.gradePct/100)throw new Error("Endpoint grade cannot satisfy the selected limit.");
      let candidate=corridorDesignSchema.parse({name:"AlignFinder "+variant.name,startStationMm:0,alignment,profile:[{stationMm:0,elevationMm:z0},{stationMm:length,elevationMm:z1}],intervalMm:Math.min(step/4,2000),template:[{offsetMm:-cfg.widthMm/2,deltaMm:0},{offsetMm:0,deltaMm:0},{offsetMm:cfg.widthMm/2,deltaMm:0}],depthMm:cfg.depthMm});
      let geometry=buildCorridor(candidate);
      if(cfg.vertical){const solved=optimiseRouteProfile(candidate,sample,cfg.vertical,cfg.gradePct);candidate=solved.design;geometry=solved.geometry;crossingAudit=solved.crossings;}
      // Verify native centreline and entire sampled cross-section against the
      // exclusion envelope and known ground; no candidate writes on failure.
      const axis=geometry.sections.map(s=>s.axis??item(s.points,1));
      if(axis.some((q,i)=>i>0&&!segmentSafe(item(axis,i-1),q)))throw new Error("Fitted curve crosses excluded or unmeasured ground.");
      if(cfg.via.some(q=>!axis.some((a,i)=>dist(a,q)<1||i>0&&intersects(item(axis,i-1),a,{x:q.x-1,y:q.y-1},{x:q.x+1,y:q.y+1}))))throw new Error("Fitted curve misses an exact mandatory node.");
      const {cutM3:cut,fillM3:fill}=sampleFormation(geometry,sample,cfg.depthMm);
      const findings=designChecks(candidate);issues.push(...findings.map(f=>JSON.stringify(f)));
      design=candidate;lengthM=length/1000;cutM3=cut;fillM3=fill;
    } catch(e){issues.push(e instanceof Error?e.message:"Native geometry fitting failed.");}
    results.push({name:variant.name,points,score,lengthM,issues,design,cutM3,fillM3,crossingAudit,crossings:cfg.constraints.filter(c=>!c.exclude&&points.some((p,i)=>i>0&&intersects(item(points,i-1),p,c.min,c.max))).length});
  }
  return results;
}

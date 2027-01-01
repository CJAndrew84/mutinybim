// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { buildCorridor, corridorSectionAt } from "./corridor-geometry";

const xy = z.object({x:z.number(),y:z.number()});
export const routeCrossingSchema=z.strictObject({
  id:z.string().min(1).max(100), kind:z.enum(["road","rail","water","utility","other"]),
  min:xy,max:xy, levelMm:z.number().finite(), clearanceMm:z.number().min(0).max(50000),
  deckMm:z.number().min(0).max(10000), direction:z.enum(["over","under","auto"])
}).refine(x=>x.min.x<x.max.x&&x.min.y<x.max.y,"Crossing footprint must have positive area.");
export const routeProfileSchema=z.strictObject({
  knotSpacingMm:z.number().min(2000).max(200000), minCurveMm:z.number().min(0).max(100000),
  maxDepartureMm:z.number().min(100).max(100000), startLevelMm:z.number().optional(), finishLevelMm:z.number().optional(),
  crossings:z.array(routeCrossingSchema).max(8)
});
export type RouteProfileStudy=z.infer<typeof routeProfileSchema>;
export type CrossingAudit={id:string;kind:string;direction:"over"|"under";minimumClearanceMm:number;requiredMm:number;pass:boolean};
type Section=CorridorGeometry["sections"][number];
function at<T>(a:readonly T[],i:number):T {const v=a[i];if(v===undefined)throw Error("Invalid profile station.");return v;}
function clamp(x:number,l:number,h:number){return Math.min(h,Math.max(l,x));}
function overlaps(s:Section,c:RouteProfileStudy["crossings"][number],padding=0) {
  const xs=s.points.map(p=>p.x),ys=s.points.map(p=>p.y);
  return Math.min(...xs)<=c.max.x+padding&&Math.max(...xs)>=c.min.x-padding&&Math.min(...ys)<=c.max.y+padding&&Math.max(...ys)>=c.min.y-padding;
}
/** Solve bounded grade envelopes at regularly spaced PVIs, with conservative
 * clearance bounds padded by one knot spacing. Check the final native
 * parabolas and entire sampled section envelope rather than accepting a proxy. */
export function optimiseRouteProfile(base:CorridorDesign, terrain:(x:number,y:number)=>number|null, cfg:RouteProfileStudy, gradePct:number) {
  const initial=buildCorridor(base),length=initial.lengthMm,grade=gradePct/100;
  const count=Math.max(1,Math.ceil(length/cfg.knotSpacingMm));
  if(count>240)throw Error("Profile study exceeds 240 intervals. Increase knot spacing.");
  const spacing=length/count;
  if(cfg.minCurveMm>spacing)throw Error("Minimum vertical curve exceeds the PVI spacing.");
  const stations=Array.from({length:count+1},(_,i)=>length*i/count);
  const sections=stations.map(s=>corridorSectionAt(base,s));
  const ground=sections.map(s=>{const p=s.axis??at(s.points,1),v=terrain(p.x,p.y);if(v===null)throw Error("Missing profile terrain.");return v;});
  const target=ground.map(z=>z+base.depthMm);
  const start=cfg.startLevelMm??at(ground,0),finish=cfg.finishLevelMm??at(ground,count);
  const crossings=cfg.crossings.filter(c=>initial.sections.some(s=>overlaps(s,c)));
  const auto=crossings.filter(c=>c.direction==="auto");
  if(auto.length>5)throw Error("Use explicit crossing treatments for more than five automatic crossings.");
  let best:{design:CorridorDesign;geometry:CorridorGeometry;crossings:CrossingAudit[];score:number}|null=null;
  for(let mask=0;mask<2**auto.length;mask++){
    const directions=crossings.map(c=>c.direction==="auto"?((mask>>auto.indexOf(c))&1?"under":"over"):c.direction);
    const lo=ground.map(z=>z-cfg.maxDepartureMm),hi=ground.map(z=>z+cfg.maxDepartureMm);
    const lower=(i:number,x:number)=>{lo[i]=Math.max(at(lo,i),x);},upper=(i:number,x:number)=>{hi[i]=Math.min(at(hi,i),x);};
    lower(0,start);upper(0,start);lower(count,finish);upper(count,finish);
    crossings.forEach((c,k)=>sections.forEach((s,i)=>{
      if(!overlaps(s,c,spacing))return;
      // Buffer the clearance against the maximum shift caused by a parabola.
      const curveBuffer=grade*cfg.minCurveMm/4;
      const gap=c.clearanceMm+c.deckMm+curveBuffer;
      if(at(directions,k)==="over")lower(i,c.levelMm+gap);else upper(i,c.levelMm-gap);
    }));
    const delta=spacing*grade;
    for(let i=1;i<=count;i++){lower(i,at(lo,i-1)-delta);upper(i,at(hi,i-1)+delta);}
    for(let i=count-1;i>=0;i--){lower(i,at(lo,i+1)-delta);upper(i,at(hi,i+1)+delta);}
    if(lo.some((l,i)=>l>at(hi,i)+1e-6))continue;
    // Construct a feasible profile, then minimise departure and curvature
    // by coordinate descent inside the neighbour grade and crossing bounds.
    const elevations=[start];
    for(let i=1;i<=count;i++)elevations.push(clamp(at(target,i),Math.max(at(lo,i),at(elevations,i-1)-delta),Math.min(at(hi,i),at(elevations,i-1)+delta)));
    for(let pass=0;pass<60;pass++){
      for(let j=1;j<count;j++){
        const i=pass%2===0?j:count-j,a=at(elevations,i-1),b=at(elevations,i+1);
        elevations[i]=clamp((at(target,i)*2+a+b)/4,Math.max(at(lo,i),a-delta,b-delta),Math.min(at(hi,i),a+delta,b+delta));
      }
    }
    const profile=stations.map((stationMm,i)=>({stationMm,elevationMm:at(elevations,i),...(i>0&&i<count&&cfg.minCurveMm>0?{curveLengthMm:cfg.minCurveMm}:{})}));
    const design={...base, profile};
    const geometry=buildCorridor(design);
    let score=0,valid=true;
    for(const s of geometry.sections){
      const p=s.axis??at(s.points,1),g=terrain(p.x,p.y);
      if(g===null||Math.abs(p.z-g)>cfg.maxDepartureMm+1e-3||Math.abs(s.gradePct)>gradePct+1e-6){valid=false;break;}
      score+=Math.abs(p.z-base.depthMm-g);
    }
    if(!valid)continue;
    const audit=crossings.map((c,k):CrossingAudit=>{
      const direction=at(directions,k) as "over"|"under";
      const values=geometry.sections.filter(s=>overlaps(s,c)).flatMap(s=>s.points.map(p=>direction==="over"?p.z-c.levelMm:c.levelMm-p.z));
      const minimumClearanceMm=Math.min(...values)-c.deckMm;
      return {id:c.id,kind:c.kind,direction,minimumClearanceMm,requiredMm:c.clearanceMm,pass:values.length>0&&minimumClearanceMm>=c.clearanceMm-1e-4};
    });
    if(audit.some(a=>!a.pass))continue;
    if(!best||score<best.score)best={design,geometry,crossings:audit,score};
  }
  if(!best)throw Error("No grade-limited profile satisfies terrain departure, endpoint ties and crossing clearances.");
  return best;
}

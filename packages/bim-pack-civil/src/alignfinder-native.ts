// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { type ModelState } from "@permitzip/bim-kernel";
import { readAlignFinderEvidence } from "./alignfinder-evidence";
import { corridorDesignSchema } from "./corridor-types";
import { buildCorridor } from "./corridor-geometry";
import { routeGround, sampleFormation } from "./route-optioneering";

const control=z.strictObject({longitude:z.number().min(-180).max(180),latitude:z.number().min(-85).max(85),xMm:z.number(),yMm:z.number()});
export const alignFinderNativeSchema=z.strictObject({
  evidenceJson:z.string().max(20_000_000),controls:z.tuple([control,control,control]),
  datumOffsetMm:z.number(),toleranceMm:z.number().min(10).max(2000),
  widthMm:z.number().min(1000).max(30000),depthMm:z.number().min(50).max(2000),
  maxGradePct:z.number().min(.1).max(20),groundIds:z.array(z.string()).min(1).max(12)
});
export type AlignFinderNativeStudy=z.infer<typeof alignFinderNativeSchema>;
/** Explicit local similarity fit, using two control points and an independent
 * third check. Intended only for a small concept site; not an EPSG transform. */
export function alignFinderNative(model:ModelState, input:unknown) {
  const cfg=alignFinderNativeSchema.parse(input),evidence=readAlignFinderEvidence(cfg.evidenceJson);
  if(evidence.strategic||!evidence.grade_feasible)throw Error("Strategic or unresolved AlignFinder output cannot become native geometry.");
  const preset=evidence.preset??evidence.assumptions?.preset;
  if(preset==="rail"||preset==="hsr")throw Error("Railway concepts cannot be transferred to a native road corridor.");
  const [a,b,c]=cfg.controls,rad=Math.PI/180,earth=6371008800;
  const local=(lon:number,lat:number)=>({x:(lon-a.longitude)*rad*earth*Math.cos(a.latitude*rad),y:(lat-a.latitude)*rad*earth});
  const v=local(b.longitude,b.latitude),den=v.x*v.x+v.y*v.y;
  if(den<1000000)throw Error("Control baseline must exceed one metre.");
  const dx=b.xMm-a.xMm,dy=b.yMm-a.yMm,real=(dx*v.x+dy*v.y)/den,imag=(dy*v.x-dx*v.y)/den,scale=Math.hypot(real,imag);
  if(scale<.95||scale>1.05)throw Error("Geographic control scale is inconsistent with local millimetres.");
  const transform=(lon:number,lat:number)=>{const p=local(lon,lat);if(Math.hypot(p.x,p.y)>20000000)throw Error("Control transfer exceeds 20 km local study limit.");
    return {xMm:a.xMm+real*p.x-imag*p.y,yMm:a.yMm+imag*p.x+real*p.y};};
  const check=transform(c.longitude,c.latitude),cv=local(c.longitude,c.latitude);
  if(Math.abs(v.x*cv.y-v.y*cv.x)/Math.sqrt(den)<1000)throw Error("Independent control must be at least one metre off the control baseline.");
  const errorMm=Math.hypot(check.xMm-c.xMm,check.yMm-c.yMm);
  if(errorMm>cfg.toleranceMm)throw Error("Independent coordinate control failed: "+Math.round(errorMm)+" mm.");
  if(evidence.alignment.length>500)throw Error("Export a local alignment with at most 500 sampled points; do not discard geometry silently.");
  const alignment=evidence.alignment.map(([lon,lat])=>transform(lon,lat));
  let station=0;
  const profile=evidence.alignment.map((p,i)=>{
    const here=alignment[i],prev=alignment[i-1];if(!here)throw Error("Missing transformed coordinate.");
    if(prev){const run=Math.hypot(here.xMm-prev.xMm,here.yMm-prev.yMm);if(run<1)throw Error("Duplicate plan coordinates.");station+=run;
      const prior=evidence.alignment[i-1];if(!prior||Math.abs((p[2]-prior[2])*1000)/run>cfg.maxGradePct/100+1e-8)throw Error("Imported grade exceeds the selected limit.");}
    return {stationMm:station,elevationMm:p[2]*1000+cfg.datumOffsetMm};
  });
  const design=corridorDesignSchema.parse({name:"AlignFinder transferred concept",startStationMm:0,alignment,profile,intervalMm:1000,template:[{offsetMm:-cfg.widthMm/2,deltaMm:0},{offsetMm:0,deltaMm:0},{offsetMm:cfg.widthMm/2,deltaMm:0}],depthMm:cfg.depthMm});
  const geometry=buildCorridor(design);
  const quantities=sampleFormation(geometry,routeGround(model,cfg.groundIds),cfg.depthMm);
  return {design,errorMm,scale,lengthM:geometry.lengthMm/1000,...quantities,sourceLengthM:evidence.length_m,
    qualification:"Sampled concept polyline, explicit local control transfer and elevation offset; no circular or transition fitting."};
}

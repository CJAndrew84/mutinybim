// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { GeographicStudy, GeographicRoute } from "./geographic-optioneering";
import { contextCategories, type GeographicCrossingFeature } from "./geographic-context";

export const geographicPalette=["#78838a","#8d9957","#286441","#98918c","#247caa","#1eac77","#958c9d","#c782b9","#b45b49","#dbad52","#66616a","#8b71d1","#edcf35"] as const;
export const geographicPriority=[12,11,10,8,9,7,5,4,3,6,2,1,0];
export const contextOverlaySchema=z.object({mask:z.array(z.number().int().min(0).max(8191)).max(60000),source:z.string().max(2000)});
export type ContextOverlay=z.infer<typeof contextOverlaySchema>&{crossings?:GeographicCrossingFeature[]};
export const contextPolicySchema=z.array(z.object({weight:z.number().min(1).max(100),exclude:z.boolean()})).length(contextCategories.length);
export type ContextPolicy=z.infer<typeof contextPolicySchema>;
export const defaultContextPolicy=():ContextPolicy=>[1.2,1,2.1,8,4,6,2.5,8,6,7,2.5,3,8].map(weight=>({weight,exclude:false}));
export type ContextScreen={overlay?:ContextOverlay;policy:ContextPolicy;blockedCells:number};
export function geographicCellMask(s:GeographicStudy,i:number,overlay?:ContextOverlay){return (s.data.masks[i]??0)|(1<<(s.data.land[i]??0))|(overlay?.mask[i]??0);}
export function geographicCellCounts(s:GeographicStudy,overlay?:ContextOverlay){const counts=contextCategories.map(()=>0);for(let i=0;i<s.g.n;i++){const m=geographicCellMask(s,i,overlay);for(let k=0;k<counts.length;k++)if(m&(1<<k))counts[k]!++;}return counts;}
/** The same grid is screened by the shared AlignFinder horizontal search and
 * its exact supercover / curve safety checks. Overlaps use the strongest rule;
 * a hard exclusion is never overridden by another class or by a tie-in. */
export function applyGeographicPolicy(s:GeographicStudy,raw:ContextPolicy,overlay?:ContextOverlay){
  const policy=contextPolicySchema.parse(raw);
  if(overlay){contextOverlaySchema.parse(overlay);if(overlay.mask.length!==s.g.n)throw Error("Context does not match the study grid.");}
  const g=s.g,weights=new Float32Array(g.n);
  g.blocked.fill(0);g.screenFactors=weights;
  s.cfg.factors=policy.slice(0,7).map(r=>r.weight);
  let blockedCells=0;
  const development=(1<<3)|(1<<7)|(1<<8)|(1<<9);
  for(let i=0;i<g.n;i++){
    const mask=geographicCellMask(s,i,overlay);let cost=1,blocked=s.avoidBuilt&&!!(mask&development);
    for(let c=0;c<policy.length;c++)if(mask&(1<<c)){cost=Math.max(cost,policy[c]!.weight);blocked||=policy[c]!.exclude;}
    weights[i]=cost;
    if(blocked){g.blocked[i]=1;blockedCells++;}
  }
  if(!s.strategic&&overlay?.crossings?.length){g.crossingFeatures=overlay.crossings;s.cfg.crossings={mode:"local",optimize:true,weight:1};}
  else{delete g.crossingFeatures;delete s.cfg.crossings;}
  s.screen={overlay,policy,blockedCells};
  return s.screen;
}
export function validateGeographicControls(s:GeographicStudy){
  const nodes=[s.a,...(s.cfg.via??[]),s.b];
  for(const [i,p] of nodes.entries()){const index=s.g.index(p);if(index<0||s.g.blocked[index])throw Error((i===0?"Start":i===nodes.length-1?"Finish":"Mandatory node "+i)+" is in an excluded cell. Change the exclusion or study control; it will not be silently relaxed.");}
}
export function geographicRouteAnalysis(s:GeographicStudy,r:GeographicRoute){
  const exposure=contextCategories.map(()=>0);let weightedM=0,excludedM=0;
  for(let j=1;j<r.stations.length;j++){
    const a=r.stations[j-1]!,b=r.stations[j]!,distance=Math.hypot(b.p[0]-a.p[0],b.p[1]-a.p[1]),n=Math.max(1,Math.ceil(distance/(s.g.step/2)));
    for(let k=0;k<n;k++){const t=(k+.5)/n,i=s.g.index([a.p[0]+(b.p[0]-a.p[0])*t,a.p[1]+(b.p[1]-a.p[1])*t]);if(i<0)continue;const m=geographicCellMask(s,i,s.screen?.overlay);for(let c=0;c<exposure.length;c++)if(m&(1<<c))exposure[c]!+=distance/n;weightedM+=(s.g.screenFactors?.[i]??1)*distance/n;if(s.g.blocked[i])excludedM+=distance/n;}
  }
  return {exposureM:exposure,weightedM,excludedM,cutProxyM3:r.cut*(s.cfg.width??0),fillProxyM3:r.fill*(s.cfg.width??0)};
}

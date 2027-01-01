// SPDX-License-Identifier: Apache-2.0
import type { GeographicStudy } from "@permitzip/bim-pack-civil/ui";
let sourceLoading:Promise<void>|undefined;
function loadSource(){
  return sourceLoading??=(async()=>{
    for(const filename of ["runtime.js","range-reader.js","cloud.js"]){
      await new Promise<void>((resolve,reject)=>{const s=document.createElement("script");s.src="/alignfinder/"+filename;s.onload=()=>resolve();s.onerror=()=>reject(Error("Could not load the shared AlignFinder mapping module."));document.head.append(s);});
    }
  })().catch(e=>{sourceLoading=undefined;throw e;});
}
export async function mappedSource(study:GeographicStudy,progress:(s:string)=>void){
  await loadSource();
  const cloud=(window as unknown as {CloudSource?:{fetchStudy:(b:number[],progress:(s:string)=>void,opts:{raster:boolean;transferMiB:number})=>Promise<unknown>}}).CloudSource;
  if(!cloud)throw Error("Shared mapping module unavailable.");
  const g=study.g,a=study.p.ll([g.minX-g.step/2,g.minY-g.step/2]),b=study.p.ll([g.minX+(g.w-.5)*g.step,g.minY+(g.h-.5)*g.step]);
  return cloud.fetchStudy([a[1],a[0],b[1],b[0]],progress,{raster:true,transferMiB:80});
}

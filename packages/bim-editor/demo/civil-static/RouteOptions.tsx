// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { Button, Input, NativeSelect, Textarea } from "@permitzip/bim-ui";
import { corridorCommand, generateRouteOptions, routeGroundOptions, type RouteCandidate } from "@permitzip/bim-pack-civil/ui";
import { executeCommand, type ModelState, type SavedVersion } from "@permitzip/bim-kernel";
import { exactLocalVersion } from "./scenario-history";
import type { openLocal } from "./store";

type Session = Awaited<ReturnType<typeof openLocal>>;
const mm=(text:string)=>{const items=text.trim().split(/[ ,]+/).map(Number);if(items.length!==2||items.some(n=>!Number.isFinite(n)))throw Error("Enter an easting and northing in metres, separated by a comma.");const [x,y]=items;if(x===undefined||y===undefined)throw Error("Missing coordinate.");return {x:x*1000,y:y*1000};};
const fmt=(n:number|null)=>n===null?"Not measured":n.toLocaleString("en-GB",{maximumFractionDigits:2});
function RoutePlan({candidates}:{candidates:readonly RouteCandidate[]}) {
  const pts=candidates.flatMap(c=>c.points);
  if(!pts.length)return null;
  const minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>-p.y)),maxY=Math.max(...pts.map(p=>-p.y));
  const pad=Math.max(5000,(maxX-minX)*.05,(maxY-minY)*.05);
  return <figure className="rounded border border-(--mutiny-border) p-2"><figcaption className="text-xs">Concept search paths · same scale and model origin (before native curve fitting)</figcaption>
    <svg role="img" aria-label="Route candidate plan comparison" className="h-40 w-full" viewBox={[minX-pad,minY-pad,maxX-minX+2*pad,maxY-minY+2*pad].join(" ")}>
      {candidates.map((c,i)=><polyline key={c.name} points={c.points.map(p=>p.x+","+(-p.y)).join(" ")} stroke={i===0?"var(--mutiny-accent)":i===1?"var(--mutiny-muted)":"var(--mutiny-fg)"} strokeDasharray={i===1?"6 3":i===2?"2 3":undefined} strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/>)}
    </svg><div className="flex flex-wrap gap-4 text-xs">{candidates.map((c,i)=><span key={c.name}>{i===0?"━━━━":i===1?"– – –":"·····"} {c.name}</span>)}</div></figure>;
}
export function RouteOptions({session,pin,userId,busy,run,refresh}:{session:Session,pin:SavedVersion|undefined,userId:string,busy:boolean,run:(task:()=>Promise<void>)=>Promise<void>,refresh:()=>Promise<void>}) {
  const isR08=session.model.modelId==="mill-lane-proposed";
  const [start,setStart]=useState(isR08?"-95, -50":"");
  const [finish,setFinish]=useState(isR08?"95, -50":"");
  const [via,setVia]=useState("");
  const [rectangles,setRectangles]=useState(isR08?"-15,-55,15,-45,exclude":"");
  const [step,setStep]=useState("5");
  const [radius,setRadius]=useState("5");
  const [grade,setGrade]=useState("6");
  const [margin,setMargin]=useState("20");
  const [width,setWidth]=useState("6");
  const [depth,setDepth]=useState(".35");
  const [ground,setGround]=useState<string[]>([]);
  const [selectedLevel,setSelectedLevel]=useState("");
  const [candidates,setCandidates]=useState<readonly RouteCandidate[]>([]);
  const [resultBase,setResultBase]=useState("");
  const [source,setSource]=useState<ModelState>();
  const [created,setCreated]=useState<string[]>([]);
  const [notice,setNotice]=useState("");
  const available=routeGroundOptions(source??session.model);
  const clear=()=>{setCandidates([]);setResultBase("");setNotice("");setCreated([]);};
  async function generate(){
    clear();
    if(!pin)throw Error("Save and select a frozen Main version before searching.");
    const {snapshot}=await exactLocalVersion(session.host,pin,session.model.modelId);setSource(snapshot);
    const nums=(s:string)=>{if(!s.trim())throw Error("Enter a number for every route parameter.");return Number(s)*1000;};
    const constraints=rectangles.split("\n").filter(s=>s.trim()).map(s=>{
      const values=s.split(",").map(t=>t.trim());if(values.length!==5)throw Error("Each constraint needs min E, min N, max E, max N, and exclude or a weight.");
      const [a,b,c,d,w]=values;return {min:mm(a+","+b),max:mm(c+","+d),exclude:w==="exclude",weight:w==="exclude"?1:Number(w)};
    });
    const groundIds=ground.length?ground:routeGroundOptions(snapshot).map(g=>g.id);
    const result=generateRouteOptions(snapshot,{start:mm(start),finish:mm(finish),via:via.split("\n").filter(s=>s.trim()).map(mm),constraints,stepMm:nums(step),marginMm:nums(margin),radiusMm:nums(radius),gradePct:Number(grade),widthMm:nums(width),depthMm:nums(depth),groundIds});
    setCandidates(result);setResultBase(pin.versionId);setNotice(result.length?"Search complete. Only fitted candidates can become native corridor options.":"No safe route found on the selected terrain and constraints.");
  }
  async function create(candidate:RouteCandidate){
    if(!pin||resultBase!==pin.versionId||!candidate.design||!source)throw Error("Regenerate candidates from the selected frozen Main version.");
    const design=candidate.design;
    const levelId=selectedLevel||Object.values(source.elements).find(e=>e.kind==="level")?.id;
    if(!levelId||source.elements[levelId]?.kind!=="level")throw Error("Choose a valid project level.");
    await session.drain();
    // Verify the entire native command on the frozen model before creating a durable branch.
    const id="route-option-"+crypto.randomUUID();
    const command=corridorCommand(id,levelId,design);
    const checked=executeCommand(source,command);if(!checked.ok)throw Error(checked.error.message);
    const branch=await session.host.registry.create({baseModelId:source.modelId,baseRevision:pin.revision,name:"AlignFinder "+candidate.name+" "+id.slice(-8),createdBy:userId});
    const line=await session.host.open(branch.modelId);if(!line)throw Error("Could not open the new native branch.");
    const result=await line.sequencer.submit({actor:{id:userId,name:"Local designer",kind:"human"},baseRevision:pin.revision,idempotencyKey:id,command});
    if(result.status!=="committed")throw Error("Native branch was created, but the corridor command was refused. Inspect the branch: "+JSON.stringify(result));
    const head=await line.store.head();
    await session.host.registry.saveVersion({modelId:branch.modelId,revision:head.revision,name:candidate.name+" concept corridor",savedBy:userId});
    await session.drain();setCreated(old=>[...old,candidate.name]);setNotice("Saved isolated branch "+branch.name+". Select its saved version in the scenario manager.");await refresh();
  }
  const fields:[string,string,(s:string)=>void][]=[["Start E, N (m)",start,setStart],["Finish E, N (m)",finish,setFinish],["Grid step (m)",step,setStep],["Search margin (m)",margin,setMargin],["Minimum radius (m)",radius,setRadius],["Maximum grade (%)",grade,setGrade],["Pavement width (m)",width,setWidth],["Formation depth (m)",depth,setDepth]];
  return <section className="grid gap-2 rounded-md border border-(--mutiny-border) p-3 text-sm">
    <h3 className="font-semibold">AlignFinder · native route optioneering</h3>
    <p className="text-xs text-muted-foreground">Search existing model terrain in local engineering coordinates. Three weighted searches screen alternate routes; fitted candidates use the native corridor geometry engine. Concept only, not surveyed tie-ins or verified highway standards.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{fields.map(([label,value,set])=><label key={label} className="grid gap-1 text-xs">{label}<Input disabled={busy} value={value} onChange={e=>{set(e.target.value);clear();}}/></label>)}</div>
    <label className="grid gap-1">Mandatory nodes (E, N metres; one per line)<Textarea disabled={busy} value={via} onChange={e=>{setVia(e.target.value);clear();}}/></label>
    <label className="grid gap-1">Constraint rectangles (min E, min N, max E, max N, exclude or weight 1–100; one per line)<Textarea disabled={busy} value={rectangles} onChange={e=>{setRectangles(e.target.value);clear();}}/></label>
    <fieldset><legend>Source ground TINs (all if none specifically selected)</legend><div className="flex flex-wrap gap-2">{available.map(g=><label key={g.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ground.includes(g.id)} disabled={busy} onChange={e=>{setGround(old=>e.target.checked?[...old,g.id]:old.filter(id=>id!==g.id));clear();}}/>{g.name}</label>)}</div></fieldset>
    <Button disabled={busy||!pin||!available.length} onClick={()=>void run(generate)}>Generate route alternatives</Button>
    {notice&&<p role="status">{notice}</p>}
    {candidates.length>0&&resultBase===pin?.versionId&&<>
      <RoutePlan candidates={candidates}/>
      <label className="grid gap-1">Corridor level<NativeSelect value={selectedLevel} onChange={e=>setSelectedLevel(e.target.value)} disabled={busy}><option value="">First project level</option>{Object.values(source?.elements??{}).filter(e=>e.kind==="level").map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</NativeSelect></label>
      <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Candidate</th><th>Length (m)</th><th>Cut (m³)</th><th>Fill (m³)</th><th>Constraints crossed</th><th>Screen</th><th>Native option</th></tr></thead><tbody>
        {candidates.map(c=><tr className="border-t border-(--mutiny-border)" key={c.name}><td className="p-2">{c.name}</td><td>{fmt(c.lengthM)}</td><td>{fmt(c.cutM3)}</td><td>{fmt(c.fillM3)}</td><td>{c.crossings}</td><td>{c.issues.join("; ")||"Fitted — concept"}</td><td><Button size="sm" disabled={busy||!c.design||created.includes(c.name)} onClick={()=>void run(()=>create(c))}>{created.includes(c.name)?"Created":"Create isolated branch"}</Button></td></tr>)}
      </tbody></table></div>
      <p className="text-xs text-muted-foreground">Cut/fill is a sampled formation-only estimate, without batters, structures or shrink/swell. Crossings count user-defined weighted rectangles, not verified rail/utility crossings.</p>
    </>}
  </section>;
}

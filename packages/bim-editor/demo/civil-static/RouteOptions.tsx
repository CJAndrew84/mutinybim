// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { Button, Input, NativeSelect, Textarea } from "@permitzip/bim-ui";
import { alignFinderBenchmarks, type AlignFinderBenchmark, alignFinderNative, readAlignFinderEvidence, corridorCommand, generateRouteOptions, routeGroundOptions, type RouteCandidate } from "@permitzip/bim-pack-civil/ui";
import { executeCommand, withUpgradePolicy, type ModelState, type SavedVersion } from "@permitzip/bim-kernel";
import { serverProtocol, peerHas } from "@permitzip/bim-sync";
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
export type RouteBenchmarkRequest = {id:AlignFinderBenchmark["id"];sequence:number};
type RouteOptionsProps = {
  session:Session; pin:SavedVersion|undefined; userId:string; busy:boolean;
  run:(task:()=>Promise<void>)=>Promise<void>; refresh:()=>Promise<void>;
  benchmarkRequest?:RouteBenchmarkRequest|undefined;
};
export function RouteOptions({session,pin,userId,busy,run,refresh,benchmarkRequest}:RouteOptionsProps) {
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
  const [optimise,setOptimise]=useState(true);
  const [spacing,setSpacing]=useState("15"),[curve,setCurve]=useState("8"),[departure,setDeparture]=useState("8");
  const [startLevel,setStartLevel]=useState(""),[finishLevel,setFinishLevel]=useState("");
  const [crossings,setCrossings]=useState("");
  const [ground,setGround]=useState<string[]>([]);
  const [selectedLevel,setSelectedLevel]=useState("");
  const [candidates,setCandidates]=useState<readonly RouteCandidate[]>([]);
  const [resultBase,setResultBase]=useState("");
  const [source,setSource]=useState<ModelState>();
  const [created,setCreated]=useState<string[]>([]);
  const [notice,setNotice]=useState("");
  const [external,setExternal]=useState(""),[controls,setControls]=useState(""),[datum,setDatum]=useState(""),[tolerance,setTolerance]=useState("0.1");
  const [fileName,setFileName]=useState("");
  const [workbench,setWorkbench]=useState(false);
  const frame=useRef<HTMLIFrameElement>(null);
  const details=useRef<HTMLDetailsElement>(null);
  const [study,setStudy]=useState<RouteBenchmarkRequest>();
  useEffect(()=>{
    if(!benchmarkRequest)return;
    setStudy(benchmarkRequest);setWorkbench(true);
    if(details.current){details.current.open=true;details.current.scrollIntoView({block:"start"});}
  },[benchmarkRequest]);
  const selectedStudy=study?alignFinderBenchmarks.get(study.id):undefined;
  useEffect(()=>{
    const receive=(event:MessageEvent<unknown>)=>{
      if(busy||event.origin!==window.location.origin||event.source!==frame.current?.contentWindow)return;
      const data=event.data;
      if(!data||typeof data!=="object"||!("type" in data)||data.type!=="mutinybim.alignfinder.candidate.v1"||!("evidenceJson" in data)||typeof data.evidenceJson!=="string")return;
      try {
        const evidence=readAlignFinderEvidence(data.evidenceJson);
        if(evidence.strategic||!evidence.grade_feasible)throw Error("Select a grade-feasible local option, not a strategic envelope.");
        if(evidence.preset==="rail"||evidence.preset==="hsr")throw Error("Railway studies remain concept evidence; native road transfer is not supported.");
        setExternal(data.evidenceJson);setFileName("Selected in the integrated AlignFinder workbench");
        setCandidates([]);setResultBase("");setCreated([]);
        setNotice("Concept received. Enter independent coordinate controls and elevation datum, then preview the native transfer.");
      } catch(error) {setNotice(error instanceof Error?error.message:"Invalid concept evidence.");}
    };
    window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);
  },[busy]);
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
    const crossingFeatures=crossings.split("\n").filter(s=>s.trim()).map((line,i)=>{
      const values=line.split(",").map(s=>s.trim());
      if(values.length!==9)throw Error("Each crossing requires kind, min E/N, max E/N, level, clearance, deck depth, direction.");
      const [kind,a,b,c,d,level,clearance,deck,direction]=values;
      return {id:"crossing-"+(i+1),kind,min:mm(a+","+b),max:mm(c+","+d),levelMm:nums(level??""),clearanceMm:nums(clearance??""),deckMm:nums(deck??""),direction};
    });
    const result=generateRouteOptions(snapshot,{start:mm(start),finish:mm(finish),via:via.split("\n").filter(s=>s.trim()).map(mm),constraints,stepMm:nums(step),marginMm:nums(margin),radiusMm:nums(radius),gradePct:Number(grade),widthMm:nums(width),depthMm:nums(depth),groundIds,...(optimise?{vertical:{knotSpacingMm:nums(spacing),minCurveMm:nums(curve),maxDepartureMm:nums(departure),
      ...(startLevel.trim()?{startLevelMm:nums(startLevel)}:{}),...(finishLevel.trim()?{finishLevelMm:nums(finishLevel)}:{}),crossings:crossingFeatures}}:{})});
    setCandidates(result);setResultBase(pin.versionId);setNotice(result.length?"Search complete. Only fitted candidates can become native corridor options.":"No safe route found on the selected terrain and constraints.");
  }
  async function transfer(){
    clear();if(!pin)throw Error("Select a saved Main version.");
    if(!datum.trim())throw Error("Enter an explicit elevation datum offset (zero if the datums agree).");
    const {snapshot}=await exactLocalVersion(session.host,pin,session.model.modelId);
    const points=controls.trim().split("\n").map(line=>{
      const v=line.split(",").map(x=>x.trim());
      if(v.length!==4||v.some(x=>!x||!Number.isFinite(Number(x))))throw Error("Each control needs longitude, latitude, local E and N in metres.");
      return {longitude:Number(v[0]),latitude:Number(v[1]),xMm:Number(v[2])*1000,yMm:Number(v[3])*1000};
    });
    const imported=alignFinderNative(snapshot,{evidenceJson:external,controls:points,datumOffsetMm:Number(datum)*1000,toleranceMm:Number(tolerance)*1000,widthMm:Number(width)*1000,depthMm:Number(depth)*1000,maxGradePct:Number(grade),groundIds:ground.length?ground:routeGroundOptions(snapshot).map(g=>g.id)});
    setSource(snapshot);setCandidates([{name:"Transferred AlignFinder concept",points:imported.design.alignment.map(p=>({x:p.xMm,y:p.yMm})),score:0,lengthM:imported.lengthM,design:imported.design,cutM3:imported.cutM3,fillM3:imported.fillM3,crossings:0,issues:[imported.qualification]}]);setResultBase(pin.versionId);
    setNotice("Independent coordinate check: "+fmt(imported.errorMm)+" mm. Review the sampled polyline before creating a branch.");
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
    const checked=withUpgradePolicy(feature=>peerHas(serverProtocol(),feature),()=>executeCommand(source,command));if(!checked.ok)throw Error(checked.error.message);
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
    <label className="flex items-center gap-2"><input type="checkbox" checked={optimise} disabled={busy} onChange={e=>{setOptimise(e.target.checked);clear();}}/> Optimise vertical profile and crossing clearances</label>
    {optimise&&<><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{([["PVI spacing (m)",spacing,setSpacing],["Minimum vertical curve (m)",curve,setCurve],["Maximum departure from terrain (m)",departure,setDeparture],["Start level (m, blank uses terrain)",startLevel,setStartLevel],["Finish level (m, blank uses terrain)",finishLevel,setFinishLevel]] as [string,string,(s:string)=>void][]).map(([label,value,set])=><label key={label} className="grid gap-1 text-xs">{label}<Input disabled={busy} value={value} onChange={e=>{set(e.target.value);clear();}}/></label>)}</div>
    <label className="grid gap-1 text-xs">Crossing footprints: kind (road/rail/water/utility/other), min E, min N, max E, max N, feature level, clearance, deck depth (m), over/under/auto<Textarea disabled={busy} value={crossings} onChange={e=>{setCrossings(e.target.value);clear();}}/></label></>}
    <fieldset><legend>Source ground TINs (all if none specifically selected)</legend><div className="flex flex-wrap gap-2">{available.map(g=><label key={g.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ground.includes(g.id)} disabled={busy} onChange={e=>{setGround(old=>e.target.checked?[...old,g.id]:old.filter(id=>id!==g.id));clear();}}/>{g.name}</label>)}</div></fieldset>
    <Button disabled={busy||!pin||!available.length} onClick={()=>void run(generate)}>Generate route alternatives</Button>
    <details ref={details} className="border border-(--mutiny-border) rounded p-2"><summary>Integrated AlignFinder workbench and native transfer</summary>
      <p className="my-2 text-xs">The complete AlignFinder specialist interface runs here using the same shared routing engine as Civil. Use geographic data, crossing assessment, AGS, ground intelligence, cost and carbon catalogues, and strategic staging. Send a selected local concept directly to Civil; independent control points and datum are required before native promotion.</p>
      <Button onClick={()=>{setWorkbench(open=>!open);setStudy(undefined);}}>{workbench?"Close AlignFinder workbench":"Open AlignFinder workbench"}</Button>
      {workbench&&selectedStudy&&<p className="my-2 font-medium">{selectedStudy.label} · {selectedStudy.description}</p>}
      {workbench&&<iframe key={study?study.id+":"+study.sequence:"general"} ref={frame} src={"/alignfinder/index.html?embedded=1"+(study?"&benchmark="+study.id:"")} title="Integrated AlignFinder optioneering workbench" className="my-2 h-[75vh] min-h-[480px] w-full rounded border border-(--mutiny-border)" allow="fullscreen"/>}
      <p className="text-xs">Alternatively import an existing Geometry JSON file.</p>
      <Input type="file" accept=".json,application/json" disabled={busy} aria-label="AlignFinder geometry JSON" onChange={e=>{const file=e.target.files?.[0];if(file)void run(async()=>{if(file.size>20000000)throw Error("Geometry exceeds 20 MB.");setExternal(await file.text());setFileName(file.name);clear();});}}/>
      {fileName&&<p className="text-xs">{fileName}</p>}
      <label className="grid gap-1 text-xs">Three control points: longitude, latitude, local E, local N (metres); two fit and third checks<Textarea value={controls} disabled={busy} onChange={e=>{setControls(e.target.value);clear();}}/></label>
      <div className="grid grid-cols-2 gap-2"><label className="grid text-xs">Elevation offset (m)<Input value={datum} disabled={busy} onChange={e=>{setDatum(e.target.value);clear();}}/></label><label className="grid text-xs">Check tolerance (m)<Input value={tolerance} disabled={busy} onChange={e=>{setTolerance(e.target.value);clear();}}/></label></div>
      <Button variant="outline" disabled={busy||!external||!pin} onClick={()=>void run(transfer)}>Validate and preview native concept</Button>
    </details>
    {notice&&<p role="status">{notice}</p>}
    {candidates.length>0&&resultBase===pin?.versionId&&<>
      <RoutePlan candidates={candidates}/>
      <label className="grid gap-1">Corridor level<NativeSelect value={selectedLevel} onChange={e=>setSelectedLevel(e.target.value)} disabled={busy}><option value="">First project level</option>{Object.values(source?.elements??{}).filter(e=>e.kind==="level").map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</NativeSelect></label>
      <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Candidate</th><th>Length (m)</th><th>Cut (m³)</th><th>Fill (m³)</th><th>Constraints crossed</th><th>Screen</th><th>Native option</th></tr></thead><tbody>
        {candidates.map(c=><tr className="border-t border-(--mutiny-border)" key={c.name}><td className="p-2">{c.name}</td><td>{fmt(c.lengthM)}</td><td>{fmt(c.cutM3)}</td><td>{fmt(c.fillM3)}</td><td>{c.crossings}</td><td>{c.issues.join("; ")||"Fitted — concept"}{c.crossingAudit?.map(a=><div key={a.id}>{a.kind} {a.direction}: {fmt(a.minimumClearanceMm/1000)} m / {fmt(a.requiredMm/1000)} m required</div>)}</td><td><Button size="sm" disabled={busy||!c.design||created.includes(c.name)} onClick={()=>void run(()=>create(c))}>{created.includes(c.name)?"Created":"Create isolated branch"}</Button></td></tr>)}
      </tbody></table></div>
      <p className="text-xs text-muted-foreground">Cut/fill is a sampled formation-only estimate, without batters, structures or shrink/swell. Crossing counts refer to weighted rectangles. Clearance results screen user-supplied feature levels across sampled road sections; they do not design bridges or culverts.</p>
    </>}
  </section>;
}

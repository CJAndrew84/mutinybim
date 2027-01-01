// SPDX-License-Identifier: Apache-2.0
import { Component, useState, type ReactNode } from 'react'
import { Layers } from 'lucide-react'
import { z } from 'zod'
import { Button, Input, NativeSelect } from '@permitzip/bim-ui'
import { type BranchRef, type SavedVersion, type ModelState } from '@permitzip/bim-kernel'
import { readAlignFinderEvidence, readAlignFinderEstimate, type GeographicStudy, type GeographicRoute, type AlignFinderEvidence, type AlignFinderEstimate } from '@permitzip/bim-pack-civil/ui'
import { previewRegisteredScenario as previewDesignScenario } from '@permitzip/bim-sync'
import type { EditorIfcExportPort } from '@permitzip/bim-editor-host'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../src/ui/dialog'
import { withBranch } from '../../src/contracts/building-model/branch-href'
import { createGeographicWorkspace, type openLocal } from './store'
import { geographicProject, GEOGRAPHIC_COMPARISON } from './geographic-project'
import { exactLocalVersion, localScenarioOption } from './scenario-history'
import { scenarioMetrics } from './scenario-metrics'
import { RouteOptions } from './RouteOptions'
import { workspaceBuildings } from './osm-storage'
import { GeographicOptions } from './GeographicOptions'
import { ScenarioMeshes } from './ScenarioMeshes'
import { ScenarioPlans } from './ScenarioPlans'
import { bindPinnedPacks } from '@permitzip/bim-editor/contracts/building-model/installed-packs'
import { appliedIfc } from './applied-ifc'

type Session = Awaited<ReturnType<typeof openLocal>>
type Choice = { branch: BranchRef, version: SavedVersion }
type Comparison = { name: string, model: ModelState, metrics: ReturnType<typeof scenarioMetrics> }
const scenarioSchema = z.array(z.strictObject({
  name: z.string().min(1).max(160), base: z.string().min(1),
  picked: z.record(z.string(), z.string().max(160)), rationale: z.string().max(4000),
  preferred:z.string().max(400).optional(), rates:z.object({source:z.string().max(400),cost:z.string().max(40),carbon:z.string().max(40),cut:z.string().max(40).optional(),fill:z.string().max(40).optional(),earthCarbon:z.string().max(40).optional(),production:z.string().max(40).optional()}).optional(),
  cde:z.object({project:z.string().max(160),activity:z.string().max(160)}).optional(),
})).max(40)
type SavedScenario = z.infer<typeof scenarioSchema>[number]
const fmt = (value: number | null) => value === null ? 'Not measured' : value.toLocaleString('en-GB', { maximumFractionDigits: 2 })
const msg = (e: unknown) => e instanceof Error ? e.message : 'Could not review options.'
const download = (data: string, name: string) => {
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}

type DesignOptionsProps = {
  session: Session, branchId: string | null, userId: string, locked: boolean, ifcExport: EditorIfcExportPort
}

/** Keep a failure inside the optional workspace tool from unmounting the model editor. */
class DesignOptionsBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  override state: { message: string | null } = { message: null }
  static getDerivedStateFromError(error: unknown) { return { message: msg(error) } }
  override render() {
    if (this.state.message !== null) return <div className="flex shrink-0 items-center gap-1">
      <span role="alert" className="sr-only">Design Options failed: {this.state.message}. Your model remains open.</span>
      <Button size="sm" variant="outline" onClick={() => this.setState({ message: null })} title={this.state.message}>Retry design options</Button>
    </div>
    return this.props.children
  }
}

export function DesignOptions(props: DesignOptionsProps) {
  return <DesignOptionsBoundary><DesignOptionsPanel {...props} /></DesignOptionsBoundary>
}

function DesignOptionsPanel({ session, branchId, userId, locked, ifcExport }: DesignOptionsProps) {
  const { host, model } = session
  const baseId = model.modelId
  const [open, setOpen] = useState(false)
  const [geographicTransfer,setGeographicTransfer]=useState<{json:string;sequence:number}>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [branches, setBranches] = useState<readonly BranchRef[]>([])
  const [bases, setBases] = useState<readonly SavedVersion[]>([])
  const [choices, setChoices] = useState<readonly Choice[]>([])
  const [base, setBase] = useState('')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [rationale, setRationale] = useState('')
  const [rows, setRows] = useState<readonly Comparison[]>([])
  const [preview, setPreview] = useState<ReturnType<typeof previewDesignScenario>>()
  const [preferred,setPreferred]=useState('')
  const [costRate,setCostRate]=useState('')
  const [carbonRate,setCarbonRate]=useState('')
  const [rateSource,setRateSource]=useState('')
  const [cutRate,setCutRate]=useState(''),[fillRate,setFillRate]=useState(''),[earthCarbonRate,setEarthCarbonRate]=useState(''),[production,setProduction]=useState('')
  const [cdeProject,setCdeProject]=useState(''),[programmeActivity,setProgrammeActivity]=useState('')
  const earth=(r:Comparison)=>r.metrics.formationCutM3===null||r.metrics.formationFillM3===null?null:r.metrics.formationCutM3+r.metrics.formationFillM3
  const rateRecord=()=>({source:rateSource,cost:costRate,carbon:carbonRate,cut:cutRate,fill:fillRate,earthCarbon:earthCarbonRate,production})
  const cdeRecord=()=>({project:cdeProject,activity:programmeActivity})
  const rate=(value:string)=>value.trim()&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null
  const estimate=(quantity:number|null,unit:string)=>{const value=rate(unit);return quantity===null||!rateSource.trim()||value===null?null:quantity*value}
  const [studyName, setStudyName] = useState('')
  const [saved, setSaved] = useState<readonly SavedScenario[]>([])
  const [estimates, setEstimates] = useState<AlignFinderEstimate>()
  const storageKey = 'mutiny-scenarios-v1:' + session.slot
  const [evidence, setEvidence] = useState<readonly AlignFinderEvidence[]>(()=>{try {return session.geographicEvidence.map(readAlignFinderEvidence);}catch{return [];}})
  async function openGeographicWorkspace(study:GeographicStudy,routes:readonly GeographicRoute[]){
    await session.drain();
    const result=await geographicProject(study,routes,crypto.randomUUID(),userId);
    const slot=await createGeographicWorkspace(result.host,result.branches.map(b=>b.evidence));
    if(study.buildingSource)await workspaceBuildings(slot,study.buildingSource);
    if(study.screen?.overlay)localStorage.setItem("mutiny-geographic-context-v2:"+slot,JSON.stringify({mask:study.screen.overlay.mask,source:study.screen.overlay.source}));
    if(study.screen)localStorage.setItem("mutiny-geographic-policy-v1:"+slot,JSON.stringify({policy:study.screen.policy,avoidBuilt:study.avoidBuilt,source:study.screen.overlay?.source??"Raster snapshot"}));
    location.assign(withBranch("/?view=3d&workspace="+encodeURIComponent(slot),result.comparison.branchId));
  }
  const clear = () => { setRows([]); setPreview(undefined); setPreferred('') }
  const run = async (task: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await task() } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }
  async function refresh() {
    await session.drain()
    const stored = localStorage.getItem(storageKey)
    if (stored !== null) setSaved(scenarioSchema.parse(JSON.parse(stored)))
    const list = await host.registry.list(baseId)
    setBranches(list)
    const versions = await host.registry.versions(baseId)
    setBases(versions)
    setBase(old => versions.some(v => v.versionId === old) ? old : versions[0]?.versionId ?? '')
    setChoices((await Promise.all(list.filter(b => !b.parentBranchId && b.name !== GEOGRAPHIC_COMPARISON).map(async branch =>
      (await host.registry.versions(branch.modelId)).map(version => ({ branch, version }))))).flat())
  }
  async function save() {
    if (!name.trim()) throw new Error('Name the saved version first.')
    const id = branchId ? baseId + '~' + branchId : baseId
    await session.drain()
    const line = await host.open(id)
    if (!line) throw new Error('The active option is not available.')
    const head = await line.store.head()
    await host.registry.saveVersion({ modelId: id, revision: head.revision, name: name.trim(), savedBy: userId })
    await session.drain()
    setName('')
    await refresh()
  }
  async function review() {
    setRows([]);setPreview(undefined)
    await session.drain()
    const pin = bases.find(v => v.versionId === base)
    if (!pin) throw new Error('Save and select a Main base version.')
    const selected = Object.entries(picked).filter(([, group]) => group.trim())
    if (!selected.length || selected.length > 12) throw new Error('Select between one and twelve saved options.')
    const options = await Promise.all(selected.map(([key, group]) => {
      const choice = choices.find(c => c.version.versionId === key)
      if (!choice) throw new Error('A selected version is no longer available.')
      return localScenarioOption(host, baseId, group, choice.version)
    }))
    const baseline = (await exactLocalVersion(host, pin, baseId)).snapshot
    if (options.some(o => o.branch.baseRevision !== pin.revision || o.branch.parentBranchId))
      throw new Error('Each option must descend directly from the selected Main base.')
    const all = [{ name: 'Main · ' + pin.name, model: baseline },
      ...options.map(o => ({ name: o.group + ' · ' + o.branch.name + ' / ' + o.version.name, model: o.snapshot }))]
    const result = previewDesignScenario(baseline, pin, options)
    if (result.ok) all.push({ name: 'Combined scenario', model: result.model })
    setRows(all.map(row => ({ ...row, metrics: scenarioMetrics(row.model) })))
    setPreview(result)
  }
  function saveScenario() {
    if (!studyName.trim() || !preview?.ok) throw new Error('Preview a valid named scenario first.')
    const stored = localStorage.getItem(storageKey)
    const latest = stored === null ? [] : scenarioSchema.parse(JSON.parse(stored))
    if (latest.some(item => item.name === studyName.trim())) throw new Error('Choose a new scenario name to preserve the prior decision.')
    const next = scenarioSchema.parse([...latest, {name:studyName.trim(), base, picked, rationale, preferred, rates:rateRecord(),cde:cdeRecord()}])
    localStorage.setItem(storageKey, JSON.stringify(next))
    setSaved(next)
  }
  async function exportIfc(row: Comparison) {
    const writer = appliedIfc(ifcExport, baseId, () => undefined)
    // Preview gets a distinct export identity; it is not a branch or a saved model.
    const head = row.name === 'Combined scenario' ? { ...row.model, modelId: baseId + '~scenario-' + crypto.randomUUID() } : row.model
    bindPinnedPacks(head)
    const file = await writer.download(head)
    const anchor = document.createElement('a')
    anchor.href = file.url
    anchor.download = file.name
    anchor.click()
  }
  const activeName = branches.find(b => b.branchId === branchId)?.name ?? 'Main'
  const eligible = choices.filter(c => c.branch.baseRevision === bases.find(v => v.versionId === base)?.revision)
  return <Dialog open={open} onOpenChange={value => {
    if (busy) return
    setOpen(value)
    if (!value) setGeographicTransfer(undefined)
    if (value) void run(refresh)
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm" className="shrink-0 gap-1 px-2" disabled={locked} aria-label="Design options and scenarios" title={locked ? "Save or finish current edits before opening design options" : "Design options and scenarios"}>
      <Layers /><span>Design options</span>
    </Button></DialogTrigger>
    <DialogContent className="flex max-h-[88dvh] w-[min(96vw,76rem)] max-w-none flex-col overflow-y-auto">
      <DialogHeader><DialogTitle>Design options and scenarios</DialogTitle>
        <DialogDescription>Use native branches for isolated design edits. Compare exact saved versions; scenario previews never change Main.</DialogDescription>
      </DialogHeader>
      <GeographicOptions busy={busy} onEvidence={json=>setGeographicTransfer(old=>({json,sequence:(old?.sequence??0)+1}))} onCompare={json=>{const item=readAlignFinderEvidence(json);setEvidence(old=>old.some(e=>JSON.stringify(e)===JSON.stringify(item))?old:[...old,item].slice(-12));}} onOpenWorkspace={(study,routes)=>void run(()=>openGeographicWorkspace(study,routes))}/>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <section className="grid gap-2 rounded-md border border-(--mutiny-border) p-3 text-sm">
        <h3 className="font-semibold">Active model · {activeName}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-36 flex-1" aria-label="Saved version name" placeholder="Name this version" value={name} onChange={e => setName(e.target.value)} />
          <Button disabled={locked || busy || !name.trim()} onClick={() => void run(save)}>Save version</Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>Refresh versions</Button>
        </div>
        <p className="text-xs text-muted-foreground">Save Main first, then create each alternative from that revision using the existing Branch picker. Open and edit alternatives normally; save a named version when ready.</p>
        <div className="flex flex-wrap gap-1">
          {[{ branchId: null, name: 'Main' }, ...branches].map(b => <Button key={b.branchId ?? 'main'} variant={branchId === b.branchId ? 'default' : 'outline'} size="sm" disabled={busy || locked || b.branchId === branchId}
            onClick={() => void run(async () => { await session.drain(); location.assign(withBranch(location.href, b.branchId)) })}>{b.name}</Button>)}
        </div>
      </section>
      <section className="grid gap-2 rounded-md border border-(--mutiny-border) p-3 text-sm">
        <h3 className="font-semibold">Build a scenario</h3>
        {saved.length > 0 && <label className="grid gap-1">Saved scenarios<NativeSelect aria-label="Reopen scenario" value="" disabled={busy} onChange={e => {
          const item = saved.find(s => s.name === e.target.value)
          if (item) { setStudyName(item.name); setBase(item.base); setPicked(item.picked); setRationale(item.rationale); clear(); setPreferred(item.preferred??''); setRateSource(item.rates?.source??'');setCostRate(item.rates?.cost??'');setCarbonRate(item.rates?.carbon??'');setCutRate(item.rates?.cut??'');setFillRate(item.rates?.fill??'');setEarthCarbonRate(item.rates?.earthCarbon??'');setProduction(item.rates?.production??'');setCdeProject(item.cde?.project??'');setProgrammeActivity(item.cde?.activity??'') }
        }}><option value="">Reopen a saved selection</option>{saved.map(s => <option key={s.name}>{s.name}</option>)}</NativeSelect></label>}
        <label className="grid gap-1">Frozen Main version<NativeSelect aria-label="Frozen Main version" value={base} disabled={busy} onChange={e => { setBase(e.target.value); setPicked({}); clear() }}>
          <option value="">Select version</option>{bases.map(v => <option key={v.versionId} value={v.versionId}>{v.name} · r{v.revision}</option>)}
        </NativeSelect></label>
        {!eligible.length && <p className="text-muted-foreground">No saved direct options at this revision yet.</p>}
        {eligible.map(({ branch, version }) => <div className="flex flex-wrap items-center gap-2" key={version.versionId}>
          <span className="min-w-48 flex-1">{branch.name} · {version.name} (r{version.revision})</span>
          <Input aria-label={'Option set for ' + version.name} placeholder="Option set e.g. Drainage" className="w-52" disabled={busy} value={picked[version.versionId] ?? ''}
            onChange={e => { setPicked(old => ({ ...old, [version.versionId]: e.target.value })); clear() }} />
        </div>)}
        <p className="text-xs text-muted-foreground">Name the option set to include a version. One option per set; shared-record edits require native merge review.</p>
        <Button disabled={busy || locked || !base || !Object.values(picked).some(s => s.trim())} onClick={() => void run(review)}>Compare and preview scenario</Button>
      </section>
      {rows.length > 0 && <section className="grid gap-2 text-sm">
        <h3 className="font-semibold">Comparison of measured model evidence</h3>
        <ScenarioPlans rows={rows} />
        <ScenarioMeshes rows={rows} />
        {preview && !preview.ok && <p role="alert">{preview.reason} Individual options remain available for review.</p>}
        <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-xs">
          <thead><tr><th className="p-2">Metric</th>{rows.map(r => <th className="p-2" key={r.name}>{r.name}</th>)}</tr></thead>
          <tbody>{([
            ['Civil corridors', (r: Comparison) => fmt(r.metrics.corridorCount)],
            ['Corridor alignment length (m)', (r: Comparison) => fmt(r.metrics.alignmentLengthM)],
            ['Native centreline length (m)', (r: Comparison) => fmt(r.metrics.nativeAlignmentLengthM)],
            ['Pavement plan area (m²)', (r: Comparison) => fmt(r.metrics.pavementAreaM2)],
            ['Pavement volume (m³)', (r: Comparison) => fmt(r.metrics.pavementVolumeM3)],
            ['Geometry findings (configured criteria)', (r: Comparison) => fmt(r.metrics.designFindings)],
            ['Corridors with configured criteria', (r: Comparison) => fmt(r.metrics.corridorsWithCriteria)],
            ['Drainage assessment', (r: Comparison) => r.metrics.drainage],
            ['Sampled formation cut (m³)', (r: Comparison) => fmt(r.metrics.formationCutM3)],
            ['Sampled formation fill (m³)', (r: Comparison) => fmt(r.metrics.formationFillM3)],
            ['Native utility crossings / approaches', (r: Comparison) => fmt(r.metrics.utilityCrossings)],
            ['Utility clearance findings', (r: Comparison) => fmt(r.metrics.utilityClearanceFindings)],
            ['Pavement direct-cost subtotal (£)', (r: Comparison) => fmt(estimate(r.metrics.pavementVolumeM3,costRate))],
            ['Pavement material carbon (kgCO₂e)', (r: Comparison) => fmt(estimate(r.metrics.pavementVolumeM3,carbonRate))],
            ['Formation cut cost (£)', (r: Comparison) => fmt(estimate(r.metrics.formationCutM3,cutRate))],
            ['Formation fill cost (£)', (r: Comparison) => fmt(estimate(r.metrics.formationFillM3,fillRate))],
            ['Formation movement carbon (kgCO₂e)', (r: Comparison) => fmt(estimate(earth(r),earthCarbonRate))],
            ['Indicative formation workdays', (r: Comparison) => fmt(earth(r)===null||!rateSource.trim()||!(Number(production)>0)?null:(earth(r)??0)/Number(production))],
          ] as const).map(([label, fn]) => <tr key={label} className="border-t border-(--mutiny-border)"><th className="p-2 font-medium">{label}</th>{rows.map(r => <td key={r.name} className="p-2">{fn(r)}</td>)}</tr>)}
            {[...new Set(rows.flatMap(r => r.metrics.records.map(([k]) => k)))].map(kind => <tr key={kind} className="border-t border-(--mutiny-border)"><th className="p-2 font-normal">{kind} records</th>{rows.map(r => <td key={r.name} className="p-2">{r.metrics.records.find(([k]) => k === kind)?.[1] ?? 0}</td>)}</tr>)}
            <tr><th className="p-2">Deliverable</th>{rows.map(r => <td key={r.name} className="p-2"><Button size="sm" variant="outline" disabled={busy || locked} onClick={() => void run(() => exportIfc(r))}>IFC 4.3</Button></td>)}</tr>
          </tbody></table></div>
        <p className="text-xs text-muted-foreground">Formation estimates require complete sampled ground coverage; overlapping corridors are not unioned. Utility checks use native runs and default 300/500 mm clearance assumptions, not full federated IFC clashes. Cost, carbon and programme are partial formation and pavement estimates using your rates, not tender estimates or critical-path programmes.</p>
        <div className="grid gap-2 sm:grid-cols-3"><label>Rate source / date<Input value={rateSource} onChange={e=>setRateSource(e.target.value)} placeholder="Catalogue or project estimate"/></label><label>Pavement £/m³<Input type="number" min="0" value={costRate} onChange={e=>setCostRate(e.target.value)}/></label><label>Pavement kgCO₂e/m³<Input type="number" min="0" value={carbonRate} onChange={e=>setCarbonRate(e.target.value)}/></label></div>
        <div className="grid gap-2 sm:grid-cols-4"><label>Cut £/m³<Input type="number" min="0" value={cutRate} onChange={e=>setCutRate(e.target.value)}/></label><label>Fill £/m³<Input type="number" min="0" value={fillRate} onChange={e=>setFillRate(e.target.value)}/></label><label>Earthworks kgCO₂e/m³<Input type="number" min="0" value={earthCarbonRate} onChange={e=>setEarthCarbonRate(e.target.value)}/></label><label>Production m³/workday<Input type="number" min="0" value={production} onChange={e=>setProduction(e.target.value)}/></label></div>
        <div className="grid gap-2 sm:grid-cols-2"><label>MutinyCDE project reference<Input value={cdeProject} onChange={e=>setCdeProject(e.target.value)} placeholder="Optional existing project ID"/></label><label>Programme activity reference<Input value={programmeActivity} onChange={e=>setProgrammeActivity(e.target.value)} placeholder="Optional existing activity ID"/></label></div>
        <label className="grid gap-1">Preferred option for review<NativeSelect value={preferred} onChange={e=>setPreferred(e.target.value)}><option value="">No preference recorded</option>{rows.map(r=><option key={r.name} value={r.name}>{r.name}</option>)}</NativeSelect></label>
        <Input aria-label="Scenario name" placeholder="Name scenario to retain the exact selection" value={studyName} onChange={e => setStudyName(e.target.value)} />
        <Button variant="outline" disabled={busy || !preview?.ok || !studyName.trim()} onClick={() => void run(async () => saveScenario())}>Save scenario locally</Button>
        <Input aria-label="Decision rationale" placeholder="Record preferred scenario rationale and open questions" value={rationale} onChange={e => setRationale(e.target.value)} />
        <Button variant="outline" disabled={busy || !preview?.ok || !rationale.trim()} onClick={() => {
          if (preview?.ok) download(JSON.stringify({ schema: 'mutinybim.scenario-review/3', status: 'reviewed_preview_only', preferred:preferred||null, receipt: preview.receipt, rationale, sourceModel:baseId, cdeReferences:{...cdeRecord(),verified:false}, rates:{source:rateSource||null,pavementGbpM3:rate(costRate),pavementCarbonKgM3:rate(carbonRate),cutGbpM3:rate(cutRate),fillGbpM3:rate(fillRate),earthCarbonKgM3:rate(earthCarbonRate),productionM3Day:rate(production)}, metrics: rows.map(r => ({ name: r.name, ...r.metrics,pavementCostGbp:estimate(r.metrics.pavementVolumeM3,costRate),pavementCarbonKg:estimate(r.metrics.pavementVolumeM3,carbonRate),cutCostGbp:estimate(r.metrics.formationCutM3,cutRate),fillCostGbp:estimate(r.metrics.formationFillM3,fillRate),earthCarbonKg:estimate(earth(r),earthCarbonRate),formationWorkdays:earth(r)===null||!rateSource.trim()||!(Number(production)>0)?null:(earth(r)??0)/Number(production) })) }, null, 2), 'design-scenario-review.json')
        }}>Export decision record (not approval)</Button>
        <p className="text-xs text-muted-foreground">For controlled delivery, upload the review JSON and separately exported IFCs into your authenticated MutinyCDE project as WIP. Project and programme identifiers are unverified references for the recipient. Approval and actual links are managed in the CDE; this preview does not approve or publish there.</p>
      </section>}
      <RouteOptions geographicTransfer={geographicTransfer} session={session} pin={bases.find(v=>v.versionId===base)} userId={userId} busy={busy} run={run} refresh={refresh} />
      <section className="grid gap-2 rounded-md border border-(--mutiny-border) p-3 text-sm">
        <h3 className="font-semibold">Geographic concept evidence</h3>
        <p className="text-xs text-muted-foreground">Add native geographic options or import Geometry JSON to compare route length, grade feasibility and outstanding findings. Evidence-only records do not insert model elements. Open selected options in Civil workspace above to create separate native concept alignments.</p>
        <Input type="file" accept=".json,application/json" aria-label="Import AlignFinder Geometry JSON" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''
          if (file) void run(async () => { const data = readAlignFinderEvidence(await file.text()); setEvidence(old => [...old, data].slice(-12)) })
        }} />
        <Input type="file" accept=".json,application/json" aria-label="Import AlignFinder Estimate JSON" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''
          if (file) void run(async () => setEstimates(readAlignFinderEstimate(await file.text())))
        }} />
        {estimates && <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>AlignFinder option</th><th>Direct subtotal (£)</th><th>Material carbon (kgCO₂e)</th></tr></thead><tbody>
          {estimates.options.map((option, i) => <tr key={i} className="border-t border-(--mutiny-border)"><td className="p-2">{option.name}</td><td>{option.estimate?.status === 'partial' ? fmt(option.estimate.cost ?? null) : 'Not measured'}</td><td>{option.estimate?.status === 'partial' ? fmt(option.estimate.carbonKg ?? null) : 'Not measured'}</td></tr>)}
        </tbody></table><p className="text-xs text-muted-foreground">Imported partial concept estimates using AlignFinder's catalogue and assumptions, not a MutinyBIM cost estimate.</p></div>}
        {evidence.map((candidate, i) => <div key={i} className="flex flex-wrap gap-3 border-t border-(--mutiny-border) pt-2">
          <strong>Candidate {i + 1}</strong><span>{fmt(candidate.length_m)} m</span><span>{candidate.strategic ? 'Strategic' : 'Local'}</span>
          <span>Grade {candidate.grade_feasible ? 'feasible (concept)' : 'unresolved'}</span><span>{candidate.issues.length} findings</span>
          <span className="text-xs">{candidate.projection}</span>
          <Button variant="ghost" size="sm" onClick={() => setEvidence(old => old.filter((_, n) => n !== i))}>Remove</Button>
        </div>)}
      </section>
    </DialogContent>
  </Dialog>
}

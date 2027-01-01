// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Download, FileUp, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { Alert, Button, FieldHint, Input, NativeSelect } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import {
  checkDrainageLibrary, checkDrainageUtilities, civilExchange, civilUtilityRoutes, controlledStudy,
  diversionGeometry, drainageExampleSettings, drainageIfc, drainageSchedule, generateHighwayDrainage, isImportedJob,
  readDrainageJob, readStormDesign, utilitySchedule, writeControlled, writeSwmm,
  type DrainageJob, type DrainageSettings, type ImportedDrainageJob, type UtilityRoute,
} from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import { DynamicHydraulics } from './DynamicHydraulics'
import { DrainageDiversions } from './DrainageDiversions'
import { ExistingDrainage } from './ExistingDrainage'
import { CivilConfirmation } from './CivilConfirmation'
import { Measure } from './CivilMeasure'
import { download } from './CivilTools'
import { cell, group, pair } from './NetworkReport'
import { reason, type CivilServices, type CivilSession } from './civil-session'
import { millLaneUtilities } from './mill-lane-utilities'

type Job = DrainageJob | ImportedDrainageJob
type Props = { s: CivilSession, model: ModelState, services: CivilServices, saveBlock: string }
type Change = (value: Partial<DrainageSettings>) => void
const fieldNames = {
  rain: 'Rain (mm/h)', duration: 'Duration (min)', runoff: 'Runoff factor', discharge: 'Limit (L/s)',
  spacing: 'Spacing (m)', cover: 'Cover (m)', slope: 'Min. fall (%)', maxDepth: 'Max. depth (m)',
  clearance: 'Clearance (m)', n: 'Manning n', utilisation: 'Max. utilisation', bed: 'Bedding (m)',
  workingSpace: 'Working space (m)',
}
const outletNames = { x: 'Easting (m)', y: 'Northing (m)', rim: 'Ground (m)', z: 'Invert (m)' }
const keys = <T extends object>(v: T) => Object.keys(v) as (keyof T)[]
const choices = { balanced: 'Balance length and excavation', length: 'Shorter network', chambers: 'Fewer manholes' }
const summary = 'cursor-pointer py-1 font-medium'

export function StormPreview({ job }: { job: Job }) {
  const x = (m: number) => (m - job.Origin.x) * 1000
  const y = (m: number) => (m - job.Origin.y) * 1000
  const plan = isImportedJob(job) ? undefined : job.Diversions
  const moved = new Map(plan?.network.nodes.map(n => [n.id, n]))
  const links = new Set(plan?.pipes)
  const nodes = new Map(job.Nodes.map(n => [n.Id, n]))
  const issues = new Set(job.Conflicts.flatMap(c => [c.Asset, c.Other]))
  const colour = (id: string) => issues.has(id) ? 'var(--mutiny-danger)' : 'var(--mutiny-selection)'
  return <g aria-label="Highway drainage preview" pointerEvents="none">
    {job.Utilities.map(r => <polyline key={r.Id} vectorEffect="non-scaling-stroke" strokeWidth="1.5"
      opacity={issues.has(r.Id) ? 1 : .42} stroke={issues.has(r.Id) ? colour(r.Id) : 'var(--mutiny-muted)'}
      points={r.Points.map(p => x(p.x) + ',' + y(p.y)).join(' ')} />)}
    {job.Pipes.map(p => {
      const a = nodes.get(p.USNode), b = nodes.get(p.DSNode)
      return a && b && <line key={p.Id} x1={x(a.Easting)} y1={y(a.Northing)} x2={x(b.Easting)} y2={y(b.Northing)}
        stroke={colour(p.Id)} strokeDasharray="6 3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    })}
    {plan?.network.pipes.filter(p => links.has(p.id)).map(p => {
      const a = moved.get(p.from), b = moved.get(p.to)
      return a && b && <line key={p.id} x1={x(a.x)} y1={y(a.y)} x2={x(b.x)} y2={y(b.y)}
        stroke="var(--mutiny-viewer-axis-z)" strokeDasharray="3 2" strokeWidth="3" vectorEffect="non-scaling-stroke" />
    })}
    {plan?.nodes.map(id => {
      const n = moved.get(id)
      return n && <circle key={id} cx={x(n.x)} cy={y(n.y)} r={500} stroke="var(--mutiny-viewer-axis-z)"
        fill="var(--mutiny-panel)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    })}
    {job.Nodes.map(n => <circle key={n.Id} cx={x(n.Easting)} cy={y(n.Northing)} r={n.Type === 'Gully' ? 420 : 750}
      fill="var(--mutiny-panel)" stroke={colour(n.Id)} strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
  </g>
}

function DesignInputs({ p, update, reject }: { p: DrainageSettings, update: Change, reject: CivilSession['fail'] }) {
  return <div className={group}>
    <strong>Fixed outfall · survey grid</strong>
    <div className={pair}>{keys(outletNames).map(k => <Measure key={k} title={outletNames[k]} value={p.outlet[k]}
      commit={n => update({ outlet: { ...p.outlet, [k]: n } })} reject={reject} />)}</div>
    <strong>Design assumptions</strong>
    <NativeSelect aria-label="Drainage objective" className={cell} value={p.objective}
      onChange={e => update({ objective: e.target.value as DrainageSettings['objective'] })}>
      {keys(choices).map(k => <option key={k} value={k}>{choices[k]}</option>)}
    </NativeSelect>
    <NativeSelect aria-label="Pipe material" className={cell} value={p.material} onChange={e => update({ material: e.target.value })}>
      {[...new Set(['Generic', 'Concrete', 'HDPE', 'PVC', 'Ductile', p.material])].map(m => <option key={m}>{m}</option>)}
    </NativeSelect>
    <div className={pair}>{keys(fieldNames).map(k => <Measure key={k} title={fieldNames[k]} value={p[k]}
      commit={n => update({ [k]: n })} reject={reject} />)}</div>
    {p.overrides.map((lock, i) => <div key={i} className={group}>
      <span>{lock.Type} · {lock.HostId} {lock.Side} · Ch. {lock.ChainageM.toFixed(3)} m</span>
      <div className={pair}>
        <Measure title="Locked invert (m)" value={lock.InvertLevel} reject={reject}
          commit={InvertLevel => update({ overrides: p.overrides.map(l => l === lock ? { ...l, InvertLevel } : l) })} />
        <Button size="sm" variant="outline" className="self-end" onClick={() =>
          update({ overrides: p.overrides.filter(l => l !== lock) })}>Unlock</Button>
      </div>
    </div>)}
  </div>
}

function Review({ job, update, reject }: { job: Job, update: Change, reject: CivilSession['fail'] }) {
  const [asset, choose] = useState('')
  const proposal = isImportedJob(job) ? undefined : job
  const geometry = () => proposal ? diversionGeometry(proposal) : job
  const q = proposal?.Summary
  const eligible = proposal?.Nodes.filter(n => !n.Locked && n.HostId && n.ChainageM !== undefined && n.Type !== 'Outfall')
  const node = eligible?.find(n => n.Id === asset) ?? eligible?.[0]
  function lock() {
    if (!proposal || !node?.HostId || node.ChainageM === undefined || node.Type === 'Outfall') return
    update({ overrides: [...proposal.Settings.overrides, { HostId: node.HostId, Side: node.Side,
      Type: node.Type, ChainageM: node.ChainageM, InvertLevel: node.InvertLevel }] })
  }
  function save(ext: string, get: () => string, type = 'text/plain') {
    try { download('drainage-review-r' + job.Revision + ext, type, get()) } catch (e) { reject(reason(e)) }
  }
  return <>
    <strong>{job.Summary.inlets} gullies · {job.Summary.chambers} manholes · {job.Pipes.length} pipes</strong>
    <span>{job.Summary.length.toFixed(1)} m plan length · {job.Utilities.length} utility routes</span>
    {q && proposal && <>
      <span>{q.area.toFixed(0)} m² · {q.flow.toFixed(2)} L/s · {(q.maxUsage * 100).toFixed(1)}% peak utilisation</span>
      <span>Min. sampled cover {q.minCover.toFixed(2)} m · deepest structure {q.maxDepth.toFixed(2)} m</span>
      <span>{q.excavation.toFixed(1)} m³ gross trench · {q.bedding.toFixed(1)} m³ bedding</span>
      <span>{job.Conflicts.length} clearance flags · {q.missing} unverified cover samples</span>
      {proposal.Settings.discharge > 0 && <FieldHint>Trial storage {controlledStudy(proposal).activeVolumeM3} m³ for {proposal.Settings.discharge} L/s.
        Assumes 125% of block storm excess, 1 m active depth and 0.3 m freeboard. Enter the trial volume in Dynamic hydraulics to test it.</FieldHint>}
    </>}
    {job.Constraints.map(c => <FieldHint key={c}>{c}</FieldHint>)}
    <details>
      <summary className={summary}>Review checks ({job.Conflicts.length} flags)</summary>
      {job.Conflicts.map(c => <div key={JSON.stringify(c)}>{c.Asset} / {c.Other} · {c.GapM.toFixed(3)} m gap, {c.LimitM} m required</div>)}
      {job.ReviewRequired.map(c => <FieldHint key={c}>{c}</FieldHint>)}
    </details>
    {node && <details>
      <summary className={summary}>Retain an invert</summary>
      <NativeSelect aria-label="Structure to lock" className={cell} value={node.Id} onChange={e => choose(e.target.value)}>
        {eligible?.map(n => <option key={n.Id} value={n.Id}>{n.Id} · {n.HostId} {n.Side} · Ch. {n.ChainageM?.toFixed(3)}</option>)}
      </NativeSelect>
      <Button size="sm" variant="outline" onClick={lock}>Lock at {node.InvertLevel.toFixed(3)} m</Button>
      <FieldHint>Locks follow the same corridor, side and chainage. Edit or release them under Design inputs before regenerating.</FieldHint>
    </details>}
    <details>
      <summary className={summary}>Export review model and schedules</summary>
      <div className={pair}>
        <Button size="sm" variant="outline" onClick={() => save('.ifc', () => drainageIfc(geometry()), 'application/x-step')}><Download /> IFC 4.3</Button>
        <Button size="sm" variant="outline" onClick={() => save('.json', () => JSON.stringify(job, null, 2), 'application/json')}>Job JSON</Button>
        <Button size="sm" variant="outline" onClick={() => save('-pipes.csv', () => drainageSchedule(geometry().Pipes), 'text/csv')}>Pipes CSV</Button>
        <Button size="sm" variant="outline" onClick={() => save('-nodes.csv', () => drainageSchedule(geometry().Nodes), 'text/csv')}>Nodes CSV</Button>
        {!!job.Utilities.length && <Button size="sm" variant="outline" onClick={() =>
          save('-utilities.csv', () => drainageSchedule(utilitySchedule(job.Utilities)), 'text/csv')}>Utilities CSV</Button>}
        {!!job.Conflicts.length && <Button size="sm" variant="outline" onClick={() =>
          save('-flags.csv', () => drainageSchedule(geometry().Conflicts), 'text/csv')}>Flags CSV</Button>}
        {proposal && <Button size="sm" variant="outline" onClick={() => save('-free.inp', () => writeSwmm(proposal))}>SWMM free</Button>}
        {proposal && proposal.Settings.discharge > 0 && <Button size="sm" variant="outline" onClick={() =>
          save('-trial.inp', () => writeControlled(proposal))}>SWMM trial</Button>}
      </div>
    </details>
  </>
}

function importLayout(job: ImportedDrainageJob, levelId: string) {
  const mm = (n: number) => Math.round(n * 1e6) / 1000
  const z = (n: number) => mm(n - job.Origin.z)
  const kind = { Gully: 'catchBasin', Manhole: 'manhole', Outfall: 'outfall' } as const
  return {
    type: 'civil.layout_storm' as const, name: 'Imported drainage (review only)', idPrefix: newId('storm'), levelId,
    structures: job.Nodes.map(n => ({
      name: n.Id, kind: kind[n.Type], x: mm(n.Easting - job.Origin.x), y: mm(n.Northing - job.Origin.y),
      rim: z(n.CoverLevel), sump: z(n.InvertLevel - n.SumpDepth), width: mm(n.Width || n.Diameter),
      ...(n.Width ? { length: mm(n.Width) } : {}),
    })),
    pipes: job.Pipes.map(p => ({
      name: p.Id, from: p.USNode, to: p.DSNode, diameter: mm(p.Diameter),
      startInvert: z(p.USInvert), endInvert: z(p.DSInvert),
    })),
  }
}

const routesSchema = z.array(z.object({
  Id: z.string().trim().min(1).max(160), Kind: z.string().trim().min(1).max(160), Diameter: z.number(),
  Points: z.array(z.object({ x: z.number(), y: z.number(), z: z.number() })), Source: z.string().max(2048).optional(),
}))
const boresSchema = z.array(z.object({
  diameter: z.number(), suppliedlength: z.number().optional(), outsideDiameter: z.number().optional(),
}))
function readSaved(model: ModelState) {
  try { return { saved: readStormDesign(model), error: '' } }
  catch (e) { return { saved: undefined, error: reason(e) } }
}

function reveal(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
  element?.scrollIntoView?.({ block: 'start', inline: 'nearest' })
}

export function HighwayDrainage({ s, model, services, saveBlock }: Props) {
  const { saved, error } = useMemo(() => readSaved(model), [model])
  const demo = ['mill-lane-proposed','mill-lane-existing','mill-lane-studies'].includes(model.modelId) && ['r08-dale', 'r08-mill'].every(id => s.roads.some(r => r.id === id))
  const [p, edit] = useState<DrainageSettings>(() => saved?.settings ?? (demo ? drainageExampleSettings :
    { ...drainageExampleSettings, outlet: { x: 0, y: 0, z: 0, rim: 0 } }))
  const [routes, setRoutes] = useState<UtilityRoute[]>(() => saved?.utilities ?? (demo && model.modelId !== 'mill-lane-existing' ? millLaneUtilities : []))
  const [jobs, setJobs] = useState<Job[]>([])
  const [rank, select] = useState(saved?.rank ?? 1)
  const [removal, remove] = useState(false)
  const [busy, wait] = useState(false)
  const [issue, warn] = useState('')
  const [inputs, expand] = useState(!demo && !saved)
  const [changed, mark] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const statusId = useId()
  const start = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const failure = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const purpose = useRef('job')
  const { setStormPreview } = s
  // A new model revision invalidates both the preview and its running SWMM study.
  const candidate = jobs[rank - 1]
  const job = candidate?.Revision === model.revision ? candidate : undefined
  const imported = job && isImportedJob(job)
  const blocked = !!saveBlock || busy
  const conflict = error || saved?.conflict
  const previewBlock = !s.roads.length ? s.blocked || 'Apply a road corridor before generating highway drainage.' : ''
  const unchanged = saved && !conflict && !saved.stale && !changed && rank === saved.rank && !imported
  const blockers = [...(job?.Assessment?.blocked ?? []), ...(job?.Diversions?.blocked ?? [])]
  const applyBlock = saveBlock || (!s.levelId && 'Add a site level before saving the network.') ||
    (!imported && conflict) || (blockers.length > 0 && (blockers[0] || 'Resolve the assessment or diversion checks.')) ||
    (unchanged && 'This option is already applied. Choose another option or change the design inputs.')
  // The assessment can grow above the action, especially in the phone Properties drawer.
  // Move only on a new search or error. Leave the user in place when comparing ranks.
  useEffect(() => {
    if (issue) reveal(failure.current)
    else if (jobs.length) reveal(results.current)
  }, [jobs, issue])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    setStormPreview(job ?? null)
    return () => setStormPreview(null)
  }, [setStormPreview, job])

  function update(patch: Partial<DrainageSettings>) {
    edit(prev => ({ ...prev, ...patch }))
    if (patch.overrides) expand(true)
    mark(true)
    setJobs([])
    select(1)
    warn('')
  }
  function showOption(options: Job[], next: number) {
    const option = options[next - 1]
    if (!option) throw Error('No layout returned. Check Design inputs and the receiving connection.')
    // Resolve the selected lazy diversion plan inside the caller's error boundary.
    void option.Diversions
    setJobs(options)
    select(next)
    expand(false)
  }
  function generate() {
    if (previewBlock || busy) return
    warn('')
    setJobs([])
    wait(true)
    // Allow the progress indicator to paint before running the bounded search.
    timer.current = window.setTimeout(() => {
      try {
        const options = generateHighwayDrainage(civilExchange(model), p, routes)
        showOption(options, !changed && saved && options[saved.rank - 1] ? saved.rank : 1)
      } catch (e) { warn('Could not generate highway drainage. ' + reason(e)) }
      finally { wait(false) }
    }, 25)
  }
  function submit(deleting: boolean) {
    remove(false)
    if (blocked || (deleting ? conflict : applyBlock)) return
    try {
      const version = saved?.systemVersion ?? 0
      if (!deleting && !job) return
      const command = deleting ? { type: 'civil.design_storm' as const, action: 'remove' as const, systemVersion: version }
        : job && isImportedJob(job) ? importLayout(job, s.levelId ?? '')
        : { type: 'civil.design_storm' as const, action: 'apply' as const, settings: p, utilities: routes, rank,
            sourceFingerprint: job?.SourceFingerprint ?? '', systemVersion: version }
      const refusal = services.submit(command, deleting ? 'Remove highway drainage' : imported ? 'Import gravity network' : 'Apply highway drainage')
      if (refusal) warn(refusal)
      else {
        if (!deleting && !imported) s.selectNetwork('highway-sw-sys-highway-drainage-review-only')
        s.notify(deleting ? 'Highway drainage removed.' : 'Network submitted. Review the saved network in the 3D model.')
      }
    } catch (e) { warn(reason(e)) }
  }
  function pick(target: string) { purpose.current = target; file.current?.click() }
  async function load(input: File) {
    wait(true)
    setJobs([])
    warn('')
    try {
      if (input.size > 8 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 8 MB.')
      const raw: unknown = JSON.parse(await input.text())
      const ex = civilExchange(model)
      if (purpose.current === 'routes') {
        const values = routesSchema.parse(raw)
        checkDrainageUtilities(values, ex.coordinates)
        setRoutes(values)
        update({})
      } else if (purpose.current === 'bores') {
        const catalogue = boresSchema.parse(raw)
        checkDrainageLibrary(catalogue)
        update({ catalogue })
      } else {
        const data = readDrainageJob(raw, ex, [...routes, ...civilUtilityRoutes(ex)])
        showOption([data], 1)
      }
    } catch (e) {
      warn(e instanceof z.ZodError ? 'Check JSON at ' + e.issues[0]?.path.join('.') + ' · ' + e.issues[0]?.message : reason(e))
    } finally { wait(false) }
  }
  const action = <div ref={start} className="grid min-w-0 gap-2 scroll-mt-3" tabIndex={-1}>
    <Button size="sm" className="min-h-10" aria-describedby={statusId} disabled={busy || !!previewBlock} onClick={generate}>
      {busy ? 'Preparing drainage…' : saved && !conflict && !changed && !saved.stale ? 'Review highway drainage' : 'Generate highway drainage'}
    </Button>
    <div role="status" className="[overflow-wrap:anywhere]" id={statusId}>
      {busy ? 'Preparing the preview. The model is unchanged.' : previewBlock ||
        (job ? <Button variant="outline" size="sm" onClick={() => reveal(results.current)}>Show drainage preview</Button> :
          (conflict || saveBlock) ? 'Preview only on applied roads. ' + (conflict || saveBlock) :
          p.existing ? 'Preview options using this assessment. Review the checks before applying a network.' :
          'Preview options on the applied roads. An existing survey is optional.')}
    </div>
    {issue && <div ref={failure} tabIndex={-1} className="scroll-mt-3">
      <Alert variant="destructive" className="text-xs [overflow-wrap:anywhere]">{issue}</Alert>
    </div>}
  </div>
  return <div className={group}>
    <strong>Highway drainage</strong>
    {saved && <span>Linked to applied roads · option {saved.rank} · {conflict ? 'Review edits' : saved.stale ? 'Update required' : 'Saved'}</span>}
    {!!saved?.removals.length && <FieldHint>
      {saved.removals.length} existing assets marked for removal in 3D, including any replaced connections.
      Use the removals control in the 3D model to compare the original pipework and the proposed works.
    </FieldHint>}
    {saved?.assessment && !changed && !job && <FieldHint>
      Saved interface · {saved.assessment.connection ?? 'Fixed outfall'} · {saved.assessment.reused.length} reused gullies · {saved.assessment.combined.toFixed(2)} L/s combined.
      {' '}{saved.assessment.flags} clearance or intervention flags · {saved.assessment.unresolvedExits} exits with unknown limits.
      {' '}Review highway drainage to inspect the saved option.
    </FieldHint>}
    {saved?.stale && <Alert variant="destructive" className="text-xs">The last network was retained. Recheck road geometry, services and locked inverts before applying a replacement.</Alert>}
    <FieldHint>{demo ? 'Mill Lane R08 · synthetic training data.' : 'Set a fixed outfall on the project grid and check rainfall.'} Gravity drainage for engineering review only.</FieldHint>
    <ExistingDrainage p={p} model={model} networks={s.networks} update={update} reject={warn} demo={demo}
      disabled={busy} action={action} job={job && !isImportedJob(job) ? job : undefined} setPreview={s.setExistingPreview} />
    <details open={inputs} onToggle={e => expand(e.currentTarget.open)}>
      <summary className={summary}>Design inputs · {routes.length} reference routes</summary>
      <fieldset className="grid min-w-0 gap-2" disabled={busy}>
        <DesignInputs p={p} update={update} reject={warn} />
        <FieldHint>Other Civil pipes are included automatically. Utility JSON replaces the reference routes. Use metre units, centreline levels and outside diameters.</FieldHint>
        <div className={pair}>
          <Button size="sm" variant="outline" onClick={() => pick('routes')}>Utility JSON</Button>
          <Button size="sm" variant="outline" onClick={() => pick('bores')}>Pipe catalogue</Button>
          {routes.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setRoutes([]); update({}) }}>Clear routes</Button>}
          {p.catalogue && <Button size="sm" variant="ghost" onClick={() => update({ catalogue: undefined })}>Reset bores</Button>}
        </div>
        <FieldHint>{p.catalogue ? p.catalogue.length + ' catalogue bores.' : 'Generic bores.'} Catalogue JSON uses diameter, outsideDiameter and suppliedlength in metres.</FieldHint>
      </fieldset>
    </details>
    {!job && (p.existing || inputs) &&
      <Button size="sm" variant="outline" onClick={() => reveal(start.current)}>Back to drainage generation</Button>}
    <div className={pair}>
      <Button size="sm" variant="outline" disabled={blocked || !s.roads.length} onClick={() => pick('job')}><FileUp /> v4 job JSON</Button>
      {saved && <Button size="sm" variant="ghost" disabled={blocked || !!conflict} onClick={() => remove(true)}><Trash2 /> Remove</Button>}
    </div>
    <Input type="file" hidden ref={file} className="hidden" aria-label="Drainage JSON" accept=".json" onChange={e => {
      const input = e.currentTarget.files?.[0]
      if (input) void load(input)
      e.currentTarget.value = ''
    }} />
    {job && <>
      <div ref={results} tabIndex={-1} className="scroll-mt-3 font-medium" role="status">
        {imported ? 'Imported drainage preview' : jobs.length + ' drainage options · preview ' + rank}
      </div>
      {isImportedJob(job) ? <FieldHint>Import adds separate, fixed geometry. Verify the grid, vertical datum and levels before applying.</FieldHint> : <>
        <span>{job.Search.Method} · {job.Search.Feasible} of {job.Search.Trials} pass sizing and levels</span>
        <NativeSelect aria-label="Drainage option" value={rank} className={cell} onChange={e => {
          const next = Number(e.target.value)
          try { showOption(jobs, next); warn('') }
          catch (e) { warn('Could not preview option ' + next + '. ' + reason(e)) }
        }}>
          {jobs.map((option, i) => <option key={i} value={i + 1}>Option {i + 1} · {option.Summary.length.toFixed(1)} m · {option.Conflicts.length + (option.Assessment?.impact.rows.filter(r => r.conflict).length ?? 0)} flags{option.Assessment && ' · ' + (option.Assessment.connection ?? 'Fixed') + ' · £' + option.Assessment.impact.cost.toFixed(0) + (option.Assessment.blocked.length ? ' · blocked' : '')}</option>)}
        </NativeSelect>
      </>}
      {job.Assessment && <>
        <strong>{job.Assessment.connection ?? 'Fixed outfall'} · {job.Assessment.reused.length} existing gullies</strong>
        <span>£{job.Assessment.impact.cost.toFixed(0)} · {(job.Assessment.impact.carbon / 1000).toFixed(2)} tCO₂e · {job.Assessment.impact.excavation.toFixed(1)} m³</span>
        <FieldHint>{job.Assessment.blocked.length ? 'Resolve the assessment conflicts above before applying.' : 'See Existing Drainage Assessment above for combined flows and interventions.'} The IFC and pipe and node schedules include generated diversions. SWMM free and trial cover the highway layout alone.</FieldHint>
      </>}
      {!isImportedJob(job) && <FieldHint>
        {job.Conflicts.length} clearance flags · {job.Summary.missing} unverified cover samples. Review checks below before applying.
      </FieldHint>}
      {applyBlock && <div className="[overflow-wrap:anywhere]" id={statusId + '-apply'}>
        <FieldHint>{!unchanged && 'Cannot apply this network. '}{applyBlock}</FieldHint>
      </div>}
      <div className={pair}>
        <Button size="sm" className="min-h-10" variant="outline" onClick={() => { setJobs([]); warn(''); reveal(start.current) }}>Close preview</Button>
        <Button size="sm" className="min-h-10" aria-describedby={applyBlock ? statusId + '-apply' : undefined} disabled={busy || !!applyBlock} onClick={() => submit(false)}>
          {unchanged ? 'Applied' : imported ? 'Add network' : saved ? 'Replace network' : 'Apply network'}
        </Button>
      </div>
      {!isImportedJob(job) && <>
        {job.Diversions && <DrainageDiversions plan={job.Diversions} />}
        <DynamicHydraulics key={rank} job={job} />
      </>}
      <Review job={job} update={update} reject={warn} />
    </>}
    {removal && <CivilConfirmation title="Remove highway drainage?" description="This removes the linked network and its design inputs. Other networks are retained."
      confirmLabel="Remove highway drainage" disabled={blocked || !!conflict} destructive onCancel={() => remove(false)} onConfirm={() => submit(true)} />}
  </div>
}

// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, FieldHint, Input, NativeSelect } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import {
  actionSchema, assessHydraulics, civilExchange, downstreamPath, estimateRoadAreas,
  existingNetworkSchema, existingStudy, nativeStormSurvey, reviewExisting,
  type DrainageJob, type DrainageSettings, type ExistingNetwork, type ExistingStudy, type Intervention,
} from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { ChamberTreatmentEditor } from './ChamberTreatment'
import { download } from './CivilTools'
import { cell, group, pair } from './NetworkReport'
import { reason, type CivilSession } from './civil-session'
import { millLaneChanges, millLaneChangesSource, millLaneDrainage, millLaneProposed } from './mill-lane-drainage'

type Preview = NonNullable<CivilSession['existingPreview']>
type Props = {
  networks: CivilSession["networks"], p: DrainageSettings, model: ModelState, job?: DrainageJob, demo: boolean, disabled: boolean,
  update: (value: Partial<DrainageSettings>) => void, reject: (reason: string) => void,
  setPreview: CivilSession['setExistingPreview'],
  action: ReactNode,
}
const heading = 'cursor-pointer py-1 font-medium'
const rateNames = {
  pipeCostM: 'Pipe £/m', pipeCarbonM: 'Pipe kg/m', trenchCostM3: 'Trench £/m³',
  trenchCarbonM3: 'Trench kg/m³', nodeCost: 'Structure £', nodeCarbon: 'Structure kg',
}
const criteria = { balanced: 'Balanced', cost: 'Lowest cost', carbon: 'Least embodied carbon', excavation: 'Least excavation', reuse: 'Longest reuse' }
const fmt = (v?: number, places = 2) => v === undefined ? 'Unknown' : v.toFixed(places)
const keys = <T extends object>(v: T) => Object.keys(v) as (keyof T)[]
const save = (file: string, value: unknown) => download(file + '.json', 'application/json', JSON.stringify(value, null, 2))

export function ExistingPreview({ preview }: { preview: Preview }) {
  const { network, origin, selected, path, flags } = preview
  const points = new Map(network.nodes.map(n => [n.id, { x: (n.x - origin.x) * 1000, y: (n.y - origin.y) * 1000 }]))
  function pen(id: string) {
    return { stroke: 'var(--mutiny-' + (id === selected ? 'selection' : path.includes(id) ? 'warning' :
      flags.includes(id) ? 'danger' : 'viewer-axis-z') + ')', strokeWidth: path.includes(id) ? 3 : 1.6 }
  }
  return <g aria-label="Existing drainage and downstream path" pointerEvents="none">
    {network.pipes.map(q => {
      const a = points.get(q.from), b = points.get(q.to)
      if (!a || !b) return null
      const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI
      return <g key={q.id} {...pen(q.id)}>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} vectorEffect="non-scaling-stroke" />
        <path d="M-540,-300 L0,0 -540,300" vectorEffect="non-scaling-stroke"
          transform={'translate(' + (a.x + b.x) / 2 + ' ' + (a.y + b.y) / 2 + ') rotate(' + angle + ')'} />
      </g>
    })}
    {network.nodes.map(n => <circle key={n.id} cx={points.get(n.id)?.x} cy={points.get(n.id)?.y}
      fill="var(--mutiny-panel)" {...pen(n.id)} vectorEffect="non-scaling-stroke" r={selected === n.id ? 1050 : n.kind === 'Gully' ? 370 : 580} />)}
  </g>
}

function Study({ model, p, job, update, reject, setPreview, demo, study, action }: Props & { study: ExistingStudy }) {
  const { network, decisions } = study
  const [selection, choose] = useState('')
  const [decision, decide] = useState<Intervention>()
  const [note, setNote] = useState('')
  const assets = [...network.nodes, ...network.pipes]
  const selected = assets.find(a => a.id === selection) ?? assets[0]
  const id = selected?.id ?? ''
  const road = useMemo(() => civilExchange(model), [model])
  const isProposed = demo && model.modelId !== 'mill-lane-existing' && network.source === millLaneDrainage.source
  const result = useMemo(() => {
    try {
      const baseline = reviewExisting(road, p)
      const proposed = isProposed ? estimateRoadAreas(road, millLaneProposed) : undefined
      const reference = proposed && assessHydraulics(proposed, p, { replaced: [], additions: [] })
      return { baseline, reference, proposed, error: '' }
    } catch (e) { return { error: reason(e) } }
  }, [road, p, isProposed])
  const { baseline, reference, proposed } = result
  const path = useMemo(() => baseline ? downstreamPath(network, id) : [], [network, id, baseline])
  const a = job?.Assessment
  const impact = a?.impact ?? baseline?.impact
  const h = a?.hydraulics ?? baseline?.hydraulics
  const row = impact?.rows.find(r => r.id === id)
  const current = decisions.find(d => d.id === id)
  const change = (v: Partial<ExistingStudy>) => update({ existing: { ...study, ...v } })
  const treatments = study.chamberTreatments ?? []
  const withoutTreatment = (asset: string) => treatments.filter(t => t.id !== asset)
  const junctions = network.nodes.filter(n => n.kind !== 'Gully')
  const tie = junctions.find(n => n.id === study.connection) ?? junctions[0]
  const flags = useMemo(() => impact?.rows.filter(r => r.conflict).map(r => r.id) ?? [], [impact])
  useEffect(() => {
    if (baseline) setPreview({ network, origin: road.coordinates.origin, selected: id, path, flags })
    return () => setPreview(null)
  }, [network, road, id, path, flags, baseline, setPreview])
  function select(value: string) { choose(value); decide(undefined); setNote('') }
  function approve(action?: Intervention) {
    const next = decisions.filter(d => d.id !== id)
    if (action) next.push({ id, action, note })
    change({ decisions: next })
    select(id)
  }
  const clear = <Button variant="ghost" size="sm" disabled={!!decisions.length}
    onClick={() => update({ existing: undefined })}>Close assessment</Button>
  if (!baseline || !impact || !h || !selected || !row) return <>
    <Alert variant="destructive">{result.error || 'Check the existing network.'}</Alert>
    {action}
    {network.nativeSystemId && <Button size="sm" variant="outline" onClick={() => {
      try {
        const fresh = nativeStormSurvey(road, network.nativeSystemId ?? '')
        change({ network: { ...fresh, nodes: fresh.nodes.map(n => {
          const old = network.nodes.find(q => q.id === n.id)
          return { ...n, condition: old?.condition, areaM2: old?.areaM2, limitLps: old?.limitLps, offsiteLps: old?.offsiteLps }
        }) } })
      } catch (e) { reject(reason(e)) }
    }}>Refresh native survey</Button>}
    {decisions.map(d => <Button size="sm" key={d.id} variant="outline"
      onClick={() => change({ decisions: decisions.filter(q => q !== d) })}>Release {d.id} · {d.action}</Button>)}
    {treatments.map(t => <Button size="sm" key={t.id} variant="outline"
      onClick={() => change({ chamberTreatments: withoutTreatment(t.id) })}>Clear treatment · {t.id}</Button>)}
    {clear}
  </>
  const delta = baseline.proposedArea - baseline.area
  const blockers = a?.blocked ?? [...h.blocked, ...impact.blocked]
  const warnings = a?.warnings ?? [...h.warnings, ...impact.warnings]
  const editFlow = (field: 'areaM2' | 'offsiteLps' | 'limitLps', value?: number) => {
    if (value !== undefined && (value < 0 || value > 1e6)) return reject('Check the area or flow.')
    change({ network: { ...network, nodes: network.nodes.map(n => n.id === id ? { ...n, [field]: value } : n) } })
  }
  const matched = isProposed ? millLaneChanges[id] : undefined
  const referenceRow = reference?.rows.find(r => r.id === matched)
  const referenceArea = proposed?.nodes.find(n => n.id === matched)?.areaM2
  const chosen = decision ?? current?.action ?? row.action
  const actions = actionSchema.options.map(action => ({ action, count: impact.rows.filter(r => r.action === action).length }))
  return <>
    <strong>{network.name}</strong>
    {a && <FieldHint>Plan arrows show existing flow. Amber follows the selected path, red flags other conflicts. Dashed lines show the new option.</FieldHint>}
    <span>{network.nodes.length} structures · {network.pipes.length} pipes · {h.rows.filter(r => r.kind === 'Outfall').length} exits</span>
    {action}
    <FieldHint>{network.source}</FieldHint>
    <span>Road area {fmt(baseline.area, 1)} → {fmt(baseline.proposedArea, 1)} m² ({delta > 0 ? '+' : ''}{fmt(delta, 1)} m²)</span>
    <span>Existing peak {fmt(h.existing)} L/s · {flags.length} assets flagged</span>
    {reference && <details>
      <summary className={heading}>Compare Proposed SW01 · {fmt(reference.existing)} L/s</summary>
      <FieldHint>{millLaneChangesSource} {proposed?.source}</FieldHint>
      {reference.rows.filter(r => r.kind === 'Outfall').map(r => <div key={r.id}>{r.id} · {fmt(r.existing)} L/s</div>)}
      <FieldHint>{reference.blocked.join(' ') || 'No known pipe capacity exceedance.'} Verify onward capacity.</FieldHint>
    </details>}
    <NativeSelect aria-label="Existing connection strategy" className={cell} value={study.strategy}
      onChange={e => change({ strategy: e.target.value as ExistingStudy['strategy'], connection: e.target.value === 'connect' ? tie?.id : undefined })}>
      <option value="auto">Compare existing ties and fixed outfall</option>
      <option value="connect">Use selected connection</option>
      <option value="separate">Use fixed outfall for new pipes</option>
    </NativeSelect>
    {study.strategy === 'connect' && <NativeSelect aria-label="Receiving structure" className={cell} value={study.connection}
      onChange={e => change({ connection: e.target.value })}>
      {junctions.map(n => <option key={n.id} value={n.id}>{n.id} · IL {fmt(n.invert, 3)} m</option>)}
    </NativeSelect>}
    <NativeSelect aria-label="Existing drainage objective" className={cell} value={study.objective}
      onChange={e => change({ objective: e.target.value as ExistingStudy['objective'] })}>
      {keys(criteria).map(k => <option key={k} value={k}>{criteria[k]}</option>)}
    </NativeSelect>
    <Button size="sm" variant="outline" aria-pressed={study.replaceRoad}
      onClick={() => change({ replaceRoad: !study.replaceRoad })}>{study.replaceRoad ? 'Replace existing road runoff' : 'Add to existing runoff'}</Button>
    <FieldHint>{study.replaceRoad ? 'All existing local areas are replaced. Off-site flows remain.' : 'All existing areas and off-site flows remain.'}</FieldHint>
    <Button size="sm" variant="outline" aria-pressed={!!study.divert}
      onClick={() => change({ divert: !study.divert })}>Automatic diversions · {study.divert ? 'On' : 'Off'}</Button>
    <Button size="sm" variant="outline" aria-pressed={study.reuseGullies}
      onClick={() => change({ reuseGullies: !study.reuseGullies })}>Consider existing gullies · {study.reuseGullies ? 'On' : 'Off'}</Button>
    <details>
      <summary className={heading}>Assets and interventions · {decisions.length} locked</summary>
      <div className={group}>
        <span>{actions.filter(q => q.count).map(q => q.count + ' ' + q.action).join(' · ')}</span>
        <NativeSelect aria-label="Existing asset" className={cell} value={id} onChange={e => select(e.target.value)}>
          {impact.rows.map(r => <option key={r.id} value={r.id}>{r.id} · {r.action}{r.locked ? ' · locked' : ''}{r.conflict ? ' · check' : ''}</option>)}
        </NativeSelect>
        <strong>{row.kind} · {row.action}{current && ' · locked'}</strong>
        {isProposed && <span>Proposed reference · {millLaneChanges[id]}</span>}
        {'from' in selected ? <>
          <span>{selected.from} → {selected.to} · DN {fmt(selected.diameter * 1000, 0)}</span>
          <span>IL {fmt(selected.us, 3)} → {fmt(selected.ds, 3)} m · fall {fmt((h.rows.find(r => r.id === id)?.gradient ?? 0) * 100)}%</span>
        </> : <>
          <span>Rim {fmt(selected.rim, 3)} m · IL {fmt(selected.invert, 3)} m</span>
          {selected.kind === 'Gully' && <span>Catchment {fmt(selected.areaM2, 1)} m²</span>}
          <span>Off-site {fmt(selected.offsiteLps)} L/s</span>
        </>}
        <span>{row.kind === 'Pipe' ? 'Crown cover' : 'Depth'} {fmt(row.existingCover, 3)} → {fmt(row.proposedCover, 3)} m</span>
        <span>Level change {fmt(row.levelDelta, 3)} m · gap {fmt(row.gap, 3)} m</span>
        <FieldHint>{row.reason}</FieldHint>
        {referenceRow && <FieldHint>Proposed SW01 flow · {fmt(referenceRow.existing)} L/s at {referenceRow.id}.</FieldHint>}
        {referenceArea !== undefined && <FieldHint>Proposed SW01 local catchment · {fmt(referenceArea, 1)} m².</FieldHint>}
        <NativeSelect className={cell} aria-label="Survey condition" value={selected.condition ?? 'Unknown'} onChange={e => {
          const condition = e.target.value as ExistingNetwork['nodes'][number]['condition']
          change({ network: { ...network, nodes: network.nodes.map(n => n.id === id ? { ...n, condition } : n),
            pipes: network.pipes.map(n => n.id === id ? { ...n, condition } : n) } })
        }}>
          <option value="Unknown">Condition unknown</option>
          <option value="Good">Good</option><option value="Poor">Poor</option><option value="Failed">Failed</option>
        </NativeSelect>
        {'kind' in selected && <details>
          <summary className={heading}>Surveyed areas and flows</summary>
          <FieldHint>Blank values are unknown. Enter verified off-site contributions independently of road runoff.</FieldHint>
          {(['areaM2', 'offsiteLps', ...(selected.boundary || selected.kind === 'Outfall' ? ['limitLps'] : [])] as const).map(k => {
            const key = k as 'areaM2' | 'offsiteLps' | 'limitLps'
            const label = { areaM2: 'Local area (m²)', offsiteLps: 'Off-site inflow (L/s)', limitLps: 'Exit limit (L/s)' }[key]
            return <label className="grid gap-1 py-1" key={id + key}>{label}
              <Input aria-label={label} className={cell} inputMode="decimal" placeholder="Unknown" defaultValue={selected[key]}
                onBlur={e => {
                  const text = e.currentTarget.value.trim()
                  const value = text ? Number(text) : undefined
                  if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1e6)) {
                    e.currentTarget.value = String(selected[key] ?? '')
                    reject('Enter a non-negative area or flow.')
                  } else if (value !== selected[key]) editFlow(key, value)
                }} />
            </label>
          })}
        </details>}
        <FieldHint>Downstream · {path.join(' → ')}</FieldHint>
        <NativeSelect aria-label="Intervention" className={cell} value={chosen} onChange={e => decide(e.target.value as Intervention)}>
          {actionSchema.options.map(k => <option key={k} value={k}>{k}</option>)}
        </NativeSelect>
        <Input className={cell} aria-label="Decision note" placeholder="Decision note" maxLength={256} value={note} onChange={e => setNote(e.target.value)} />
        <Button size="sm" variant="outline" onClick={() => approve(chosen)}>Lock decision</Button>
        {current && <Button size="sm" variant="outline" onClick={() => approve()}>Release decision</Button>}
        <FieldHint>Locks persist when you apply the network. Release locks before closing the assessment.</FieldHint>
        {'kind' in selected && selected.kind !== 'Outfall' &&
          <ChamberTreatmentEditor key={id} node={selected} treatment={treatments.find(t => t.id === id)}
            change={value => {
              const next = withoutTreatment(id)
              if (value) next.push(value)
              change({ chamberTreatments: next.length ? next : undefined })
            }} />}
      </div>
    </details>
    {a && <>
      <strong>{a.compared} layouts assessed · option {job?.Search.Rank}</strong>
      <span>{a.connection ? a.path.join(' → ') : 'Fixed outfall'} · {a.reused.length} reused gullies</span>
      {a.reused.map(g => <span key={g.id}>{g.id} · {fmt(g.areaM2, 1)} m² · {fmt(g.flowLps)} L/s</span>)}
      <span>Install incl. allowances {fmt(impact.newLength, 1)} m · reuse {fmt(impact.reusedLength, 1)} m · trench {fmt(impact.excavation, 1)} m³</span>
      <span>Indicative £{fmt(impact.cost, 0)} · {fmt(impact.carbon / 1000)} tCO₂e</span>
      <span>Total proposed {fmt(h.proposed + a.separateLps)} L/s · combined {fmt(h.combined + a.separateLps)} L/s</span>
      <FieldHint>Removed local runoff {fmt(h.removed)} L/s · separate outfall {fmt(a.separateLps)} L/s. Verify discharge and dynamic routing.</FieldHint>
    </>}
    <details>
      <summary className={heading}>Capacity and downstream flows</summary>
      <FieldHint>{a ? 'Existing / proposed contribution / combined · available full bore or discharge limit, L/s.' :
        'Existing peak / capacity, L/s. Generate an option for combined flows.'} Select a link to trace it.</FieldHint>
      <div className="grid max-h-56 gap-1 overflow-y-auto tabular-nums">
        {h.rows.map(r => <Button size="sm" key={r.id} variant="ghost" className="h-auto flex-wrap justify-start text-xs"
          onClick={() => select(r.id)}>
          {r.id} {r.overload ? '· over limit' : ''} · {fmt(r.existing)} {a && ' / ' + fmt(r.proposed) + ' / ' + fmt(r.combined)} · {fmt(r.capacity)}
        </Button>)}
      </div>
    </details>
    <details>
      <summary className={heading}>Construction rates and carbon</summary>
      <FieldHint>Illustrative allowances in £ and kgCO₂e. Check quantities and replace the rates before comparing options.</FieldHint>
      <div className={pair}>{keys(rateNames).map(k => <Measure key={k} title={rateNames[k]} value={study.rates[k]}
        reject={reject} commit={n => n >= 0 && n <= 1e7 ? change({ rates: { ...study.rates, [k]: n } }) : reject('Check unit rate.')} />)}</div>
    </details>
    {blockers.length > 0 && <Alert variant="destructive" className="text-xs">{blockers.join(' ')}</Alert>}
    <details>
      <summary className={heading}>Assumptions and gaps ({warnings.length})</summary>
      {warnings.map((q, i) => <FieldHint key={i}>{q}</FieldHint>)}
    </details>
    <div className={pair}>
      <Button size="sm" variant="outline" onClick={() => save('existing-survey', network)}>Survey JSON</Button>
      <Button size="sm" variant="outline" onClick={() => save('existing-assessment', {
        status: 'REVIEW ONLY', project: model.modelId, revision: model.revision, settings: p, baseline,
        option: job?.Search, assessment: a, diversions: job?.Diversions, proposed, reference, matches: isProposed ? millLaneChanges : undefined,
      })}>Assessment JSON</Button>
    </div>
    {clear}
  </>
}

export function ExistingDrainage(props: Props) {
  const { model, p, demo, update, reject, disabled } = props
  const file = useRef<HTMLInputElement>(null)
  function start(network: ExistingNetwork, replaceRoad = false) {
    const existing = { ...existingStudy(network), replaceRoad, divert: true }
    reviewExisting(civilExchange(model), { ...p, existing })
    update({ existing })
  }
  async function load(input: File) {
    try {
      if (input.size > 2000000) throw Error('Choose a survey smaller than 2 MB.')
      const raw: unknown = JSON.parse(await input.text())
      const data = existingNetworkSchema.safeParse(raw)
      if (!data.success) throw Error('Check survey JSON at ' + data.error.issues[0]?.path.join('.'))
      start(data.data)
    } catch (e) { reject(reason(e)) }
  }
  const systems = props.networks.filter(n => n.serviceKind === "civil.storm" && n.id !== "highway-sw-sys-highway-drainage-review-only")
  return <fieldset disabled={disabled} className={group}>
    <strong>Existing Drainage Assessment</strong>
    {p.existing ? <Study {...props} study={p.existing} /> : <>
      {demo && <Button size="sm" variant="outline" onClick={() => {
        try { start(millLaneDrainage, true) } catch (e) { reject(reason(e)) }
      }}>Assess existing drainage</Button>}
      {systems.map(n => <Button key={n.id} size="sm" variant="outline" onClick={() => {
        try { start(nativeStormSurvey(civilExchange(model), n.id)) } catch (e) { reject(reason(e)) }
      }}>Assess {n.name}</Button>)}
      <Input hidden type="file" ref={file} className="hidden" aria-label="Existing survey JSON" accept=".json"
        onChange={e => {
          const input = e.currentTarget.files?.[0]
          if (input) void load(input)
          e.currentTarget.value = ''
        }} />
      <Button size="sm" variant="outline" onClick={() => file.current?.click()}>Load existing survey</Button>
      <FieldHint>{demo && 'Use Mill Lane R08 Existing SW01 or your own survey. '}Survey JSON uses grid metres, directed pipes and independent inverts.</FieldHint>
      {props.action}
    </>}
  </fieldset>
}

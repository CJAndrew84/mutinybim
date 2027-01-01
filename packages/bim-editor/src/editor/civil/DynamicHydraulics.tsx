// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, FieldHint, NativeSelect } from '@permitzip/bim-ui'
import { defaultDynamicSettings, type DrainageJob, type DynamicScenario, type DynamicSettings } from '@permitzip/bim-pack-civil/ui'
import { cell, group, pair } from './NetworkReport'
import { Measure } from './CivilMeasure'
import { reason } from './civil-session'
import { routeStorm, type StormResult } from './swmm-engine'
import { stormArchive } from './storm-report'

const labels = { existing: 'Existing', proposed: 'New works alone', combined: 'Combined' }
const heading = 'cursor-pointer py-1 font-medium'
function Hydrograph({ result }: { result: StormResult }) {
  const [index, select] = useState(1)
  const [time, seek] = useState(0)
  const { series, interval, summary: q } = result
  const line = series[index]
  if (!line) return null
  const { values, unit } = line
  const min = Math.min(...values), max = Math.max(...values)
  const x = (i: number) => 4 + 292 * i / Math.max(1, values.length - 1)
  const y = (v: number) => 90 - 80 * (v - min) / (max - min || 1)
  const value = values[time] ?? 0
  const seconds = (time + 1) * interval
  return <div className={group}>
    <span>{result.input.areaM2.toFixed(1)} m² · {result.input.offsiteLps.toFixed(2)} L/s off-site</span>
    <span>Volumes (m³, rounded) · {q.initialM3} initially stored · {q.inflowM3} in · {q.outflowM3} out · {q.floodM3} lost to flooding · {q.storedM3} remaining</span>
    <span>Continuity error {q.continuityPct}% · {q.nonConvergingPct}% of steps failed to converge</span>
    {q.warnings.map((s, i) => <FieldHint key={i}>{s}</FieldHint>)}
    <NativeSelect className={cell} aria-label="Hydrograph" value={index} onChange={e => select(Number(e.target.value))}>
      {series.map((s, i) => <option key={i} value={i}>{s.id} ({s.unit})</option>)}
    </NativeSelect>
    <svg viewBox="0 0 300 100" className="w-full" role="img" aria-label={line.id + ' over time'}>
      {[10, 50, 90].map(k => <line key={k} x1={4} x2={296} y1={k} y2={k} stroke="currentColor" opacity=".2" />)}
      <polyline fill="none" stroke="var(--mutiny-selection)" strokeWidth={2}
        points={values.map((v, i) => x(i) + ',' + y(v)).join(' ')} />
      <line x1={x(time)} x2={x(time)} y1={0} y2={100} stroke="currentColor" />
      <circle cx={x(time)} cy={y(value)} r={3} fill="currentColor" />
    </svg>
    <input type="range" min={0} max={values.length - 1} value={time} aria-label="Hydrograph time"
      onChange={e => seek(Number(e.target.value))} />
    <span className="tabular-nums">{(seconds / 60).toFixed(1)} min · {value.toFixed(3)} {unit}</span>
    <FieldHint>{interval} s samples · range {min.toFixed(3)} to {max.toFixed(3)} {unit} over {(interval * values.length / 60).toFixed(1)} min.
      Peaks in the routing report can occur between samples.</FieldHint>
    <details>
      <summary className={heading}>Maximum levels and flows</summary>
      <div className="grid max-h-56 gap-1 overflow-y-auto tabular-nums">
        {q.nodes.map(n => <span key={n.key}>{n.id} · HGL {n.maxHglM} m · depth {n.maxDepthM} m
          {n.surcharged && ' · surcharged ' + n.surchargeHours + ' h'}{n.flooded && ' · flooded, peak ' + n.peakFloodLps + ' L/s'}</span>)}
        {q.links.map(l => <span key={l.key}>{l.id} · {l.peakLps} L/s
          {l.maxVelocityMps && ' · ' + l.maxVelocityMps + ' m/s'}{l.fullHours > 0 && ' · full ' + l.fullHours + ' h'}</span>)}
      </div>
    </details>
    <details>
      <summary className={heading}>Hydraulic assumptions</summary>
      {result.input.notes.map((s, i) => <FieldHint key={i}>{s}</FieldHint>)}
    </details>
  </div>
}

export function DynamicHydraulics({ job }: { job: DrainageJob }) {
  const [settings, edit] = useState(defaultDynamicSettings)
  const [runs, show] = useState<StormResult[]>([])
  const [active, inspect] = useState<DynamicScenario>('combined')
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const current = runs.find(r => r.scenario === active) ?? runs[0]
  function change(patch: Partial<DynamicSettings>) {
    show([])
    edit({ ...settings, ...patch })
    warn('')
  }
  const study = job.Settings.existing
  const { rain, duration, discharge } = job.Settings
  const scenarios: DynamicScenario[] = study ? ['existing', 'proposed', 'combined'] : ['proposed']
  async function run() {
    const next = new AbortController()
    controller.current = next
    show([])
    warn('')
    try {
      const results: StormResult[] = []
      for (const scenario of scenarios) {
        wait(labels[scenario])
        results.push(await routeStorm(job, scenario, settings, next.signal))
      }
      if (!next.signal.aborted) show(results)
    } catch (e) { if (!next.signal.aborted) warn(reason(e)) }
    finally { if (controller.current === next) { controller.current = null; wait('') } }
  }
  return <div className={group}>
    <strong>Dynamic hydraulics · EPA SWMM 5.2.2</strong>
    <FieldHint>Dynamic wave · {rain} mm/h mean for {duration} min · direct runoff. Trials are local to this preview.
      {study && ' Combined includes the existing system, selected tie-in and any generated diversions.'}
      {' '}Verify gully capture, inflows and downstream levels before design use.</FieldHint>
    <fieldset className={group} disabled={!!busy}>
      <NativeSelect className={cell} value={settings.profile} aria-label="Storm profile"
        onChange={e => change({ profile: e.target.value === 'block' ? 'block' : 'triangular' })}>
        <option value="block">Block storm</option>
        <option value="triangular">Triangle · equal volume</option>
      </NativeSelect>
      <div className={pair}>
        <Measure title="Tailwater (m)" value={settings.tailwaterM} reject={warn} commit={tailwaterM => change({ tailwaterM })} />
        <Measure title="Trial storage (m³)" value={settings.storageM3} reject={warn} commit={storageM3 => change({ storageM3 })} />
      </div>
      <FieldHint>Tailwater above terminal inverts, zero for free discharge. Storage at the proposed outlet uses 1 m active depth,
        0.3 m freeboard and a {discharge} L/s control. Zero omits control.</FieldHint>
    </fieldset>
    {busy ? <Button size="sm" variant="outline" onClick={() => controller.current?.abort()}>Cancel · routing {busy}</Button> :
      <Button size="sm" variant="outline" disabled={!!job.Diversions?.blocked.length || !!job.Assessment?.blocked.length}
        onClick={() => void run()}>Run dynamic hydraulics</Button>}
    {error && <Alert variant="destructive" className="text-xs">{error}</Alert>}
    {current && <>
      <strong>Peak discharge at all exits</strong>
      {runs.map(({ scenario, summary: q }) => <Button key={scenario} size="sm" variant="outline"
        className="h-auto flex-wrap justify-start text-xs" aria-pressed={current.scenario === scenario} onClick={() => inspect(scenario)}>
        {labels[scenario]} · {q.peakLps} L/s · {q.nodes.filter(n => n.surcharged).length} surcharged
        {' · '}{q.nodes.filter(n => n.flooded).length} flooded{q.warnings.length || q.nonConvergingPct ? ' · check solver' : ''}
      </Button>)}
      <strong>{labels[current.scenario]} · routing results</strong>
      <Hydrograph key={current.scenario} result={current} />
      <Button size="sm" variant="outline" onClick={() => {
        try { stormArchive(job, settings, runs) } catch (e) { warn(reason(e)) }
      }}>SWMM results ZIP</Button>
    </>}
  </div>
}

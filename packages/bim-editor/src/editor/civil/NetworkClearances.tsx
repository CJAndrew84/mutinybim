// SPDX-License-Identifier: Apache-2.0
import { Button, FieldHint, NativeSelect } from '@permitzip/bim-ui'
import { Crosshair } from 'lucide-react'
import type { ModelState } from '@permitzip/bim-kernel'
import { corridorHit, networkClearances, type NetworkClearance, type NetworkPipe, type NetworkSummary } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { group, pair } from './NetworkReport'
import { metres, reason, type CivilSession } from './civil-session'

const title = { clear: 'Clear', vertical_clearance: 'Vertical shortfall', horizontal_clearance: 'Horizontal shortfall', clash: 'Clash' }
const key = (c: NetworkClearance) => JSON.stringify([c.segmentAId, c.segmentBId])
const ink = (c: NetworkClearance) => c.status === 'clear' ? 'var(--mutiny-viewer-axis-y)' : c.status === 'clash' ? 'var(--mutiny-danger)' : 'var(--mutiny-warning)'
type Props = { model: ModelState, s: CivilSession }
function results({ model, s }: Props) {
  return networkClearances(model, s.networkLimits.vertical, s.networkLimits.horizontal)
}

export function ClearanceMarkers(props: Props) {
  const { s } = props
  if (s.mode !== 'Networks' || s.networkDraft) return null
  return <g aria-label="Saved network crossing checks" fill="none">
    {results(props).map(c => {
      const selected = key(c) === s.networkLimits.selection
      return <circle key={key(c)} cx={c.pointMm.x} cy={c.pointMm.y} r={selected ? 2000 : 1000} stroke={ink(c)}
        strokeWidth={selected ? 3.5 : 1.8} vectorEffect="non-scaling-stroke"><title>{title[c.status]}</title></circle>
    })}
  </g>
}

/** Plot the checked envelopes, including the actual crossing station along this run, with independent horizontal and vertical scales. */
function CrossingProfile({ c, pipe, isA }: { c: NetworkClearance, pipe: NetworkPipe, isA: boolean }) {
  const length = Math.hypot(pipe.end.x - pipe.start.x, pipe.end.y - pipe.start.y)
  if (length < 1) return null
  const at = isA ? c.stationAMm : c.stationBMm
  const own = isA ? c.centerlineZAMm : c.centerlineZBMm
  const other = isA ? c.centerlineZBMm : c.centerlineZAMm
  const ownR = (isA ? c.outerDiameterAMm : c.outerDiameterBMm) / 2
  const otherR = (isA ? c.outerDiameterBMm : c.outerDiameterAMm) / 2
  const fall = (pipe.gradientPct ?? (pipe.start.z - pipe.end.z) / length * 100) / 100
  const z0 = own + fall * at, z1 = own - fall * (length - at)
  const high = Math.max(z0 + ownR, z1 + ownR, other + otherR)
  const low = Math.min(z0 - ownR, z1 - ownR, other - otherR)
  const x = 14 + at * 244 / length
  const y = (z: number) => 23 + 79 * (high - z) / Math.max(1, high - low)
  const line = 'var(--mutiny-viewer-axis-z)'
  return <>
    <svg role="img" aria-label="Pipe crossing long section" viewBox="0 0 272 126" className="w-full bg-(--mutiny-canvas)">
      <g fontSize="10" fill="var(--mutiny-text)">
        <text x="12" y="14">CL {metres(z0)} m</text><text x="260" y="14" textAnchor="end">{metres(z1)} m</text>
        <path d={'M14 ' + y(z0 + ownR) + ' L258 ' + y(z1 + ownR) + ' V' + y(z1 - ownR) + ' L14 ' + y(z0 - ownR) + 'Z'}
          fill={line} fillOpacity=".24" stroke={line} />
        <line x1={x} y1="17" x2={x} y2="107" stroke={ink(c)} strokeDasharray="3 3" />
        <ellipse cx={x} cy={y(other)} rx={Math.max(1, otherR * 244 / length)} ry={Math.max(1, y(other) - y(other + otherR))}
          stroke={ink(c)} fill={ink(c)} fillOpacity=".45" />
        <text x="12" y="119">0 m</text><text x="260" y="119" textAnchor="end">{metres(length)} m</text>
        <text x="136" y="119" textAnchor="middle">At {metres(at)} m</text>
      </g>
    </svg>
    <FieldHint>{pipe.name} CL {metres(own)} m · other CL {metres(other)} m. Vertical scale exaggerated. Section projects the second envelope at closest approach.</FieldHint>
  </>
}

export function ClearanceReview({ model, s, networks, selected }: Props & { networks: NetworkSummary[], selected: NetworkSummary }) {
  const hits = results({ model, s }).filter(c => c.systemAId === selected.id || c.systemBId === selected.id)
  const { networkLimits: limits, setNetworkLimits } = s
  const other = (c: NetworkClearance) => networks.find(n => n.id === (c.systemAId === selected.id ? c.systemBId : c.systemAId))
  const active = hits.find(c => key(c) === limits.selection) ?? hits[0]
  const isA = active?.systemAId === selected.id
  const pipe = active && selected.pipes.find(p => p.id === (isA ? active.segmentAId : active.segmentBId))
  function threshold(field: 'vertical' | 'horizontal', value: number) {
    if (value < 0 || value > 100000) return s.fail('Choose a clearance from 0 to 100,000 mm.')
    s.reset()
    setNetworkLimits({ ...limits, [field]: value })
  }
  function locate(c: NetworkClearance) {
    try {
      setNetworkLimits({ ...limits, selection: key(c) })
      const hit = corridorHit(s.design.alignment, c.pointMm, s.design.startStationMm)
      s.seek(hit.stationMm)
      s.notify('Ch. ' + metres(hit.stationMm) + ' m · offset ' + metres(hit.offsetMm) + ' m')
    } catch (e) { s.fail(reason(e)) }
  }
  return <div className={group}>
    <strong>Crossings and clearances</strong>
    <div className={pair}>
      <Measure title="Vertical (mm)" value={limits.vertical} commit={v => threshold('vertical', v)} reject={s.fail} />
      <Measure title="Horizontal (mm)" value={limits.horizontal} commit={v => threshold('horizontal', v)} reject={s.fail} />
    </div>
    <span>{hits.length} checked · {hits.filter(c => c.status !== 'clear').length} findings</span>
    {active && <>
      <NativeSelect aria-label="Network crossing" className="h-8 min-w-0 text-xs" value={key(active)} onChange={e => {
        const chosen = hits.find(c => key(c) === e.target.value)
        if (chosen) locate(chosen)
      }}>{hits.map((c, i) => <option key={key(c)} value={key(c)}>{i + 1} · {other(c)?.name} · {title[c.status]}</option>)}</NativeSelect>
      <strong>{title[active.status]} · {active.kind === 'crossing' ? 'Plan crossing' : 'Near approach'}</strong>
      <span>Vertical {active.verticalClearanceMm.toFixed(0)} mm{active.kind === 'parallel' && ' · Horizontal ' + active.horizontalClearanceMm.toFixed(0) + ' mm'}</span>
      <span>Required {active.requiredMm} mm · E {metres(active.pointMm.x)} · N {metres(active.pointMm.y)}</span>
      <Button size="sm" variant="outline" onClick={() => locate(active)}><Crosshair /> Locate crossing</Button>
      {pipe && <CrossingProfile pipe={pipe} c={active} isA={isA} />}
    </>}
    <FieldHint>Saved systems only. Compares plan crossings and close approaches using authored outside diameters where available, otherwise nominal sizes. Thresholds are working assumptions for this session.</FieldHint>
  </div>
}

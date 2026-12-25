// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState } from 'react'
import { Crosshair, Plus, Trash2 } from 'lucide-react'
import { Button, FieldHint, NativeSelect } from '@permitzip/bim-ui'
import {
  bankCurve, corridorLengthMm, horizontalElements, superelevationAt, type CorridorDesign,
} from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'

interface Props {
  design: CorridorDesign
  stationMm: number
  seek: (s: number) => void
  change: (patch: Partial<CorridorDesign>) => void
  reject: (message: string) => void
}
type Rows = NonNullable<CorridorDesign['superelevation']>
type Arc = ReturnType<typeof horizontalElements>[number]
const grid = 'grid min-w-56 grid-cols-[28px_1.25fr_1fr_1fr_28px] items-center gap-1'
const m = (s: number) => (s / 1000).toFixed(3)

function Runoff({ design, arcs, reject, change, seek }: Props & { arcs: Arc[] }) {
  const [active, set] = useState<number>()
  const arc = arcs.find(e => e.index === active) ?? arcs[0]
  if (!arc) return null
  return <div className="flex flex-col gap-2">
    <NativeSelect aria-label="Arc for full bank" className="h-8 px-2 text-xs" value={arc.index} onChange={event => {
      const next = arcs.find(e => e.index === Number(event.target.value))
      if (next) { set(next.index); seek(next.startStationMm) }
    }}>
      {arcs.map(e => <option key={e.index} value={e.index}>
        {e.sweepDeg > 0 ? 'Right' : 'Left'} · Ch. {m(e.startStationMm)} – {m(e.endStationMm)}
      </option>)}
    </NativeSelect>
    <BankInputs key={arc.index + '-' + arc.startStationMm + '-' + arc.endStationMm} design={design} arc={arc} reject={reject} run={options => {
      try {
        change({ superelevation: bankCurve(design, { index: arc.index, ...options }) })
        seek(arc.startStationMm)
      } catch (e) { reject(e instanceof Error ? e.message : 'Review the transition lengths.') }
    }} />
  </div>
}

function BankInputs({ design, arc, reject, run }: Pick<Props, 'design' | 'reject'> & {
  arc: Arc, run: (options: { ratePct: number; runInMm: number; runOutMm: number }) => void
}) {
  const elements = horizontalElements(design.alignment, design.startStationMm)
  function available(index: number) {
    const e = elements[index]
    if (!e) return 0
    return design.alignment[index]?.transition ? e.lengthMm : Math.min(e.lengthMm, 15000)
  }
  const [rate, rateTo] = useState(5)
  const [before, beforeTo] = useState(() => available(arc.index - 1))
  const [after, afterTo] = useState(() => available(arc.index + 1))
  return <>
    <div className="grid grid-cols-3 gap-1.5 @max-[205px]/civil:grid-cols-1">
      <Measure title="Bank (%)" value={rate} commit={v => v > 0 && v <= 100 ? rateTo(v) : reject('Use a positive bank up to 100%.')} reject={reject} />
      <Measure title="Run in (m)" value={before / 1000} commit={v => v >= 0 ? beforeTo(v * 1000) : reject('Use a positive run.')} reject={reject} />
      <Measure title="Run out (m)" value={after / 1000} commit={v => v >= 0 ? afterTo(v * 1000) : reject('Use a positive run.')} reject={reject} />
    </div>
    <FieldHint>Lift the {arc.sweepDeg > 0 ? 'left' : 'right'} edge and lower the opposite edge. Replace controls from {m(arc.startStationMm - before)} to {m(arc.endStationMm + after)} m.</FieldHint>
    <Button size="sm" variant="outline" onClick={() => run({ ratePct: rate, runInMm: before, runOutMm: after })}>Bank curve</Button>
  </>
}

function Plot({ design, stationMm: station, end }: Pick<Props, 'design' | 'stationMm'> & { end: number }) {
  const start = design.startStationMm
  const rows = [superelevationAt(design, start), ...design.superelevation ?? [], superelevationAt(design, end)]
  const extent = Math.max(1, ...rows.flatMap(r => [Math.abs(r.leftPct), Math.abs(r.rightPct)]))
  const x = (s: number) => 4 + (s - start) * 252 / Math.max(0.001, end - start)
  const points = (side: 'leftPct' | 'rightPct') => rows.map(p => x(p.stationMm) + ',' + (31 - 26 * p[side] / extent)).join(' ')
  const { leftPct, rightPct } = superelevationAt(design, station)
  return <div>
    <div className="flex items-center justify-between">
      <span>Left {leftPct.toFixed(2)}%</span>
      <span className="text-(--mutiny-muted)">Ch. {m(station)}</span>
      <span>Right {rightPct.toFixed(2)}%</span>
    </div>
    <svg role="img" aria-label="Left and right crossfall through chainage" className="w-full bg-(--mutiny-canvas)" viewBox="0 0 260 62" fill="none">
      <path d="M0 31H260" stroke="var(--mutiny-border)" />
      <polyline points={points('leftPct')} stroke="currentColor" strokeWidth="1.5" />
      <polyline points={points('rightPct')} stroke="var(--mutiny-warning)" strokeWidth="2" strokeDasharray="4 3" />
      <path d={'M' + x(station) + ' 0v62'} stroke="var(--mutiny-viewer-hover)" strokeWidth="1.5" />
    </svg>
    <div className="flex justify-between text-(--mutiny-muted)"><span>{m(start)} m</span><span>Dashed · right</span><span>{m(end)} m</span></div>
  </div>
}

export function SuperelevationDesigner(props: Props) {
  const { design, stationMm, change, reject, seek } = props
  const { superelevation: rows = [], startStationMm: start } = design
  const end = start + corridorLengthMm(design.alignment)
  const at = Math.max(start, Math.min(end, stationMm))
  const arcs = horizontalElements(design.alignment, start).filter(e => !!design.alignment[e.index]?.bulge)
  const occupied = rows.some(r => Math.abs(at - r.stationMm) < 0.001)
  function update(next: Rows, focus?: number) {
    if (next.some(p => p.stationMm < start - 1e-5 || p.stationMm > end + 1e-5)) return reject('Choose a chainage on this alignment.')
    if (next.some((p, i) => p.stationMm - (next[i - 1]?.stationMm ?? -Infinity) < 0.001)) return reject('Keep crossfall controls in increasing order.')
    if (next.some(p => Math.max(Math.abs(p.leftPct), Math.abs(p.rightPct)) > 100)) return reject('Use crossfalls from −100% to 100%.')
    change({ superelevation: next.length ? next : undefined })
    if (focus !== undefined) seek(focus)
  }
  function add() {
    const stations = rows.length ? [at] : [start, ...(at - start > 0.001 && end - at > 0.001 ? [at] : []), end]
    update([...rows, ...stations.map(s => superelevationAt(design, s))].sort((a, b) => a.stationMm - b.stationMm))
  }
  return <div className="flex flex-col gap-2 border-t border-(--mutiny-border) pt-3">
    <div className="flex items-center justify-between">
      <strong>Superelevation</strong>
      {!!rows.length && <Button size="sm" variant="ghost" className="text-xs" onClick={() => update([])}>Reset crossfalls</Button>}
    </div>
    <FieldHint>Control falls from the axis to each outer edge. Negative falls away from the centre. Slopes vary linearly between controls, retaining shoulder breaks.</FieldHint>
    {!!rows.length && <>
      <Plot design={design} stationMm={at} end={end} />
      <div className="flex max-h-60 flex-col gap-1 overflow-auto">
        <div className={grid + ' sticky top-0 z-10 bg-(--mutiny-panel) pb-1 text-(--mutiny-muted)'}>
          <span /><span>Ch. m</span><span>Left %</span><span>Right %</span>
        </div>
        {rows.map((p, i) => <div key={i} className={grid}>
          <Button size="icon-sm" variant="ghost" aria-label={'Locate crossfall control ' + (i + 1)} onClick={() => seek(p.stationMm)}><Crosshair /></Button>
          {([['stationMm', 'Chainage (m)'], ['leftPct', 'Left (%)'], ['rightPct', 'Right (%)']] as const).map(([k, name]) => {
            const scale = k === 'stationMm' ? 1000 : 1
            return <Measure compact key={k} title={name + ' crossfall control ' + (i + 1)} value={p[k] / scale} reject={reject}
              commit={v => update(rows.map((r, j) => j === i ? { ...r, [k]: v * scale } : r), k === 'stationMm' ? v * scale : p.stationMm)} />
          })}
          <Button size="icon-sm" variant="ghost" aria-label={'Remove crossfall control ' + (i + 1)}
            onClick={() => update(rows.filter((_, j) => i !== j))}><Trash2 /></Button>
        </div>)}
      </div>
    </>}
    <Button size="sm" variant="outline" disabled={occupied || rows.length >= 500} onClick={add}>
      <Plus /> {rows.length ? 'Crossfall at ' + m(at) + ' m' : 'Create transitions'}
    </Button>
    <Runoff {...props} arcs={arcs} />
  </div>
}

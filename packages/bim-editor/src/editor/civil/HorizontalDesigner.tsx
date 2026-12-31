// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState } from 'react'
import { Measure } from './CivilMeasure'
import { ChevronLeft, ChevronRight, CornerUpRight, Plus, Scissors, Trash2 } from 'lucide-react'
import { Alert, Button, FieldHint, Input, Label, NativeSelect, Switch } from '@permitzip/bim-ui'
import {
  canRefitHorizontal, canRefitSpiral, editHorizontal, horizontalElements, type CorridorDesign, type HorizontalEdit, type HorizontalElement,
} from '@permitzip/bim-pack-civil/ui'

interface Props {
  design: CorridorDesign
  index: number
  stationMm?: number
  select: (index: number) => void
  change: (patch: Partial<CorridorDesign>) => void
  seek: (stationMm: number) => void
}
type Apply = (edit: HorizontalEdit, nextIndex?: number) => void
const pair = 'grid min-w-0 grid-cols-2 items-end gap-2'
const group = 'flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3'
const label = 'flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)'
const field = 'h-8 px-2 text-xs tabular-nums'
const m = (mm: number) => (mm / 1000).toFixed(3)
const rounded = (value: number) => String(Number(value.toFixed(6)))
const side = (angle: number) => angle < 0 ? 'left' : 'right'
const degrees = (angle: number) => (Number(angle.toFixed(4)) % 360).toFixed(4) + '°'

function SpiralRadii({ part, apply, reject }: { part: HorizontalElement, apply: Apply, reject: (reason: string) => void }) {
  const c = part.transition
  if (!c) return null
  const radius = (k: number) => k ? 1 / Math.abs(k) : 0
  const parameter = Math.sqrt(c.lengthMm / 1000 / Math.abs(c.endCurvaturePerM - c.startCurvaturePerM))
  const set = (start: boolean, v: number) => {
    if (v < 0) return reject('Enter a positive radius, or zero for a straight tangent.')
    const k = v ? -Math.sign(part.sweepDeg) / v : 0
    apply({ kind: 'setSpiral', index: part.index,
      startCurvaturePerM: start ? k : c.startCurvaturePerM, endCurvaturePerM: start ? c.endCurvaturePerM : k })
  }
  return <>
    <span>A {parameter.toFixed(3)} m</span>
    <Measure title="Entry radius (m)" value={radius(c.startCurvaturePerM)} reject={reject} commit={v => set(true, v)} />
    <Measure title="Exit radius (m)" value={radius(c.endCurvaturePerM)} reject={reject} commit={v => set(false, v)} />
  </>
}

function Outgoing({ part, apply, reject, stationMm, refit, fittedLength }: {
  fittedLength?: number
  part: HorizontalElement, refit: boolean, apply: Apply, reject: (reason: string) => void, stationMm?: number
}) {
  const { index, radiusMm, startBearingDeg, lengthMm, sweepDeg } = part
  const major = Math.abs(sweepDeg) > 180
  const initial = part.transition ? side(sweepDeg) + '-spiral' : radiusMm ? side(sweepDeg) + (major ? '-major' : '') : 'line'
  const [splitAt, setSplitAt] = useState('')
  const [holdTangents, setHoldTangents] = useState(true)
  const preserve = refit && holdTangents
  const middle = stationMm !== undefined && stationMm > part.startStationMm + 0.001 && stationMm < part.endStationMm - 0.001
    ? stationMm : part.startStationMm + lengthMm / 2
  const shape = (value: string) => {
    if (value === 'line') return apply({ kind: 'line', index })
    if (value.endsWith('-spiral')) {
      const direction = value.startsWith('left') ? 1 : -1
      const k = direction * 1000 / (radiusMm || Math.max(lengthMm * 2, 20000))
      const c = part.transition
      return apply({ kind: 'setSpiral', index, startCurvaturePerM: c ? direction * Math.abs(c.startCurvaturePerM) : 0,
        endCurvaturePerM: c ? direction * Math.abs(c.endCurvaturePerM) : k })
    }
    apply({
      kind: 'arc', index, turn: value.startsWith('left') ? 'left' : 'right',
      radiusMm: radiusMm || Math.max(20000, Math.ceil(lengthMm / 1000) * 1000),
      major: value.endsWith('-major'),
    })
  }
  return <div className={group}>
    <div className="flex flex-wrap items-baseline justify-between gap-1">
      <strong>Element {index + 1}</strong>
      <span className="text-(--mutiny-muted)">Ch. {m(part.startStationMm)} – {m(part.endStationMm)} m</span>
    </div>
    <div className={pair}>
      <Label className={label}>Geometry
        <NativeSelect aria-label="Element geometry" className={field} value={initial} onChange={e => shape(e.target.value)}>
          <option value="line">Tangent</option>
          <option value="left">Arc left</option><option value="right">Arc right</option>
          <option value="left-spiral">Spiral left</option><option value="right-spiral">Spiral right</option>
          <option value="left-major">Left &gt;180°</option><option value="right-major">Right &gt;180°</option>
        </NativeSelect>
      </Label>
      {part.transition ? <SpiralRadii part={part} apply={apply} reject={reject} /> : radiusMm ? <Measure title="Radius (m)" value={radiusMm / 1000} reject={reject}
        commit={v => apply(preserve && fittedLength ? { kind: 'spiral', index, radiusMm: v * 1000, lengthMm: fittedLength } :
          preserve ? { kind: 'fillet', index, radiusMm: v * 1000 } :
          { kind: 'arc', index, radiusMm: v * 1000, turn: side(sweepDeg), major })} />
        : <Label className={label}>Radius (m)<Input className={field} disabled value="∞" /></Label>}
      <Measure title="Start bearing (°)" value={startBearingDeg} reject={reject}
        commit={v => apply({ kind: 'set', index, bearingDeg: v, lengthMm })} />
      <Measure title="Length (m)" value={lengthMm / 1000} reject={reject}
        commit={v => apply({ kind: 'set', index, bearingDeg: startBearingDeg, lengthMm: v * 1000 })} />
    </div>
    {radiusMm > 0 && <div className="flex flex-wrap justify-between gap-1">
      <span>Sweep {degrees(Math.abs(sweepDeg))}</span><span>Exit {degrees(part.endBearingDeg)}</span>
    </div>}
    {refit && <Label className="flex items-center gap-2 text-xs">
      <Switch aria-label="Hold tangents on radius edits" checked={holdTangents} onCheckedChange={setHoldTangents} />
      Hold tangents on radius edits
    </Label>}
    <FieldHint>Bearings run clockwise from grid north. {part.transition ?
      'Use 0 for infinite radius. Editing a spiral moves its end. To refit a pair, select the middle arc. ' : radiusMm > 0 && (preserve ?
      'Radius moves both tangent points along the straights. ' : 'Radius holds both ends. ')}Bearing or length moves the end point.</FieldHint>
    <div className={pair}>
      <Label className={label}>Split at Ch. (m)
        <Input className={field} aria-label="Split at chainage (m)" value={splitAt} placeholder={m(middle)} inputMode="decimal" onChange={e => setSplitAt(e.target.value)} />
      </Label>
      <Button className="h-8" size="sm" variant="outline" onClick={() => {
        const station = splitAt.trim() ? Number(splitAt) * 1000 : middle
        apply({ kind: 'split', index, distanceMm: station - part.startStationMm }, index + 1)
      }}><Scissors /> Split</Button>
    </div>
  </div>
}

function Fillet({ part, apply, fittedLength }: { part: HorizontalElement, apply: Apply, fittedLength?: number }) {
  const [radius, setRadius] = useState(part.radiusMm ? rounded(part.radiusMm / 1000) : '')
  const [length, setLength] = useState(fittedLength ? rounded(fittedLength / 1000) : '')
  const pi = part.index - (fittedLength ? 1 : 0)
  const fit = () => {
    const radiusMm = Number(radius) * 1000
    if (!length.trim() || Number(length) === 0) apply({ kind: 'fillet', index: part.index, radiusMm }, pi)
    else apply({ kind: 'spiral', index: part.index, radiusMm, lengthMm: Number(length) * 1000 }, pi + 1)
  }
  return <div className={pair}>
    <Label className={label}>PI radius (m)
      <Input className={field} aria-label="PI radius (m)" value={radius} placeholder="Radius" inputMode="decimal" onChange={e => setRadius(e.target.value)} />
    </Label>
    <Label className={label}>Spiral each (m)
      <Input className={field} aria-label="Spiral length each (m)" value={length} placeholder="0" inputMode="decimal" onChange={e => setLength(e.target.value)} />
    </Label>
    <Button className="col-span-2 h-8" size="sm" variant="outline" disabled={!radius.trim()}
      title="Trim both tangents and fit a circular curve with optional entry and exit clothoids" onClick={fit}>
      <CornerUpRight />{Number(length) > 0 ? 'Fit spiral – arc – spiral' : 'Fit curve'}
    </Button>
  </div>
}

function Append({ last, apply }: { last: HorizontalElement, apply: Apply }) {
  const [kind, setKind] = useState('line')
  const [bearing, setBearing] = useState('')
  const [distance, setDistance] = useState('20')
  const [radius, setRadius] = useState('100')
  const lengthMm = Number(distance) * 1000
  const spiral = kind.includes('spiral')
  const bearingDeg = bearing.trim() ? Number(bearing) : last.endBearingDeg
  return <div className={group}>
    <strong>Extend alignment</strong>
    <div className={pair}>
      <Label className={label}>From final point
        <NativeSelect className={field} aria-label="Extension type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="line">Straight</option>
          <option value="left-spiral">Spiral in left</option><option value="right-spiral">Spiral in right</option>
          <option value="left-spiral-out">Spiral out left</option><option value="right-spiral-out">Spiral out right</option>
          <option value="left">Arc left</option><option value="right">Arc right</option>
        </NativeSelect>
      </Label>
      <Label className={label}>Length (m)
        <Input className={field} aria-label="Extension length (m)" value={distance} inputMode="decimal" onChange={e => setDistance(e.target.value)} />
      </Label>
      {kind === 'line' ? <Label className={label}>Bearing (°)
        <Input className={field} aria-label="Extension bearing (°)" value={bearing} placeholder={rounded(last.endBearingDeg)}
          inputMode="decimal" onChange={e => setBearing(e.target.value)} />
      </Label> : <Label className={label}>Radius (m)
        <Input className={field} aria-label="Extension radius (m)" value={radius} inputMode="decimal" onChange={e => setRadius(e.target.value)} />
      </Label>}
      <Button className="h-8" size="sm" variant="outline" onClick={() => apply(kind === 'line'
        ? { kind: 'append', bearingDeg, lengthMm }
        : spiral ? { kind: 'extendSpiral', radiusMm: Number(radius) * 1000, lengthMm, turn: kind.startsWith('left') ? 'left' : 'right', reverse: kind.endsWith('out') }
        : { kind: 'extendArc', radiusMm: Number(radius) * 1000, lengthMm, turn: kind === 'left' ? 'left' : 'right' }, last.index + 1)}>
        <Plus /> Add {kind === 'line' ? 'line' : spiral ? 'spiral' : 'arc'}
      </Button>
    </div>
    <FieldHint>{kind === 'line' ? 'Leave bearing blank to continue the end tangent.' : spiral ? 'In moves from straight to radius. Out moves from radius to straight.' : 'The arc starts tangent to the final element.'}</FieldHint>
  </div>
}

function measure(design: CorridorDesign) {
  try { return { elements: horizontalElements(design.alignment, design.startStationMm), reason: '' } }
  catch (e) { return { elements: [], reason: e instanceof Error ? e.message : 'Check the alignment.' } }
}

export function HorizontalDesigner({ design, index: selected, select, change, seek, stationMm }: Props) {
  const { alignment, startStationMm } = design
  const index = Math.max(0, Math.min(selected, alignment.length - 1))
  const [error, setError] = useState('')
  const { elements, reason } = measure(design)
  const vertex = alignment[index], part = elements[index], previous = elements[index - 1], last = elements.at(-1)
  const fittedLength = canRefitSpiral(elements, index) ? previous?.lengthMm : undefined
  const refit = !!fittedLength || canRefitHorizontal(elements, index)
  function choose(i: number, rows = elements) {
    setError('')
    select(i)
    const station = rows[i]?.startStationMm ?? rows.at(-1)?.endStationMm
    if (station !== undefined) seek(station)
  }
  const apply: Apply = (edit, nextIndex = index) => {
    try {
      const next = editHorizontal(alignment, edit)
      change({ alignment: next })
      choose(Math.min(next.length - 1, nextIndex), horizontalElements(next, startStationMm))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the element geometry.')
    }
  }

  return <div className="flex min-w-0 flex-col gap-3 text-xs tabular-nums">
    <div className="flex items-center gap-1">
      <Button size="icon-sm" variant="outline" aria-label="Previous control point" disabled={index <= 0} onClick={() => choose(index - 1)}><ChevronLeft /></Button>
      <NativeSelect className={field} aria-label="Horizontal control point" value={index} onChange={e => choose(Number(e.target.value))}>
        {alignment.map((_, i) => {
          const element = elements[i]
          const type = element ? element.transition ? 'Spiral ' + side(element.sweepDeg) : element.radiusMm ? 'Arc ' + side(element.sweepDeg) : 'Tangent' : i === alignment.length - 1 ? 'End' : 'Point'
          return <option key={i} value={i}>P{i + 1} · {type}</option>
        })}
      </NativeSelect>
      <Button size="icon-sm" variant="outline" aria-label="Next control point" disabled={index >= alignment.length - 1} onClick={() => choose(index + 1)}><ChevronRight /></Button>
      <Button size="icon-sm" variant="outline" aria-label="Delete control point" title="Remove point and connect its neighbours with a straight"
        disabled={!vertex || alignment.length <= 2} onClick={() => apply({ kind: 'remove', index }, Math.max(0, index - 1))}><Trash2 /></Button>
    </div>
    {(error || reason) && <Alert variant="destructive" className="text-xs">{error || reason}</Alert>}
    {vertex && <div className={pair} key={index}>
      <Measure title="Easting (m)" value={vertex.xMm / 1000} reject={setError}
        commit={v => apply({ kind: 'move', index, xMm: v * 1000, yMm: vertex.yMm })} />
      <Measure title="Northing (m)" value={vertex.yMm / 1000} reject={setError}
        commit={v => apply({ kind: 'move', index, xMm: vertex.xMm, yMm: v * 1000 })} />
      {index === 0 && <Measure title="Start Ch. (m)" value={startStationMm / 1000} reject={setError}
        commit={v => {
          if (Math.abs(v) > 1e7) return setError('Start chainage lies outside the model range.')
          setError('')
          change({ startStationMm: v * 1000 })
          seek(v * 1000)
        }} />}
      {previous && <span className="self-center text-(--mutiny-muted)">In {degrees(previous.endBearingDeg)}</span>}
      {part && previous && <span>{Math.abs(part.deflectionDeg) < 0.00005 ? 'Tangential' :
        'Δ ' + degrees(Math.abs(part.deflectionDeg)) + ' ' + side(part.deflectionDeg)}</span>}
      {last && (!previous || !part) && <span className="text-(--mutiny-muted)">End Ch. {m(last.endStationMm)} m</span>}
    </div>}
    {part && previous && ((!previous.radiusMm && !part.radiusMm) || refit) &&
      <Fillet key={index + '-' + part.radiusMm + '-' + fittedLength} part={part} apply={apply} fittedLength={fittedLength} />}
    {part && <Outgoing key={'element-' + index} part={part} refit={refit} fittedLength={fittedLength}
      apply={apply} reject={setError} stationMm={stationMm} />}
    {last && <Append key={'end-' + last.index} last={last} apply={apply} />}
  </div>
}

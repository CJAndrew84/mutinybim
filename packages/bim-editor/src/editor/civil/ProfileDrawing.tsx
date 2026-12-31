// SPDX-License-Identifier: Apache-2.0
'use client'

import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Maximize, Plus, ZoomIn, ZoomOut } from 'lucide-react'
import { Button, NativeSelect } from '@permitzip/bim-ui'
import {
  editVertical, insertVertical, verticalAt, verticalElements,
  type CorridorDesign, type CorridorReport, type VerticalElement,
} from '@permitzip/bim-pack-civil/ui'
import { gridPitch, metres } from './plan-view'
import type { VerticalProps } from './VerticalDesigner'

type Props = VerticalProps & { report: CorridorReport | null, expanded: boolean }
type Drag = { i: number, x: number, y: number, profile?: CorridorDesign['profile'] }
const ink = 'var(--mutiny-text)'
const paper = 'var(--mutiny-canvas)'
const muted = 'var(--mutiny-muted)'
const designInk = 'var(--mutiny-viewer-selection-outline)'
const cursor = 'var(--mutiny-viewer-hover)'
const earth = 'var(--mutiny-warning)'
const halo = { paintOrder: 'stroke', stroke: paper, strokeWidth: 4, strokeLinejoin: 'round' } as const
const level = (z: number) => (z / 1000).toFixed(3)
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))

function ticks(low: number, high: number, spacing: number) {
  const step = gridPitch(spacing)
  const first = Math.ceil(low / step)
  return Array.from({ length: Math.min(200, Math.floor(high / step) - first + 1) }, (_, j) => (first + j) * step)
}

function elementsOf(profile: CorridorDesign['profile']) {
  try { return verticalElements(profile) } catch { return [] }
}

function verticalFrame(props: Props, width: number, height: number, zoom: number, exaggeration: number) {
  const { design, report, expanded, stationMm } = props
  const axis = design.template.findIndex(t => t.offsetMm === 0)
  const ground = report?.sections.map((s, i) => ({ s: s.stationMm, z: report.axisGroundMm ? report.axisGroundMm[i] : report.groundMm?.[i]?.[axis] })) ?? []
  const data = design.profile.flatMap(p => [p.elevationMm, p.elevationMm - design.depthMm])
  for (const p of ground) if (p.z != null) data.push(p.z)
  const start = design.profile[0]?.stationMm ?? 0, end = design.profile.at(-1)?.stationMm ?? 0
  const chainage = clamp(stationMm, start, end)
  const band = expanded && height >= 240
  const l = band ? 132 : 84, r = width - 42, t = 12, b = height - (band ? 72 : 25)
  const span = Math.max(0.001, (end - start) / zoom)
  const min = clamp(chainage - span / 2, start, end - span)
  const sx = Math.max(1, r - l) / span
  const lo = Math.min(...data), hi = Math.max(...data)
  const sy = exaggeration ? sx * exaggeration : Math.max(1, b - t - 30) / Math.max(100, hi - lo)
  let datum = (hi + lo) / 2
  if (exaggeration) {
    try { datum = verticalAt(design.profile, chainage).elevationMm } catch { /* Invalid drafts fall back to the full extents. */ }
  }
  const x = (s: number) => l + (s - min) * sx
  const y = (z: number) => (b + t) / 2 - (z - datum) * sy
  const elevation = (v: number) => datum + ((b + t) / 2 - v) / sy
  const station = (u: number) => clamp(min + (u - l) / sx, start, end)
  const xs = ticks(min, Math.min(end, min + span), 96 / sx)
  const ys = ticks(elevation(b), elevation(t), 31 / sy)
  const trace = ground.map(({ s, z }, i) => z == null ? '' : (ground[i - 1]?.z == null ? 'M' : 'L') + x(s) + ',' + y(z)).join(' ').trim()
  return { x, y, sx, sy, min, max: min + span, start, end, chainage, elevation, station, xs, ys, l, r, t, b, band, trace }
}

type Frame = ReturnType<typeof verticalFrame>

function Grid({ frame, design }: { frame: Frame, design: CorridorDesign }) {
  const { l, r, t, b, band, x, y, xs, ys } = frame
  return <g fontSize={10} fill={muted} fontFamily="var(--mutiny-font-mono)">
    {ys.map(z => <g key={z}>
      <path stroke={muted} strokeOpacity=".22" d={'M' + l + ',' + y(z) + 'H' + r} />
      <text x={l - 11} y={y(z) + 3} textAnchor="end">{metres(z)}</text>
    </g>)}
    <path d={'M' + l + ',' + t + 'V' + b + 'H' + r} stroke={muted} fill="none" strokeOpacity=".65" />
    <text x={l - 39} y={b + 16} textAnchor="end">Ch. (m)</text>
    {band && <>
      <text x={l - 39} y={b + 38} textAnchor="end">Design (m)</text>
      <text x={l - 39} y={b + 60} textAnchor="end">Formation (m)</text>
      {[23, 45].map(dy => <path key={dy} stroke={muted} strokeOpacity=".25" d={'M0,' + (b + dy) + 'H' + r} />)}
    </>}
    {xs.map(s => {
      const z = band ? verticalAt(design.profile, s).elevationMm : null
      return <g key={s} textAnchor="middle">
        <path stroke={muted} strokeOpacity=".22" d={'M' + x(s) + ',' + t + 'V' + b} />
        <text x={x(s)} y={b + 16}>{metres(s)}</text>
        {z != null && <>
          <text x={x(s)} y={b + 38} fill={designInk}>{level(z)}</text>
          <text x={x(s)} y={b + 60}>{level(z - design.depthMm)}</text>
        </>}
      </g>
    })}
  </g>
}

/** A quadratic Bezier from BVC to EVC, with the PVI as its control point, is the exact symmetric parabola. */
function Trace({ frame, elements, index, depth }: { frame: Frame, elements: readonly VerticalElement[], index: number, depth: number }) {
  const { x, y, sy, l, r, b, t } = frame
  const xy = (s: number, z: number) => x(s) + ',' + y(z)
  const nodes = elements.map(v => xy(v.stationMm, v.elevationMm))
  const d = elements.map((v, i) => (i ? 'L' : 'M') + xy(v.beginMm, v.beginLevelMm) +
    (v.lengthMm ? 'Q' + nodes[i] + ' ' + xy(v.endMm, v.endLevelMm) : '')).join(' ')
  const drop = sy * depth
  const strip = elements.slice().reverse().map(v => 'L' + xy(v.endMm, v.endLevelMm - depth) +
    (v.lengthMm ? 'Q' + xy(v.stationMm, v.elevationMm - depth) + ' ' + xy(v.beginMm, v.beginLevelMm - depth) : '')).join(' ')
  return <>
    <path d={d + strip + 'Z'} fill="var(--mutiny-viewer-selection)" fillOpacity=".26" />
    <path d={d} fill="none" stroke={designInk} strokeOpacity=".65" transform={'translate(0,' + drop + ')'} />
    {frame.trace && <path d={frame.trace} fill="none" stroke={earth} strokeWidth="1.6" strokeDasharray="6 3" />}
    <polyline points={nodes.join(' ')} fill="none" stroke={muted} strokeDasharray="5 3" />
    <path d={d} data-testid="vertical-design-line" fill="none" stroke={designInk} strokeWidth="2.4" />
    {elements.map((v, i) => {
      const prev = elements[i - 1]
      const a = Math.max(l, x(prev?.endMm ?? v.beginMm)), c = Math.min(r, x(v.beginMm))
      const length = x(v.endMm) - x(v.beginMm)
      const g = v.inGradePct
      const mid = (a + c) / 2
      const z = g == null ? 0 : v.elevationMm + (frame.station(mid) - v.stationMm) * g / 100
      return <g key={i} fontSize={11} fill={ink} fontWeight="500" textAnchor="middle">
        {g != null && c - a > 78 && <text x={mid} y={clamp(y(z) - 11, t + 5, b - 5)} {...halo}>{g > 0 ? '+' : ''}{g.toFixed(2)}%</text>}
        {v.lengthMm > 0 && <>
          <circle cx={x(v.beginMm)} cy={y(v.beginLevelMm)} r="2.5" fill={designInk} />
          <circle cx={x(v.endMm)} cy={y(v.endLevelMm)} r="2.5" fill={designInk} />
          {length > 76 && v.k != null && <text x={x(v.stationMm)} y={clamp(y(v.elevationMm) - 14, t + 4, b - 5)} {...halo}>K {v.k.toFixed(2)}</text>}
          {v.turningStationMm != null && v.turningLevelMm != null &&
            <circle cx={x(v.turningStationMm)} cy={y(v.turningLevelMm)} r="2.8" fill={earth} />}
        </>}
        <circle cx={x(v.stationMm)} cy={y(v.elevationMm)} r={i === index ? 5 : 4}
          fill={i === index ? ink : paper} stroke={i === index ? paper : ink} strokeWidth="1.7"/>
      </g>
    })}
  </>
}

function usePlotSize() {
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 620, height: 160 })
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !globalThis.ResizeObserver) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { root, width: Math.max(160, size.width), height: Math.max(72, size.height) }
}

export function ProfileDrawing(props: Props) {
  const { design, index, seek, select, change } = props
  const { root, width, height } = usePlotSize()
  const clip = useId()
  const [zoom, setZoom] = useState(1)
  const [exaggeration, setExaggeration] = useState(0)
  const [insert, setInsert] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [error, setError] = useState('')
  const frame = verticalFrame(props, width, height, zoom, exaggeration)
  const { x, y, l, r, b, t, sx, sy, chainage, elevation, station } = frame
  const profile = drag?.profile ?? design.profile
  const elements = elementsOf(profile)
  const active = drag?.profile?.[drag.i]?.stationMm ?? chainage
  const at = elements.length ? verticalAt(profile, active) : null

  function position(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { u: (e.clientX - rect.left) * width / rect.width, v: (e.clientY - rect.top) * height / rect.height }
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || e.button !== 0 || !at) return
    const { u, v } = position(e)
    setError('')
    const target = station(u)
    if (insert) {
      try {
        const next = insertVertical(profile, target, Math.round(elevation(v)))
        change({ profile: next })
        select(next.findIndex(p => p.stationMm === target))
        seek(target)
        setInsert(false)
      } catch (err) { setError(err instanceof Error ? err.message : 'Choose a point on an open tangent.') }
      return
    }
    const i = profile.findIndex(p => Math.hypot(u - x(p.stationMm), v - y(p.elevationMm)) < 11)
    const point = profile[i]
    if (!point) return seek(target)
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ i, x: u, y: v })
    select(i)
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag || !e.isPrimary) return
    const { u, v } = position(e)
    const { i } = drag
    const p = design.profile[i]
    if (!p || Math.hypot(u - drag.x, v - drag.y) < 2) {
      if (drag.profile) setDrag({ ...drag, profile: undefined })
      return
    }
    const prev = elements[i - 1], next = elements[i + 1]
    const half = (p.curveLengthMm ?? 0) / 2
    const stationMm = prev && next && !e.shiftKey ?
      clamp(Math.round(p.stationMm + (u - drag.x) / sx), prev.endMm + half + .001, next.beginMm - half - .001) : p.stationMm
    try {
      const elevationMm = Math.round(p.elevationMm + (drag.y - v) / sy)
      setDrag({ ...drag, profile: editVertical(design.profile, i, { stationMm, elevationMm }) })
      setError('')
    } catch (err) { setError(err instanceof Error ? err.message : 'Cannot move this point.') }
  }

  function end(e: PointerEvent<SVGSVGElement>) {
    if (!drag || !e.isPrimary) return
    if (drag.profile) change({ profile: drag.profile })
    seek(profile[drag.i]?.stationMm ?? chainage)
    setDrag(null)
  }
  const ve = sy / sx
  return <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-(--mutiny-canvas) text-xs tabular-nums">
    <div role="toolbar" aria-label="Profile tools" className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-(--mutiny-border) bg-(--mutiny-panel) px-1.5">
      <Button size="sm" className="px-1.5 text-xs" aria-pressed={insert} variant={insert ? 'default' : 'ghost'}
        title="Pick a new intersection in the profile" onClick={() => { setInsert(!insert); setError('') }}><Plus /> PVI</Button>
      <NativeSelect className="h-6 w-auto shrink-0 border-none px-1 text-xs" value={exaggeration} aria-label="Vertical exaggeration"
        onChange={e => setExaggeration(Number(e.target.value))}>
        <option value={0}>Auto · {ve.toFixed(1)}×</option>
        {[1, 2, 5, 10, 20, 50, 100].map(n => <option key={n} value={n}>V {n}×</option>)}
      </NativeSelect>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom out profile" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}><ZoomOut /></Button>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom in profile" disabled={zoom >= 32} onClick={() => setZoom(zoom * 2)}><ZoomIn /></Button>
      <Button variant="ghost" size="icon-sm" aria-label="Fit profile" onClick={() => { setZoom(1); setExaggeration(0) }}><Maximize /></Button>
      {error ? <span role="alert" className="whitespace-nowrap text-(--mutiny-danger)">{error}</span> :
        <span className="ml-auto whitespace-nowrap pr-1 text-(--mutiny-muted)">{insert ? 'Pick chainage and level' : at && <>
          Ch. {level(active)} · Z {level(at.elevationMm)} m · {at.gradePct.toFixed(2)}%
          {frame.trace && <span className="ml-3"><svg className="mr-1 inline" width="18" height="6" aria-hidden><path d="M0 3h18" stroke={earth} strokeWidth="1.6" strokeDasharray="5 2" /></svg>Ground</span>}
        </>}</span>}
    </div>
    <div ref={root} className="min-h-0 flex-1">
      {!at ? <p className="px-3 text-(--mutiny-muted)">Check the profile chainages and curve lengths.</p> :
        <svg viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none"
          className={drag ? 'h-full w-full touch-none cursor-grabbing select-none' : 'h-full w-full touch-none cursor-crosshair select-none'}
          aria-label="Long section in metres" role="img" onPointerDown={down} onPointerMove={move} onPointerUp={end}
          onPointerCancel={() => setDrag(null)} onLostPointerCapture={() => setDrag(null)}>
          <title>Pick a chainage or drag a profile point. Hold Shift to lock its chainage.</title>
          <defs><clipPath id={clip}><rect x={l - 8} y={t - 8} width={r - l + 16} height={b - t + 16} /></clipPath></defs>
          <Grid frame={frame} design={{ ...design, profile }} />
          <g clipPath={'url(#' + clip + ')'}>
            <Trace frame={frame} elements={elements} index={index} depth={design.depthMm} />
            <path d={'M' + x(active) + ',' + t + 'V' + b} stroke={cursor} strokeDasharray="4 3" strokeWidth="1.5" />
            <circle cx={x(active)} cy={y(at.elevationMm)} r="3.5" fill={cursor} stroke={paper} strokeWidth="1.5" />
          </g>
        </svg>}
    </div>
  </div>
}

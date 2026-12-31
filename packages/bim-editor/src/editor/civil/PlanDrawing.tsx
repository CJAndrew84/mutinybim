// SPDX-License-Identifier: Apache-2.0
'use client'

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent, type ReactNode, type Ref } from 'react'
import { pointInPolygon, type Vec2 } from '@permitzip/bim-kernel'
import { editHorizontal, type CorridorDesign, type CorridorReport } from '@permitzip/bim-pack-civil/ui'
import { planFeature, type CivilPick } from './civil-pick'
import { PlanLayers } from './PlanLayers'
import { PlanTools, planHint } from './PlanTools'
import { closestNode, coords, distance, fitRoads, metres, planFrame, planHit, planRoad, snapPoint, type PlanTool, type View } from './plan-view'

export interface PlanCommands { select: () => void, fit: () => void }
interface Props {
  commands?: Ref<PlanCommands>
  design: CorridorDesign
  index: number
  select: (index: number) => void
  change: (patch: Partial<CorridorDesign>) => void
  seek: (stationMm: number) => void
  stationMm: number
  report: CorridorReport | null
  others: readonly CorridorDesign[]
  expanded: boolean
  underlay?: ReactNode
  overlay?: ReactNode
  onPick?: (object: CivilPick) => void
  onChoose?: (otherIndex: number) => void
}

interface Drag {
  origin: Vec2
  view: View
  pointer: number
  node: number
  feature: CivilPick | undefined
  panning: boolean
}

function pixel(el: SVGSVGElement, e: { clientX: number; clientY: number }) {
  const bounds = el.getBoundingClientRect()
  return { x: e.clientX - bounds.left, y: e.clientY - bounds.top }
}

const vertex = (p: Vec2) => ({ xMm: p.x, yMm: p.y })
const pointLabel = (p: Vec2) => 'E ' + (p.x / 1000).toFixed(3) + '   N ' + (p.y / 1000).toFixed(3)

export function PlanDrawing({ commands, design, index, select, change, seek, stationMm, report, others, expanded, underlay, overlay, onPick, onChoose }: Props) {
  const plot = useRef<SVGSVGElement>(null)
  const reference = useRef<SVGGElement>(null)
  const [size, setSize] = useState({ width: 780, height: 320 })
  const [view, setView] = useState<View | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const [tool, setTool] = useState<PlanTool>('Select')
  const [anchor, setAnchor] = useState<Vec2 | null>(null)
  const [snap, setSnap] = useState('nodes')
  const [error, setError] = useState('')
  const road = useMemo(() => planRoad(design, report), [design, report])
  const context = useMemo(() => others.map(d => {
    try { return planRoad(d) } catch { return planRoad(d, null) }
  }), [others])
  const frame = useMemo(() => planFrame(view ?? fitRoads([road, ...context], size), size), [view, road, context, size])
  const nodes = useMemo(() => [...road.nodes, ...context.flatMap(r => r.nodes)], [road, context])
  const node = drag?.node ?? -1
  const pen = tool === 'Extend' ? road.nodes.at(-1) : anchor

  useEffect(() => {
    const el = plot.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect
      if (rect && rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const el = plot.current
    if (!el) return
    function zoom(e: WheelEvent) {
      if (!el || e.ctrlKey || drag) return
      e.preventDefault()
      const step = e.deltaY * (e.deltaMode ? 16 : 1)
      setView(frame.zoom(Math.exp(-Math.min(500, Math.max(-500, step)) * .0016), pixel(el, e)))
    }
    el.addEventListener('wheel', zoom, { passive: false })
    return () => el.removeEventListener('wheel', zoom)
  }, [drag, frame])

  function pick(next: PlanTool) {
    setTool(next)
    setAnchor(null)
    setDrag(null)
    setCursor(null)
    setError('')
  }

  const fitAll = () => setView(fitRoads([road, ...context], size, reference.current?.getBBox?.()))
  useImperativeHandle(commands, () => ({ select: () => pick('Select'), fit: fitAll }))

  function point(p: Vec2) {
    const input = frame.world(p)
    if (tool === 'Split') return planHit(road, input).point
    if (tool === 'Select' && node === -1 || tool === 'Pan') return input
    const candidates = node < 0 ? nodes : nodes.filter((_, i) => i !== node)
    return snapPoint(input, snap, candidates, 9 / frame.scale)
  }

  function start(e: PointerEvent<SVGSVGElement>) {
    if (drag || e.button > 1) return
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const origin = pixel(e.currentTarget, e)
    const input = frame.world(origin)
    const panning = e.button === 1 || tool === 'Pan'
    const grip = tool === 'Select' && !panning ? closestNode(road.nodes, input, (e.pointerType === 'touch' ? 15 : 9) / frame.scale) : -1
    const feature = grip < 0 && tool === 'Select' && !panning ? planFeature(e.target) : undefined
    setDrag({ origin, feature, view: { x: frame.x, y: frame.y, scale: frame.scale }, pointer: e.pointerId, node: grip, panning })
    setError('')
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (drag && drag.pointer !== e.pointerId) return
    const p = pixel(e.currentTarget, e)
    if (drag && node === -1 && (drag.panning || distance(p, drag.origin) >= 4)) {
      const { x, y, scale } = drag.view
      setView({ x: x - (p.x - drag.origin.x) / scale, y: y + (p.y - drag.origin.y) / scale, scale })
      if (!drag.panning) setDrag({ ...drag, panning: true })
      setCursor(null)
    } else setCursor(point(p))
  }
  function apply(patch: Partial<CorridorDesign>, i: number) {
    const next = planRoad({ ...design, ...patch }, null)
    setView({ x: frame.x, y: frame.y, scale: frame.scale })
    change(patch)
    select(i)
    seek(next.stations[i] ?? next.end)
  }
  function draw(p: Vec2) {
    if (!pen) return setAnchor(p)
    if (distance(p, pen) < 1) return setError('Pick a different point.')
    if (tool === 'Draw') {
      const initial = design.profile[0], final = design.profile.at(-1)
      if (!initial || !final) throw new Error('The alignment needs a profile with two levels.')
      apply({ alignment: [vertex(pen), vertex(p)], profile: [initial, final], widths: undefined, sectionDirectionDeg: undefined,
        superelevation: undefined, offsets: undefined, openings: undefined, junction: undefined, tie: undefined }, 1)
      pick('Extend')
    } else {
      if (design.alignment.length >= 500) throw new Error('An alignment can have up to 500 points.')
      apply({ alignment: [...design.alignment, vertex(p)] }, design.alignment.length)
    }
  }
  function choose(p: Vec2) {
    const hit = planHit(road, p)
    if (tool === 'Split') {
      if (Math.abs(hit.offsetMm) * frame.scale > 22) throw new Error('Pick closer to the centreline.')
      apply({ alignment: editHorizontal(design.alignment, { kind: 'split', index: hit.index, distanceMm: hit.distanceMm }) }, hit.index + 1)
      pick('Select')
      return
    }
    let best = Math.abs(hit.offsetMm)
    let target = -1
    if (onChoose) context.forEach((r, i) => {
      const d = Math.abs(planHit(r, p).offsetMm)
      if (d < best && (d * frame.scale <= 16 || pointInPolygon(p, r.outline))) { best = d; target = i }
    })
    if (target >= 0) return onChoose?.(target)
    select(hit.index)
    seek(hit.stationMm)
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!drag || drag.pointer !== e.pointerId) return
    setDrag(null)
    if (drag.panning) return
    const p = pixel(e.currentTarget, e)
    try {
      if (node >= 0) {
        if (distance(p, drag.origin) >= 3) {
          const alignment = editHorizontal(design.alignment, { kind: 'move', index: node, ...vertex(point(p)) })
          apply({ alignment }, node)
        } else {
          select(node)
          seek(road.stations[node] ?? road.end)
        }
      } else if (drag.feature && onPick && distance(p, drag.origin) < 4) onPick(drag.feature)
      else if (tool === 'Draw' || tool === 'Extend') draw(point(p))
      else choose(frame.world(p))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Cannot edit this point.')
    }
  }

  function dragPreview() {
    if (node < 0 || !cursor) return null
    try {
      const alignment = editHorizontal(design.alignment, { kind: 'move', index: node, ...vertex(cursor) })
      return planRoad({ ...design, alignment }, null).d
    } catch { return null }
  }
  const ghost = dragPreview()
  const inspect = cursor && (tool === 'Split' || tool === 'Select') ? planHit(road, cursor) : null
  const bearing = pen && cursor ? (360 + Math.atan2(cursor.x - pen.x, cursor.y - pen.y) * 180 / Math.PI) % 360 : 0
  const readout = cursor && pen ? bearing.toFixed(3) + '°  ' + metres(distance(pen, cursor)) + ' m' :
    inspect && (size.width > 700 || tool === 'Split') ? 'Ch ' + metres(inspect.stationMm) + '  Off ' + metres(inspect.offsetMm) + ' m' : ''
  const annotation = useMemo(() => <g ref={reference}>{underlay}</g>, [underlay])
  const hover = cursor && tool === 'Select' && closestNode(road.nodes, cursor, 9 / frame.scale) >= 0
  return <div className="flex h-full min-h-0 min-w-0 flex-col bg-(--mutiny-canvas)">
    <PlanTools tool={tool} pick={pick} snap={snap} setSnap={setSnap} width={size.width}
      fitAll={fitAll} fitOne={() => setView(fitRoads([road], size))} zoom={factor => setView(frame.zoom(factor))} />
    <div className="relative min-h-0 flex-1">
      <svg ref={plot} aria-label="Alignment plan" tabIndex={0} role="application" viewBox={'0 0 ' + frame.width + ' ' + frame.height}
        className={'absolute inset-0 size-full touch-none select-none outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-(--mutiny-selection) ' +
          (tool !== 'Select' || drag?.panning ? '[&_[data-feature]]:pointer-events-none! ' : '') +
          (drag?.panning ? 'cursor-grabbing' : tool === 'Pan' ? 'cursor-grab' : hover || node >= 0 ? 'cursor-move' : 'cursor-crosshair')}
        onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerLeave={() => { if (!drag) setCursor(null) }}
        onPointerCancel={() => { setDrag(null); setCursor(null) }} onContextMenu={e => { e.preventDefault(); pick('Select') }}
        onKeyDown={e => {
          if (e.key === 'Escape' || e.key === 'Enter') { e.stopPropagation(); pick('Select') }
        }}>
        <PlanLayers frame={frame} road={road} others={context} index={index} stationMm={stationMm} underlay={annotation} overlay={overlay} />
        <g pointerEvents="none" stroke="var(--mutiny-viewer-hover)" strokeWidth={2} fill="none">
          {cursor && inspect && !drag && !hover && tool === 'Select' && Math.abs(inspect.offsetMm) * frame.scale < 32 &&
            <g strokeWidth={1.5}>
              <path d={'M' + coords(frame.screen(inspect.point)) + 'L' + coords(frame.screen(cursor))} strokeDasharray="3 2" />
              <circle cx={frame.screen(inspect.point).x} cy={frame.screen(inspect.point).y} r={3} fill="var(--mutiny-canvas)" />
            </g>}
          {pen && <circle cx={frame.screen(pen).x} cy={frame.screen(pen).y} r={5} />}
          {cursor && pen && <path d={'M' + coords(frame.screen(pen)) + 'L' + coords(frame.screen(cursor))} strokeDasharray="5 3" />}
          {ghost && cursor && <path transform={frame.transform} d={ghost}
            vectorEffect="non-scaling-stroke" strokeDasharray="6 3" />}
          {cursor && (tool === 'Draw' || tool === 'Extend' || tool === 'Split' || node >= 0) &&
            <circle cx={frame.screen(cursor).x} cy={frame.screen(cursor).y} r={4} fill="var(--mutiny-canvas)" />}
        </g>
      </svg>
    </div>
    <div className="flex min-h-6 shrink-0 items-center justify-between gap-2 border-t border-(--mutiny-border) bg-(--mutiny-panel) px-2 py-0.5 text-[11px] text-(--mutiny-muted)">
      {error ? <span role="alert" className="text-(--mutiny-danger)">{error}</span> : <span className={cursor && tool === 'Select' && size.width < 485 ? 'hidden' : ''}>{planHint(tool, !!anchor)}</span>}
      {cursor && (expanded && size.width > 570 || size.width > 660 || tool === 'Select') &&
        <span className="shrink-0 whitespace-pre [font-family:var(--mutiny-font-mono)]">{readout}  {pointLabel(cursor)}</span>}
    </div>
  </div>
}

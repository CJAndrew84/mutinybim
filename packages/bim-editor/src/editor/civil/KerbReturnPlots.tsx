// SPDX-License-Identifier: Apache-2.0
import { useRef, useState, type PointerEvent } from 'react'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { Button } from '@permitzip/bim-ui'
import type { KerbReturnDesign, StringReturnDesign } from '@permitzip/bim-pack-civil/ui'
import type { Vec2 } from '@permitzip/bim-kernel'
import { metres } from './civil-session'
import { coords, gridPitch, planFrame, type View } from './plan-view'
import { returnGrip, sideName, type KerbView, type ReturnEdge, type Side } from './kerb-geometry'

const ink = 'var(--mutiny-text)', paper = 'var(--mutiny-canvas)', soft = 'var(--mutiny-muted)'
const sel = 'var(--mutiny-viewer-selection-outline)', link = 'var(--mutiny-viewer-axis-z)'
const line = 'var(--mutiny-border)'
const size = { width: 760, height: 342 }

function fit(edges: ReturnEdge[], returns: KerbView[]) {
  let l = Infinity, r = -Infinity, t = -Infinity, b = Infinity
  const all = returns.length ? returns : edges
  for (const { points } of all) for (const { x, y } of points) {
    l = Math.min(l, x)
    t = Math.max(t, y)
    r = Math.max(r, x)
    b = Math.min(b, y)
  }
  if (!Number.isFinite(l)) return { x: 0, y: 0, scale: .01 }
  return { x: (l + r) / 2, y: (b + t) / 2, scale: Math.min(516 / Math.max(1000, r - l), 218 / Math.max(1000, t - b)) }
}

export function ReturnPlan({ edges, returns, selected, choose, side, pick, sample, edit, construction, draw }: {
  construction?: StringReturnDesign, draw?: (point: Vec2) => void,
  edges: ReturnEdge[], returns: KerbView[], selected: string[], choose?: (edge: ReturnEdge) => void, side: Side,
  edit?: { radius: number, design?: KerbReturnDesign, commit: (mm: number, separate: boolean) => void },
  pick: (which: Side) => void, sample?: Vec2,
}) {
  const [camera, set] = useState<View | null>(null)
  const guideEdges = edges.filter(e => selected.includes(e.id))
  const frame = planFrame(camera ?? (construction && guideEdges.length === 2 ? fit(guideEdges, []) : fit(edges, returns)), size)
  const step = gridPitch(92 / frame.scale)
  const drag = useRef<{ p: Vec2, view: View } | null>(null)
  const grip = useRef<{ p: Vec2, handle: NonNullable<ReturnType<typeof returnGrip>> } | null>(null)
  const [guide, move] = useState<{ from: Vec2, to: Vec2, mm: number } | null>(null)
  const pointer = (e: PointerEvent<SVGSVGElement>) => {
    const m = e.currentTarget.getScreenCTM()
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(m?.inverse())
  }
  const points = (path: readonly Vec2[]) => path.map(p => coords(frame.screen(p))).join(' ')
  const origin = frame.screen({ x: 0, y: 0 })
  const pitch = step * frame.scale
  const ticks = (start: number, n: number) => Array.from({ length: Math.ceil(n / pitch) + 1 }, (_, i) => start % pitch + pitch * i)
  const mark = sample && frame.screen(sample)
  return <div className="relative flex min-h-0 flex-1 bg-(--mutiny-canvas)">
    <svg className="h-full w-full touch-none select-none" aria-label="Kerb return plan" viewBox="0 0 760 342"
      style={draw ? { cursor: 'crosshair' } : undefined}
      onPointerDown={e => {
        if (draw) {
          drag.current = { p: pointer(e), view: frame }
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }
        const hit = e.target instanceof Element ? e.target.getAttribute('data-tangency') : null
        const active = returns.find(c => c.side === side)
        if (hit && active && edit) {
          const handle = returnGrip(active, edit.radius, edit.design, hit === 'exit')
          if (handle) {
            grip.current = { handle, p: frame.world(pointer(e)) }
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          return
        }
        if (e.target !== e.currentTarget && e.target instanceof Element && e.target.closest('[role=button]')) return
        drag.current = { p: pointer(e), view: frame }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (grip.current) {
          const { handle, p } = grip.current
          const q = frame.world(pointer(e))
          if (Math.hypot(q.x - p.x, q.y - p.y) * frame.scale < 2) { move(null); return }
          const { x, y, mm } = handle.moved({ x: q.x - p.x, y: q.y - p.y })
          move({ from: frame.screen(handle.anchor), to: frame.screen({ x: handle.anchor.x + x, y: handle.anchor.y + y }), mm })
          return
        }
        if (!drag.current) return
        const { view, p } = drag.current, q = pointer(e)
        set({ scale: view.scale, x: view.x - (q.x - p.x) / view.scale, y: view.y + (q.y - p.y) / view.scale })
      }}
      onPointerUp={e => {
        if (drag.current && draw) {
          const { p } = drag.current, q = pointer(e)
          if (Math.hypot(p.x - q.x, p.y - q.y) < 3) {
            set({ scale: frame.scale, x: frame.x, y: frame.y })
            draw(frame.world(q))
          }
        }
        if (grip.current && guide && guide.mm !== grip.current.handle.original) edit?.commit(guide.mm, grip.current.handle.separate)
        drag.current = null; grip.current = null; move(null)
      }} onLostPointerCapture={() => { drag.current = null; grip.current = null; move(null) }}>
      <g stroke={line} strokeOpacity=".45" pointerEvents="none">
        {ticks(origin.x, 760).map(x => <path key={'x' + x} d={'M' + x + ' 0v342'} />)}
        {ticks(origin.y, 342).map(y => <path key={'y' + y} d={'M0 ' + y + 'h760'} />)}
      </g>
      {edges.map(edge => {
        const picked = selected.includes(edge.id), path = points(edge.points)
        const label = edge.name + ' · ' + edge.side + ' edge' + (edge.run ? ' ' + edge.run : '')
        return <g key={edge.id} fill="none" stroke={picked ? sel : soft} strokeLinecap="round">
          <polyline points={path} strokeWidth={picked ? 4 : choose ? 2.5 : 1.8} />
          {choose && <polyline points={path} role="button" tabIndex={0} aria-label={'Pick ' + label} className="cursor-pointer hover:stroke-(--mutiny-viewer-axis-z) hover:stroke-opacity-30"
            strokeWidth="14" stroke="transparent" onClick={() => choose(edge)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(edge) } }}><title>{label}</title></polyline>}
        </g>
      })}
      {construction && [construction.entry, construction.exit].map((arm, i) => {
        const color = i ? link : sel
        const shape = edges.find(e => e.id === (i ? 'exit' : 'entry'))
        const a = shape?.points[0], b = shape?.points[1]
        const pos = a && frame.screen(a)
        return <g key={i} pointerEvents="none">
          {arm.points.map((v, j) => {
            const p = frame.screen(v), next = arm.points[j + 1]
            const q = next && frame.screen(next)
            const radius = q && v.bulge ? Math.hypot(q.x - p.x, q.y - p.y) * (1 + v.bulge ** 2) / (4 * Math.abs(v.bulge)) : 0
            return <g key={j}>
              {q && <path d={'M' + coords(p) + (radius ? 'A' + radius + ' ' + radius + ' 0 0 ' + (v.bulge && v.bulge > 0 ? 0 : 1) + ' ' : 'L') + coords(q)}
                fill="none" stroke={color} strokeWidth="2" strokeDasharray="5 4" />}
              <circle cx={p.x} cy={p.y} r="4" fill={paper} stroke={color} strokeWidth="2" />
            </g>
          })}
          {pos && a && b && <>
            <path transform={'translate(' + coords(pos) + ') rotate(' + Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI + ')'}
              d="M0 -5 L13 0 L0 5Z" fill={color} />
            <text x={pos.x} y={pos.y - 10} fontSize="14" fill={ink} stroke={paper} strokeWidth={3} paintOrder="stroke">{i ? 'Exit' : 'Entry'}</text>
          </>}
        </g>
      })}
      {returns.map(curve => {
        const pts = curve.points, start = pts[0], end = pts.at(-1), mid = pts[Math.floor(pts.length / 2)]
        if (!start || !end || !mid) return null
        const selected = curve.side === side, color = selected ? sel : link
        const a = frame.screen(start), b = frame.screen(end), centre = frame.screen(mid)
        const sign = a.x < 380 ? -1 : 1
        const title = curve.name ?? sideName[curve.side] + ' return'
        return <g key={curve.side} className="cursor-pointer" role="button" tabIndex={0} aria-pressed={selected}
          aria-label={'Select ' + title} onClick={() => pick(curve.side)} onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(curve.side) }
          }}>
          <title>{title} · {metres(curve.lengthMm)} m</title>
          <polyline points={points(pts)} stroke={color} fill="none" strokeWidth={selected ? 5 : 3} strokeLinecap="round" />
          <polyline points={points(pts)} fill="none" stroke="transparent" strokeWidth="18" />
          {[a, b].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={selected ? 7 : 5} fill={paper} strokeWidth="2.5" stroke={color}
            data-tangency={selected && edit ? i ? 'exit' : 'entry' : undefined} className={selected && edit ? 'cursor-grab' : undefined}>
            <title>{selected && edit ? 'Drag along the parent edge to adjust the radius' : title}</title></circle>)}
          <g fill={ink} fontSize="14" stroke={paper} strokeWidth="4" paintOrder="stroke">
            <text x={a.x + sign * 10} y={a.y + (a.y > 171 ? 22 : -14)} textAnchor={sign < 0 ? 'end' : 'start'}>Ch {metres(curve.throughStationMm)}</text>
            <text x={b.x + sign * 12} y={b.y + 4} textAnchor={sign < 0 ? 'end' : 'start'}>Ch {metres(curve.sideStationMm)}</text>
            <text x={centre.x + sign * 15} y={centre.y + (Math.hypot(a.x - b.x, a.y - b.y) < 85 ? -38 : a.y > b.y ? -13 : 21)} fontWeight="600" textAnchor={sign < 0 ? 'end' : 'start'}>{title}</text>
          </g>
        </g>
      })}
      {guide && <g pointerEvents="none">
        <line x1={guide.from.x} y1={guide.from.y} x2={guide.to.x} y2={guide.to.y} stroke={sel} strokeWidth="3" strokeDasharray="4 3" />
        <circle cx={guide.to.x} cy={guide.to.y} r="7" fill={sel} />
        <text x={Math.max(56, Math.min(704, guide.to.x))} y={Math.max(20, guide.to.y - 12)} textAnchor="middle" fill={ink} fontSize="16" stroke={paper} strokeWidth="4" paintOrder="stroke">R {metres(guide.mm)} m</text>
      </g>}
      {mark && <circle cx={mark.x} cy={mark.y} r="5" fill={ink} stroke={paper} strokeWidth="2" pointerEvents="none" />}
      <g stroke={ink} fill={ink} fontSize="13">
        <path d={'M18 319v5h' + pitch + 'v-5'} strokeWidth="2" fill="none" />
        <text x="18" y="313" stroke="none">{Number(metres(step))} m</text>
        <path d="M26 50V22M20 30L26 22L32 30" strokeWidth="1.6" fill="none" />
        <text x="21" y="16" stroke="none">N</text>
      </g>
    </svg>
    <div className="absolute right-2 top-2 flex flex-col gap-1">
      <Button size="icon-sm" variant="outline" aria-label="Zoom in on kerbs" onClick={() => set(frame.zoom(1.6))}><Plus /></Button>
      <Button size="icon-sm" variant="outline" aria-label="Zoom out from kerbs" onClick={() => set(frame.zoom(.625))}><Minus /></Button>
      <Button size="icon-sm" variant="outline" aria-label="Fit returns" onClick={() => set(null)}><LocateFixed /></Button>
    </div>
  </div>
}

export function ReturnProfile({ curve, index, seek }: { curve: KerbView, index: number, seek: (n: number) => void }) {
  const { points, lengthMm } = curve
  const first = points[0], last = points.at(-1), at = points[index]
  if (!first || !last || !at) return null
  let low = first.z, high = first.z
  for (const p of points) { low = Math.min(low, p.z); high = Math.max(high, p.z) }
  const range = Math.max(high - low, 20)
  const x = (s: number) => 78 + s / lengthMm * 602
  const y = (z: number) => 76 - 94 * (z - (low + high) / 2) / range
  return <div className="border-t border-(--mutiny-border) bg-(--mutiny-canvas)">
    <div className="flex flex-wrap items-center justify-between gap-1 bg-(--mutiny-surface) px-3 py-1 tabular-nums">
      <strong>{curve.name ?? sideName[curve.side] + ' return'} · Long section</strong>
      <span>Ch {metres(at.stationMm)} m · Level {metres(at.z)} m</span>
    </div>
    <svg className="block max-h-48 w-full" viewBox="0 0 760 160" aria-label="Kerb return long section"
      onPointerMove={e => {
        const m = e.currentTarget.getScreenCTM()
        if (!m) return
        const dx = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()).x
        let best = 0, distance = Infinity
        for (const [i, p] of points.entries()) if (Math.abs(x(p.stationMm) - dx) < distance) {
          best = i
          distance = Math.abs(x(p.stationMm) - dx)
        }
        seek(best)
      }}>
      {[0, .25, .5, .75, 1].map(t => {
        const z = (low + high) / 2 + range * (.5 - t)
        return <g key={t} fill={soft} fontSize="13" textAnchor="middle">
          <path stroke={line} d={'M78 ' + y(z) + 'h602 M' + x(t * lengthMm) + ' 28v96'} />
          <text x="68" y={y(z) + 4} textAnchor="end">{metres(z)}</text>
          <text x={x(t * lengthMm)} y="145">{metres(t * lengthMm)}</text>
        </g>
      })}
      <path d={'M78 ' + y(first.z) + 'L680 ' + y(last.z)} strokeDasharray="5 4" stroke={soft} fill="none" strokeWidth="1.6" />
      <polyline points={points.map(p => x(p.stationMm) + ',' + y(p.z)).join(' ')} fill="none" strokeWidth="3" stroke={sel} />
      <path d={'M' + x(at.stationMm) + ' 28v96'} stroke={link} strokeDasharray="4 2" />
      {[first, last, at].map((p, i) => <circle key={i} cx={x(p.stationMm)} cy={y(p.z)} r="4" stroke={link} strokeWidth="2" fill={i === 2 ? ink : paper} />)}
    </svg>
  </div>
}

/** True-scale transverse slice across the generated corner strips. A missing
 * depth is a surface only. The datum is the return alignment at the lane edge. */
export function ReturnSection({ curve }: { curve: KerbView }) {
  if (!curve.strips.length) return null
  let width = 0, min = 0, max = 0
  const strips = curve.strips.map(strip => {
    const from = width
    width += strip.widthMm
    const a = strip.innerRiseMm, b = a + strip.riseMm, depth = strip.depthMm ?? 0
    min = Math.min(min, a - depth, b - depth)
    max = Math.max(max, a, b)
    return { from, to: width, a, b, depth, label: strip.use === 'curb' ? 'Kerb' : strip.use }
  })
  const scale = Math.min(196 / width, 70 / Math.max(1, max - min))
  const x = (v: number) => 120 + (v - width / 2) * scale
  const y = (v: number) => 44 - (v - (max + min) / 2) * scale
  return <svg viewBox="0 0 240 90" aria-label="Return assembly section" role="img"
    className="max-h-28 w-full rounded border border-(--mutiny-border) bg-(--mutiny-canvas)">
    <title>Section from carriageway edge outwards, equal horizontal and vertical scales</title>
    <path d={'M6 ' + y(0) + 'H234'} stroke={soft} strokeDasharray="4 3" />
    {strips.map(({ from, to, a, b, depth, label }, i) =>
      <polygon key={i} points={[[from, a], [to, b], [to, b - depth], [from, a - depth]].map(([u = 0, v = 0]) => x(u) + ',' + y(v)).join(' ')}
        fill={label === 'Kerb' ? sel : link} fillOpacity=".28" stroke={ink} strokeWidth="1.2">
        <title>{label} · {Number((to - from).toFixed(2))} mm wide{depth ? ' · ' + depth + ' mm deep' : ''}</title>
      </polygon>)}
    <circle cx={x(0)} cy={y(0)} r="3" fill={sel} />
  </svg>
}

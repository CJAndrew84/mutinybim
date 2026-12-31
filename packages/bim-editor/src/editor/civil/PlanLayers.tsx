// SPDX-License-Identifier: Apache-2.0
import { memo, type ReactNode } from 'react'
import type { Vec2 } from '@permitzip/bim-kernel'
import { corridorSectionAt } from '@permitzip/bim-pack-civil/ui'
import { coords, distance, gridPitch, metres, planPosition, type Frame, type Road } from './plan-view'

const ink = 'var(--mutiny-text)'
const muted = 'var(--mutiny-muted)'
const paper = 'var(--mutiny-canvas)'
const active = 'var(--mutiny-viewer-selection-outline)'
const fill = 'var(--mutiny-viewer-selection)'
const cursor = 'var(--mutiny-viewer-hover)'
const halo = { stroke: paper, strokeWidth: 4, paintOrder: 'stroke', strokeLinejoin: 'round' } as const
const fixed = 'non-scaling-stroke'

function gridValues(from: number, to: number, step: number) {
  const start = Math.ceil(from / step)
  const count = Math.floor(to / step) - start + 1
  return Array.from({ length: Math.min(1000, count) }, (_, i) => start + i)
}

function Grid({ frame }: { frame: Frame }) {
  const { width, height, scale, world, screen } = frame
  const major = gridPitch(98 / scale)
  const step = major / 5
  const a = world({ x: 0, y: height }), b = world({ x: width, y: 0 })
  return <g fontSize={10} fill={muted} fontFamily="var(--mutiny-font-mono)">
    {gridValues(a.x, b.x, step).map(n => {
      const x = screen({ x: n * step, y: 0 }).x
      return <g key={n}>
        <path d={'M' + x + ',0v' + height} stroke={muted} strokeOpacity={n % 5 === 0 ? .2 : .052} />
        {n % 5 === 0 && x > 26 && x < width - 70 && <text x={x} y={14} textAnchor="middle" {...halo}>{metres(n * step)} E</text>}
      </g>
    })}
    {gridValues(a.y, b.y, step).map(n => {
      const y = screen({ x: 0, y: n * step }).y
      return <g key={n}>
        <path d={'M0,' + y + 'h' + width} stroke={muted} strokeOpacity={n % 5 === 0 ? .2 : .052} />
        {n % 5 === 0 && y > 28 && y < height - 32 && <text x={6} y={y - 4} {...halo}>{metres(n * step)} N</text>}
      </g>
    })}
  </g>
}

function Scale({ frame }: { frame: Frame }) {
  const { width, height, scale } = frame
  const bar = gridPitch(78 / scale)
  const half = bar * scale / 2
  return <g fill={ink} fontSize={11} fontWeight="600">
    <g transform={'translate(' + (width - 24) + ' 21)'}>
      <text textAnchor="middle" {...halo}>N</text>
      <path d="M0 4L8 29 0 24 -8 29Z" fill={paper} stroke={ink} strokeWidth={1.35}/>
      <path d="M0 4V24L-8 29Z" />
    </g>
    <g transform={'translate(15 ' + (height - 13) + ')'}>
      <rect width={half * 2} height="4" stroke={ink} fill={paper}/>
      <rect width={half} height="4" />
      <text y={-5} {...halo}>0</text>
      <text y={-5} x={half * 2} textAnchor="end" {...halo}>{metres(bar)} m</text>
    </g>
  </g>
}

function RoadShape({ road, index }: { road: Road; index?: number }) {
  const selected = index !== undefined
  const edge = selected ? active : muted
  const vertex = road.nodes[index ?? -1]
  const segment = road.segments[index ?? -1]
  return <g fill="none" stroke={edge} strokeWidth={selected ? 1.4 : 1}>
    <polygon data-corridor={road.name} points={road.boundary} vectorEffect={fixed}
      stroke={road.kerbs.length ? 'none' : edge}
      fill={selected ? fill : muted} fillOpacity={selected ? .45 : .21} />
    {road.kerbs.length > 0 && <g aria-label={road.name + ' · model kerbs'} fill={edge} fillOpacity={selected ? .8 : .5}>
      {road.kerbs.map((d, i) => <path key={i} d={d} strokeWidth={.65} vectorEffect={fixed} />)}
    </g>}
    <path d={road.d} vectorEffect={fixed} stroke={selected ? ink : muted} strokeDasharray="8 4 2 4" />
    {segment && vertex && <path d={'M' + coords(vertex) + segment} strokeWidth={2.6} vectorEffect={fixed} />}
  </g>
}

function RoadCaption({ road, frame }: { road: Road; frame: Frame }) {
  const caption = road.name.split(/ [–-] /)[0] ?? road.name
  const mid = planPosition(road, (road.start + road.end) / 2)
  if (!mid || (road.end - road.start) * frame.scale < caption.length * 7 + 12) return null
  const angle = ((-mid.directionDeg + 270) % 180) - 90
  return <text transform={'translate(' + coords(frame.screen(mid.point)) + ') rotate(' + angle + ')'}
    y="4" textAnchor="middle" fontSize={11} fontWeight={600} fill={muted} {...halo}>{caption}</text>
}

/** Label true geometry points, then fill long runs with spaced section ticks. */
function Chainages({ road, frame }: { road: Road; frame: Frame }) {
  const { screen, width, height, scale } = frame
  const labels: Vec2[] = []
  const vertices = new Map(road.stations.map((station, i) => [station, i]))
  const pitch = gridPitch(46 / scale)
  const primary = road.sections.filter(s => vertices.has(s.stationMm))
  const secondary = road.sections.filter(s => !vertices.has(s.stationMm) && Math.abs(s.stationMm - Math.round(s.stationMm / pitch) * pitch) < .001)
  const ticks: ReactNode[] = []
  const texts: ReactNode[] = []
  for (const s of [...primary, ...secondary]) {
    const a = s.points[0], b = s.points.at(-1)
    if (!a || !b) continue
    const dx = b.x - a.x, dy = b.y - a.y
    const length = Math.hypot(dx, dy) || 1
    const p = screen(b), q = screen(a)
    if (p.x < -width && q.x < -width || p.x > width && q.x > width || p.y < 0 && q.y < 0 || p.y > height && q.y > height) continue
    const node = vertices.get(s.stationMm) ?? -1
    const u = { x: dx / length, y: -dy / length }
    const n = node < 0 ? 4 : 9
    ticks.push(<path key={s.stationMm} d={'M' + coords(q) + 'L' + coords(p) + 'l' + u.x * n + ',' + u.y * n}
      fill="none" stroke={active} strokeOpacity={node < 0 ? .47 : .9} />)
    const before = road.pieces[node - 1], after = road.pieces[node]
    const title = !before || !after ? '' : after.kind === 'spiral' ? (before.kind === 'arc' ? 'CS ' : before.kind === 'line' ? 'TS ' : '') :
      before.kind === 'spiral' ? (after.kind === 'arc' ? 'SC ' : 'ST ') : before.kind === 'arc' && after.kind === 'arc' ? '' :
      after.kind === 'arc' ? 'PC ' : before.kind === 'arc' ? 'PT ' : 'PI '
    const position = { x: p.x + u.x * 14, y: p.y + u.y * 14 }
    if (position.x < 4 || position.x > width - 4 || position.y < 14 || position.y > height - 10) continue
    if (labels.some(l => Math.abs(l.x - position.x) < 74 && Math.abs(l.y - position.y) < 18)) continue
    labels.push(position)
    texts.push(<text key={s.stationMm} x={position.x} y={position.y + 3}
      textAnchor={u.x < -.4 ? 'end' : u.x > .4 ? 'start' : 'middle'} fill={node < 0 ? muted : ink}
      fontSize={11} fontWeight={node < 0 ? 400 : 600} {...halo}>{title}{metres(s.stationMm)}</text>)
  }
  return <g>{ticks}{texts}</g>
}

function Curves({ road, frame, stationMm }: { road: Road; frame: Frame; stationMm: number }) {
  return <g fill={ink} fontSize={11} fontWeight={500}>
    {road.pieces.map((part, i) => {
      const length = part.lengthMm * frame.scale
      if (length < 22 || part.kind === 'line') return null
      const station = (road.stations[i] ?? road.start) + part.lengthMm / 2
      if (Math.abs(station - stationMm) * frame.scale < 18) return null
      const mid = planPosition(road, station)
      if (!mid) return null
      const p = frame.screen(mid.point)
      const angle = mid.directionDeg * Math.PI / 180
      const sx = Math.sin(angle), sy = Math.cos(angle)
      const side = road.sections.find(s => s.stationMm >= station)?.points[0]
      const arm = 30 + Math.abs(side?.offsetMm ?? 0) * frame.scale
      const q = { x: p.x + sx * arm, y: p.y + sy * arm }
      const direction = sx < -.25 ? -1 : 1
      return <g key={i}>
        <path d={'M' + coords(p) + 'L' + coords(q) + 'h' + 10 * direction} stroke={active} fill="none" />
        <text x={q.x + 14 * direction} y={q.y + 3} textAnchor={direction > 0 ? 'start' : 'end'} {...halo}>
          {part.kind === 'spiral' ? 'Ls ' + metres(part.lengthMm) : 'R ' + metres(part.radiusMm)} m
        </text>
      </g>
    })}
  </g>
}

function ActiveSection({ road, frame, stationMm }: { road: Road; frame: Frame; stationMm: number }) {
  if (!road.sections.length) return null
  const s = corridorSectionAt(road.design, Math.max(road.start, Math.min(road.end, stationMm)))
  const a = s.points[0], b = s.points.at(-1)
  if (!a || !b) return null
  const p = frame.screen(a), q = frame.screen(b)
  const len = distance(p, q) || 1
  const ux = (p.x - q.x) / len, uy = (p.y - q.y) / len
  const y = p.y + 25 * uy
  const nearBar = y > frame.height - 42 && p.x < 158
  const x = nearBar ? 175 : p.x + 25 * ux
  return <g fill={cursor}>
    <path d={'M' + coords({ x: q.x - 9 * ux, y: q.y - 9 * uy }) + 'L' + coords({ x: p.x + 16 * ux, y: p.y + 16 * uy })}
      stroke={cursor} strokeWidth={2.25} />
    <circle cx={p.x + 16 * ux} cy={p.y + 16 * uy} r={3} />
    <text x={x} y={y + 4} fontSize={12} fontWeight="700" textAnchor={ux > .45 ? 'start' : ux < -.45 ? 'end' : 'middle'} {...halo}>
      Ch {metres(s.stationMm)}
    </text>
  </g>
}

export const PlanLayers = memo(function PlanLayers({ frame, road, others, index, stationMm, underlay, overlay }: {
  frame: Frame; road: Road; others: readonly Road[]; index: number; stationMm: number; underlay?: ReactNode; overlay?: ReactNode
}) {
  return <g pointerEvents="none">
    <Grid frame={frame} />
    <g transform={frame.transform}>
      {underlay}
      {others.map((r, i) => <RoadShape key={i} road={r} />)}
      <RoadShape road={road} index={index} />
      {overlay}
    </g>
    {others.map((r, i) => <RoadCaption key={i} road={r} frame={frame} />)}
    <Chainages road={road} frame={frame} />
    <Curves road={road} frame={frame} stationMm={stationMm} />
    <ActiveSection road={road} frame={frame} stationMm={stationMm} />
    {road.nodes.map((v, i) => {
      const { x, y } = frame.screen(v)
      return <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
        <circle fill={paper} stroke={i === index ? active : ink} strokeWidth={2} r={i === index ? 6 : 4} />
        {i === index && <circle r="3" fill={active} />}
      </g>
    })}
    <Scale frame={frame} />
  </g>
})

// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge, Button, Card, FieldHint, Slider } from '@permitzip/bim-ui'
import type { CorridorDesign, CorridorReport } from '@permitzip/bim-pack-civil/ui'

import { item } from './corridor-draft'

const m = (n: number) => (n / 1000).toFixed(3)
const ink = 'var(--mutiny-selection)'
const muted = 'var(--mutiny-muted)'
type Point = { x: number, y: number }
type PlotProps = { report: CorridorReport, index: number, axis: number }

function Plan({ report, index, axis }: PlotProps) {
  const rows = report.sections.map(s => s.points)
  const outline = [...rows.map(r => item(r, 0)), ...rows.map(r => item(r, -1)).reverse()]
  const xs = outline.map(p => p.x)
  const ys = outline.map(p => p.y)
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const scale = Math.min(210 / (maxX - minX), 77 / (maxY - minY))
  const plot = (p: Point) => `${112 + (p.x - (minX + maxX) / 2) * scale},${46 - (p.y - (minY + maxY) / 2) * scale}`
  return <svg viewBox="0 0 224 92" role="img" aria-label="Plan with active chainage, north up">
    <polygon points={outline.map(plot).join(' ')} stroke={muted} fill={muted} fillOpacity=".15" />
    <polyline points={rows.map((r, i) => plot(report.sections[i]?.axis ?? item(r, axis))).join(' ')} stroke="currentColor" strokeDasharray="5 3" fill="none" />
    <polyline points={item(rows, index).map(plot).join(' ')} stroke={ink} strokeWidth="3" fill="none" />
    <g transform={`translate(${plot(report.sections[index]?.axis ?? item(item(rows, index), axis))})`}><circle r="3" fill={ink} /></g>
  </svg>
}

function Profile({ report, index, axis, design, cross }: PlotProps & { design: CorridorDesign, cross?: boolean }) {
  const xy = cross
    ? item(report.sections, index).points.map((p, i) => ({ x: -p.offsetMm, z: p.z, ground: report.groundMm?.[index]?.[i] }))
    : report.sections.map((s, i) => ({ x: s.stationMm, z: s.axis?.z ?? item(s.points, axis).z, ground: report.axisGroundMm ? report.axisGroundMm[i] : report.groundMm?.[i]?.[axis] }))
  const levels = xy.flatMap(p => [p.z, p.z - design.depthMm, p.ground ?? p.z])
  const lo = Math.min(...levels)
  const hi = Math.max(...levels)
  const width = cross ? 442 : 224
  // Looking ahead, the left edge (+offset) belongs at the left of the diagram.
  const start = item(xy, cross ? -1 : 0).x
  const end = item(xy, cross ? 0 : -1).x
  const x = (v: number) => 7 + (v - start) / (end - start) * (width - 14)
  const y = (z: number) => 80 - (z - lo) / (hi - lo) * 68
  const top = xy.map(p => `${x(p.x)},${y(p.z)}`).join(' ')
  const bottom = xy.map(p => `${x(p.x)},${y(p.z - design.depthMm)}`).reverse().join(' ')
  const selected = item(xy, cross ? axis : index)
  const ground = xy.map((p, i) => p.ground == null ? '' : `${xy[i - 1]?.ground == null ? 'M' : 'L'}${x(p.x)},${y(p.ground)}`).join(' ')
  return <svg viewBox={`0 0 ${width} 92`} role="img" aria-label={cross ? 'Cross section looking ahead' : 'Longitudinal profile'}>
    {[12, 46, 80].map(h => <line key={h} x1="7" x2={width - 7} y1={h} y2={h} stroke="var(--mutiny-border)" />)}
    <polygon points={`${top} ${bottom}`} fill={ink} fillOpacity=".12" stroke={ink} strokeWidth=".75" />
    <polyline points={top} stroke={ink} strokeWidth="2" fill="none" />
    {ground.trim() && <path d={ground} stroke={muted} strokeWidth="1.5" strokeDasharray="4 3" fill="none" />}
    <line x1={x(selected.x)} x2={x(selected.x)} y1="3" y2="88" stroke="currentColor" strokeDasharray="3 2" />
    <circle cx={x(selected.x)} cy={y(selected.z)} r="3" fill="currentColor" />
    {cross && [item(xy, -1), item(xy, 0)].map(p =>
      <text key={p.x} x={x(p.x)} y={y(p.z) - 4} textAnchor={p.x === start ? 'start' : 'end'} fontSize="10" fill="currentColor">{m(p.z)} m</text>)}
  </svg>
}

export function CorridorReview({ report, design }: { report: CorridorReport, design: CorridorDesign }) {
  const [picked, setPicked] = useState(0)
  const last = report.sections.length - 1
  const index = Math.min(picked, last)
  const section = item(report.sections, index)
  const axis = design.template.findIndex(p => p.offsetMm === 0)
  const plot = { report, index, axis }
  const ground = report.axisGroundMm ? report.axisGroundMm[index] : report.groundMm?.[index]?.[axis]
  const ew = report.earthwork
  const metrics = [
    ['Length', m(report.lengthMm) + ' m'],
    ['Footprint', report.planAreaM2.toFixed(2) + ' m²'],
    ['Surface', report.surfaceAreaM2.toFixed(2) + ' m²'],
    ['Material', report.volumeM3.toFixed(2) + ' m³'],
  ]
  return <Card className="min-w-0 gap-2 p-3 text-sm tabular-nums">
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">{metrics.map(([key, value]) =>
      <div key={key}><dt className="text-xs text-(--mutiny-muted)">{key}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
    <div className="grid grid-cols-2 divide-x divide-(--mutiny-border) border-y border-(--mutiny-border) py-2">
      <div className="pr-2"><FieldHint>Plan · north up</FieldHint><Plan {...plot} /></div>
      <div className="pl-2"><FieldHint>Long profile · axis</FieldHint><Profile {...plot} design={design} /></div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-1">
      <span className="font-medium">Ch. {m(section.stationMm)} m</span>
      {design.widths && <span>Width {m((section.points.at(-1)?.offsetMm ?? 0) - (section.points[0]?.offsetMm ?? 0))} m</span>}
      <Badge variant="secondary">{index + 1} of {last + 1}</Badge>
      <span>{m(section.axis?.z ?? item(section.points, axis).z)} m · {section.gradePct.toFixed(2)}%</span>
    </div>
    <div className="flex gap-3">
      <Button size="icon-sm" variant="outline" aria-label="Previous section" disabled={index === 0} onClick={() => setPicked(index - 1)}><ChevronLeft /></Button>
      <Slider aria-label="Section" min={0} max={last} value={[index]} onValueChange={v => setPicked(v[0] ?? 0)} />
      <Button size="icon-sm" variant="outline" aria-label="Next section" disabled={index === last} onClick={() => setPicked(index + 1)}><ChevronRight /></Button>
    </div>
    <FieldHint>{design.sectionDirectionDeg === undefined ? 'Cross section looking ahead' : `Fixed section · ${design.sectionDirectionDeg}° towards left`} · heights exaggerated</FieldHint>
    <Profile {...plot} design={design} cross />
    {ew && <>
      <FieldHint>Dashed ground · axis {ground == null ? 'outside surface' : m(ground) + ' m'} · cut and fill to formation</FieldHint>
      <div className="flex flex-wrap justify-between gap-1 font-medium">
        <span>Cut {ew.cutM3.toFixed(2)} m³</span><span>Fill {ew.fillM3.toFixed(2)} m³</span><span>Overlap {ew.overlapM2.toFixed(2)} m²</span>
      </div>
      {ew.issues.map((message, i) => <FieldHint key={i}>{message}</FieldHint>)}
    </>}
  </Card>
}

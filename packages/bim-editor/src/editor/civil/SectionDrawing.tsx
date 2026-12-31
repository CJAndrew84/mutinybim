// SPDX-License-Identifier: Apache-2.0
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Slider } from '@permitzip/bim-ui'
import { metres, type CivilSession } from './civil-session'
import { assemblySection } from '@permitzip/bim-pack-civil/ui'
import { partColour } from './AssemblyPreview'
import { Measure } from './CivilMeasure'

export function StationBar({ s }: { s: CivilSession }) {
  const { report, stationMm, seek, section, end } = s
  const axis = section?.axis ?? section?.points.find(p => p.offsetMm === 0)
  const prev = report?.sections.findLast(row => row.stationMm < stationMm - 0.00001)
  const next = report?.sections.find(row => row.stationMm > stationMm + 0.00001)
  const start = s.design.startStationMm
  return <div className="flex h-11 shrink-0 items-center gap-2 border-t border-(--mutiny-border) bg-(--mutiny-panel) px-2 text-xs tabular-nums">
    <strong>Ch.</strong>
    <div className="w-[86px]">
      <Measure key={stationMm} compact title="Chainage (m)" value={stationMm / 1000} reject={s.fail} commit={value => {
        if (value * 1000 < start || value * 1000 > end + 0.001) return s.fail('Chainage must be between ' + metres(start) + ' and ' + metres(end) + ' m.')
        s.reset()
        seek(value * 1000)
      }} />
    </div>
    <Button variant="ghost" size="icon-sm" disabled={!prev} aria-label="Previous section" onClick={() => prev && seek(prev.stationMm)}><ChevronLeft /></Button>
    <span className="hidden text-(--mutiny-muted) xl:block">{metres(start)}</span>
    <Slider min={0} max={10000} value={[Math.round((stationMm - start) * 10000 / (end - start))]} aria-label="Alignment chainage"
      onValueChange={v => seek(start + (v[0] ?? 0) * (end - start) / 10000)} className="min-w-8 flex-1" />
    <span className="hidden text-(--mutiny-muted) xl:block">{metres(end)}</span>
    <Button variant="ghost" size="icon-sm" disabled={!next} aria-label="Next section" onClick={() => next && seek(next.stationMm)}><ChevronRight /></Button>
    {axis && section && <span className="hidden shrink-0 font-medium sm:block">Z {metres(axis.z)} m · {section.gradePct.toFixed(2)}%</span>}
  </div>
}

export function SectionDrawing({ s }: { s: CivilSession }) {
  const { section, design, report } = s
  if (!section || !report) return <p className="p-3">Resolve the geometry warning to see sections.</p>
  const pts = section.points
  const first = pts.at(-1), last = pts[0]
  if (!first || !last) return null
  const match = report.sections.indexOf(section)
  const ground = report.groundMm?.[match]
  const width = first.offsetMm - last.offsetMm
  const parts = assemblySection(design, section)
  const left = Math.max(first.offsetMm, ...parts.flatMap(a => a.points.map(p => p.offsetMm)))
  const right = Math.min(last.offsetMm, ...parts.flatMap(a => a.points.map(p => p.offsetMm)))
  const span = left - right
  const values = pts.flatMap((p, i) => [p.z, p.z - design.depthMm, ground?.[i] ?? p.z])
  for (const a of parts) values.push(...a.points.map(p => p.z), ...a.bottomMm)
  const top = Math.max(...values)
  const range = Math.max(top - Math.min(...values), span / 10)
  const x = (off: number) => 70 + (left - off) * 660 / span
  const y = (z: number) => 82 + (top - z) * 140 / range
  const vertex = (off: number, z: number) => x(off) + ',' + y(z)
  const surface = pts.map(p => vertex(p.offsetMm, p.z)).join(' ')
  const formation = [...pts].reverse().map(p => vertex(p.offsetMm, p.z - design.depthMm)).join(' ')
  const terrain = pts.map((p, i) => {
    const z = ground?.[i]
    return z == null ? '' : (ground?.[i - 1] == null ? 'M' : 'L') + vertex(p.offsetMm, z)
  }).join(' ')
  return <svg role={s.mode === 'Targets' ? 'group' : 'img'} aria-label="Cross section looking ahead" viewBox="0 0 800 285" className="h-full w-full">
    {[0, 1, 2, 3, 4, 5].map(i => <path key={i} d={'M30,' + (82 + i * 28) + 'H770'} stroke="var(--mutiny-border)" />)}
    <polygon points={surface + ' ' + formation} fill="var(--mutiny-muted)" fillOpacity=".2" stroke="var(--mutiny-muted)" />
    <polyline points={surface} stroke="var(--mutiny-selection)" fill="none" strokeWidth="3" />
    {parts.map(({ component: c, placement: p, points, bottomMm }) => <polygon key={p.id + '/' + c.id}
      points={[...points.map(v => vertex(v.offsetMm, v.z)), ...points.map((v, i) => vertex(v.offsetMm, bottomMm[i] ?? v.z)).reverse()].join(' ')}
      stroke={partColour(c.kind)} fill={partColour(c.kind)} fillOpacity=".52" strokeWidth="1.5">
      <title>{p.definition.name} · {c.name}</title>
    </polygon>)}
    <path d={terrain} stroke="var(--mutiny-warning)" strokeWidth="2" strokeDasharray="6 3" fill="none" />
    <path d={'M' + x(0) + ',32V245'} stroke="currentColor" strokeDasharray="4 4" />
    {pts.map((p, i) => {
      const q = pts[i - 1]
      const gap = q ? x(q.offsetMm) - x(p.offsetMm) : 0
      const selected = s.mode === 'Targets' && s.vertex === i
      const label = p === first || p === last || selected || (p.offsetMm === 0 && x(0) > 160 && x(0) < 640)
      return <g key={i} textAnchor="middle" fontSize="14" fill="currentColor">
        {s.mode === 'Targets' ? <g role="button" aria-label={'Select template point ' + (i + 1)} tabIndex={0}
          aria-pressed={selected} className="cursor-pointer" onClick={() => s.selectVertex(i)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); s.selectVertex(i) } }}>
          <circle cx={x(p.offsetMm)} cy={y(p.z)} r="14" fill="transparent" />
          <circle cx={x(p.offsetMm)} cy={y(p.z)} r={selected ? 8 : 5} stroke="currentColor" strokeWidth="2"
            fill={selected ? 'var(--mutiny-danger)' : 'var(--mutiny-selection)'} />
        </g> : <circle cx={x(p.offsetMm)} cy={y(p.z)} r="3" />}
        {label && <><text x={x(p.offsetMm)} y="24">{selected ? 'Point ' + (i + 1) : p.offsetMm === 0 ? 'CL' : p.offsetMm > 0 ? 'Left' : 'Right'}</text>
          <text x={x(p.offsetMm)} y={y(p.z) - 14}>{metres(p.z)} m</text>
          <text x={x(p.offsetMm)} y="256">{metres(p.offsetMm)} m</text></>}
        {q && gap > 165 && <text x={x(p.offsetMm) + gap / 2} y={y((p.z + q.z) / 2) - 8}>
          {((p.z - q.z) * 100 * (p.offsetMm <= 0 ? -1 : 1) / (p.offsetMm - q.offsetMm)).toFixed(2)}%
        </text>}
      </g>
    })}
    <text x="400" y="281" textAnchor="middle" fontSize="12" fill="var(--mutiny-muted)">Offset (+ left) · Width {metres(width)} m · Vertical ×{(140 * span / (660 * range)).toFixed(2)}</text>
  </svg>
}

// SPDX-License-Identifier: Apache-2.0
import { Download, X } from 'lucide-react'
import { Button, cn } from '@permitzip/bim-ui'
import { horizontalElements, verticalAt, verticalElements, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { metres, type CivilSession } from './civil-session'
import { download } from './CivilTools'

type View = 'Plan elements' | 'Profile geometry'
const value = (n: number | null) => n == null ? '' : n.toFixed(4)
const distance = (n: number | null) => n == null ? '' : metres(n)

/** Only controlled labels and numbers enter these CSV rows. Local coordinates in metres. */
export function alignmentSchedule(d: CorridorDesign, view: View) {
  if (view === 'Plan elements') return {
    labels: ['Element', 'From (m)', 'To (m)', 'Length (m)', 'Radius (m)', 'Entry (°)', 'Exit (°)', 'Deflection (°)', 'Sweep (°)', 'Entry κ (1/m)', 'Exit κ (1/m)', 'E start (m)', 'N start (m)', 'E end (m)', 'N end (m)'],
    rows: horizontalElements(d.alignment, d.startStationMm).map((p, i) => {
      const a = d.alignment[i], b = d.alignment[i + 1]
      const shape = p.transition ? 'Spiral' : p.radiusMm === 0 ? 'Line' : p.sweepDeg > 0 ? 'Right arc' : 'Left arc'
      return { station: p.startStationMm, warning: Math.abs(p.deflectionDeg) > 0.0001, cells: [
        (i + 1) + ' · ' + shape, metres(p.startStationMm), metres(p.endStationMm), metres(p.lengthMm),
        p.radiusMm ? metres(p.radiusMm) : '', value(p.startBearingDeg), value(p.endBearingDeg),
        value(p.deflectionDeg), value(p.sweepDeg), p.transition?.startCurvaturePerM.toFixed(8) ?? '', p.transition?.endCurvaturePerM.toFixed(8) ?? '', ...[a, b].flatMap(pt => pt ? [metres(pt.xMm), metres(pt.yMm)] : []),
      ] }
    }),
  }
  return {
    labels: ['Point', 'Ch. (m)', 'PVI Z (m)', 'Design Z (m)', 'In (%)', 'Out (%)', 'Length (m)', 'K (m/%)', 'BVC (m)', 'EVC (m)', 'Extremum Ch. (m)', 'Extremum Z (m)'],
    rows: verticalElements(d.profile).map((p, i) => ({
      station: p.stationMm, warning: p.kind === 'break',
      cells: [(i + 1) + ' · ' + p.kind, metres(p.stationMm), metres(p.elevationMm),
        metres(verticalAt(d.profile, p.stationMm).elevationMm), value(p.inGradePct), value(p.outGradePct),
        metres(p.lengthMm), value(p.k), p.lengthMm ? metres(p.beginMm) : '', p.lengthMm ? metres(p.endMm) : '',
        distance(p.turningStationMm), distance(p.turningLevelMm)],
    })),
  }
}

export function AlignmentTable({ s, close }: { s: CivilSession, close: () => void }) {
  const profile = s.mode === 'Vertical'
  const view = profile ? 'Profile geometry' : 'Plan elements'
  const selected = profile ? s.v : s.h
  const { labels, rows } = alignmentSchedule(s.design, view)
  function csv() {
    const text = [labels, ...rows.map(row => row.cells)].map(row => row.join(',')).join('\r\n')
    download(s.design.name.replace(/[^a-z0-9_-]+/gi, '-') + (profile ? '-vertical.csv' : '-horizontal.csv'),
      'text/csv;charset=utf-8', '\uFEFF' + text + '\r\n')
  }
  return <div className="flex h-full min-h-0 flex-col bg-(--mutiny-panel)">
    <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-y border-(--mutiny-border) px-2 py-1">
      {(['Plan elements', 'Profile geometry'] as const).map(key =>
        <Button key={key} size="sm" variant={view === key ? 'default' : 'ghost'} className="text-xs"
          onClick={() => s.modeTo(key === 'Plan elements' ? 'Horizontal' : 'Vertical')}>{key}</Button>)}
      <Button size="sm" variant="ghost" className="ml-auto text-xs" onClick={csv}><Download /> CSV</Button>
      <Button size="icon-sm" variant="ghost" aria-label="Close geometry table" onClick={close}><X /></Button>
    </div>
    <div className="min-h-0 flex-1 overflow-auto">
      <table aria-label={view} className="w-full text-right text-xs whitespace-nowrap tabular-nums">
        <thead className="sticky top-0 z-10 bg-(--mutiny-surface)">
          <tr>{labels.map(cell => <th key={cell} className="px-3 py-2 font-medium first:text-left">{cell}</th>)}</tr>
        </thead>
        <tbody>{rows.map(({ cells, station, warning }, i) => <tr key={i}
          className={cn('border-b border-(--mutiny-border)', selected === i && 'bg-(--mutiny-accent-subtle)')}>
          <td className="sticky left-0 bg-(--mutiny-panel) text-left">
            <Button variant="ghost" size="sm" className="w-full justify-start text-xs" onClick={() => {
              s.seek(station)
              if (profile) s.vPoint(i)
              else s.hPoint(i)
            }}>{cells[0]}{warning && <span className="text-(--mutiny-danger)">{profile ? 'Grade break' : 'Kink'}</span>}</Button>
          </td>
          {cells.slice(1).map((cell, j) => <td key={j} className="px-3 py-2">{cell || '—'}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </div>
}

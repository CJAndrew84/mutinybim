// SPDX-License-Identifier: Apache-2.0
import { useMemo } from 'react'
import { Download } from 'lucide-react'
import { assemblyCsv, assemblyGeometry, assemblySection, buildCorridor } from '@permitzip/bim-pack-civil/ui'
import { Button, FieldHint } from '@permitzip/bim-ui'
import { download } from './CivilTools'
import { metres, reason, type CivilSession } from './civil-session'
import { partColour } from './AssemblyPreview'

function useParts({ design, report }: CivilSession) {
  return useMemo(() => report ? assemblyGeometry(design, report) : [], [design, report])
}

export function AssemblyOverlay({ s, openAssembly }: {
  s: CivilSession, openAssembly: (id: string, station: number) => void
}) {
  const parts = useParts(s)
  const background = useMemo(() => s.otherDesigns.flatMap(d =>
    d.assemblies?.length ? assemblyGeometry(d, buildCorridor(d)) : []), [s.otherDesigns])
  return <g aria-label="Corridor assemblies">
    {background.map(({ component: c, outline }, i) => <polygon key={i} points={outline.map(p => p.x + ',' + p.y).join(' ')}
      stroke={partColour(c.kind)} fill={partColour(c.kind)} opacity=".35" vectorEffect="non-scaling-stroke" />)}
    {parts.map(({ placement: p, component: c, outline }) => {
      const active = s.highlight === 'assembly/' + p.id
      return <polygon key={p.id + '/' + c.id} points={outline.map(v => v.x + ',' + v.y).join(' ')}
        stroke={active ? 'var(--mutiny-selection)' : partColour(c.kind)} strokeWidth={active ? 2 : 1}
        fill={partColour(c.kind)} fillOpacity={active ? .8 : .55} vectorEffect="non-scaling-stroke"
        pointerEvents={s.mode === 'Library' ? 'all' : 'none'} className="cursor-pointer"
        onPointerDown={e => {
          if (e.button !== 0) return
          e.stopPropagation()
          openAssembly(p.id, p.stationMm)
        }}>
        <title>{p.definition.name} · {c.name} · {metres(p.stationMm)} m</title>
      </polygon>
    })}
  </g>
}

export function AssemblyLevels({ s }: { s: CivilSession }) {
  const items = s.section ? assemblySection(s.design, s.section) : []
  if (!items.length) return null
  return <>
    <strong>Component levels · m</strong>
    {items.map(({ component: c, placement: p, points }) =>
      <div key={p.id + '/' + c.id} className="flex flex-col gap-1 border-l-2 pl-2" style={{ borderColor: partColour(c.kind) }}>
        <span>{c.name}</span>
        <span className="tabular-nums text-(--mutiny-muted)">{[...points].reverse().map(v => metres(v.offsetMm) + ' / ' + metres(v.z)).join(' · ')}</span>
      </div>)}
    <FieldHint>Offset / top level from left to right.</FieldHint>
  </>
}

export function AssemblyQuantities({ s }: { s: CivilSession }) {
  const parts = useParts(s)
  if (!parts.length || !s.report) return null
  function save() {
    if (!s.report) return
    try { download('assembly-quantities.csv', 'text/csv', assemblyCsv(s.design, s.report)) }
    catch (e) { s.fail(reason(e)) }
  }
  return <>
    <strong className="border-t border-(--mutiny-border) pt-3">Assembly quantities · {parts.length} components</strong>
    <Button size="sm" variant="outline" onClick={save}><Download /> Assembly quantities CSV</Button>
    <FieldHint>Active road only. Modified kerb lengths are already included in the corridor kerbs.</FieldHint>
    {s.design.assemblies?.map(p => <div key={p.id} className="grid gap-1 tabular-nums">
      <strong>{p.definition.name} · {metres(p.stationMm)} m · {p.side}</strong>
      {parts.filter(a => a.placement.id === p.id).map(({ component: c, geometry: g }) =>
        <div key={c.id} className="flex items-center justify-between gap-1">
          <span className="min-w-0 truncate" title={c.material}>{c.name}</span>
          <span className="shrink-0">{c.kind === 'kerb' ? metres(g.lengthMm) + ' m' :
            g.surfaceAreaM2.toFixed(2) + ' m² · ' + g.volumeM3.toFixed(3) + ' m³'}</span>
        </div>)}
    </div>)}
  </>
}

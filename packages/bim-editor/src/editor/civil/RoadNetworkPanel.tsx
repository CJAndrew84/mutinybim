// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { Route, Spline, Split, X } from 'lucide-react'
import { Button, FieldHint } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import { roadNetwork, roadReport, type RoadNetwork } from '@permitzip/bim-pack-civil/ui'
import { LayoutSection } from '../layout/LayoutSection'
import { Measure } from './CivilMeasure'
import { metres, reason, type CivilSession, type Mode } from './civil-session'

type Edge = RoadNetwork['edges'][number]
type Road = {
  first: Edge
  stretches: Edge[]
  junctions: Map<string, { name: string, stationMm: number }>
}
const row = 'h-auto min-h-8 min-w-0 justify-start gap-1.5 px-1.5 py-1 text-left text-xs font-normal whitespace-normal tabular-nums'

function appliedRoads(model: ModelState) {
  const roads = new Map<string, Road>()
  try {
    const graph = roadNetwork(model)
    const junctions = new Map(graph.nodes.filter(n => n.kind === 'junction').map(n => [n.nodeId, n.name]))
    for (const edge of graph.edges) {
      const road: Road = roads.get(edge.roadId) ?? { first: edge, stretches: [], junctions: new Map() }
      road.stretches.push(edge)
      for (const [id, stationMm] of [[edge.fromNode, edge.fromStationMm], [edge.toNode, edge.toStationMm]] as const) {
        const name = junctions.get(id)
        if (name !== undefined) road.junctions.set(id, { name, stationMm })
      }
      roads.set(edge.roadId, road)
    }
    const warnings = [...graph.unjoined.map(w => 'Unjoined · ' + w.message), ...graph.notRead.map(w => 'Omitted ' + w.id + ' · ' + w.message)]
    return { roads: [...roads.values()], warnings }
  } catch (e) { return { roads: [], warnings: [reason(e)] } }
}

export function useAppliedRoads(model: ModelState, filter: string) {
  // Only a model revision changes the graph. Draft edits and scrubbing don't rerun the network solver.
  const applied = useMemo(() => appliedRoads(model), [model])
  const roads = applied.roads.filter(({ first, junctions }) => {
    const terms = ['road network', first.name, first.corridorId ?? first.roadId, first.corridorId === undefined ? 'native' : 'civil']
    if (junctions.size) terms.push('junction', ...[...junctions.values()].map(j => j.name))
    return terms.some(text => text.toLowerCase().includes(filter))
  })
  const warnings = applied.warnings.filter(text => text.toLowerCase().includes(filter))
  return roads.length || warnings.length ? { roads, warnings } : null
}

function NativeSection({ model, roadId, station, seek, close }: {
  model: ModelState, roadId: string, station: number, seek: (mm: number) => void, close: () => void
}) {
  const [error, reject] = useState('')
  const report = useMemo(() => {
    try { return roadReport(model, { roadId, stationsMm: [station] }) }
    catch (e) { return { refused: reason(e) } }
  }, [model, roadId, station])
  const points = 'refused' in report ? [] : report.sections[0]?.points ?? []
  return <div className="flex min-w-0 flex-col gap-1 px-1 pb-1">
    <div className="flex items-end gap-1">
      <Measure title="Native chainage (m)" value={station / 1000} reject={reject} commit={v => { reject(''); seek(v * 1000) }} />
      <Button variant="ghost" size="icon-sm" aria-label="Close native section" onClick={close}><X /></Button>
    </div>
    {error && <span role="alert">{error}</span>}
    {'refused' in report ? <span role="alert">{report.refused}</span> : <>
      {!points.length ? <FieldHint>No road strips at this station.</FieldHint> :
        <table aria-label="Native road section" className="w-full text-right text-[11px] tabular-nums">
          <thead><tr><th className="text-left">Strip</th><th>Offset m</th><th>Level m</th></tr></thead>
          <tbody>{points.map(p => {
            const label = (report.strips.find(strip => strip.elementId === p.elementId)?.name ?? p.elementId) + ' · ' + p.edge
            return <tr key={p.elementId + '/' + p.edge} className="border-t border-(--mutiny-border)">
              <td className="max-w-16 truncate py-1 text-left" title={label}>{label}</td>
              <td>{metres(p.offsetMm)}</td><td>{metres(p.elevationMm)}</td>
            </tr>
          })}</tbody>
        </table>}
      <FieldHint>Offsets are positive to the left of travel.</FieldHint>
      {report.problems.map((p, i) => <span key={i} className="text-(--mutiny-warning)">{p.message}</span>)}
    </>}
  </div>
}

export function RoadNetworkPanel({ s, show, applied, searching }: {
  s: CivilSession, show: (mode: Mode) => void, applied: NonNullable<ReturnType<typeof useAppliedRoads>>, searching: boolean
}) {
  const { roads, warnings } = applied
  const [native, inspect] = useState<{ roadId: string, stationMm: number } | null>(null)
  const junctions = new Set(roads.flatMap(r => [...r.junctions.keys()])).size
  const stretches = roads.reduce((n, r) => n + r.stretches.length, 0)
  return <LayoutSection surface="rail" id="civil-road-network" title="Road network" defaultCollapsed={!searching && !s.native.target}
    meta={warnings.length ? roads.length + ' · ' + warnings.length + ' warning' + (warnings.length === 1 ? '' : 's') : roads.length}>
    <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
      <FieldHint>{roads.length} road{roads.length === 1 ? '' : 's'} · {junctions} junction{junctions === 1 ? '' : 's'} · {stretches} stretch{stretches === 1 ? '' : 'es'}</FieldHint>
      <FieldHint>Applied model · Select a stretch for its midpoint or a junction for its chainage.</FieldHint>
      {Array.from(new Map(roads.filter(r => !r.first.corridorId).flatMap(r => [...r.junctions]))).map(([id, j]) =>
        <Button key={id} size="sm" variant="outline" className={row} aria-label={'Edit native junction ' + j.name}
          aria-pressed={s.native.target?.kind === 'junction' && s.native.target.id === id}
          disabled={!!s.saving || s.native.saving} onClick={() => s.openNative('junction', id)}>
          <Split />Edit junction · {j.name}
        </Button>)}
      {warnings.map((message, i) => <span key={i} className="text-(--mutiny-warning)">{message}</span>)}
      {roads.map(({ first, stretches, junctions }) => {
        const { name, roadId, corridorId } = first
        // A strip group and a corridor can have the same id. Resolve only the native group's axis.
        const axisId = corridorId === undefined ? s.axis.index.byRoad.get(roadId) : undefined
        const target = s.roads.find(r => r.id === corridorId)
        const disabled = corridorId !== undefined && (!target || !!s.saving)
        function visit(stationMm: number) {
          if (corridorId === undefined) return inspect({ roadId, stationMm })
          if (!target || s.saving) return
          const design = target.design
          const focus = () => {
            // On a side road the axis begins inside the main pavement, before the first constructed section.
            const mode = stationMm < design.startStationMm + (design.tie?.setbackMm ?? 0) ? 'Junction' : 'Sections'
            if (s.native.target) s.modeTo(mode)
            else show(mode)
            s.seek(stationMm)
          }
          if (!s.native.target && target.id === s.road?.id && !s.dirty && !s.networkDraft) focus()
          else s.choose(target, undefined, focus)
        }
        return <div key={roadId} role="group" aria-label={name} className="flex min-w-0 flex-col border-t border-(--mutiny-border) pt-1">
          <div className="flex flex-wrap justify-between gap-x-2 px-1">
            <strong>{name}</strong><span className="text-(--mutiny-muted)">{corridorId === undefined ? 'Native' : 'Civil'}</span>
          </div>
          {corridorId === undefined && <Button size="sm" variant="outline" className={row}
            aria-label={'Edit native road ' + name} disabled={!!s.saving || s.native.saving}
            aria-pressed={s.native.target?.kind === 'road' && s.native.target.id === roadId}
            onClick={() => s.openNative('road', roadId)}><Route />Edit road</Button>}
          {axisId && <Button size="sm" variant="outline" className={row}
            aria-label={'Edit native alignment ' + name} disabled={!!s.saving || s.native.saving}
            aria-pressed={s.axis.target?.id === axisId}
            onClick={() => s.openNative('alignment', axisId)}><Spline />Edit alignment</Button>}
          {[...junctions].map(([id, j]) => <Button key={id} size="sm" variant="ghost" className={row} disabled={disabled}
            aria-label={name + ' at ' + metres(j.stationMm) + ' m · ' + j.name} onClick={() => visit(j.stationMm)}>
            <Split /><span>{j.name} · {metres(j.stationMm)} m</span>
          </Button>)}
          {stretches.map(edge => <Button key={edge.edgeId} size="sm" variant="ghost" className={row} disabled={disabled}
            onClick={() => visit((edge.fromStationMm + edge.toStationMm) / 2)}>
            <Route /><span>{metres(edge.fromStationMm)} – {metres(edge.toStationMm)} m</span>
          </Button>)}
          {corridorId === undefined && native?.roadId === roadId &&
            <NativeSection model={s.model} roadId={roadId} station={native.stationMm} seek={visit} close={() => inspect(null)} />}
        </div>
      })}
    </div>
  </LayoutSection>
}

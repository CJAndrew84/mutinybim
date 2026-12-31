// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { Box, Check, ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button, FieldHint, Input, Label, cn } from '@permitzip/bim-ui'
import { axisInput as m, type NativeAxisSession } from './native-axis-session'
import { axisPieces, grade, NativePlan, NativeProfile, tangentMidpoint } from './NativeAlignmentPlots'
import { metres } from './civil-session'

type Props = { n: NativeAxisSession }
type Rows = NonNullable<NativeAxisSession['rows']>
const pageSize = 50
const field = 'h-8 min-w-0 px-2 text-xs tabular-nums'
const muted = 'text-(--mutiny-muted)'
const percent = (v: number | null) => v == null ? '—' : v.toFixed(3) + '%'

function RowTools({ name, index, insert, remove }: {
  name: string, index: number, insert?: () => void, remove?: () => void
}) {
  const add = 'Insert ' + name + ' after ' + (index + 1)
  const drop = 'Remove ' + name + ' ' + (index + 1)
  return <td className="whitespace-nowrap text-right">
    <Button variant="ghost" size="icon-sm" title={add} aria-label={add} disabled={!insert} onClick={insert}><Plus /></Button>
    <Button variant="ghost" size="icon-sm" title={drop} aria-label={drop} disabled={!remove} onClick={remove}><Trash2 /></Button>
  </td>
}

function AxisTable({ n, rows }: Props & { rows: Rows }) {
  const [focus, select] = useState(0)
  const horizontal = n.mode === 'Horizontal'
  const report = n.proposed?.report
  const { points, profile } = rows
  const size = horizontal ? points.length : profile.length
  const current = Math.max(0, Math.min(size - 1, focus))
  const from = Math.floor(current / pageSize) * pageSize
  const last = Math.min(from + pageSize, size)
  const write = !n.readOnly
  function addProfile() {
    if (!report) return
    const level = m(report.points[0]?.elevationMm ?? 0)
    n.change('', { ...rows, profile: [{ station: m(report.startStationMm), level, curve: '' }, { station: m(report.endStationMm), level, curve: '' }] })
  }
  // Insert only on the tangent left between adjacent curves, even if a long
  // parabola consumes the original midpoint between their intersections.
  function gradeInsertion(i: number) {
    const p = report?.profile[i], q = report?.profile[i + 1]
    if (!report || !p) return
    const low = p.stationMm + (p.curveLengthMm ?? 0) / 2
    const high = q ? q.stationMm - (q.curveLengthMm ?? 0) / 2 : report.endStationMm
    if (high - low < (q ? 2 : 1)) return
    const station = q ? (low + high) / 2 : high
    const level = p.elevationMm + (station - p.stationMm) * (grade(report.profile, i) ?? 0) / 100
    return { station: m(station), level: m(level), curve: '' }
  }
  function insertGrade(i: number, row: Rows['profile'][number]) {
    const next = profile.slice()
    next.splice(i + 1, 0, row)
    n.change('', { ...rows, profile: next })
    select(i + 1)
  }
  function insertPI(i: number) {
    const p = points[i], q = points[i + 1]
    if (!p || !q) return
    const next = points.slice()
    next.splice(i + 1, 0, tangentMidpoint(n, p, q))
    n.change('', { ...rows, points: next })
    select(i + 1)
  }
  function pointRow(i: number) {
    const p = points[i]
    if (!p) return null
    const first = i === 0, final = i === points.length - 1
    function edit(key: keyof Rows['points'][number], value: string) {
      n.change('pi-' + i + key, { ...rows, points: points.map((row, j) => j === i ? { ...row, [key]: value } : row) })
    }
    return <tr key={i} className={cn('border-t border-(--mutiny-border)', current === i && 'bg-(--mutiny-accent-subtle)')}>
      <th scope="row" className="w-14 py-2 text-center font-medium">{i + 1}</th>
      {(['x', 'y', 'radius', 'transition'] as const).map(key => <td key={key} className="p-1 text-center">
        {(key === 'radius' || key === 'transition') && (first || final) ? <span className={muted}>{key === 'transition' ? '—' : first ? 'Start' : 'End'}</span> :
          <Input className={field} inputMode="decimal" value={p[key]} disabled={!write} onFocus={() => select(i)} placeholder={key === 'radius' || key === 'transition' ? 'None' : undefined}
            aria-label={'PI ' + (i + 1) + ' ' + (key === 'x' || key === 'y' ? key.toUpperCase() : key) + ' (m)'} onChange={e => edit(key, e.target.value)} />}
      </td>)}
      <RowTools name="PI" index={i} insert={write && report && !final && size < 2000 ? () => insertPI(i) : undefined}
        remove={write && !first && !final ? () => n.change('', { ...rows, points: points.filter((_, j) => i !== j) }) : undefined} />
    </tr>
  }
  function profileRow(i: number) {
    const p = profile[i]
    if (!p) return null
    const insertion = gradeInsertion(i)
    function edit(key: keyof Rows['profile'][number], value: string) {
      n.change('grade-' + i + key, { ...rows, profile: profile.map((row, j) => j === i ? { ...row, [key]: value } : row) })
    }
    return <tr key={i} className={cn('border-t border-(--mutiny-border)', current === i && 'bg-(--mutiny-accent-subtle)')}>
      <th scope="row" className="w-14 py-2 text-center font-medium">{i + 1}</th>
      {(['station', 'level'] as const).map(key => <td key={key} className="p-1">
        <Input className={field} inputMode="decimal" value={p[key]} disabled={!write} onFocus={() => select(i)}
          aria-label={'Grade ' + (i + 1) + ' ' + (key === 'station' ? 'chainage' : 'level') + ' (m)'} onChange={e => edit(key, e.target.value)} />
      </td>)}
      <td className="p-1 text-center">
        {(i === 0 || i === profile.length - 1) && !p.curve.trim() ? <span className={muted}>—</span> :
          <Input className={field} inputMode="decimal" value={p.curve} disabled={!write} onFocus={() => select(i)} placeholder="None"
            aria-label={'Grade ' + (i + 1) + ' curve (m)'} onChange={e => edit('curve', e.target.value)} />}
      </td>
      <td className="text-center tabular-nums">{percent(report ? grade(report.profile, i) : null)}</td>
      <RowTools name="grade" index={i} insert={write && insertion && size < 5000 ? () => insertGrade(i, insertion) : undefined}
        remove={write ? () => n.change('', { ...rows, profile: profile.filter((_, j) => i !== j) }) : undefined} />
    </tr>
  }
  const first = report?.profile[0]
  const headers = horizontal ? ['PI', 'X (m)', 'Y (m)', 'Radius (m)', 'Transition (m)'] : ['PVI', 'Chainage (m)', 'Level (m)', 'Curve (m)', 'Grade out']
  return <>
    {report && <div className="rounded-(--mutiny-radius) border border-(--mutiny-border) bg-(--mutiny-canvas)">
      {horizontal ? <NativePlan n={n} rows={rows} selected={current} /> : <NativeProfile report={report} selected={current} />}
      <div className="flex flex-wrap justify-between gap-1 border-t border-(--mutiny-border) bg-(--mutiny-surface) px-3 py-2 tabular-nums">
        <span>Ch {metres(report.startStationMm)} – {metres(report.endStationMm)} m</span>
        <strong>Length · {metres(report.lengthMm)} m</strong>
      </div>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{horizontal ? 'Points of intersection' : 'Vertical intersections'} · {size}</strong>
      {!horizontal && size === 0 && <Button size="sm" variant="outline" onClick={addProfile} disabled={!report || !write}><Plus />Add profile</Button>}
      {!horizontal && report && first && first.stationMm - report.startStationMm >= 1 && <Button size="sm" variant="outline"
        disabled={!write || size >= 5000} onClick={() => {
          n.change('', { ...rows, profile: [{ station: m(report.startStationMm), level: m(first.elevationMm), curve: '' }, ...profile] })
          select(0)
        }}><Plus />Insert at start</Button>}
      {size > pageSize && <div className="flex items-center gap-2">
        <Button aria-label="Previous points" variant="outline" size="icon-sm" disabled={!from} onClick={() => select(from - pageSize)}><ChevronLeft /></Button>
        {from + 1} – {last}
        <Button aria-label="Next points" variant="outline" size="icon-sm" disabled={last === size} onClick={() => select(last)}><ChevronRight /></Button>
      </div>}
    </div>
    <FieldHint>{horizontal ? 'Use local coordinates. Add a radius for a circular arc. Transition sets the clothoid length on each side. Leave it blank or enter 0 for an arc alone.'
      : 'Levels are relative to the model level. Curve sets the full parabola length centred on the vertical intersection (PVI). Leave it blank or enter 0 for a grade break.'}</FieldHint>
    {size > 0 && <div className="max-h-80 overflow-auto rounded-(--mutiny-radius) border border-(--mutiny-border)">
      <table aria-label={horizontal ? 'Native plan points' : 'Native grade breaks'} className="w-full min-w-[30rem] table-fixed text-xs">
        <thead className="sticky top-0 z-10 bg-(--mutiny-surface)"><tr>
          {headers.map((label, i) => <th key={label} className={cn('py-2 font-medium', i === 0 && 'w-12')}>{label}</th>)}
          <th className="w-20"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>{Array.from({ length: last - from }, (_, i) => horizontal ? pointRow(from + i) : profileRow(from + i))}</tbody>
      </table>
    </div>}
  </>
}

export function NativeAlignmentEditor({ n, view }: Props & { view: () => void }) {
  const rows = n.rows
  return <section data-testid="civil-workspace" aria-label="Native alignment design" role="region"
    className="absolute inset-0 flex min-h-0 min-w-0 flex-col bg-(--mutiny-panel) text-xs text-(--mutiny-text)">
    <div className="flex flex-wrap items-center gap-2 border-b border-(--mutiny-border) bg-(--mutiny-surface) p-2">
      <strong className="mr-auto truncate">Native alignment · {n.title}</strong>
      <Button size="sm" variant="outline" disabled={n.saving || (!n.dirty && !n.issue)} onClick={n.discard}><RotateCcw />Discard</Button>
      <Button size="sm" variant="default" title={n.blocked || undefined} disabled={!!n.blocked} onClick={n.apply}><Check />Apply alignment</Button>
      <Button size="sm" variant="ghost" disabled={n.saving || n.dirty} onClick={view} aria-label="View applied alignment in 3D"><Box />3D</Button>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-b border-(--mutiny-border) px-3 py-2">
      {(['Horizontal', 'Vertical'] as const).map(mode => <Button key={mode} size="sm" variant="outline" className="aria-pressed:border-(--mutiny-selection) aria-pressed:bg-(--mutiny-accent-subtle)"
        aria-label={'Native ' + mode.toLowerCase() + ' alignment'} aria-pressed={mode === n.mode}
        onClick={() => n.modeTo(mode)}>{mode}</Button>)}
      <span role="status" className={muted}>{n.readOnly || (n.dirty ? 'Draft · both views share this edit' : n.notice || 'Applied model')}</span>
    </div>
    {n.issue && <div role="alert" className="border-b border-(--mutiny-danger) px-3 py-2 text-(--mutiny-danger)">{n.issue}</div>}
    {rows && <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(6rem,1fr)] gap-2">
          <Label className="flex min-w-0 flex-col items-stretch gap-1 text-xs font-normal">Alignment name
            <Input className={field} aria-label="Native alignment name" value={rows.name} disabled={!!n.readOnly}
              onChange={e => n.change('name', { ...rows, name: e.target.value })} />
          </Label>
          <Label className="flex min-w-0 flex-col items-stretch gap-1 text-xs font-normal">Start chainage (m)
            <Input className={field} aria-label="Start chainage (m)" inputMode="decimal" value={rows.start} disabled={!!n.readOnly}
              onChange={e => n.change('start', { ...rows, start: e.target.value })} />
          </Label>
        </div>
        <AxisTable key={n.mode} n={n} rows={rows} />
      </div>
    </div>}
  </section>
}

export function NativeAlignmentProperties({ n }: Props) {
  const report = n.proposed?.report
  const pieces = axisPieces(n)
  const arcs = pieces.filter(part => part.kind === 'arc')
  const slopes = report?.profile.flatMap((_, i) => {
    const v = grade(report.profile, i)
    return v == null ? [] : [v]
  }) ?? []
  return <section aria-label="Native alignment properties" className="flex min-w-0 flex-col gap-2 overflow-auto p-3 text-xs tabular-nums">
    <strong>{n.dirty ? 'Preview alignment' : 'Applied alignment'}</strong>
    <span className="break-words">{n.target?.id}</span>
    {report ? <>
      <div className="flex flex-col gap-1 border-t border-(--mutiny-border) pt-2">
        <strong>Geometry</strong>
        <span>Length · {metres(report.lengthMm)} m</span>
        <span>Start · {metres(report.startStationMm)} m</span>
        <span>End · {metres(report.endStationMm)} m</span>
        <span>Arcs · {arcs.length}</span>
        <span>Clothoids · {pieces.filter(p => p.kind === 'spiral').length}</span>
        {arcs.length > 0 && <span>Minimum radius · {metres(Math.min(...arcs.map(a => a.radiusMm)))} m</span>}
      </div>
      <div className="flex flex-col gap-1 border-t border-(--mutiny-border) pt-2">
        <strong>Profile</strong>
        <span>Model level · {metres(report.levelMm)} m</span>
        <span>Profile points · {report.profile.length}</span>
        <span>Parabolas · {report.profile.filter(p => p.curveLengthMm).length}</span>
        {!!slopes.length && <><span>Minimum grade · {percent(Math.min(...slopes))}</span>
          <span>Maximum grade · {percent(Math.max(...slopes))}</span></>}
      </div>
      <div className="flex flex-col gap-1 border-t border-(--mutiny-border) pt-2">
        <strong>Connected roads · {report.roadIds.length}</strong>
        {n.roads.map((name, i) => <span key={i} className="break-words">{name}</span>)}
        <span>Junctions · {report.junctionIds.length}</span>
      </div>
    </> : <FieldHint>Resolve the draft to see updated geometry and levels.</FieldHint>}
  </section>
}

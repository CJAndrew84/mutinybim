// SPDX-License-Identifier: Apache-2.0
import { useMemo } from 'react'
import { pathPieces, profileElevationAt, type Vec2 } from '@permitzip/bim-kernel'
import { Button, FieldHint, Input, Label, NativeSelect, Textarea } from '@permitzip/bim-ui'
import { alignmentPath, corridorPieces, verticalAt, type ConstructionString } from '@permitzip/bim-pack-civil/ui'
import { type CivilSession, reason } from './civil-session'
import type { Arm } from './string-session'
import { Measure } from './CivilMeasure'

type Points = ConstructionString['points']
const arms = ['entry', 'exit'] as const
const labels = { entry: 'Entry', exit: 'Exit' }
export function parseString(text: string): Points {
  if (!text.trim()) return []
  const rows = text.trim().split(/\r?\n/)
  if (rows.length > 500) throw new Error('Use at most 500 vertices per string.')
  return rows.map((row, i) => {
    const fields = row.trim().split(/\s*,\s*|\s+/)
    const [x, y, z = 0, bulge] = fields.map(Number)
    if (fields.length < 2 || fields.length > 4 || x === undefined || y === undefined ||
        fields.some(v => !v || !Number.isFinite(Number(v))) || (bulge !== undefined && Math.abs(bulge) > 1))
      throw new Error('Check row ' + (i + 1) + '. Enter X, Y, level and an optional bulge from −1 to 1.')
    return { x: x * 1000, y: y * 1000, z: z * 1000, ...(bulge ? { bulge } : {}) }
  })
}
function format(points: Points) {
  return points.map(p => [p.x / 1000, p.y / 1000, p.z / 1000, ...(p.bulge ? [p.bulge] : [])].join(', ')).join('\n')
}

// Construction strings store an independent copy. Don't replace a spiral by its end chord.
function sources(model: CivilSession['model'], axes: CivilSession['axis']['index']['axes'],
  roads: CivilSession['roads'], levelId: CivilSession['levelId']) {
  const options: { name: string, points: Points }[] = []
  function add(name: string, pieces: ReturnType<typeof corridorPieces> | ReturnType<typeof pathPieces>,
    start: number, elevation: (station: number) => number) {
    let station = start
    for (const [i, piece] of pieces.entries()) {
      const from = station
      station += piece.lengthMm
      if (piece.kind === 'spiral' || (piece.kind === 'arc' && Math.abs(piece.sweep) > Math.PI)) continue
      const label = name + ' · ' + (i + 1) + (piece.kind === 'line' ? ' line' : ' arc')
      options.push({ name: label.slice(0, 120), points: [
        { x: piece.from.x, y: piece.from.y, z: elevation(from), ...(piece.kind === 'arc' ? { bulge: Math.tan(piece.sweep / 4) } : {}) },
        { x: piece.to.x, y: piece.to.y, z: elevation(station) },
      ] })
    }
  }
  for (const axis of axes) {
    const source = alignmentPath(model.elements, axis.id)
    if (source && source.path.levelId === levelId) add(axis.name, pathPieces(source.path), source.path.startStationMm ?? 0,
      at => source.levelMm + profileElevationAt(source.path, at))
  }
  for (const road of roads) {
    const d = road.design
    if (road.levelId === levelId) add(d.name, corridorPieces(d.alignment), d.startStationMm, at => verticalAt(d.profile, at).elevationMm)
  }
  return options
}

function Parent({ s, arm, choices }: { s: CivilSession, arm: Arm, choices: ReturnType<typeof sources> }) {
  const c = s.construction, a = c.design?.[arm], title = labels[arm]
  if (!a) return null
  const text = format(a.points)
  const change = (fields: Partial<ConstructionString>) => { s.reset(); c.change(arm, fields) }
  return <div className="flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-2">
    <div className="flex items-center justify-between gap-1"><strong>{title} string</strong>
      <Button size="sm" variant="outline" aria-pressed={a.reverse} onClick={() => change({ reverse: !a.reverse })}>
        {a.reverse ? 'Reversed' : 'Forward'} · Reverse {arm}
      </Button>
    </div>
    <Input className="h-8 text-xs" aria-label={title + ' string name'} value={a.name} maxLength={120} onChange={e => change({ name: e.target.value })} />
    {!!choices.length && <NativeSelect className="h-8 min-w-0 text-xs" aria-label={'Copy ' + arm + ' segment'} value=""
      onChange={e => {
        const source = choices[Number(e.target.value)]
        if (e.target.value && source) { change({ ...source, segment: 0, reverse: false }); c.drawing(null) }
      }}>
      <option value="">Copy an alignment segment…</option>
      {choices.map((p, i) => <option key={i} value={String(i)}>{p.name}</option>)}
    </NativeSelect>}
    <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">X, Y, level (m), optional arc bulge
      <Textarea key={text} className="min-h-16 w-full whitespace-pre font-mono text-xs" rows={Math.min(5, Math.max(2, a.points.length))}
        aria-label={title + ' coordinates'} defaultValue={text} spellCheck={false} placeholder={'0, 0, 0\n20, 0, 0.15'}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = text; e.currentTarget.blur() }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur() }
        }}
        onBlur={e => {
          if (e.currentTarget.value === text) return
          try {
            const points = parseString(e.currentTarget.value)
            change({ points, segment: Math.min(a.segment, Math.max(0, points.length - 2)) }); c.drawing(null)
          } catch (error) { e.currentTarget.value = text; s.fail(title + ' string unchanged. ' + reason(error)) }
        }} />
    </Label>
    <div className="grid grid-cols-2 gap-2">
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Segment
        <NativeSelect className="h-8 text-xs" aria-label={title + ' segment'} value={a.segment} disabled={a.points.length < 3}
          onChange={e => change({ segment: Number(e.target.value) })}>
          {a.points.slice(1).map((_, i) => <option key={i} value={i}>{i + 1} → {i + 2}</option>)}
        </NativeSelect>
      </Label>
      <Measure title={title + ' offset (m)'} value={a.offsetMm / 1000} commit={v => change({ offsetMm: v * 1000 })} reject={s.fail} />
    </div>
    {!!a.points[a.segment + 1] && <Measure title={title + ' arc sweep (°)'} value={Math.atan(a.points[a.segment]?.bulge ?? 0) * 720 / Math.PI}
      reject={s.fail} commit={v => {
        if (Math.abs(v) > 180) return s.fail('Split longer arcs into spans of 180° or less.')
        change({ points: a.points.map((p, i) => i === a.segment ? { ...p, bulge: Math.tan(v * Math.PI / 720) } : p) })
      }} />}
  </div>
}

export function ConstructionInputs({ s }: { s: CivilSession }) {
  const c = s.construction
  const choices = useMemo(() => sources(s.model, s.axis.index.axes, s.roads, s.levelId),
    [s.model, s.axis.index.axes, s.roads, s.levelId])
  if (!c.design) return null
  return <fieldset disabled={!!s.kerb.readOnly} className="flex min-w-0 flex-col gap-2">
    <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Return name
      <Input aria-label="Return name" className="h-8 text-xs" value={c.design.name} maxLength={120} onChange={e => c.patch({ name: e.target.value })} />
    </Label>
    <FieldHint>Draw in plan or enter one point per line. Positive offset is left in vertex order. Positive sweep turns left. Copied segments keep the two end levels and use a straight grade. Copies are independent of their source.</FieldHint>
    {arms.map(arm => <Parent key={arm} s={s} arm={arm} choices={choices} />)}
  </fieldset>
}

export function addVertex(s: CivilSession, point: Vec2) {
  const c = s.construction, arm = c.draw
  if (!arm || !c.design || s.kerb.readOnly) return
  const vertices = c.design[arm].points
  if (vertices.length >= 500) return s.fail('Use at most 500 vertices per string.')
  const z = vertices.at(-1)?.z ?? (arm === 'exit' ? c.design.entry.points.at(-1)?.z : 0) ?? 0
  s.reset()
  c.change(arm, { points: [...vertices, { x: Math.round(point.x), y: Math.round(point.y), z }], segment: Math.max(0, vertices.length - 1) })
}

export function DrawingBar({ s }: { s: CivilSession }) {
  const c = s.construction
  const solid = c.proposed?.geometry
  return <div className="flex flex-wrap items-center gap-1 px-2 py-1">
    {arms.map(arm => <Button key={arm} size="sm" variant={c.draw === arm ? 'default' : 'outline'} disabled={!!s.kerb.readOnly}
      aria-pressed={c.draw === arm} onClick={() => c.drawing(c.draw === arm ? null : arm)}>Draw {arm}</Button>)}
    {c.draw && <>
      <Button variant="outline" size="sm" onClick={() => c.drawing(null)}>Finish drawing</Button>
      <Button variant="ghost" size="sm" disabled={!!s.kerb.readOnly} onClick={() => { if (c.draw) c.change(c.draw, { points: [], segment: 0 }) }}>Clear {c.draw}</Button>
    </>}
    <span className="flex-1 px-1 text-(--mutiny-muted)">{c.draw ? 'Click to add ' + c.draw + ' points. Drag to pan.' :
      solid ? (solid.lengthMm / 1000).toFixed(3) + ' m · ' + (solid.areaMm2 / 1e6).toFixed(3) + ' m² · ' + (solid.volumeMm3 / 1e9).toFixed(3) + ' m³' :
      c.prompt || 'Check travel directions.'}</span>
  </div>
}

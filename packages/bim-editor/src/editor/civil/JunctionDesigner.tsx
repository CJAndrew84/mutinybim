// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState } from 'react'
import { ArrowUpRight, Crosshair, Download, Plus, Radius, Trash2 } from 'lucide-react'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import { corridorHit, type CorridorDesign, type OffsetAlignment } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { metres, type CivilSession } from './civil-session'
import { OffsetLinks } from './OffsetLinks'
import { edgeSide, targetOwner } from './target-edit'
import { TaperDesigner } from './TaperDesigner'
import { returnExits } from './kerb-session'
import { WidthControls } from './TemplateDesigner'
import { download } from './CivilTools'

type Props = { s: CivilSession }
type Offset = NonNullable<CorridorDesign['offsets']>[number]
type Junction = NonNullable<CorridorDesign['junction']>
const pair = 'grid min-w-0 grid-cols-2 gap-2'
const group = 'flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3'

function shape(path: OffsetAlignment) {
  const a = path.points[0]
  if (!a) return ''
  let d = 'M' + a.x + ',' + a.y
  for (let i = 1; i < path.points.length; i++) {
    const start = path.points[i - 1], end = path.points[i]
    if (!start || !end) continue
    const b = start.bulge
    if (b) {
      const r = Math.hypot(end.x - start.x, end.y - start.y) * (1 + b * b) / (4 * Math.abs(b))
      d += ' A' + r + ',' + r + ' 0 ' + (Math.abs(b) > 1 ? '1 ' : '0 ') + (b > 0 ? '1 ' : '0 ')
    } else d += ' L'
    d += end.x + ',' + end.y
  }
  return d
}

export function OffsetOverlay({ s }: Props) {
  const emphasis = s.mode === 'Targets' || s.mode === 'Offsets' || s.mode === 'Junction'
  const items = [{ design: s.design, paths: s.strings }, ...s.labelled]
  return <g fill="none" aria-label="Kerb and offset geometry">
    {s.mode === 'Targets' && s.report && <polyline aria-label="Selected template string"
      points={s.report.sections.map(row => row.points[s.vertex]).map(p => p ? p.x + ',' + p.y : '').join(' ')}
      stroke="var(--mutiny-danger)" strokeWidth="3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
    {items.map(({ paths, design }, i) => <g key={i}>
      {paths.map((path, j) => {
        const active = !i && s.mode !== 'Targets' && (path.name === s.highlight || path.controlName === s.highlight)
        const arc = path.kind === 'return'
        const custom = path.kind === 'offset'
        const ink = active ? 'danger' : arc ? 'warning' : custom || path.pointControl || emphasis ? 'viewer-axis-z' : 'text'
        return <path key={j} d={shape(path)} data-feature={i ? undefined : 'offset'} data-object-id={path.name}
          pointerEvents={i ? 'none' : 'stroke'} className={i ? undefined : 'cursor-pointer'} vectorEffect="non-scaling-stroke" stroke={'var(--mutiny-' + ink + ')'}
          strokeDasharray={custom ? '5 3' : undefined} strokeOpacity={active || arc ? 1 : emphasis || custom ? .82 : .52}
          strokeWidth={active ? 4 : arc ? 2.6 : emphasis ? 1.8 : 1.1} />
      })}
      {emphasis && design.junction && design.alignment[0] && <circle
        cx={design.alignment[0].xMm} cy={design.alignment[0].yMm} r={700} stroke="var(--mutiny-danger)"
        strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="var(--mutiny-panel)" />}
    </g>)}
  </g>
}

function Kerbs({ s }: Props) {
  const k = s.design.kerb
  return <div className={group}>
    <div className="flex items-center justify-between"><strong>Kerb solids</strong>
      <Button size="sm" variant="outline" onClick={() => s.change({ kerb: k ? undefined : { widthMm: 150, upstandMm: 125 } })}>
        {k ? 'Remove kerbs' : 'Add kerbs'}</Button>
    </div>
    {k && <>
      <div className={pair}>
        <Measure title="Width (mm)" value={k.widthMm} commit={widthMm => s.change({ kerb: { ...k, widthMm } })} reject={s.fail} />
        <Measure title="Upstand (mm)" value={k.upstandMm} commit={upstandMm => s.change({ kerb: { ...k, upstandMm } })} reject={s.fail} />
      </div>
      <FieldHint>Kerbs extend 160 mm below pavement level unless a return has its own depth. Kerbs follow tapers and stop at openings.</FieldHint>
    </>}
  </div>
}

export function JunctionDesigner({ s }: Props) {
  const { design, road, others, change, seek, stationMm } = s
  const j = design.junction
  const reach = returnExits(j, design)
  const children = others.filter(r => r.design.junction?.mainId === road?.id && !!road)
  const options = others.filter(r => {
    if (r.levelId !== s.levelId) return false
    const seen = new Set([road?.id])
    let id: string | undefined = r.id
    while (id) {
      if (seen.has(id)) return false
      seen.add(id)
      const parentId: string | undefined = id
      id = others.find(candidate => candidate.id === parentId)?.design.junction?.mainId
    }
    return true
  })
  const [parent, select] = useState('')
  const main = options.find(r => r.id === (j?.mainId ?? parent)) ?? options[0]
  const origin = design.alignment[0]
  const hit = main && origin ? corridorHit(main.design.alignment, { x: origin.xMm, y: origin.yMm }, main.design.startStationMm) : null
  const [station, setStation] = useState<number | null>(null)
  const [side, setSide] = useState<Junction['side']>('left')
  const [radius, setRadius] = useState(6)
  function update(patch: Partial<Junction>) {
    if (j) change({ junction: { ...j, ...patch } })
  }
  return <>
    {!!children.length && <>
    <strong>Through alignment</strong>
    <FieldHint>Each side road follows this centreline and its edge level. Select a side road to edit the junction.</FieldHint>
    {children.map(child => {
      const connection = child.design.junction
      if (!connection) return null
      return <div className={group} key={child.id}>
        <Button size="sm" variant="outline" className="justify-between" onClick={() => s.choose(child)}>{child.design.name}<ArrowUpRight /></Button>
        <Button size="sm" variant="ghost" className="justify-start" onClick={() => seek(connection.stationMm)}>
          <Crosshair /> Ch. {metres(connection.stationMm)} · {connection.side}</Button>
        <div>Entry radii {metres(connection.leftRadiusMm)} / {metres(connection.rightRadiusMm)} m</div>
        <Button size="sm" variant="outline" onClick={() => s.kerb.corridor(child.id)}><Radius />Design kerb returns</Button>
      </div>
    })}
    </>}
    {(j || !children.length || main) && <>
    <strong>{j ? 'Connected side road' : 'Connect start to mainline'}</strong>
    {main ? <>
      <Label>Mainline
        <NativeSelect value={main.id} disabled={!!j} aria-label="Mainline" className="h-8 text-xs" onChange={e => {
          select(e.target.value)
          setStation(null)
        }}>{options.map(r => <option key={r.id} value={r.id}>{r.design.name}</option>)}</NativeSelect>
      </Label>
      <div className={pair}>
        <Measure title="Mainline Ch. (m)" value={(j?.stationMm ?? station ?? hit?.stationMm ?? 0) / 1000}
          commit={v => j ? update({ stationMm: v * 1000 }) : setStation(v * 1000)} reject={s.fail} />
        <Label>Side
          <NativeSelect value={j?.side ?? side} aria-label="Junction side" className="h-8 text-xs" onChange={e => {
            const value = e.target.value === 'right' ? 'right' : 'left'
            if (j) update({ side: value })
            else setSide(value)
          }}><option value="left">Left</option><option value="right">Right</option></NativeSelect>
        </Label>
      </div>
      {j ? <>
        <div className={pair}>
          <Measure title="Left radius (m)" value={j.leftRadiusMm / 1000} commit={v => update({ leftRadiusMm: v * 1000 })} reject={s.fail} />
          <Measure title="Right radius (m)" value={j.rightRadiusMm / 1000} commit={v => update({ rightRadiusMm: v * 1000 })} reject={s.fail} />
        </div>
        <Button size="sm" variant="outline" onClick={() => s.kerb.enter()}><Radius />Design kerb returns</Button>
        {design.tie && reach && s.report && <div className={group}>
          <strong>Points of tangency</strong>
          <div className="flex justify-between"><span>Side road Ch.</span><span>Level {metres(design.tie.levelMm)} m</span></div>
          {([['Mouth', 0], ['Left', reach.left], ['Right', reach.right]] as const).map(([label, r]) => {
            const ch = design.startStationMm + (design.tie?.setbackMm ?? 0) + r
            return <Button key={label} size="sm" variant="ghost" className="justify-between" onClick={() => {
              s.selectOffset(label + ' kerb return')
              seek(ch)
            }}><Crosshair />{label}<span className="ml-auto">{metres(ch)} m</span></Button>
          })}
        </div>}
        <FieldHint>Left and right follow increasing side-road chainage. The connection holds the start point, direction and edge level.</FieldHint>
        <Button size="sm" variant="outline" onClick={() => change({ junction: undefined, tie: undefined })}>Detach from mainline</Button>
      </> : <>
        <Measure title="Return radius (m)" value={radius} commit={setRadius} reject={s.fail} />
        <FieldHint>Connects at 90° and rotates the whole side road. Keep a straight, constant-width main edge across the opening. The first tangent must cross that edge.</FieldHint>
        <Button size="sm" onClick={() => change({ junction: {
          mainId: main.id, stationMm: station ?? hit?.stationMm ?? 0, side, leftRadiusMm: radius * 1000, rightRadiusMm: radius * 1000,
        } })}>Connect side road</Button>
      </>}
    </> : <FieldHint>Save a through alignment first. Choose New alignment and open Junction to attach a side road on the same level.</FieldHint>}
    </>}
    <TaperDesigner key={s.road?.id} s={s} />
    <WidthControls {...{ design, change, stationMm, seek, reject: s.fail }} />
    <Kerbs s={s} />
  </>
}

function offsetCsv(s: CivilSession) {
  const lines = ['Name,Type,Chainage (m),E (m),N (m),Z (m),Bulge']
  for (const path of s.strings) {
    const label = '"' + path.name.replace(/^[=+@\-\s]/, "'$&").replace(/"/g, '""') + '"'
    for (const p of path.points) lines.push([label, path.kind, metres(p.stationMm), metres(p.x), metres(p.y), metres(p.z), p.bulge ?? ''].join(','))
  }
  download('offset-alignments.csv', 'text/csv;charset=utf-8', '\uFEFF' + lines.join('\r\n'))
}

export function OffsetDesigner({ s }: Props) {
  const { design, change, stationMm, seek } = s
  const paths = design.offsets ?? []
  const chosen = s.strings.find(o => o.name === s.highlight || o.controlName === s.highlight)
  const current = paths.find(o => o.name === (chosen?.controlName ?? s.highlight)) ?? paths.at(-1)
  function edit(path?: Offset) {
    if (!current) return
    const index = targetOwner(design, current)
    const side = index < 0 ? undefined : edgeSide(design, index)
    if (side && path?.controls.some(c => side === 'left' ? c.offsetMm < 1 : c.offsetMm > -1))
      return s.fail('Keep offsets positive for a left edge and negative for a right edge.')
    const offsets = path ? paths.map(p => p === current ? path : p) : paths.filter(p => p !== current)
    if (index >= 0 && !path) return s.fail('Release the horizontal target before removing this offset.')
    const rename = path && path.name !== current.name && index >= 0 && !current.pointControl
    change({ offsets: offsets.length ? offsets : undefined, ...(rename ? { template: design.template.map((p, i) =>
      index === i ? { ...p, target: { ...p.target, horizontal: path.name } } : p) } : {}) })
    s.selectOffset(path?.name ?? '')
  }
  function add() {
    let n = paths.length + 1
    while (paths.some(p => p.name === 'Offset ' + n)) n++
    const name = 'Offset ' + n
    const start = design.startStationMm + (design.tie?.setbackMm ?? 0)
    const offsetMm = (design.template.at(-1)?.offsetMm ?? 0) + 1000
    change({ offsets: [...paths, { name, controls: [{ stationMm: start, offsetMm }, { stationMm: s.end, offsetMm }] }] })
    s.selectOffset(name)
  }
  return <>
    <div className="flex items-center justify-between"><strong>Linked offsets</strong>
      <Button size="sm" variant="outline" disabled={!s.strings.length} onClick={() => offsetCsv(s)}><Download /> CSV</Button></div>
    <FieldHint>Edges follow the half widths. Offset controls vary linearly along the road. Positive is left. Returns start at local chainage zero.</FieldHint>
    {chosen && <div className="flex justify-between"><strong>{chosen.name}</strong><span>{chosen.points.length} points</span></div>}
    <Button size="sm" variant="outline" onClick={add} disabled={paths.length >= 40}><Plus /> New offset alignment</Button>
    <OffsetLinks s={s} current={current} />
    {current && <>
      <Input aria-label="Offset name" defaultValue={current.name} key={current.name} maxLength={80} onBlur={e => {
        const name = e.target.value.trim()
        if (name === current.name) return
        if (name && !paths.some(o => o.name.toLowerCase() === name.toLowerCase()) && !s.strings.some(o => o.name === name)) edit({ ...current, name })
        else { e.target.value = current.name; s.fail('Use a unique offset alignment name.') }
      }} />
      {current.controls.map((c, i) => <div key={i} className="grid grid-cols-[1fr_1fr_28px] items-end gap-1 @max-[190px]/civil:grid-cols-[1fr_28px] @max-[190px]/civil:[&>label:first-child]:col-span-full">
        {(['stationMm', 'offsetMm'] as const).map(key => <Measure key={key} title={(key === 'stationMm' ? 'Ch.' : 'Offset') + ' (m) ' + (i + 1)}
          value={c[key] / 1000} reject={s.fail} commit={v => edit({ ...current, controls: current.controls.map((p, k) =>
            k === i ? { ...p, [key]: v * 1000 } : p) })} />)}
        <Button size="icon-sm" variant="ghost" aria-label={'Delete offset point ' + (i + 1)} disabled={current.controls.length === 1}
          onClick={() => edit({ ...current, controls: current.controls.filter((_, k) => k !== i) })}><Trash2 /></Button>
      </div>)}
      <Button size="sm" variant="outline" disabled={current.controls.length >= 500 || current.controls.some(c => Math.abs(c.stationMm - stationMm) < .001)}
        onClick={() => {
          const prev = current.controls.findLast(c => c.stationMm < stationMm) ?? current.controls[0]
          const next = current.controls.find(c => c.stationMm > stationMm)
          if (!prev) return
          const offsetMm = !next || prev === next ? prev.offsetMm : prev.offsetMm +
            (next.offsetMm - prev.offsetMm) * (stationMm - prev.stationMm) / (next.stationMm - prev.stationMm)
          edit({ ...current, controls: [...current.controls, { stationMm, offsetMm }].sort((a, b) => a.stationMm - b.stationMm) })
        }}>Insert control at {metres(stationMm)} m</Button>
      <Button size="sm" variant="ghost" disabled={targetOwner(design, current) >= 0} onClick={() => edit()}>Remove offset alignment</Button>
    </>}
    <TaperDesigner key={s.road?.id} s={s} />
    <WidthControls {...{ design, change, stationMm, seek, reject: s.fail }} />
    <Kerbs s={s} />
  </>
}

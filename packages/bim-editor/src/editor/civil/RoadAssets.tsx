// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useState } from 'react'
import { Crosshair, Download, Plus, Trash2 } from 'lucide-react'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import {
  defaultRoadAsset, roadAssetSchedule, roadAssetSchema, type RoadAsset, type RoadAssetInstance,
} from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { download } from './CivilTools'
import { metres, type CivilSession } from './civil-session'
import { SignalPreview } from './RoadAssetsOverlay'
export { RoadAssetsOverlay } from './RoadAssetsOverlay'

const types = [
  ['lighting', 'Street lighting', 'LP'], ['signal', 'Traffic signal', 'SG'], ['sign', 'Traffic sign', 'TS'],
  ['marking', 'Road marking', 'RM'], ['barrier', 'Road barrier', 'BA'],
] as const
const stages = ['existing', 'proposed', 'remove', 'as-built'] as const
const pair = 'grid grid-cols-2 gap-2'

function Text({ label, value, change }: { label: string, value: string, change: (value: string) => void }) {
  return <Label className="min-w-0 flex-col items-start gap-1 text-xs">{label}
    <Input aria-label={label} key={value} className="h-8 text-xs" defaultValue={value}
      onKeyDown={e => {
        if (e.key === 'Escape') e.currentTarget.value = value
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
      }}
      onBlur={e => {
        const updated = e.currentTarget.value.trim()
        e.currentTarget.value = value
        if (updated !== value) change(updated)
      }} />
  </Label>
}

function Parameters({ asset: a, s, update }: { asset: RoadAsset, s: CivilSession, update: (next: RoadAsset) => void }) {
  const m = (title: string, field: string, value: number, factor = 1000) => <Measure title={title} value={value / factor}
    reject={s.fail} commit={v => update({ ...a, [field]: v * factor })} />
  return <>
    <div className={pair}>
      <Text label="Asset ID" value={a.id} change={id => update({ ...a, id })} />
      <Label className="flex-col items-start gap-1 text-xs">Stage
        <NativeSelect aria-label="Asset stage" className="h-8 text-xs" value={a.stage} onChange={e => {
          const stage = stages.find(item => item === e.target.value)
          if (stage) update({ ...a, stage })
        }}>{stages.map(status => <option key={status}>{status}</option>)}</NativeSelect>
      </Label>
      {m('Asset Ch. (m)', 'stationMm', a.stationMm)}
      {m('Lateral offset (m)', 'offsetMm', a.offsetMm)}
      {'endStationMm' in a && m('End Ch. (m)', 'endStationMm', a.endStationMm)}
      {a.kind === 'lighting' && <>
        {m('Spacing (m)', 'spacingMm', a.spacingMm)}
        {m('Mount height (m)', 'heightMm', a.heightMm)}
        {m('Arm length (m)', 'armMm', a.armMm)}
        {m('Load (W)', 'powerW', a.powerW, 1)}
      </>}
      {a.kind === 'signal' && <>
        {m('Head base (m)', 'heightMm', a.heightMm)}
        {m('Stop line Ch. (m)', 'stopStationMm', a.stopStationMm)}
        <Text label="Controller ID" value={a.controller} change={controller => update({ ...a, controller })} />
        <Text label="Phase" value={a.phase} change={phase => update({ ...a, phase })} />
        {m('Cycle (s)', 'cycleSeconds', a.cycleSeconds, 1)}
        {m('Green start (s)', 'greenStartSeconds', a.greenStartSeconds, 1)}
        {m('Green (s)', 'greenSeconds', a.greenSeconds, 1)}
        {m('Amber (s)', 'amberSeconds', a.amberSeconds, 1)}
      </>}
      {a.kind === 'sign' && <>
        <Text label="Sign legend" value={a.legend} change={legend => update({ ...a, legend })} />
        {m('Clearance (m)', 'clearanceMm', a.clearanceMm)}
        {m('Face width (m)', 'widthMm', a.widthMm)}
        {m('Face height (m)', 'heightMm', a.heightMm)}
      </>}
      {a.kind === 'marking' && <>
        {m('Stripe width (mm)', 'widthMm', a.widthMm, 1)}
        {m('Dash (m)', 'dashMm', a.dashMm)}
        {m('Gap (m)', 'gapMm', a.gapMm)}
      </>}
      {a.kind === 'barrier' && <>
        {m('Barrier width (m)', 'widthMm', a.widthMm)}
        {m('Barrier height (m)', 'heightMm', a.heightMm)}
      </>}
    </div>
    {(a.kind === 'lighting' || a.kind === 'signal' || a.kind === 'sign') && <>
      <Button variant="outline" size="sm" onClick={() => update({ ...a, foundation: a.foundation ? undefined :
        { widthMm: 800, lengthMm: 800, depthMm: 1200 } })}>{a.foundation ? 'Remove foundation' : 'Add foundation'}</Button>
      {a.foundation && <>
        <div className={pair}>
          {(['widthMm', 'lengthMm', 'depthMm'] as const).map(field => {
            const base = a.foundation
            return base && <Measure key={field} title={'Foundation ' + field.slice(0, -2) + ' (m)'} value={base[field] / 1000}
              reject={s.fail} commit={v => update({ ...a, foundation: { ...base, [field]: v * 1000 } })} />
          })}
        </div>
        <FieldHint>Centred block below the post base. Dimensions are indicative. No structural calculations.</FieldHint>
      </>}
    </>}
    <FieldHint>
      {a.kind === 'lighting' && 'Columns repeat at the specified chainage spacing. Set both limits equal for one column. The arm points towards the road.'}
      {a.kind === 'marking' && 'Zero gap creates a continuous stripe. Dashes end at the final chainage.'}
      {a.kind === 'signal' && 'The stop line spans from the axis to the edge on the same side as the head. Paired heads must share times.'}
      {a.kind === 'sign' && 'Envelope and register only. The plate is normal to the alignment.'}
      {a.kind === 'barrier' && 'Continuous restraint envelope. Check working width, terminals and transitions separately.'}
      {a.stage === 'remove' && ' Removal is recorded in the register and excluded from the solid.'}
    </FieldHint>
  </>
}

function exportRows(assets: readonly RoadAsset[], rows: readonly RoadAssetInstance[]) {
  const controls = new Map(assets.map(a => [a.id, a]))
  const text = (value: string) => '"' + value.replace(/^[=+@\-\s]/, "'$&").replace(/"/g, '""') + '"'
  const lines = [['ID', 'Type', 'Stage', 'Ch. (m)', 'End (m)', 'Offset left (m)', 'Local E (m)', 'Local N (m)', 'Local Z (m)',
    'Length (m)', 'Area (m2)', 'Load (W)', 'Legend', 'Controller', 'Phase', 'Stop line Ch. (m)', 'Cycle (s)', 'Green start (s)',
    'Green (s)', 'Amber (s)', 'Foundation (m3)', 'Foundation width (m)', 'Foundation length (m)', 'Foundation depth (m)',
    'Width (m)', 'Height (m)', 'Arm (m)', 'Spacing (m)', 'Clearance (m)', 'Dash (m)', 'Gap (m)', 'Source ID'].join(',')]
  for (const r of rows) {
    const start = r.points[0], last = r.points.at(-1), a = controls.get(r.assetId)
    if (!start || !last || !a) continue
    const timing = a.kind === 'signal' ? [a.controller, a.phase, metres(a.stopStationMm),
      a.cycleSeconds, a.greenStartSeconds, a.greenSeconds, a.amberSeconds] : ['', '', '', '', '', '', '']
    const base = 'foundation' in a ? a.foundation : undefined
    const dimensions = [base?.widthMm, base?.lengthMm, base?.depthMm, 'widthMm' in a ? a.widthMm : undefined,
      'heightMm' in a ? a.heightMm : undefined, a.kind === 'lighting' ? a.armMm : undefined,
      a.kind === 'lighting' ? a.spacingMm : undefined, a.kind === 'sign' ? a.clearanceMm : undefined,
      a.kind === 'marking' ? a.dashMm : undefined, a.kind === 'marking' ? a.gapMm : undefined]
    lines.push([r.id, r.kind, r.stage, ...[start.stationMm, last.stationMm, start.offsetMm, start.x, start.y, start.z, r.lengthMm].map(metres),
      r.areaM2.toFixed(5), r.powerW, a.kind === 'sign' ? text(a.legend) : '', ...timing, r.foundationM3.toFixed(5),
      ...dimensions.map(value => value === undefined ? '' : metres(value)), r.assetId].join(','))
  }
  download('road-assets.csv', 'text/csv;charset=utf-8', '\uFEFF' + lines.join('\r\n') + '\r\n')
}

export function RoadAssets({ s }: { s: CivilSession }) {
  const [kind, setKind] = useState<RoadAsset['kind']>('lighting')
  const { design, report, stationMm, selectOffset } = s
  const assets = design.assets ?? []
  const current = assets.find(a => s.highlight === 'asset/' + a.id) ?? assets.at(-1)
  const rows = useMemo(() => report ? roadAssetSchedule(design, report) : [], [design, report])
  const type = types.find(item => item[0] === kind) ?? types[0]
  const active = rows.filter(r => r.assetId === current?.id)
  const inService = rows.filter(r => r.stage !== 'remove')
  function select(a: RoadAsset) {
    selectOffset('asset/' + a.id)
    s.seek(a.stationMm)
  }
  function add() {
    let n = 1
    const id = () => type[2] + String(n).padStart(2, '0')
    while (assets.some(a => a.id === id())) n++
    const start = Math.max(stationMm, design.startStationMm + (design.tie?.setbackMm ?? 0))
    const left = Math.max(design.template.at(-1)?.offsetMm ?? 0, ...(design.widths ?? []).map(w => w.leftMm))
    const asset = defaultRoadAsset(kind, id(), start, kind === 'marking' ? 0 : left + 1000, s.end)
    if ((kind === 'barrier' || kind === 'marking') && s.end - start < 1) return s.fail('Select a chainage before the road end.')
    s.change({ assets: [...assets, asset] })
    select(asset)
  }
  function change(next: RoadAsset) {
    const parsed = roadAssetSchema.safeParse(next)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return s.fail('Check ' + issue?.path.join('.') + ' · ' + issue?.message)
    }
    if (assets.some(a => a !== current && a.id === next.id)) return s.fail('Choose a unique asset ID.')
    s.change({ assets: assets.map(a => a === current ? parsed.data : a) })
    select(parsed.data)
  }
  return <>
    <div className="flex items-center justify-between">
      <strong>Place at Ch. {metres(stationMm)}</strong>
      <Button size="sm" variant="ghost" disabled={!rows.length} onClick={() => exportRows(assets, rows)}><Download /> Assets CSV</Button>
    </div>
    <div className="flex items-center gap-2">
      <NativeSelect aria-label="Asset type" value={kind} className="h-8 text-xs"
        onChange={e => setKind(types.find(item => item[0] === e.target.value)?.[0] ?? kind)}>
        {types.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </NativeSelect>
      <Button size="sm" aria-label={'Add ' + type[1].toLowerCase()} disabled={assets.length >= 256 || !report} onClick={add}><Plus /> Add</Button>
    </div>
    <FieldHint>Positive offsets are left looking ahead. Beyond the edge, levels follow the outer crossfall. Check against survey.</FieldHint>
    {current && <>
      <FieldHint>Select an asset on plan. Drag its first grip to move or change offset, and the other grip for the end or stop chainage.</FieldHint>
      <div className="flex items-center gap-1">
        <NativeSelect aria-label="Active road asset" value={current.id} className="h-8 text-xs" onChange={e => {
          const item = assets.find(a => a.id === e.target.value)
          if (item) select(item)
        }}>
          {assets.map(a => <option key={a.id} value={a.id}>{a.id} · {a.kind}</option>)}
        </NativeSelect>
        <Button variant="outline" size="icon-sm" aria-label="Locate asset" onClick={() => select(current)}><Crosshair /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Delete asset" onClick={() => {
          const next = assets.filter(a => a !== current)
          s.change({ assets: next.length ? next : undefined })
          selectOffset('')
        }}><Trash2 /></Button>
      </div>
      <Parameters key={current.id} s={s} asset={current} update={change} />
    </>}
    <SignalPreview s={s} />
    {rows.length > 0 && <div className="flex flex-col gap-2 border-t border-(--mutiny-border) pt-2 tabular-nums">
      <strong>Alignment totals · excluding removals</strong>
      <span>{inService.filter(r => r.kind === 'lighting').length} columns · {inService.reduce((t, r) => t + r.powerW, 0)} W · {inService.filter(r => r.kind === 'signal').length} heads</span>
      <span>{inService.filter(r => r.kind === 'marking' || r.kind === 'signal').reduce((t, r) => t + r.areaM2, 0).toFixed(2)} m² paint · {metres(inService.filter(r => r.kind === 'barrier').reduce((t, r) => t + r.lengthMm, 0))} m barrier</span>
      <span>{inService.reduce((t, r) => t + r.foundationM3, 0).toFixed(3)} m³ foundations · {inService.filter(r => r.kind === 'sign').length} signs</span>
      <strong>{current?.id} · {active.length} items</strong>
      <div className="max-h-40 overflow-y-auto">
        {active.map(row => <Button key={row.id} className="flex w-full justify-between text-xs" variant="ghost" size="sm"
          onClick={() => s.seek(row.points[0]?.stationMm ?? stationMm)}>{row.id}<span>Ch. {metres(row.points[0]?.stationMm ?? 0)}</span></Button>)}
      </div>
    </div>}
  </>
}

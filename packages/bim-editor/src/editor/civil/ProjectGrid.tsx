// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { MapPinned } from 'lucide-react'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import { normalizeAngleDeg, round, siteOf, type Command, type ModelState } from '@permitzip/bim-kernel'
import { gridFrame } from '@permitzip/bim-pack-civil/ui'
import type { CivilServices } from './civil-session'

type Batch = Extract<Command, { type: 'batch_edits' }>
type Props = {
  model: ModelState
  services: Pick<CivilServices, 'submit'>
  blocked: boolean
  onSubmitted: () => void
}

function initial(model: ModelState) {
  const { crs, basePointShared: p, trueNorthDeg } = siteOf(model)
  return {
    revision: model.revision, code: crs?.crsCode ?? '', name: crs?.crsLabel ?? '',
    horizontal: crs?.horizontalDatum ?? '', vertical: crs?.verticalDatum ?? '',
    unit: crs?.linearUnit ?? '', scale: String(crs?.gridScaleFactor ?? 1), angle: String(trueNorthDeg),
    east: String(p.eastWest / 1000), north: String(p.northSouth / 1000), height: String(p.elevation / 1000),
  }
}
type Draft = ReturnType<typeof initial>

function numeric(text: string, name: string) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text.trim()) || !Number.isFinite(Number(text))) {
    throw new Error('Enter a finite number for ' + name + '.')
  }
  return Number(text)
}

function coordinate(text: string) {
  const metres = numeric(text, 'each shared coordinate')
  if (Math.abs(metres) > 100000000) throw new Error('Each coordinate must be within ±100,000,000 m.')
  return round(metres * 1000)
}

/** Keep untouched reference fields and benchmarks. The kernel applies the reviewed changes as one version-checked undo step. */
function review(model: ModelState, draft: Draft) {
  try {
    if (draft.revision !== model.revision) throw new Error('The model changed. Cancel and reopen the project grid.')
    const site = siteOf(model), before = initial(model)
    const commands: Batch['commands'] = []
    const crs: NonNullable<Extract<Command, { type: 'set_site_crs' }>['crs']> = {}
    for (const [field, key] of [['code', 'crsCode'], ['name', 'crsLabel'], ['horizontal', 'horizontalDatum'], ['vertical', 'verticalDatum']] as const) {
      let text = draft[field].trim()
      if (text === before[field]) continue
      if (field === 'code') {
        if (/^\d+$/.test(text)) text = 'EPSG:' + text
        if (/^EPSG/i.test(text) && !/^EPSG:[1-9]\d*$/i.test(text)) throw new Error('Enter an EPSG code such as EPSG:27700.')
        if (/^EPSG:/i.test(text)) text = text.toUpperCase()
      }
      if (text.length > (field === 'name' ? 240 : 120) || /[\u0000-\u001f]/u.test(text)) throw new Error('Check the grid and datum names.')
      if (text !== before[field]) crs[key] = text || null
    }
    if (draft.unit !== before.unit) {
      if (draft.unit !== 'm' && draft.unit !== 'ft' && draft.unit !== 'ftUS' && draft.unit !== '') throw new Error('Choose the CRS unit.')
      crs.linearUnit = draft.unit || null
    }
    const scale = numeric(draft.scale, 'grid scale')
    if (!(scale > 0) || !Number.isFinite(1e11 / scale) || !Number.isFinite(1e11 * scale)) throw new Error('Grid scale must be positive and finite.')
    if (scale !== Number(before.scale)) crs.gridScaleFactor = scale
    if (Object.keys(crs).length) commands.push({ type: 'set_site_crs', crs })
    const shared = { eastWest: coordinate(draft.east), northSouth: coordinate(draft.north), elevation: coordinate(draft.height) }
    const p = site.basePointShared
    if (shared.eastWest !== p.eastWest || shared.northSouth !== p.northSouth || shared.elevation !== p.elevation) {
      commands.push({ type: 'set_project_origin', mode: 'relocate_project', shared })
    }
    const angle = numeric(draft.angle, 'true north')
    if (Math.abs(angle) > 360) throw new Error('Use a rotation between −360° and 360°.')
    const angleDeg = normalizeAngleDeg(angle)
    if (angleDeg !== site.trueNorthDeg) commands.push({ type: 'set_true_north', angleDeg })
    const frame = gridFrame({ ...site, basePointShared: shared, trueNorthDeg: angleDeg, crs: { ...site.crs, gridScaleFactor: scale } })
    const point = frame.toGrid({ x: 0, y: 0, z: 0 })
    const command: Batch = { type: 'batch_edits', label: 'Set project grid', expectedHeadRevision: draft.revision, commands }
    return { point, command: commands.length ? command : null }
  } catch (e) {
    return { issue: e instanceof Error ? e.message : 'Check the project grid.' }
  }
}

export function ProjectGrid({ model, services, blocked, onSubmitted }: Props) {
  const [draft, edit] = useState<Draft | null>(null)
  const [problem, fail] = useState('')
  if (!draft) return <Button variant="outline" size="sm" disabled={blocked} onClick={() => edit(initial(model))}>
    <MapPinned /> Project grid
  </Button>
  const result = review(model, draft)
  const input = (field: Exclude<keyof Draft, 'revision' | 'unit'>, label: string, placeholder?: string) => <Label className="grid min-w-0 gap-1 text-xs">
    {label}
    <Input className="h-8 min-w-0 text-xs tabular-nums" aria-label={label} placeholder={placeholder}
      value={draft[field]} onChange={e => { edit({ ...draft, [field]: e.target.value }); fail('') }} />
  </Label>
  function apply() {
    if (!result.command || blocked) return
    try {
      const refusal = services.submit(result.command, result.command.label ?? 'Set project grid')
      if (refusal) return fail(refusal)
      edit(null)
      fail('')
      onSubmitted()
    } catch (e) { fail(e instanceof Error ? e.message : 'Grid update failed.') }
  }
  return <section aria-label="Project grid settings" className="grid min-w-0 gap-2 rounded-(--mutiny-radius) border border-(--mutiny-border) p-2">
    <strong>Project grid</strong>
    <FieldHint>Changes shared coordinates for the entire project. Local geometry stays fixed. CRS metadata does not reproject geometry.</FieldHint>
    {input('code', 'Projected CRS', 'EPSG:27700')}
    {input('name', 'Grid name')}
    <div className="grid grid-cols-2 gap-2">
      {input('horizontal', 'Horizontal datum')}
      {input('vertical', 'Vertical datum')}
      <Label className="grid min-w-0 gap-1 text-xs">CRS unit
        <NativeSelect aria-label="CRS unit" className="h-8 text-xs" value={draft.unit}
          onChange={e => { edit({ ...draft, unit: e.target.value }); fail('') }}>
          <option value="">Unset</option><option value="m">Metre</option><option value="ft">Foot</option><option value="ftUS">US survey foot</option>
        </NativeSelect>
      </Label>
      {input('scale', 'Grid scale')}
    </div>
    <strong>Shared project base point</strong>
    <FieldHint>Enter metres regardless of CRS unit. True north is clockwise from plan north.</FieldHint>
    {input('east', 'Base easting (m)')}
    {input('north', 'Base northing (m)')}
    {input('height', 'Base level (m)')}
    {input('angle', 'True north (°)')}
    {result.point && <div aria-label="Proposed model origin" className="grid gap-1 tabular-nums">
      <strong>Model origin on grid · m</strong>
      <span>E {result.point.x.toFixed(4)} · N {result.point.y.toFixed(4)}</span>
      <span>Level {result.point.z.toFixed(4)}</span>
    </div>}
    {(result.issue || problem) && <FieldHint>{result.issue || problem}</FieldHint>}
    <div className="grid grid-cols-2 gap-2">
      <Button size="sm" variant="outline" onClick={() => { edit(null); fail('') }}>Cancel</Button>
      <Button size="sm" disabled={!result.command || blocked} onClick={apply}>Apply grid</Button>
    </div>
  </section>
}

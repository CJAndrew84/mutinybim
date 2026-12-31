// SPDX-License-Identifier: Apache-2.0
import { Crosshair, Plus, Trash2 } from 'lucide-react'
import { Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import { verticalAt, type TemplateTarget } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { metres, type CivilSession } from './civil-session'
import { bindOffset, createOffset, pointLabel, setTarget, targetName, targetOwner } from './target-edit'

type Value = { stationMm: number, value: number }
type Vertical = NonNullable<TemplateTarget['vertical']>

function Schedule({ s, kind, rows, save }: {
  s: CivilSession, kind: 'offset' | 'level' | 'height', rows: readonly Value[], save: (values: Value[]) => void
}) {
  const at = s.stationMm
  const update = (values: Value[]) => {
    if (values.some(p => p.stationMm < s.design.startStationMm || p.stationMm > s.end + .00001))
      return s.fail('Keep target chainages on this alignment.')
    if (values.some((p, i) => p.stationMm <= (values[i - 1]?.stationMm ?? -Infinity) + .00001))
      return s.fail('Enter increasing, distinct target chainages.')
    if (kind === 'offset' && values.some(p => Math.abs(p.value) > 1e6))
      return s.fail('Offsets must be within 1,000 m of the alignment.')
    save(values)
  }
  function insert() {
    const a = rows.findLast(p => p.stationMm < at) ?? rows[0]
    const b = rows.find(p => p.stationMm > at)
    if (!a) return
    const value = !b || b === a ? a.value : a.value + (b.value - a.value) * ((at - a.stationMm) / (b.stationMm - a.stationMm))
    update([...rows, { stationMm: at, value }].sort((p, q) => p.stationMm - q.stationMm))
  }
  const grid = 'grid grid-cols-[26px_1fr_1fr_26px] items-center gap-1'
  return <>
    <div className="flex max-h-48 flex-col gap-1 overflow-auto">
      <div className={grid + ' sticky top-0 z-10 bg-(--mutiny-panel) text-xs text-(--mutiny-muted)'}>
        <span /><span>Ch. m</span><span className="capitalize">{kind} m</span>
      </div>
      {rows.map((p, i) => <div key={i} className={grid}>
        <Button variant="ghost" size="icon-sm" aria-label={'Locate target ' + kind + ' ' + (i + 1)} onClick={() => s.seek(p.stationMm)}><Crosshair /></Button>
        {(['stationMm', 'value'] as const).map(key => <Measure compact key={key}
          title={'Target ' + kind + (key === 'stationMm' ? ' chainage' : '') + ' (m) ' + (i + 1)}
          value={p[key] / 1000} reject={s.fail}
          commit={v => update(rows.map((q, j) => j === i ? { ...p, [key]: v * 1000 } : q))} />)}
        <Button variant="ghost" size="icon-sm" aria-label={'Remove target ' + kind + ' ' + (i + 1)} disabled={rows.length === 1}
          onClick={() => update(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
      </div>)}
    </div>
    <Button variant="outline" size="sm" disabled={rows.length >= 500 || rows.some(p => Math.abs(p.stationMm - at) <= .00001)}
      onClick={insert}><Plus />Add {kind} at {metres(at)} m</Button>
  </>
}

const group = 'flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3'
const field = 'flex flex-col items-stretch gap-1 text-xs font-normal'

export function TemplateTargets({ s }: { s: CivilSession }) {
  const { design: d, vertex: index, stationMm } = s
  const point = d.template[index]
  if (!point) return null
  const horizontal = targetName(d, index)
  const path = d.offsets?.find(o => o.name === horizontal)
  const vertical = point.target?.vertical
  const sectionPoint = s.section?.points[index]
  const setVertical = (next?: Vertical) => s.change(setTarget(d, index, { horizontal, vertical: next }))
  function mode(value: string) {
    if (value !== 'relative' && value !== 'absolute') return setVertical()
    try {
      // Re-express the existing knot elevations in the new datum.
      const profile = (at: number) => verticalAt(d.profile, Math.min(at, d.profile.at(-1)?.stationMm ?? at)).elevationMm
      const controls = vertical ? vertical.controls.map(p => ({
        stationMm: p.stationMm, levelMm: p.levelMm + (value === 'relative' ? -1 : 1) * profile(p.stationMm),
      })) : [{
        stationMm, levelMm: (sectionPoint?.z ?? profile(stationMm) + (point?.deltaMm ?? 0)) -
          (value === 'relative' ? profile(stationMm) : 0),
      }]
      setVertical({ mode: value, controls })
    } catch (error) { s.fail(error instanceof Error ? error.message : 'Check the vertical profile.') }
  }
  return <>
    <Label className={field}>Template point
      <NativeSelect aria-label="Template point" value={index} onChange={e => s.selectVertex(Number(e.target.value))}>
        {d.template.map((v, i) => <option key={i} value={i}>{pointLabel(d, i)}
          {targetName(d, i) ? ' · H' : ''}{v.target?.vertical ? ' · V' : ''}</option>)}
      </NativeSelect>
    </Label>
    {sectionPoint && <div className="rounded-md border border-(--mutiny-border) p-2 text-xs tabular-nums" aria-label="Solved template point">
      <strong>Ch. {metres(stationMm)} m</strong>
      <div>Offset {metres(sectionPoint.offsetMm)} m · Z {metres(sectionPoint.z)} m</div>
    </div>}
    <FieldHint>Select a point in the section or list. Offsets are positive to the left. Each target interpolates between its own chainages and holds its end values.</FieldHint>
    <div className={group}>
      <Label className={field}>Horizontal target
        <NativeSelect aria-label="Horizontal target" value={horizontal ?? ''} onChange={e => {
          s.change(bindOffset(d, index, e.target.value || undefined))
          s.selectOffset(e.target.value)
        }}>
          <option value="">Use template offset</option>
          {d.offsets?.map(o => <option key={o.name} value={o.name}
            disabled={targetOwner(d, o) >= 0 && horizontal !== o.name}>{o.name}</option>)}
        </NativeSelect>
      </Label>
      {path ? <Schedule s={s} kind="offset" rows={path.controls.map(p => ({ stationMm: p.stationMm, value: p.offsetMm }))}
        save={rows => s.change({ offsets: d.offsets?.map(o => o === path ?
          { ...o, controls: rows.map(p => ({ stationMm: p.stationMm, offsetMm: p.value })) } : o) })} />
        : <Button size="sm" variant="outline" disabled={(d.offsets?.length ?? 0) >= 40} onClick={() => {
          const { patch, name } = createOffset(d, index, s.end)
          s.change(patch)
          s.selectOffset(name)
        }}><Plus />Create offset target</Button>}
    </div>
    <div className={group}>
      <Label className={field}>Vertical target
        <NativeSelect aria-label="Vertical target" value={vertical?.mode ?? ''} onChange={e => mode(e.target.value)}>
          <option value="">Use template height</option>
          <option value="relative">Height above profile</option>
          <option value="absolute">Absolute model level</option>
        </NativeSelect>
      </Label>
      {vertical && <>
        <Schedule s={s} kind={vertical.mode === 'relative' ? 'height' : 'level'}
          rows={vertical.controls.map(p => ({ stationMm: p.stationMm, value: p.levelMm }))}
          save={rows => setVertical({ mode: vertical.mode, controls: rows.map(p => ({ stationMm: p.stationMm, levelMm: p.value })) })} />
        <FieldHint>{vertical.mode === 'relative' ? 'Signed height from the alignment profile. Use a negative value below it.' :
          'Fixed Z in local model metres. Profile edits leave these levels unchanged.'}</FieldHint>
      </>}
    </div>
    {(d.junction || d.openings?.length) && <FieldHint>Junction ties take priority through the opening. Check the solved section across the returns.</FieldHint>}
    <Button size="sm" variant="ghost" disabled={!horizontal && !vertical}
      onClick={() => s.change(setTarget(d, index, {}))}>Release both targets</Button>
  </>
}

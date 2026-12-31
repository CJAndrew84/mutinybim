// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState } from 'react'
import { Crosshair, Plus, Trash2 } from 'lucide-react'
import { Alert, Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import { edgeTarget, corridorLengthMm, corridorWidthsAt, horizontalElements, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { SuperelevationDesigner } from './SuperelevationDesigner'
import { templates } from './corridor-draft'
import { Measure } from './CivilMeasure'
import { edgeName } from './target-edit'

interface Props {
  design: CorridorDesign
  change: (patch: Partial<CorridorDesign>) => void
  stationMm: number
  seek: (s: number) => void
}
type Edit = Props & { reject: (message: string) => void }
type Template = CorridorDesign['template']
type Widths = NonNullable<CorridorDesign['widths']>
const pair = 'grid min-w-0 grid-cols-2 items-end gap-2'
const group = 'flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3'
const grid = 'grid min-w-56 grid-cols-[1fr_1fr_1fr_28px_28px] items-center gap-1'
const widthsGrid = 'grid min-w-56 grid-cols-[28px_1.25fr_1fr_1fr_28px] items-center gap-1'

function Vertices({ design, reject, change }: Edit) {
  const { template } = design
  const full = template.length >= 64
  const hasTargets = template.some(p => p.target) || design.offsets?.some(o => o.pointControl)
  const bound = (i: number) => !!template[i]?.target ||
    (i === 0 && !!edgeTarget(design, 'right')) || (i === template.length - 1 && !!edgeTarget(design, 'left'))
  function update(next: Template) {
    if (next.some(p => Math.abs(p.offsetMm) > 1e6 || Math.abs(p.deltaMm) > 1e6)) return reject('Offset or height exceeds 1,000 m.')
    if (next.some((point, i) => point.offsetMm <= (next[i - 1]?.offsetMm ?? -Infinity))) return reject('Keep points in order with distinct offsets.')
    if ((design.widths || design.superelevation || hasTargets) && (!next.some(p => p.offsetMm < 0) || !next.some(p => p.offsetMm > 0))) {
      return reject('Keep both sides of the template while width or crossfall controls are active.')
    }
    change({ template: next })
  }
  function extend(left: boolean) {
    const edge = left ? template.at(-1) : template[0]
    if (!edge) return
    const extra = { offsetMm: edge.offsetMm + (left ? 1000 : -1000), deltaMm: edge.deltaMm }
    update(left ? [...template, extra] : [extra, ...template])
  }
  return <div className={group}>
    <strong>Typical section</strong>
    {hasTargets && <FieldHint>Release targets before replacing the template or removing a targeted point. The values below are the underlying section.</FieldHint>}
    <NativeSelect disabled={!!hasTargets} aria-label="Apply typical section" className="h-8 px-2 text-xs" value="" onChange={e => {
      const preset = templates[e.target.value]
      if (preset) update(preset.map(([offset, height]) => ({ offsetMm: Number(offset) * 1000, deltaMm: Number(height) * 1000 })))
    }}>
      <option disabled value="">Apply a preset…</option>
      {Object.keys(templates).map(name => <option key={name}>{name}</option>)}
    </NativeSelect>
    <div className="flex max-h-60 flex-col gap-1 overflow-auto">
      <div className={grid + ' sticky top-0 z-10 bg-(--mutiny-panel) pb-1 text-(--mutiny-muted)'}>
        <span>Offset m</span><span>ΔZ m</span><span>Fall %</span>
      </div>
      {template.map((p, i) => {
        const { offsetMm, deltaMm } = p
        const axis = offsetMm === 0
        const inner = template[i - Math.sign(offsetMm)]
        const span = inner ? Math.abs(offsetMm - inner.offsetMm) : 0
        const slope = inner && span ? (deltaMm - inner.deltaMm) * 100 / span : 0
        const point = i + 1
        return <div key={i} className={grid}>
          <Measure compact disabled={axis} title={'Offset (m) ' + point} reject={reject} value={offsetMm / 1000}
            commit={v => update(template.map((row, j) => i === j ? { ...row, offsetMm: v * 1000 } : row))} />
          <Measure compact disabled={axis} title={'Height (m) ' + point} reject={reject} value={deltaMm / 1000}
            commit={v => update(template.map((row, j) => i === j ? { ...row, deltaMm: v * 1000 } : row))} />
          {axis ? <span className="text-center text-(--mutiny-muted)">Axis</span>
            : <Measure compact title={'Crossfall (%) ' + point} value={slope} reject={reject}
              commit={v => update(template.map((row, j) => (j - i) * offsetMm < 0 ? row :
                { ...row, deltaMm: row.deltaMm + span * (v - slope) / 100 }))} />}
          <Button variant="ghost" size="icon-sm" aria-label={'Insert point inside ' + point}
            title="Insert a point halfway towards the axis" disabled={!inner || axis || full} onClick={() => {
              if (!inner) return
              const middle = { offsetMm: (offsetMm + inner.offsetMm) / 2, deltaMm: (deltaMm + inner.deltaMm) / 2 }
              const at = offsetMm < 0 ? i + 1 : i
              update([...template.slice(0, at), middle, ...template.slice(at)])
            }}><Plus /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={'Remove template point ' + point} title="Remove point"
            disabled={axis || bound(i) || template.length <= 3} onClick={() => update(template.filter((_, j) => i !== j))}><Trash2 /></Button>
        </div>
      }).reverse()}
    </div>
    <div className={pair}>
      <Button size="sm" variant="outline" disabled={full || bound(template.length - 1)} onClick={() => extend(true)}><Plus /> Left edge</Button>
      <Button size="sm" variant="outline" disabled={full || bound(0)} onClick={() => extend(false)}><Plus /> Right edge</Button>
    </div>
    <FieldHint>Positive offsets lie to the left. Negative crossfall slopes away from the axis. Editing a fall shifts all points farther out on that side.</FieldHint>
  </div>
}

export function WidthControls({ design, stationMm, change, reject, seek }: Edit) {
  const { startStationMm: start, widths = [] } = design
  const end = start + corridorLengthMm(design.alignment)
  const at = Math.max(start, Math.min(end, stationMm))
  const left = edgeName(design, 'left')
  const right = edgeName(design, 'right')
  const occupied = widths.some(p => Math.abs(p.stationMm - at) < 0.001)
  function update(next: Widths, focus?: number) {
    if (next.some(w => w.stationMm < start || w.stationMm > end + 0.001)) return reject('Width chainage lies outside the alignment.')
    if (next.some((w, i) => w.stationMm - (next[i - 1]?.stationMm ?? -Infinity) < 0.001)) return reject('Keep width controls in increasing chainage order.')
    if (next.some(w => Math.min(w.leftMm, w.rightMm) < 1 || Math.max(w.leftMm, w.rightMm) > 1e6)) return reject('Enter a half width of 0.001 to 1,000 m.')
    change({ widths: next.length ? next : undefined })
    if (focus !== undefined) seek(focus)
  }
  function add() {
    try {
      const points = widths.length ? [at] : [start, ...(at - start >= 0.001 && end - at >= 0.001 ? [at] : []), end]
      // A new manual row must preserve the fallback widths under both kinds of target.
      const manual = { ...design, offsets: undefined, template: design.template.map(({ target: _, ...vertex }) => vertex) }
      update([...widths, ...points.map(s => corridorWidthsAt(manual, s))].sort((a, b) => a.stationMm - b.stationMm))
    } catch (e) { reject(e instanceof Error ? e.message : 'Check width controls.') }
  }
  return <div className={group}>
    <div className="flex items-center justify-between">
      <strong>Width controls</strong>
      {!left && !right && widths.length > 0 && <Button variant="ghost" size="sm" className="px-1 text-xs" onClick={() => update([])}>Use template</Button>}
    </div>
    {(left || right) && <FieldHint>Horizontal targets override the greyed-out widths. Edit them in Template targets.
      {left && ' Left · ' + left}{right && ' Right · ' + right}</FieldHint>}
    {widths.length > 0 && <div className="flex max-h-56 flex-col gap-1 overflow-auto">
      <div className={widthsGrid + ' sticky top-0 z-10 bg-(--mutiny-panel) pb-1 text-(--mutiny-muted)'}>
        <span /><span>Ch. m</span><span>Left m</span><span>Right m</span>
      </div>
      {widths.map((p, i) => <div className={widthsGrid} key={i}>
        <Button size="icon-sm" variant="ghost" aria-label={'Locate width control ' + (i + 1)}
          title="Locate this chainage" onClick={() => seek(p.stationMm)}><Crosshair /></Button>
        {([['stationMm', 'Chainage'], ['leftMm', 'Left'], ['rightMm', 'Right']] as const).map(([field, name]) =>
          <Measure compact key={field} disabled={field === 'leftMm' ? !!left : field === 'rightMm' ? !!right : !!left && !!right} title={name + ' width control (m) ' + (i + 1)} value={p[field] / 1000} reject={reject}
            commit={v => update(widths.map((row, j) => i === j ? { ...row, [field]: v * 1000 } : row), field === 'stationMm' ? v * 1000 : p.stationMm)} />)}
        <Button size="icon-sm" variant="ghost" disabled={!!left && !!right} aria-label={'Remove width control ' + (i + 1)}
          title="Remove width control" onClick={() => update(widths.filter((_, j) => i !== j))}><Trash2 /></Button>
      </div>)}
    </div>}
    <Button size="sm" variant="outline" disabled={!!left && !!right || occupied || widths.length >= 500} onClick={add}>
      <Plus /> {widths.length ? (occupied ? 'Control at ' : 'Insert at ') + (at / 1000).toFixed(3) + ' m' : 'Create taper'}
    </Button>
    {!left && !right && <FieldHint>{widths.length ? 'Half widths override template widths and vary linearly between controls. Crossfall controls apply independently.' :
      'Start with controls at each end and the active chainage. Edit left and right widths independently.'}</FieldHint>}
  </div>
}

export function TemplateDesigner(props: Props) {
  const [error, reject] = useState('')
  const { design } = props
  const fixed = design.sectionDirectionDeg
  function change(patch: Partial<CorridorDesign>) {
    reject('')
    try { props.change(patch) }
    catch (e) { reject(e instanceof Error ? e.message : 'Check the template.') }
  }
  function direction(value: string) {
    try {
      const bearing = horizontalElements(design.alignment)[0]?.startBearingDeg ?? 0
      change({ sectionDirectionDeg: value === 'fixed' ? 180 - bearing : undefined })
    } catch (e) { reject(e instanceof Error ? e.message : 'Check the alignment.') }
  }
  return <div className="flex min-w-0 flex-col gap-3 text-xs tabular-nums">
    {error && <Alert variant="destructive" className="text-xs">{error}</Alert>}
    <div className={pair}>
      <Measure title="Depth (m)" value={design.depthMm / 1000} reject={reject}
        commit={v => v >= 0.001 && v <= 100 ? change({ depthMm: v * 1000 }) : reject('Enter a depth of 0.001 to 100 m.')} />
      <Measure title="Interval (m)" value={design.intervalMm / 1000} reject={reject}
        commit={v => v >= 0.001 && v <= 10000 ? change({ intervalMm: v * 1000 }) : reject('Enter an interval of 0.001 to 10,000 m.')} />
      <Label className="flex flex-col gap-1 text-xs font-normal text-(--mutiny-muted)">Section cuts
        <NativeSelect className="h-8 px-2 text-xs" aria-label="Section cuts" value={fixed == null ? 'normal' : 'fixed'} onChange={e => direction(e.target.value)}>
          <option value="normal">Normal</option><option value="fixed">Fixed</option>
        </NativeSelect>
      </Label>
      {fixed !== undefined && <Measure title="To left (°)" value={fixed} reject={reject}
        commit={v => Math.abs(v) <= 360 ? change({ sectionDirectionDeg: v }) : reject('Use an angle from −360° to 360°.')} />}
    </div>
    {fixed !== undefined && <FieldHint>Angle to the left edge, anticlockwise from east.</FieldHint>}
    <Vertices {...props} change={change} reject={reject} />
    <WidthControls {...props} change={change} reject={reject} />
    <SuperelevationDesigner {...props} change={change} reject={reject} />
  </div>
}

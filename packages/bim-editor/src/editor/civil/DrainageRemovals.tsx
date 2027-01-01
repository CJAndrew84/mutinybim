// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useReducer, useState } from 'react'
import { ChevronDown, CircleX, Download } from 'lucide-react'
import type { ModelState } from '@permitzip/bim-kernel'
import { Button, FieldHint, NativeSelect } from '@permitzip/bim-ui'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import type { WorkflowServices } from '../contributions/types'
import { download } from './CivilTools'
import type { CivilLayer } from './civil-dock'
import { inPlace, methodText, removalReview, removalSchedule, type Removal } from './drainage-removals'

type Review = NonNullable<ReturnType<typeof removalReview>>
type Viewer = NonNullable<WorkflowServices['view3d']>
type Props = { model: ModelState, viewer: Viewer, maskIn3d?: WorkflowServices['maskIn3d'], placement?: CivilLayer['placement'] }
type Mode = 'mark' | 'after' | 'original'
type Pixel = { x: number, y: number }
const red = 'var(--mutiny-danger)'
const amber = 'var(--mutiny-warning)'

function line(a: Pixel, b: Pixel, colour: string, dashed = false) {
  const d = 'M' + a.x + ',' + a.y + 'L' + b.x + ',' + b.y
  return <g strokeLinecap="round" strokeDasharray={dashed ? '7 5' : undefined}>
    <path d={d} className="stroke-background" strokeWidth={5} />
    <path d={d} stroke={colour} strokeWidth={2.8} />
  </g>
}

/** The survey can be buried under an opaque road. Project its actual 3D
 * endpoints on every camera change, independently of selection and picking. */
function Marks({ review, viewer, after, focus }: { review: Review, viewer: Viewer, after: boolean, focus: string }) {
  const [, paint] = useReducer(n => n + 1, 0)
  useEffect(() => viewer.onProjectionChange(paint), [viewer])
  const project = (point: Removal['from']) => {
    const p = review.local(point)
    return viewer.canvasPointOf(p.x, p.y, p.z)
  }
  // Show the surveyed circular section at a known cut and at invert. Do not
  // invent a base slab, excavation envelope or unrecorded gully dimensions.
  const section = (r: Removal, z: number, colour: string) => {
    if (!r.diameter || r.kind !== 'Manhole') return null
    const points: string[] = []
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10
      const p = project({ x: r.from.x + r.diameter / 2 * Math.cos(angle), y: r.from.y + r.diameter / 2 * Math.sin(angle), z })
      if (!p) return null
      points.push(p.x + ',' + p.y)
    }
    return <polygon points={points.join(' ')} fill={colour} fillOpacity={.32} stroke={colour} strokeWidth={1.5} />
  }
  return <svg className="pointer-events-none absolute inset-0 size-full overflow-hidden" aria-label="Proposed drainage removals" role="img">
    {review.rows.map(r => {
      const filled = inPlace(r)
      if (after && !filled) return null
      const a = project(r.from), b = project(r.to)
      const cut = r.treatment?.cutLevel
      const top = cut === undefined ? null : project({ ...r.from, z: cut })
      const pipe = r.kind === 'Pipe'
      const unknown = filled && r.treatment && cut === undefined
      const retained = filled && !unknown ? (cut === undefined ? a : top) : null
      const removedEnd = filled ? top : b
      const mark = pipe ? a && b && { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : after ? retained ?? b : a
      if (!mark) return null
      const selected = focus === r.id
      return <g key={r.id} data-drainage-source={r.id} data-method={r.treatment?.method ?? (filled ? 'Abandon' : pipe ? 'Remove' : 'Unconfirmed')}
        opacity={focus && !selected ? .25 : 1}>
        {b && retained && line(retained, b, amber)}
        {filled && cut !== undefined && section(r, cut, amber)}
        {filled && cut !== undefined && section(r, r.to.z, amber)}
        {!after && a && removedEnd && line(a, removedEnd, red, true)}
        {!after && (!filled || r.treatment) && section(r, r.from.z, red)}
        {filled && b && !pipe && <g transform={'translate(' + (retained ?? b).x + ',' + (retained ?? b).y + ')'}>
          <circle r={6} className="stroke-background" strokeWidth={3} fill={amber} />
          <path d="M-3,0H3" stroke="currentColor" strokeWidth={2} />
        </g>}
        {!after && (!filled || r.treatment) && (!pipe || selected || (a && b && Math.hypot(a.x-b.x, a.y-b.y) > 26)) &&
          <g transform={'translate(' + mark.x + ',' + mark.y + ')'} strokeLinecap="round">
            <path d="M-4,-4L4,4M-4,4L4,-4" className="stroke-background" strokeWidth={5} />
            <path d="M-4,-4L4,4M-4,4L4,-4" stroke={red} strokeWidth={2.5} />
          </g>}
        {selected && <g transform={'translate(' + mark.x + ',' + mark.y + ')'}>
          <circle r={11} fill="none" stroke="currentColor" strokeWidth={2} />
          <text textAnchor="middle" y={-16} className="fill-foreground stroke-background text-xs font-semibold" paintOrder="stroke" strokeWidth={4}>{r.id}</text>
        </g>}
      </g>
    })}
  </svg>
}

export function DrainageRemovals({ model, viewer, maskIn3d, placement }: Props) {
  const review = useMemo(() => {
    try { return removalReview(model, placement) }
    catch { return undefined } // An unreadable design must not hide any source geometry.
  }, [model, placement])
  const [mode, setMode] = useState<Mode>('mark')
  const [asset, choose] = useState('')
  const mask = mode === 'original' ? undefined : review?.mask
  useEffect(() => mask && maskIn3d?.(mask), [mask, maskIn3d])
  if (!review) return null
  const { rows, inferred } = review
  const pipes = rows.filter(r => r.kind === 'Pipe').length
  const pending = rows.filter(r => r.kind !== 'Pipe' && !r.abandoned && !r.treatment).length
  const selected = rows.find(r => r.id === asset)
  const method = selected?.treatment
  const title = mode === 'mark' ? 'Removals · ' + rows.length : mode === 'after' ? 'After works' : 'Originals shown'
  return <>
    {mode !== 'original' && <Marks review={review} viewer={viewer} after={mode === 'after'} focus={selected?.id ?? ''} />}
    <div className="absolute top-3 left-3 z-10">
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" aria-label="Drainage removal display" title="Proposed drainage removals"
            className="min-h-9 shadow-sm" data-drainage-mode={mode}>
            <CircleX className={mode === 'mark' ? 'text-(--mutiny-danger)' : 'text-(--mutiny-muted)'} />{title}<ChevronDown />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="grid max-h-[70dvh] w-72 max-w-[85vw] gap-2 overflow-y-auto p-3 text-xs">
          <strong>Proposed drainage removals</strong>
          <span>{pipes} pipes · {rows.length - pipes} structures · {pending} {pending === 1 ? 'method' : 'methods'} to confirm</span>
          <NativeSelect aria-label="Drainage works view" className="h-9 text-xs" value={mode}
            onChange={e => { setMode(e.target.value as Mode); choose('') }}>
            <option value="mark">Mark removals</option>
            <option value="after">After works</option>
            <option value="original">Show originals with new works</option>
          </NativeSelect>
          <FieldHint>Red crosses and dashes show proposed removals. Amber marks what stays buried. The new network stays visible in every view.</FieldHint>
          {mode === 'after' && pending > 0 && <FieldHint>Chambers awaiting a method are hidden here. Check their treatment before assuming full excavation.</FieldHint>}
          {inferred > 0 && <FieldHint>{inferred} Proposed counterparts matched by A-suffix for comparison. Marks follow the Existing survey.</FieldHint>}
          {(!review.mask || !maskIn3d) && <FieldHint>Survey marks only. No verified source geometry to hide.</FieldHint>}
          <NativeSelect aria-label="Drainage removal asset" className="h-9 text-xs" value={selected?.id ?? ''}
            onChange={e => { choose(e.target.value); setMode('mark') }}>
            <option value="">All affected assets</option>
            {rows.map(r => <option key={r.id} value={r.id}>{r.id} · {r.kind}</option>)}
          </NativeSelect>
          {selected && <div className="grid gap-1 [overflow-wrap:anywhere]">
            <strong>{methodText(selected)}</strong>
            {method && inPlace(selected) && <span>{method.cutLevel === undefined ? 'Cut level to confirm' :
              'Cut level ' + method.cutLevel.toFixed(3) + ' m · ' + (selected.from.z - method.cutLevel).toFixed(3) + ' m below rim'}</span>}
            {method && <span>Reinstatement · {method.surface}</span>}
            {method?.note && <span>{method.note}</span>}
          </div>}
          <FieldHint>Set chamber treatments in Assets and interventions. Regenerate and apply to update this view.</FieldHint>
          <Button size="sm" variant="outline" onClick={() => download('drainage-removals.csv', 'text/csv', removalSchedule(rows))}>
            <Download /> Removals CSV
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  </>
}

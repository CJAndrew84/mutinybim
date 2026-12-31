// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useState } from 'react'
import { Box, CornerUpLeft, CornerUpRight, MousePointer2, SlidersHorizontal, X } from 'lucide-react'
import { Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import type { KerbReturnDesign } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { metres, reason, type CivilSession } from './civil-session'
import { editSide, kerbEdges, kerbView, other, returnValues, sideName, sides } from './kerb-geometry'
import { ReturnCreate } from './KerbReturnCreate'
import { ReturnPlan, ReturnProfile, ReturnSection } from './KerbReturnPlots'

type Props = { s: CivilSession }
const group = 'flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3'
const row = 'flex flex-wrap items-center justify-between gap-x-2 gap-y-1 tabular-nums'
const buttons = 'grid grid-cols-2 gap-1'
function Sides({ s }: Props) {
  return <div className={buttons}>
    {sides.map(side => <Button key={side} size="sm" variant={s.kerb.side === side ? 'default' : 'outline'}
      aria-pressed={s.kerb.side === side} onClick={() => s.kerb.selectSide(side)}>
      {side === 'left' ? <CornerUpLeft /> : <CornerUpRight />}{sideName[side]} return
    </Button>)}
  </div>
}

function Targets({ s }: Props) {
  const k = s.kerb
  const current = k.mode === 'native' ? 'n/' + s.strips.target?.id : k.mode === 'corridor' ? 'c/' + s.road?.id : ''
  return <Label className="flex min-w-0 flex-col gap-1 text-xs font-normal">Junction
    <NativeSelect aria-label="Kerb return junction" value={current} disabled={k.saving} className="h-8 w-full min-w-0 text-xs"
      onChange={e => {
        const id = e.target.value
        if (!id) k.create()
        else if (id.startsWith('n/')) k.open(id.slice(2))
        else k.corridor(id.slice(2))
      }}>
      <option value="">Pick two edges</option>
      {s.strips.creating && <option value={current}>{s.strips.base?.name} · Draft</option>}
      {k.junctions.map(j => <option key={j.id} value={'n/' + j.id}>{j.name}</option>)}
      {s.roads.map(r => {
        const j = r.id === s.road?.id && k.mode === 'corridor' ? s.design.junction : r.design.junction
        return j && <option key={r.id} value={'c/' + r.id}>{s.roads.find(a => a.id === j.mainId)?.design.name} / {r.design.name}</option>
      })}
    </NativeSelect>
  </Label>
}

function ReturnControls({ s }: Props) {
  const k = s.kerb, side = k.side
  const { radius, design } = returnValues(s, side)
  const curve = kerbView(s, side)
  if (radius === undefined) return null
  const compound = design?.exitRadiusMm !== undefined
  const customLevel = design?.liftMm !== undefined
  const customDepth = design?.depthMm !== undefined
  const change = (patch: Partial<KerbReturnDesign>) => {
    const next = { ...design, ...patch }
    editSide(s, side, radius, Object.values(next).some(v => v !== undefined) ? next : undefined)
  }
  const start = curve?.points[0], end = curve?.points.at(-1)
  const kerb = curve?.strips.find(p => p.use === 'curb')
  const depth = kerb?.depthMm
  const middle = start && end ? (start.z + end.z) / 2 : undefined
  return <>
    <Sides s={s} />
    <FieldHint>{k.mode === 'native' ? 'Left and right looking towards the through road.' : 'Left and right looking away from the through road.'}</FieldHint>
    <fieldset key={side} disabled={!!k.readOnly} className="flex min-w-0 flex-col gap-3">
      <div className={group}>
        <strong>Horizontal alignment</strong>
        <Label className="flex flex-col gap-1 font-normal">Geometry
          <NativeSelect aria-label="Return geometry" className="h-8 text-xs" value={compound ? 'compound' : 'single'}
            onChange={e => change(e.target.value === 'compound' ? { exitRadiusMm: radius, splitPct: 50 } : { exitRadiusMm: undefined, splitPct: undefined })}>
            <option value="single">Single radius</option>
            <option value="compound">Compound · two radii</option>
          </NativeSelect>
        </Label>
        <Measure title={compound ? 'Entry radius (m)' : 'Return radius (m)'} value={radius / 1000} reject={s.fail}
          commit={v => editSide(s, side, v * 1000, design)} />
        {compound && <>
          <Measure title="Exit radius (m)" value={(design.exitRadiusMm ?? radius) / 1000} reject={s.fail} commit={v => change({ exitRadiusMm: v * 1000 })} />
          <Measure title="Entry share of turn (%)" value={design.splitPct ?? 50} reject={s.fail} commit={v => change({ splitPct: v })} />
          <FieldHint>The two arcs share a tangent. The first starts on the through road.</FieldHint>
        </>}
        <FieldHint>Drag a tangent point in plan or enter a radius above.</FieldHint>
        {curve && <div className={row}><span>Turn {Number(curve.turnDeg.toFixed(3))}°</span><strong>{metres(curve.lengthMm)} m</strong></div>}
      </div>
      <div className={group}>
        <strong>Vertical alignment</strong>
        <NativeSelect aria-label="Return profile" className="h-8 text-xs" value={customLevel ? 'parabola' : 'linked'}
          onChange={e => change({ liftMm: e.target.value === 'parabola' ? 0 : undefined })}>
          <option value="linked">{k.mode === 'native' ? 'Straight between ties' : 'Blend road levels'}</option>
          <option value="parabola">Parabola between ties</option>
        </NativeSelect>
        {customLevel && <>
          <Measure title="Midpoint lift (mm)" value={design.liftMm ?? 0} reject={s.fail} commit={v => change({ liftMm: v })} />
          <FieldHint>Positive raises the midpoint above the chord. Negative lowers it. End levels follow the parent edges.</FieldHint>
          {middle !== undefined && <div className={row}><span>Midpoint level</span><strong>{metres(middle + (design.liftMm ?? 0))} m</strong></div>}
        </>}
        {start && end && curve && <div className="grid grid-cols-[1fr_auto_auto] gap-x-2 gap-y-1 text-right tabular-nums" aria-label="Return tie levels">
          <strong className="text-left">Tie</strong><span>Ch (m)</span><span>Level (m)</span>
          <span className="text-left">Through</span><span>{metres(curve.throughStationMm)}</span><span>{metres(start.z)}</span>
          <span className="text-left">Side</span><span>{metres(curve.sideStationMm)}</span><span>{metres(end.z)}</span>
        </div>}
      </div>
      <div className={group}>
        <strong>Return assembly</strong>
        {curve && <ReturnSection curve={curve} />}
        {curve?.strips.map((p, i) => <div key={i} className={row}>
          <span className="capitalize">{p.use === 'curb' ? 'Kerb' : p.use.replaceAll('_', ' ')}</span>
          <span>{Number(p.widthMm.toFixed(2))} mm wide</span></div>)}
        {kerb && <div className={row}><span>Upstand</span><span>{Number((kerb.innerRiseMm + kerb.riseMm).toFixed(2))} mm</span></div>}
        {(customDepth || kerb) && <>
          <NativeSelect aria-label="Kerb assembly" className="h-8 text-xs" value={customDepth ? 'local' : 'parent'}
            onChange={e => change({ depthMm: e.target.value === 'local' ? depth ?? 305 : undefined })}>
            <option value="parent">Match road kerb</option>
            <option value="local">Custom kerb depth</option>
          </NativeSelect>
          {customDepth ? <Measure title="Total kerb depth (mm)" value={design.depthMm ?? 305} reject={s.fail} commit={v => change({ depthMm: v })} /> :
            <div className={row}><span>Depth</span><span>{depth ? depth + ' mm' : 'Unspecified'}</span></div>}
        </>}
        <FieldHint>{!kerb && curve ? 'The parent road has no kerb. Add one to the road to sweep it around this corner.' :
          'The return follows the parent widths and upstands. Depth is measured down from the kerb top.'}</FieldHint>
      </div>
      <Button size="sm" variant="outline" disabled={!curve} onClick={() => editSide(s, other(side), radius, design)}>
        Copy settings to {other(side)} return
      </Button>
    </fieldset>
  </>
}

export function KerbReturnProperties({ s }: Props) {
  return <section aria-label="Kerb return properties" className="flex min-w-0 flex-col gap-3 text-xs [overflow-wrap:anywhere]">
    <Targets s={s} />
    {s.kerb.values ? <ReturnControls s={s} /> : <FieldHint>Pick the through edge first, then the side road. Choose a saved junction above to adjust its returns.</FieldHint>}
  </section>
}

export function KerbReturnDesigner({ s, view }: Props & { view: () => void }) {
  const k = s.kerb
  const [panel, show] = useState(false)
  const [cursor, seek] = useState<number | null>(null)
  const result = useMemo(() => {
    try {
      const returns = sides.flatMap(t => kerbView(s, t) ?? [])
      return { edges: kerbEdges(s), returns, error: '' }
    } catch (e) { return { edges: [], returns: [], error: reason(e) } }
  }, [s])
  const { edges, returns } = result
  const curve = returns.find(p => p.side === k.side)
  const index = Math.min(cursor ?? Math.floor((curve?.points.length ?? 0) / 2), Math.max(0, (curve?.points.length ?? 1) - 1))
  const { radius, design } = returnValues(s, k.side)
  const edit = radius && !k.readOnly ? { radius, design, commit: (mm: number, separate: boolean) =>
    editSide(s, k.side, separate ? radius : mm, separate ? { ...design, exitRadiusMm: mm } : design) } : undefined
  const problem = k.issue || result.error
  const identity = k.mode === 'native' ? s.strips.target?.id : s.road?.id
  return <section data-testid="civil-workspace" aria-label="Kerb Return Alignment Designer" className="flex h-full min-h-0 min-w-0 flex-col overflow-auto bg-(--mutiny-surface) text-xs text-(--mutiny-text)">
    <div className="flex flex-wrap items-center gap-1 border-b border-(--mutiny-border) px-2 py-1">
      <strong className="mr-auto px-1 py-1">Kerb Return Alignment Designer</strong>
      {k.mode !== 'create' && <Button size="sm" variant="outline" disabled={k.saving} onClick={() => { show(false); k.create() }}><MousePointer2 /> Pick edges</Button>}
      <Button size="sm" variant="outline" aria-label="Show return controls" aria-pressed={panel} onClick={() => show(!panel)}><SlidersHorizontal /> Edit</Button>
      <Button size="icon-sm" variant="ghost" aria-label="Leave kerb designer" onClick={k.leave}><X /></Button>
    </div>
    {problem && <div role="alert" className="px-3 py-2 text-(--mutiny-danger)">{problem} {s.problem && <Button size="sm" variant="ghost" onClick={s.reset}>Dismiss</Button>}</div>}
    {panel ? <div className="min-h-36 flex-1 overflow-y-auto p-3"><div className="mx-auto max-w-md"><KerbReturnProperties s={s} /></div></div> :
      k.mode === 'create' ? <ReturnCreate s={s} edges={edges} /> : <>
        <div className="flex flex-wrap items-center gap-2 px-3 py-1">
          <Sides s={s} />
          <span className="text-(--mutiny-muted)">{k.mode === 'native' ? s.strips.base?.name : s.design.name} · {curve ? metres(curve.lengthMm) + ' m' : 'Check geometry'}</span>
        </div>
        <div className="flex min-h-48 flex-1">
          <ReturnPlan key={identity} edit={edit} edges={edges} returns={returns} selected={[]} side={k.side}
            pick={t => { k.selectSide(t); seek(null) }} sample={curve?.points[index]} />
        </div>
        {curve && <ReturnProfile curve={curve} index={index} seek={seek} />}
      </>}
    <div className="flex flex-wrap items-center gap-2 border-t border-(--mutiny-border) p-2">
      <span className="mr-auto px-1">{k.readOnly || (k.dirty ? 'Draft · Both returns apply together' : k.notice || 'Applied model')}</span>
      {k.mode !== 'create' && <>
        <Button size="sm" variant="outline" disabled={!k.dirty || k.saving} onClick={k.discard}>Discard</Button>
        <Button size="sm" variant="outline" disabled={k.dirty || !!problem || k.saving} aria-label="View applied returns in 3D" onClick={view}><Box /> 3D</Button>
        <Button size="sm" disabled={!!k.blocked || !!problem} title={k.blocked || undefined} onClick={k.apply}>Apply returns</Button>
      </>}
    </div>
  </section>
}

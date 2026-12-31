// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import { corridorHit, newNativeJunctionEdit, previewNativeJunctionEdit, readNativeJunctionEdit } from '@permitzip/bim-pack-civil/ui'
import { other, sideName, type ReturnEdge } from './kerb-geometry'
import { ReturnPlan } from './KerbReturnPlots'
import { Measure } from './CivilMeasure'
import { reason, type CivilSession } from './civil-session'

function EdgeChoice({ label, value, options, select }: {
  label: string, value?: ReturnEdge, options: ReturnEdge[], select: (v?: ReturnEdge) => void,
}) {
  return <Label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-normal">{label}
    <NativeSelect className="h-8 w-full min-w-0 text-xs" aria-label={label} value={value?.id ?? ''}
      onChange={e => select(options.find(edge => edge.id === e.target.value))}>
      <option value="">Pick an edge</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.name} · {sideName[o.side]}{o.run && ' ' + o.run}{o.native ? '' : ' · Corridor'}</option>)}
    </NativeSelect>
  </Label>
}

/** Select the owning roads on the plan. Native approach side is relative to the
 * through road, so its edge name reverses at the start of an alignment. */
export function ReturnCreate({ s, edges }: { s: CivilSession, edges: ReturnEdge[] }) {
  const [one, first] = useState(''), [two, second] = useState('')
  const [end, setEnd] = useState<'start' | 'end' | undefined>()
  const [ch, station] = useState<number | undefined>()
  const [radius, setRadius] = useState(6)
  const k = s.kerb
  const a = edges.find(p => p.id === one)
  const options = edges.filter(o => a && o.native === a.native && o.roadId !== a.roadId)
  const b = options.find(p => p.id === two)
  const main = s.roads.find(r => r.id === a?.roadId)
  const road = s.roads.find(r => r.id === b?.roadId)
  const start = road?.design.alignment[0]
  const initial = main && start ? corridorHit(main.design.alignment, { x: start.xMm, y: start.yMm }, main.design.startStationMm).stationMm : 0
  const existing = a?.native && b && k.junctions.find(j => j.throughRoadId === a.roadId && j.sideRoadId === b.roadId && (!end || j.sideEnd === end))
  const connected = a && !a.native && road?.design.junction?.mainId === a.roadId ? road.design.junction : undefined
  function reset() { s.reset(); station(undefined); setEnd(undefined) }
  function through(p?: ReturnEdge) { first(p?.id ?? ''); second(''); reset() }
  function branch(p?: ReturnEdge) { second(p?.id ?? ''); reset() }
  function choose(edge: ReturnEdge) {
    if (!a || b) return through(edge)
    if (!options.includes(edge)) return s.fail('Pick an edge on a different road of the same type.')
    branch(edge)
  }
  function startDesign() {
    if (!a || !b) return
    try {
      if (a.native) {
        const seed = existing ? readNativeJunctionEdit(s.model, existing.id) :
          newNativeJunctionEdit(s.model, a.roadId, b.roadId, end)
        const sideEnd = existing ? existing.sideEnd : seed.create?.sideEnd
        if (!sideEnd) return s.fail('Choose the approach end.')
        const entered = existing ? seed : { ...seed, leftRadiusMm: radius * 1000, rightRadiusMm: radius * 1000 }
        const solved = previewNativeJunctionEdit(s.model, entered, s.serverFeatures)
        if (solved.returns.left.throughSide !== a.side) return s.fail('Pick the through edge facing the side road.')
        k.selectSide(sideEnd === 'end' ? b.side : other(b.side))
        if (existing) k.open(existing.id)
        else k.begin(a.roadId, b.roadId, sideEnd, radius * 1000)
      } else {
        if (connected && connected.side !== a.side) return s.fail('Pick the mainline edge facing the side road.')
        k.selectSide(b.side)
        if (connected) k.corridor(b.roadId)
        else k.connect(b.roadId, a.roadId, ch ?? initial, a.side, radius * 1000)
      }
    } catch (e) { s.fail(reason(e)) }
  }
  return <>
    <div className="flex flex-wrap items-end gap-2 border-b border-(--mutiny-border) px-3 py-2">
      <EdgeChoice label="1 · Through edge" value={a} options={edges} select={through} />
      <EdgeChoice label="2 · Side road edge" value={b} options={options} select={branch} />
      <Button size="sm" variant="outline" onClick={() => through()}>Clear picks</Button>
    </div>
    <div className="flex min-h-48 flex-1"><ReturnPlan edges={edges} returns={[]} selected={[one, two]} choose={choose} side={k.side} pick={k.selectSide} /></div>
    <div className="flex flex-wrap items-end gap-2 border-t border-(--mutiny-border) p-3">
      {a && b && !existing && !connected && <>
        {a.native ? <Label className="flex flex-col gap-1 text-xs">Approach end
          <NativeSelect aria-label="Approach end" className="h-8 text-xs" value={end ?? ''}
            onChange={e => { s.reset(); setEnd(e.target.value === 'start' ? 'start' : e.target.value === 'end' ? 'end' : undefined) }}>
            <option value="">Nearest end</option><option value="start">Start</option><option value="end">End</option>
          </NativeSelect></Label> : <Measure title="Through chainage (m)" value={(ch ?? initial) / 1000}
            commit={v => { s.reset(); station(v * 1000) }} reject={s.fail} />}
        <Measure title="Initial radius (m)" value={radius} commit={v => { s.reset(); setRadius(v) }} reject={s.fail} />
      </>}
      <div className="min-w-32 flex-1"><FieldHint>{!edges.length ? 'Save two roads on the same level first.' :
        !a ? 'Select a through edge in plan or from the list. Edge names follow increasing chainage.' :
        !b ? 'Select the approaching edge. Drag to pan, or zoom in to separate close lines.' :
        existing || connected ? 'These roads are connected. Edit their existing return.' :
        a.native ? 'The approach must reach the through road. Check the chosen end and crossing angle.' :
        'The side road will rotate and move to a perpendicular tie at this chainage.'}</FieldHint></div>
      <Button size="sm" disabled={!b || !!k.readOnly} onClick={startDesign}>{existing || connected ? 'Edit connected return' : 'Preview returns'}</Button>
    </div>
  </>
}

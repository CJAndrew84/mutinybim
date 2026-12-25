// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { Boxes, Copy, Download, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import {
  assemblyLibraryJson, civilAssemblies, civilComponents, readAssemblyLibrary,
  type AssemblyDefinition, type AssemblyPlacement,
} from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import { Measure } from './CivilMeasure'
import { download } from './CivilTools'
import { metres, reason, type CivilSession } from './civil-session'
import { availableAssemblies } from './assembly-catalogue'
import { AssemblyDesigner } from './AssemblyDesigner'
import { AssemblyPreview, assemblyRange, partBorder } from './AssemblyPreview'

const control = 'h-8 min-w-0 w-full text-xs'
type Side = AssemblyPlacement['side']
const builtIn = (id: string) => civilAssemblies.some(a => a.id === id)
const kerbed = (d: AssemblyDefinition) => d.components.some(c => c.kind === 'kerb')
function copy(d: AssemblyDefinition): AssemblyDefinition {
  return { ...d, id: newId('assembly'), revision: 1, category: 'Custom', name: d.name.slice(0, 75) + ' copy' }
}

function LibraryFiles({ s, active, select }: { s: CivilSession, active?: AssemblyDefinition, select: (id: string) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const saved = s.design.assemblyLibrary ?? []
  // A file read can finish after changing roads or applying a different draft.
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [s.design, s.saving])
  async function load(input: File) {
    if (input.size > 2 * 1024 * 1024) return s.fail('Select a library under 2 MiB.')
    const version = ++request.current
    setBusy(true)
    try {
      const text = await input.text()
      if (version !== request.current) return
      const items = readAssemblyLibrary(text)
      if (!items.length) throw new Error('This file contains no assemblies.')
      const next = [...saved]
      let first = ''
      for (const incoming of items) {
        const match = next.find(a => a.id.toLowerCase() === incoming.id.toLowerCase())
        if (match && JSON.stringify(match) === JSON.stringify(incoming)) {
          first ||= match.id
          continue
        }
        const d = match || builtIn(incoming.id) ? copy(incoming) : incoming
        next.push(d)
        first ||= d.id
      }
      if (next.length > 64) throw new Error('A corridor can store up to 64 definitions. No items were imported.')
      if (next.length > saved.length) s.change({ assemblyLibrary: next })
      select(first)
      s.notify(next.length === saved.length ? 'Already in this library.' :
        'Imported ' + (next.length - saved.length) + ' definitions. Conflicting IDs are saved as copies.')
    } catch (e) { if (version === request.current) s.fail(reason(e)) }
    finally { setBusy(false) }
  }
  function save(items: readonly AssemblyDefinition[]) {
    try { download('civil-assemblies.json', 'application/json', assemblyLibraryJson(items)) }
    catch (e) { s.fail(reason(e)) }
  }
  return <div className="grid grid-cols-2 gap-2 border-t border-(--mutiny-border) pt-3">
    <strong className="col-span-2">Library JSON</strong>
    <Input type="file" className="hidden" accept=".json,application/json" aria-label="Assembly library file" ref={file}
      onChange={e => { const item = e.target.files?.[0]; e.target.value = ''; if (item) void load(item) }} />
    <Button size="sm" variant="outline" disabled={busy || !!s.saving} onClick={() => file.current?.click()}><FileUp /> Import</Button>
    <Button size="sm" variant="outline" disabled={!active} onClick={() => active && save([active])}><Download /> Selected</Button>
    {!!saved.length && <Button className="col-span-2" size="sm" variant="outline" onClick={() => save(saved)}><Download /> All saved on this road ({saved.length})</Button>}
  </div>
}

export function CivilLibrary({ s }: { s: CivilSession }) {
  const saved = s.design.assemblyLibrary ?? []
  const placed = s.design.assemblies ?? []
  const available = availableAssemblies(s.design, s.otherDesigns)
  const [editor, edit] = useState<AssemblyDefinition | null>(null)
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const [side, setSide] = useState<Side>('left')
  const terms = query.trim().toLowerCase().split(/\s+/)
  const matches = available.filter(a => {
    if (category && a.category !== category) return false
    const text = [a.name, a.description, a.category, ...a.components.flatMap(c => [c.name, c.material, c.kind])].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
  const selected = placed.find(p => 'assembly/' + p.id === s.highlight)
  const d = selected?.definition ?? matches.find(a => 'preset/' + a.id === s.highlight) ?? matches[0]
  const local = d && saved.some(a => a.id === d.id)
  const latest = d && available.find(a => a.id === d.id)
  function browse(id: string) {
    s.selectOffset('preset/' + id)
    search('')
    filter('')
    s.reset()
  }
  function focus(p: AssemblyPlacement) {
    s.selectOffset('assembly/' + p.id)
    s.seek(p.stationMm)
  }
  function save(definition: AssemblyDefinition) {
    if (s.saving) return
    const next = saved.filter(a => a.id !== definition.id)
    if (next.length >= 64) return s.fail('This road already has 64 library definitions.')
    s.change({ assemblyLibrary: [definition, ...next] })
    browse(definition.id)
    edit(null)
    s.notify('Saved to the draft. Apply to share this definition with other alignments.')
  }
  function place(definition: AssemblyDefinition, stationMm: number, on: Side) {
    if (s.saving) return
    const p = { id: selected?.id ?? newId('placement'), stationMm, side: on, definition }
    const assemblies = selected ? placed.map(a => a === selected ? p : a) : [...placed, p]
    s.change({ assemblies, ...(!s.design.kerb && kerbed(definition) ? { kerb: { widthMm: 150, upstandMm: 125 } } : {}) })
    focus(p)
  }
  const range = d && assemblyRange(d)
  const start = s.design.startStationMm - (range?.start ?? 0)
  const end = s.end - (range?.end ?? 0)
  const station = selected?.stationMm ?? Math.max(start, Math.min(end, s.stationMm))
  const full = saved.length >= 64
  function create() {
    const first = civilComponents.find(c => c.kind === 'slab') ?? civilComponents[0]
    if (first) edit({ id: newId('assembly'), name: 'New assembly', revision: 1, category: 'Custom', description: '', components: [first] })
  }
  function repeat(p: AssemblyPlacement) {
    const bounds = assemblyRange(p.definition)
    const step = bounds.end - bounds.start + 1000
    const before = p.stationMm - step
    const after = p.stationMm + step
    setSide(p.side)
    browse(p.definition.id)
    s.seek(after <= end ? after : before >= start ? before : p.stationMm)
  }
  return <>
    <div className="grid grid-cols-[1fr_1fr_auto] gap-1 @max-[205px]/civil:grid-cols-[1fr_auto] rounded-(--mutiny-radius) bg-(--mutiny-surface) p-1">
      <Button size="sm" className="@max-[205px]/civil:col-span-full" variant={selected ? 'ghost' : 'outline'} aria-pressed={!selected} onClick={() => browse(d?.id ?? '')}>Catalogue</Button>
      <Button size="sm" variant={selected ? 'outline' : 'ghost'} aria-pressed={!!selected} disabled={!placed.length}
        onClick={() => placed[0] && focus(placed[0])}>Placed ({placed.length})</Button>
      <Button size="icon-sm" variant="ghost" disabled={full || !!s.saving} title="New assembly" aria-label="New assembly" onClick={create}><Plus /></Button>
    </div>
    {selected ? <NativeSelect className={control} aria-label="Placed assembly" value={selected.id} onChange={e => {
      const p = placed.find(a => a.id === e.target.value)
      if (p) focus(p)
    }}>
      {placed.map(p => <option key={p.id} value={p.id}>{metres(p.stationMm)} m · {p.side} · {p.definition.name}</option>)}
    </NativeSelect> : <div className="grid min-w-0 gap-2">
      <Input className={control} type="search" placeholder="Search names, parts or materials" aria-label="Search civil library" value={query} onChange={e => search(e.target.value)} />
      <NativeSelect className={control} aria-label="Library category" value={category} onChange={e => filter(e.target.value)}>
        <option value="">All categories ({available.length})</option>
        {[...new Set(available.map(a => a.category))].sort().map(c => <option key={c}>{c}</option>)}
      </NativeSelect>
      <NativeSelect className={control} aria-label="Assembly or component" value={d?.id ?? ''} onChange={e => s.selectOffset('preset/' + e.target.value)}>
        {!d && <option value="">No matching components</option>}
        {matches.map(a => <option key={a.id} value={a.id}>{a.name}{builtIn(a.id) ? '' : ' · r' + a.revision}</option>)}
      </NativeSelect>
    </div>}
    {d && range && <>
      <div className="grid min-w-0 gap-1 rounded-(--mutiny-radius) border border-(--mutiny-border) bg-(--mutiny-canvas) pb-2">
        <AssemblyPreview definition={d} className="w-full" />
        <strong className="px-2 break-words">{d.name} · r{d.revision}</strong>
        <span className="px-2 text-(--mutiny-muted)">{d.category} · {d.components.length} {d.components.length === 1 ? 'part' : 'parts'} · {metres(range.end - range.start)} m</span>
      </div>
      {d.description && <FieldHint className="break-words">{d.description}</FieldHint>}
      <div className="grid grid-cols-2 gap-2">
        <Measure title="Insertion Ch. (m)" value={station / 1000} reject={s.fail} commit={v => {
          if (v * 1000 < start || v * 1000 > end + .00001) return s.fail('Choose a chainage in the displayed range.')
          s.reset()
          if (selected) place(d, v * 1000, selected.side)
          else s.seek(v * 1000)
        }} />
        <Label className="flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)">Road side
          <NativeSelect className={control} aria-label="Road side" value={selected?.side ?? side} onChange={e => {
            const next = e.target.value === 'right' ? 'right' : 'left'
            if (selected) place(d, station, next)
            setSide(next)
          }}><option value="left">Left</option><option value="right">Right</option></NativeSelect>
        </Label>
      </div>
      <FieldHint>{start > end ? 'This assembly is longer than the alignment.' : 'Insertion range ' + metres(start) + ' – ' + metres(end) + ' m.'}
        {!s.design.kerb && kerbed(d) && ' Placing adds corridor kerbs 150 mm wide with 125 mm upstand.'}</FieldHint>
      {selected ? <>
        <NativeSelect className={control} aria-label="Replace placement" value="" onChange={e => {
          const replacement = available.find(a => a.id === e.target.value)
          if (replacement) place(replacement, station, selected.side)
        }}>
          <option disabled value="">Replace this placement with…</option>
          {available.filter(a => a.id !== d.id).map(a => <option key={a.id} value={a.id}>{a.name} · r{a.revision}</option>)}
        </NativeSelect>
        {latest && latest.revision > d.revision && <Button size="sm" onClick={() => place(latest, station, selected.side)}>Update this placement to r{latest.revision}</Button>}
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="outline" disabled={!latest} onClick={() => repeat(selected)}><Boxes /> Place again</Button>
          <Button size="sm" variant="outline" onClick={() => {
            s.change({ assemblies: placed.filter(a => a !== selected) })
            browse(d.id)
          }}><Trash2 /> Remove</Button>
        </div>
      </> : <Button size="sm" disabled={start > end || !!s.saving || placed.length >= 128} onClick={() => place(d, station, side)}>
        <Plus /> Place on corridor
      </Button>}
      <div className="grid grid-cols-2 gap-2">
        {!selected && local && <>
          <Button size="sm" variant="outline" disabled={!!s.saving} onClick={() => edit({ ...d, revision: d.revision + 1 })}><Pencil /> Edit r{d.revision}</Button>
          <Button size="sm" variant="outline" onClick={() => {
            s.change({ assemblyLibrary: saved.filter(a => a.id !== d.id) })
            browse('')
          }}><Trash2 /> Delete</Button>
        </>}
        <Button size="sm" variant="outline" className="col-span-2" disabled={full || !!s.saving} onClick={() => edit(copy(d))}>
          <Copy /> {selected ? 'Save as new assembly' : 'Duplicate & customise'}
        </Button>
      </div>
      {full && <FieldHint>64 definitions saved here. Delete an unused definition or work on another corridor to add more.</FieldHint>}
      {placed.length >= 128 && <FieldHint>128 placements on this alignment. Remove a placement to add another.</FieldHint>}
      <div className="grid min-w-0 gap-1">
        <strong>Components · relative chainage</strong>
        {d.components.map(c => <div key={c.id} className={'flex min-w-0 items-center justify-between gap-2 border-l-2 pl-2 ' + partBorder[c.kind]}>
          <span className="truncate" title={c.name + ' · ' + c.material}>{c.name}</span>
          <span className="shrink-0 tabular-nums text-(--mutiny-muted)">{metres(c.fromMm)} / {metres(c.toMm)} m</span>
        </div>)}
      </div>
    </>}
    <LibraryFiles s={s} active={d} select={browse} />
    {editor && <AssemblyDesigner source={editor} close={() => edit(null)} save={save} available={available} />}
  </>
}

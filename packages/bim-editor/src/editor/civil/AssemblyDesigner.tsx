// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Alert, FieldHint, Input, Label, NativeSelect, cn,
} from '@permitzip/bim-ui'
import { assemblyDefinitionSchema, civilComponents, type AssemblyDefinition, type CivilComponent } from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import { AssemblyPreview, partColour } from './AssemblyPreview'
import { Measure } from './CivilMeasure'

type Props = {
  source: AssemblyDefinition
  close: () => void
  save: (d: AssemblyDefinition) => void
  available: readonly AssemblyDefinition[]
}

const field = 'flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)'
const input = 'h-8 min-w-0 w-full text-xs'
const anchors = { back: 'Kerb back', edge: 'Road edge', axis: 'Centreline', span: 'Full carriageway' }

function PartEditor({ c, update, reject }: {
  c: CivilComponent, update: (patch: Partial<CivilComponent>) => void, reject: (error: string) => void
}) {
  const kerb = c.kind === 'kerb'
  const across = !kerb && c.anchor === 'span'
  return <div className="grid min-w-0 grid-cols-2 gap-2">
    <Label className={cn(field, 'col-span-2')}>Component name
      <Input className={input} maxLength={80} value={c.name} onChange={e => update({ name: e.target.value })} />
    </Label>
    <Label className={cn(field, 'col-span-2')}>Material
      <Input className={input} maxLength={64} value={c.material} onChange={e => update({ material: e.target.value })} />
    </Label>
    {!across && <Label className={field}>Side
      <NativeSelect className={input} value={c.side} onChange={e => update({ side: e.target.value === 'near' ? 'near' : 'far' })}>
        <option value="near">Placement side</option><option value="far">Opposite side</option>
      </NativeSelect>
    </Label>}
    {!kerb && <Label className={field}>Anchor
      <NativeSelect className={input} value={c.anchor} onChange={e => update({ anchor: e.target.value as CivilComponent['anchor'] })}>
        {Object.entries(anchors).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </NativeSelect>
    </Label>}
    <div className="col-span-2"><FieldHint>Distances in mm relative to the insertion point. Positive offsets run outwards.</FieldHint></div>
    <Measure title="Start (mm)" value={c.fromMm} commit={fromMm => update({ fromMm })} reject={reject} />
    <Measure title="End (mm)" value={c.toMm} commit={toMm => update({ toMm })} reject={reject} />
    {!kerb && !across && <>
      <Measure title="Offset (mm)" value={c.offsetMm} commit={offsetMm => update({ offsetMm })} reject={reject} />
      <Measure title="Width (mm)" value={c.widthMm} commit={widthMm => update({ widthMm })} reject={reject} />
    </>}
    <Measure title={kerb ? 'Upstand (mm)' : 'Top level Δ (mm)'} value={c.levelMm} commit={levelMm => update({ levelMm })} reject={reject} />
    {!kerb && <>
      <Measure title="Depth (mm)" value={c.heightMm} commit={heightMm => update({ heightMm })} reject={reject} />
      <Measure title="Outer top Δ (mm)" value={c.outerLevelMm ?? c.levelMm} commit={outerLevelMm => update({ outerLevelMm })} reject={reject} />
    </>}
    <Measure title="Each taper (mm)" value={c.taperMm ?? 0} commit={taperMm => update({ taperMm })} reject={reject} />
    <div className="col-span-2"><FieldHint>{kerb ? 'Replaces the native kerb. Each end needs a transition of at least 10 mm.' :
      'Top levels are relative to the road surface. Depth extends downwards from the top.'}</FieldHint></div>
    {!kerb && c.outerLevelMm != null && <Button className="col-span-2" variant="outline" size="sm" onClick={() => update({ outerLevelMm: undefined })}>Match outer level to inner</Button>}
  </div>
}

export function AssemblyDesigner({ source, available, close, save }: Props) {
  const [d, set] = useState(source)
  const [selection, select] = useState(0)
  const [error, reject] = useState('')
  const [addId, choose] = useState(civilComponents[0]?.id ?? '')
  const parts = d.components
  const active = parts[selection]
  const options = available.filter(a => a.category !== 'Components')
  const addition = addId.startsWith('set/') ? options.find(a => a.id === addId.slice(4))?.components :
    civilComponents.filter(c => c.id === addId)
  function edit(patch: Partial<AssemblyDefinition>) { reject(''); set(prev => ({ ...prev, ...patch })) }
  function append(components: readonly CivilComponent[]) {
    edit({ components: [...parts, ...components.map(c => ({ ...c, id: newId('part') }))] })
    select(parts.length)
  }
  function move(to: number) {
    if (!active) return
    const next = parts.filter(c => c !== active)
    next.splice(to, 0, active)
    edit({ components: next })
    select(to)
  }
  function commit() {
    const result = assemblyDefinitionSchema.safeParse(d)
    if (!result.success) {
      const issue = result.error.issues[0]
      const index = issue?.path[1]
      if (typeof index === 'number') select(index)
      reject((typeof index === 'number' ? 'Part ' + (index + 1) + ' · ' : '') + String(issue?.path.at(-1) ?? 'Assembly') + ' · ' + issue?.message)
      return
    }
    save(result.data)
  }
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="max-h-[94dvh] overflow-auto sm:max-w-3xl" onKeyDown={e => e.stopPropagation()}>
      <DialogHeader>
        <DialogTitle>Assembly designer</DialogTitle>
        <DialogDescription>Save a reusable revision on this alignment. Existing placements keep their own revision until updated.</DialogDescription>
      </DialogHeader>
      <div className="grid min-w-0 gap-4 text-xs sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="rounded-(--mutiny-radius) border border-(--mutiny-border) bg-(--mutiny-canvas)">
            <AssemblyPreview definition={d} selected={active?.id} className="w-full" />
            <div className="px-2 pb-1.5 text-center text-[11px] text-(--mutiny-muted)">Plan · 7 m reference road · chainage increases →</div>
          </div>
          <Label className={field}>Assembly name <Input className={input} maxLength={80} value={d.name} onChange={e => edit({ name: e.target.value })} /></Label>
          <Label className={field}>Category <Input className={input} maxLength={48} value={d.category} onChange={e => edit({ category: e.target.value })} /></Label>
          <Label className={field}>Description <Input className={input} maxLength={240} value={d.description} onChange={e => edit({ description: e.target.value })} /></Label>
          <strong>Components · {parts.length}/64</strong>
          <div className="max-h-36 min-h-12 overflow-auto rounded-(--mutiny-radius) border border-(--mutiny-border)">
            {parts.map((p, i) => <Button key={p.id} size="sm" variant="ghost" aria-pressed={i === selection} onClick={() => select(i)}
              className={cn('h-7 w-full justify-start rounded-none text-xs', i === selection && 'bg-(--mutiny-accent-subtle)')}>
              <svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="2" fill={partColour(p.kind)} /></svg>
              <span className="truncate">{i + 1} · {p.name}</span>
            </Button>)}
          </div>
          <div className="flex min-w-0 gap-1">
            <NativeSelect className={input} aria-label="Component to add" value={addId} onChange={e => choose(e.target.value)}>
              <optgroup label="Components">{civilComponents.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</optgroup>
              <optgroup label="Copy all components from">{options.map(a => <option value={'set/' + a.id} key={a.id}>{a.name}</option>)}</optgroup>
            </NativeSelect>
            <Button variant="outline" size="icon-sm" aria-label="Add component" disabled={!addition?.length || parts.length + addition.length > 64} onClick={() => addition && append(addition)}><Plus /></Button>
          </div>
        </div>
        {active && <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1">
            <strong className="mr-auto capitalize">{selection + 1} · {active.kind}</strong>
            <Button size="icon-sm" variant="ghost" aria-label="Move component up" disabled={!selection} onClick={() => move(selection - 1)}><ArrowUp /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Move component down" disabled={selection + 1 === parts.length} onClick={() => move(selection + 1)}><ArrowDown /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Duplicate component" disabled={parts.length >= 64} onClick={() => append([active])}><Copy /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Remove component" disabled={parts.length === 1} onClick={() => {
              edit({ components: parts.filter(p => p !== active) })
              select(Math.min(selection, parts.length - 2))
            }}><Trash2 /></Button>
          </div>
          <PartEditor key={active.id} c={active} update={patch => edit({ components: parts.map(p => p === active ? { ...p, ...patch } : p) })} reject={reject} />
        </div>}
      </div>
      {error && <Alert variant="destructive" className="text-xs">{error}</Alert>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>Cancel</Button>
        <Button onClick={commit}>Save assembly</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useState } from 'react'
import { ArrowUpRight, Download, Search, X } from 'lucide-react'
import { Button, Input, NativeSelect } from '@permitzip/bim-ui'
import {
  assemblyLibraryJson, civilAssemblies, listCorridors, type AssemblyDefinition,
} from '@permitzip/bim-pack-civil/ui'
import type { WorkflowServices } from '../contributions/types'
import { availableAssemblies } from './assembly-catalogue'
import { AssemblyPreview } from './AssemblyPreview'
import { initialRoad, metres, reason } from './civil-session'
import { download } from './CivilTools'

type Props = Pick<WorkflowServices, 'model' | 'selectedIds'> & { onOpen: (id: string) => void }

function catalogue(model: Props['model'], selectedIds: Props['selectedIds']) {
  try {
    const roads = model ? listCorridors(model) : []
    const active = initialRoad(roads, selectedIds)
    const others = roads.filter(r => r !== active).map(r => r.design)
    return { items: availableAssemblies(active?.design, others), problem: '' }
  } catch (e) {
    return { items: civilAssemblies, problem: 'Could not load project assemblies. ' + reason(e) }
  }
}

function matches(def: AssemblyDefinition, terms: string[]) {
  const text = [def.id, def.name, def.description, def.category,
    ...def.components.flatMap(c => [c.name, c.material, c.kind])].join(' ').toLowerCase()
  return terms.every(word => text.includes(word))
}

const source = (item: AssemblyDefinition) => civilAssemblies.includes(item) ? 'Starter' : 'Project'
const count = (item: AssemblyDefinition) => item.components.length + (item.components.length === 1 ? ' component' : ' components')

/** Browse saved designs and starter definitions together. Placement stays in the
 * Civil workspace so the operator can review the station and side before applying. */
export function CivilLibraryPage({ model, selectedIds, onOpen }: Props) {
  const { items, problem } = useMemo(() => catalogue(model, selectedIds), [model, selectedIds])
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const [origin, setOrigin] = useState('')
  const [picked, select] = useState('')
  const [error, fail] = useState('')
  const terms = query.toLowerCase().trim().split(/\s+/)
  const results = items.filter(item => (!category || item.category === category) && (!origin || origin === source(item)) && matches(item, terms))
  const current = results.find(item => item.id === picked) ?? results[0]

  function save(definition: AssemblyDefinition) {
    try {
      download(definition.id + '.json', 'application/json', assemblyLibraryJson([definition]))
      fail('')
    } catch (e) { fail(reason(e)) }
  }

  return <section aria-label="Civil assemblies" className="flex min-h-0 flex-1 flex-col text-xs">
    <div className="flex flex-wrap items-center gap-2 border-b p-3">
      <div className="relative min-w-44 flex-1">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input type="search" className="h-9 pl-9" aria-label="Search civil assemblies" placeholder="Search names, components or materials"
          value={query} onChange={e => search(e.target.value)} />
      </div>
      <NativeSelect className="h-9 w-auto max-w-52" aria-label="Civil category" value={category} onChange={e => filter(e.target.value)}>
        <option value="">All categories</option>
        {[...new Set(items.map(item => item.category))].sort().map(name => <option key={name}>{name}</option>)}
      </NativeSelect>
      <NativeSelect className="h-9 w-auto" aria-label="Civil source" value={origin} onChange={e => setOrigin(e.target.value)}>
        <option value="">All sources</option><option>Starter</option><option>Project</option>
      </NativeSelect>
      <span aria-live="polite" className="px-1 tabular-nums">{results.length} of {items.length}</span>
      {(query || category || origin) && <Button variant="ghost" size="sm" onClick={() => { search(''); filter(''); setOrigin('') }}>
        <X /> Clear filters
      </Button>}
    </div>
    {(problem || error) && <p role="alert" className="border-b p-3 text-(--mutiny-danger)">{problem || error}</p>}
    {current ? <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] content-start gap-3 overflow-auto p-3">
        {results.map(item => <Button key={item.id} variant="outline" aria-label={item.name} aria-pressed={item === current}
          className="h-auto min-w-0 flex-col items-stretch justify-start gap-2 whitespace-normal p-3 text-left text-xs aria-pressed:border-(--mutiny-selection) aria-pressed:bg-(--mutiny-accent-subtle)"
          onClick={() => select(item.id)}>
          <span className="flex justify-between gap-2 text-muted-foreground"><span className="truncate">{item.category}</span>{source(item)}</span>
          <AssemblyPreview definition={item} className="size-auto w-full" />
          <strong className="break-words">{item.name}</strong>
          <span className="text-muted-foreground">{count(item)} · Rev {item.revision}</span>
        </Button>)}
      </div>
      <aside className="flex max-h-[55%] flex-col gap-3 overflow-auto border-t p-4 md:max-h-none md:w-2/5 md:max-w-lg md:border-t-0 md:border-l">
        <h2 className="break-words text-base font-semibold">{current.name}</h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!model} onClick={() => onOpen(current.id)}><ArrowUpRight /> Open in Civil</Button>
          <Button size="sm" variant="outline" onClick={() => save(current)}><Download /> Export JSON</Button>
        </div>
        <p className="text-muted-foreground">{model ? 'Choose a chainage and side in the Civil workspace before applying.' : 'Open a project to place this assembly.'}</p>
        {current.description && <p className="break-words">{current.description}</p>}
        <AssemblyPreview definition={current} className="w-full shrink-0" />
        <p className="text-muted-foreground">Schematic plan · 7 m carriageway. Distances are relative to the dashed insertion line.</p>
        <table aria-label="Civil components" className="w-full text-left tabular-nums">
          <thead><tr><th className="pb-2">Component</th><th className="text-right">From (m)</th><th className="text-right">To (m)</th></tr></thead>
          <tbody>{current.components.map(c => <tr key={c.id} className="border-t">
            <td className="max-w-40 break-words py-2">{c.name}<span className="block text-muted-foreground">{c.material}</span></td>
            <td className="pl-2 text-right">{metres(c.fromMm)}</td><td className="pl-2 text-right">{metres(c.toMm)}</td>
          </tr>)}</tbody>
        </table>
      </aside>
    </div> : <p className="p-4 text-muted-foreground">No civil assemblies match these filters.</p>}
  </section>
}

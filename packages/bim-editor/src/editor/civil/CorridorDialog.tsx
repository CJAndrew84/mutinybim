// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useRef, useState } from 'react'
import { Download, FileUp } from 'lucide-react'
import { elementsOfKind, type ModelState } from '@permitzip/bim-kernel'
import {
  corridorCommand, corridorFromLandXml, corridorGrounds, corridorLandXml, listCorridors,
  previewCorridor, type CorridorDesign, type CorridorSummary,
} from '@permitzip/bim-pack-civil/ui'
import {
  Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, Field, Input, Label, NativeSelect,
} from '@permitzip/bim-ui'
import type { WorkflowServices } from '../contributions/types'
import { newId } from '../views-sheets/types'
import { sectionCsv, toDesign, toDraft, type Draft } from './corridor-draft'
import { CorridorFields } from './CorridorFields'
import { CorridorPick } from './CorridorPick'
import { CorridorReview } from './CorridorReview'

type Services = Pick<WorkflowServices, 'selectedIds' | 'levelId' | 'editBlocked' | 'modelToolsOff' | 'submit' | 'select' | 'framePlan' | 'showLiveModel' | 'planPointsOff' | 'pickPlanPointAt' | 'planPointOnScreen'>
interface Props {
  readonly services: Services
  readonly model: ModelState
  readonly onClose: () => void
}

function problem(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to read the corridor.'
}

function download(file: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = file
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The compact table cannot represent these controls. Keep the complete model
// for read-only reports and exports, and never save a lossy table conversion.
function needsWorkspace(d: CorridorDesign) {
  return !!(d.junction || d.openings || d.targetSources?.length || d.template.some(v => v.target) || d.offsets || d.kerb || d.tie || d.superelevation ||
    d.assemblies || d.assemblyLibrary || d.assets || d.criteria || d.alignment.some(p => p.transition))
}

function inspect(draft: Draft, model: ModelState, ground: string, readOnly?: CorridorDesign) {
  let end = '—'
  try {
    const design = readOnly ?? toDesign(draft)
    const station = design.profile.at(-1)?.stationMm
    if (station !== undefined) end = String(Number((station / 1000).toFixed(6)))
    const report = previewCorridor(design, model, ground || undefined)
    return { ok: true, design, report, end } as const
  } catch (error) {
    return { ok: false, reason: problem(error), end } as const
  }
}

function options(model: ModelState) {
  try {
    return { corridors: listCorridors(model), grounds: corridorGrounds(model), error: null }
  } catch (e) {
    return { corridors: [], grounds: [], error: problem(e) }
  }
}

export function CorridorDialog({ services, model, onClose }: Props) {
  const { corridors, grounds, error } = useMemo(() => options(model), [model])
  const [original, setOriginal] = useState<CorridorSummary | undefined>(() => corridors.find(c => services.selectedIds.includes(c.id)))
  const [draft, setDraft] = useState(() => toDraft(original?.design))
  const [ground, setGround] = useState('')
  const [picking, setPicking] = useState(false)
  const [message, setMessage] = useState('')
  const [reading, setReading] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<{ id: string } | null>(null)
  const upload = useRef<HTMLInputElement>(null)
  const advanced = original && needsWorkspace(original.design) ? original.design : undefined
  const review = useMemo(() => inspect(draft, model, ground, advanced), [draft, model, ground, advanced])
  const levelId = original?.levelId ?? services.levelId ?? elementsOfKind(model.elements, 'level')[0]?.id
  const stale = original && corridors.find(c => c.id === original.id)?.version !== original.version
  const blocked = services.editBlocked ?? error ?? (services.modelToolsOff ? 'Open a live plan or 3D view.' :
    !levelId ? 'Create a level before adding a corridor.' : stale ? 'This corridor changed in the model. Close and reopen it before saving.' : null)

  function change(patch: Partial<Draft>) {
    setDraft(previous => ({ ...previous, ...patch }))
    setMessage('')
    setDirty(true)
    setPending(null)
  }

  function select(id: string) {
    const target = corridors.find(c => c.id === id)
    setOriginal(target)
    setDraft(toDraft(target?.design))
    setDirty(false)
    setMessage('')
    setPending(null)
  }

  function save() {
    if (advanced || blocked || !levelId || !review.ok || reading || pending) return
    try {
      const id = original?.id ?? newId('corridor')
      const command = corridorCommand(id, levelId, review.design, original?.version)
      const refusal = services.submit(command, original ? 'Update corridor' : 'Create corridor')
      if (refusal) return setMessage(refusal)
      services.select([id])
      services.framePlan(review.report.sections.flatMap(section => [section.points[0], section.points.at(-1)]).flatMap(p => p ? [{ x: p.x, y: p.y }] : []))
      onClose()
    } catch (e) {
      setMessage(problem(e))
    }
  }

  async function load(file: File) {
    setReading(true)
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('Choose a LandXML file of 8 MiB or less.')
      const next = corridorFromLandXml(await file.text(), toDesign(draft))
      if (needsWorkspace(next)) throw new Error('Use Civil workspace to import this alignment with its design controls.')
      change(toDraft(next))
      setMessage('Imported the alignment and profile into the draft. Check coordinates, section and levels before saving.')
    } catch (e) {
      setMessage(`Could not import ${file.name}. ${problem(e)}`)
    } finally {
      setReading(false)
    }
  }

  function exportFile(format: 'csv' | 'xml') {
    if (!review.ok) return
    try {
      const filename = review.design.name.replace(/[^a-z0-9_-]+/gi, '-')
      if (format === 'csv') download(filename + '-sections.csv', 'text/csv;charset=utf-8', sectionCsv(review.design, review.report))
      else download(filename + '.xml', 'application/xml;charset=utf-8', corridorLandXml(review.design, new Date()))
    } catch (e) {
      setMessage(problem(e))
    }
  }

  if (picking) return <CorridorPick services={services} finish={alignment => {
    if (alignment) change({ alignment })
    setPicking(false)
  }} />

  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-w-5xl gap-3 p-5" data-testid="civil-corridor-dialog" onPointerDownOutside={e => e.preventDefault()}>
      <DialogHeader>
        <DialogTitle>Corridor design</DialogTitle>
        <DialogDescription>Project coordinates and levels in metres. Compare formation with a ground surface or export the current draft.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
        <Field>
          <Label htmlFor="corridor-target">Model corridor</Label>
          <NativeSelect id="corridor-target" value={original?.id ?? ''} disabled={reading}
            onChange={e => dirty ? setPending({ id: e.target.value }) : select(e.target.value)}>
            <option value="">New corridor</option>
            {corridors.map(c => <option key={c.id} value={c.id}>{c.design.name} · {c.id}</option>)}
          </NativeSelect>
        </Field>
        <Field>
          <Label htmlFor="corridor-ground">Ground comparison</Label>
          <NativeSelect id="corridor-ground" value={ground} onChange={e => setGround(e.target.value)}>
            <option value="">No surface</option>
            {grounds.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
        </Field>
      </div>
      {pending && <Alert><AlertDescription>
        <div className="flex flex-wrap items-center gap-2">Discard the unsaved edits and switch corridor?
          <Button size="sm" variant="outline" onClick={() => setPending(null)}>Keep editing</Button>
          <Button size="sm" onClick={() => select(pending.id)}>Discard and switch</Button>
        </div>
      </AlertDescription></Alert>}
      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
        {advanced ? <Alert><AlertDescription>Open Civil workspace to edit the alignment and its linked controls. You can review sections and export here.</AlertDescription></Alert> :
        <fieldset className="min-w-0" disabled={reading}>
          <CorridorFields draft={draft} change={change} endStation={review.end}
            pickBlocked={services.showLiveModel ? null : services.planPointsOff ?? null}
            onDraw={() => { services.showLiveModel?.(); setPicking(true) }} />
        </fieldset>}
        {review.ok ? <CorridorReview report={review.report} design={review.design} /> :
          <Alert variant="destructive"><AlertDescription>{review.reason}</AlertDescription></Alert>}
      </div>
      {(blocked || message) && <Alert><AlertDescription>{blocked || message}</AlertDescription></Alert>}
      <DialogFooter className="flex-wrap items-center">
        <Input type="file" ref={upload} hidden className="hidden" aria-label="Import LandXML" accept=".xml,.landxml" onChange={e => {
          const file = e.target.files?.[0]
          if (file) void load(file)
          e.target.value = ''
        }} />
        <Button variant="outline" disabled={!!advanced || reading} onClick={() => upload.current?.click()}><FileUp /> Import LandXML</Button>
        <Button variant="outline" disabled={!review.ok || reading} onClick={() => exportFile('csv')}><Download /> Sections CSV</Button>
        <Button variant="outline" className="sm:mr-auto" disabled={!review.ok || reading} onClick={() => exportFile('xml')}><Download /> LandXML</Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button data-testid="civil-corridor-save" disabled={!!advanced || !!blocked || !review.ok || reading || !!pending} onClick={save}>
          {original ? 'Update corridor' : 'Create corridor'}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

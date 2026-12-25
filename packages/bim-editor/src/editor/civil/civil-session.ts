// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { elementsOfKind, type ModelState } from '@permitzip/bim-kernel'
import {
  corridorCommand, corridorDesignSchema, corridorGrounds, corridorLengthMm, corridorSectionAt, horizontalElements, listCorridors, previewCorridor,
  updateAlignment, type CorridorDesign, type CorridorSummary,
} from '@permitzip/bim-pack-civil/ui'
import type { WorkflowServices } from '../contributions/types'
import { newId } from '../views-sheets/types'
import { toDesign, toDraft } from './corridor-draft'

export type CivilServices = Pick<WorkflowServices, 'selectedIds' | 'editBlocked' | 'modelToolsOff' | 'submit' | 'select' | 'levelId'>
export type Mode = 'Horizontal' | 'Vertical' | 'Corridor' | 'Sections' | 'Quantities' | 'Terrain' | 'Site'
export type Change = (patch: Partial<CorridorDesign>) => void
export const metres = (n: number) => (n / 1000).toFixed(3)
export const reason = (e: unknown) => e instanceof Error ? e.message : 'Check the design parameters.'
const blank = () => toDesign(toDraft())

function inputs(model: ModelState) {
  try { return { roads: listCorridors(model), grounds: corridorGrounds(model), error: '' } }
  catch (e) { return { roads: [], grounds: [], error: reason(e) } }
}

function start(road?: CorridorSummary, copy?: CorridorDesign) {
  const design = copy ?? road?.design ?? blank()
  return { road, base: copy ? null : design, design, past: [] as CorridorDesign[], future: [] as CorridorDesign[] }
}

function review(model: ModelState, design: CorridorDesign, ground: string) {
  try { return { report: previewCorridor(design, model, ground || undefined), issue: '' } }
  catch (e) { return { report: null, issue: reason(e) } }
}

export function useCivilSession(model: ModelState, services: CivilServices, publish?: (dirty: boolean) => void) {
  const { roads, grounds, error } = useMemo(() => inputs(model), [model])
  const [state, set] = useState(() => start(roads.find(r => services.selectedIds.includes(r.id)) ??
    roads.find(r => r.design.widths?.length) ?? roads.find(r => r.design.alignment.some(p => !!p.bulge)) ?? roads[0]))
  const { road, design, past, future } = state
  const [mode, modeTo] = useState<Mode>('Horizontal')
  const [h, hPoint] = useState(0)
  const [v, vPoint] = useState(0)
  const [ground, setGround] = useState('')
  const [notice, notify] = useState('')
  const [problem, fail] = useState('')
  const [position, seek] = useState(design.startStationMm)
  const [saving, waitFor] = useState<{ id: string, version: number } | null>(null)
  const dirty = state.design !== state.base
  const current = roads.find(r => r.id === road?.id)
  const levelId = road?.levelId ?? services.levelId ?? elementsOfKind(model.elements, 'level')[0]?.id
  const blocked = error || services.editBlocked || (services.modelToolsOff ? 'Open a live plan or model to apply edits.' :
    !levelId ? 'Add a site level to this project first.' :
    road && current?.version !== road.version && !saving ? 'This alignment has changed. Reload the saved version before applying.' : '')
  const { report, issue } = useMemo(() => review(model, design, ground), [model, design, ground])
  const end = design.startStationMm + corridorLengthMm(design.alignment)
  const stationMm = Math.max(design.startStationMm, Math.min(end, position))
  const section = useMemo(() => {
    if (!report) return null
    const at = report.sections.find(row => Math.abs(row.stationMm - stationMm) < 0.00001)
    return at ?? corridorSectionAt(design, stationMm)
  }, [report, design, stationMm])
  const others = useMemo(() => roads.filter(r => r.id !== road?.id), [roads, road?.id])
  const otherDesigns = useMemo(() => others.map(r => r.design), [others])
  useEffect(() => {
    publish?.(dirty || !!saving)
    if (!dirty && !saving) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving, publish])
  useEffect(() => {
    if (!saving) return
    const saved = roads.find(r => r.id === saving.id && r.version > saving.version)
    if (saved) {
      if (JSON.stringify(saved.design) === JSON.stringify(corridorDesignSchema.parse(design))) {
        set(start(saved))
        notify('Applied to model')
      } else fail('A different version was saved. Reload the alignment before applying.')
      waitFor(null)
      return
    }
    const timer = window.setTimeout(() => {
      waitFor(null)
      fail('The model did not confirm this change. Check the connection and saved alignment.')
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [saving, roads, design])

  function reset() { fail(''); notify('') }
  function allow() { return !saving && (!dirty || window.confirm('Discard unapplied alignment edits?')) }
  function choose(target?: CorridorSummary, copy?: CorridorDesign) {
    if (!allow()) return
    const next = start(target, copy)
    set(next)
    seek(next.design.startStationMm)
    hPoint(0); vPoint(0); reset()
    if (!target) modeTo('Horizontal')
  }
  function record(next: CorridorDesign) {
    set(old => ({ ...old, design: next, past: [...old.past.slice(-79), old.design], future: [] }))
    reset()
  }
  function change(patch: Partial<CorridorDesign>) {
    if (saving) return
    try {
      const next = updateAlignment(design, patch)
      if (patch.alignment) horizontalElements(next.alignment)
      record(next)
    } catch (e) { fail(reason(e)) }
  }
  function undo() {
    const before = past.at(-1)
    if (!before || saving) return
    reset()
    set({ ...state, design: before, past: past.slice(0, -1), future: [...future, design] })
  }
  function redo() {
    const after = future.at(-1)
    if (!after || saving) return
    reset()
    set({ ...state, design: after, past: [...past, design], future: future.slice(0, -1) })
  }
  function apply() {
    if (!report || blocked || !levelId || saving || (!dirty && road)) return
    reset()
    try {
      const id = road?.id ?? newId('corridor')
      const refusal = services.submit(corridorCommand(id, levelId, design, road?.version), road ? 'Edit alignment' : 'Create alignment')
      if (refusal) return fail(refusal)
      waitFor({ id, version: road?.version ?? -1 })
      services.select([id])
    } catch (e) { fail(reason(e)) }
  }
  return {
    roads, grounds, ground, setGround, road, current, design, report, section, stationMm, seek, end,
    dirty, saving, blocked, notice, problem, fail, notify, issue, reset, levelId,
    mode, modeTo, others, otherDesigns, change, record, choose, allow, apply, undo, redo, past, future,
    h: Math.min(h, design.alignment.length - 1), hPoint, v: Math.min(v, design.profile.length - 1), vPoint,
  }
}

export type CivilSession = ReturnType<typeof useCivilSession>

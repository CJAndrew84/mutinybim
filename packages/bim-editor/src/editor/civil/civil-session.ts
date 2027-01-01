// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { elementsOfKind, type ModelState } from '@permitzip/bim-kernel'
import {
  type ExistingNetwork, type DrainageJob, type ImportedDrainageJob, corridorTargetOptions, corridorCommand, corridorDesignSchema, corridorGrounds, corridorLengthMm, corridorSectionAt, horizontalElements, listCivilNetworks, listCorridors, previewCorridor, roadJunctions, type NativeJunctionEdit,
  updateAlignment, resolveJunctions, offsetAlignments, buildCorridor, kerbStrips, type CorridorDesign, type CorridorSummary,
} from '@permitzip/bim-pack-civil/ui'
import type { NetworkDraft } from './NetworkDesigner'
import type { WorkflowServices } from '../contributions/types'
import { newId } from '../views-sheets/types'
import { useNativeAxisSession } from './native-axis-session'
import { useStringSession } from './string-session'
import { useNativeSession } from './native-session'
import { connectedSide, useKerbSession } from './kerb-session'
import { toDesign, toDraft } from './corridor-draft'

export type CivilServices = Pick<WorkflowServices, 'openModel' | 'selectedIds' | 'editBlocked' | 'modelToolsOff' | 'submit' | 'select' | 'levelId' | 'serverFeatures'>
export type Mode = 'Horizontal' | 'Vertical' | 'Corridor' | 'Sections' | 'Quantities' | 'Terrain' | 'Site' | 'Junction' | 'Kerb' | 'Targets' | 'Offsets' | 'Checks' | 'Networks' | 'Assets' | 'Exchange' | 'Tracking' | 'Library'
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

export function initialRoad(roads: readonly CorridorSummary[], selectedIds: readonly string[]) {
  return roads.find(r => selectedIds.includes(r.id)) ??
    roads.find(r => r.design.openings?.length) ?? roads.find(r => r.design.widths?.length) ?? roads.find(r => r.design.alignment.some(p => !!p.bulge)) ?? roads[0]
}

function useCivilDesign(model: ModelState, services: CivilServices, publish?: (dirty: boolean) => void, initialAssemblyId?: string, initialPlacementId?: string, initialMode?: Mode, blankRoad = false) {
  const { roads, grounds, error } = useMemo(() => inputs(model), [model])
  const { networks, networkIssue } = useMemo(() => {
    try { return { networks: listCivilNetworks(model), networkIssue: '' } }
    catch (e) { return { networks: [], networkIssue: reason(e) } }
  }, [model])
  const construction = useStringSession(model, services)
  const axis = useNativeAxisSession(model, services)
  const junctions = useMemo(() => roadJunctions(model.elements), [model])
  const [state, set] = useState(() => {
    const initial = initialRoad(roads, services.selectedIds)
    const side = initialMode === 'Kerb' ? connectedSide(roads, initial?.id) : undefined
    return start(blankRoad ? undefined : side ?? initial)
  })
  const strips = useNativeSession(model, services, !blankRoad && !roads.length && !initialMode,
    initialMode === 'Kerb' && !state.design.junction ? junctions[0]?.id : undefined)
  const native = axis.target ? axis : strips
  const [networkId, selectNetwork] = useState('')
  const network = networks.find(n => n.id === networkId) ?? networks[0]
  const { road, past, future } = state
  const draftId = road?.id ?? '__civil_draft__'
  const [networkLimits, setNetworkLimits] = useState({ vertical: 300, horizontal: 500, selection: '' })
  const [pending, request] = useState<{ run: () => void } | null>(null)
  const [existingPreview, setExistingPreview] = useState<{ network: ExistingNetwork, origin: {x: number, y: number}, selected: string, path: string[], flags: string[] } | null>(null)
  const [stormPreview, setStormPreview] = useState<DrainageJob | ImportedDrainageJob | null>(null)
  const [networkDraft, setNetworkDraft] = useState<NetworkDraft | null>(null)
  const [signalSeconds, setSignalSeconds] = useState(0)
  const [initialPlacement] = useState(() => state.design.assemblies?.find(p =>
    p.id === initialPlacementId && p.definition.id === initialAssemblyId))
  const [highlight, selectOffset] = useState(initialPlacement ? 'assembly/' + initialPlacement.id : initialAssemblyId ? 'preset/' + initialAssemblyId : '')
  const family = useMemo(() => {
    try {
      const linked = resolveJunctions(roads, draftId, state.design, model)
      const result = linked.get(draftId) ?? state.design
      for (const [id, related] of linked) if (id !== draftId) kerbStrips(related, buildCorridor(related))
      return { linked, result, error: '' }
    } catch (e) {
      return { linked: new Map<string, CorridorDesign>(), result: state.design, error: reason(e) }
    }
  }, [roads, state.design, draftId, model])
  const design = family.result
  const targetOptions = useMemo(() => corridorTargetOptions(model, roads, draftId, design), [model, roads, draftId, design])
  const [mode, modeTo] = useState<Mode>(initialMode ?? (initialAssemblyId ? 'Library' : 'Horizontal'))
  const [selectedVertex, selectVertex] = useState(0)
  const vertex = Math.min(selectedVertex, design.template.length - 1)
  const [h, hPoint] = useState(0)
  const [v, vPoint] = useState(0)
  const [ground, setGround] = useState('')
  const [notice, notify] = useState('')
  const [problem, fail] = useState('')
  const [position, seek] = useState(initialPlacement?.stationMm ?? design.startStationMm)
  const [submitted, waitFor] = useState<{
    id: string, version: number, expected: string, draft: typeof state, delayed?: boolean
  } | null>(null)
  const saving = submitted?.delayed ? null : submitted
  const dirty = state.design !== state.base
  const nativeBusy = native.dirty || native.saving || construction.dirty || construction.saving
  const current = roads.find(r => r.id === road?.id)
  const levelId = road?.levelId ?? services.levelId ?? elementsOfKind(model.elements, 'level')[0]?.id
  // The Civil document provides its own live plan even when a sheet is
  // behind it. Native placement tools still require a model viewport.
  const blocked = error || services.editBlocked || (
    !levelId ? 'Add a site level to this project first.' :
    road && current?.version !== road.version && !saving ? 'This alignment has changed. Reload the saved version before applying.' : '')
  const { report, issue } = useMemo(() => family.error ? { report: null, issue: family.error } :
    review(model, design, ground), [model, design, ground, family.error])
  const strings = useMemo(() => report ? offsetAlignments(design, report) : [], [design, report])
  const end = design.startStationMm + corridorLengthMm(design.alignment)
  const stationMm = Math.max(design.startStationMm, Math.min(end, position))
  const section = useMemo(() => {
    if (!report) return null
    const at = report.sections.find(row => Math.abs(row.stationMm - stationMm) < 0.00001)
    return at ?? corridorSectionAt(design, stationMm)
  }, [report, design, stationMm])
  const others = useMemo(() => roads.filter(r => r.id !== road?.id), [roads, road?.id])
  const otherDesigns = useMemo(() => others.map(r => family.linked.get(r.id) ?? r.design), [others, family])
  const labelled = useMemo(() => otherDesigns.map(d => ({
    design: d, paths: offsetAlignments(d, buildCorridor(d)),
  })), [otherDesigns])
  useEffect(() => {
    publish?.(dirty || !!saving || !!networkDraft || nativeBusy)
    if (!dirty && !saving && !networkDraft && !nativeBusy) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving, networkDraft, publish, nativeBusy])
  useEffect(() => {
    if (!submitted) return
    // A heavy 3D rebuild can delay the revision event beyond the warning.
    // Reconcile a late reply only while the exact submitted draft is open.
    if (state !== submitted.draft) { waitFor(null); return }
    const saved = roads.find(r => r.id === submitted.id && r.version > submitted.version)
    if (saved) {
      if (JSON.stringify(saved.design) === submitted.expected) {
        set(start(saved))
        fail('')
        notify('Applied to model')
      } else fail('A different version was saved. Reload the alignment before applying.')
      waitFor(null)
      return
    }
    if (submitted.delayed) return
    const timer = window.setTimeout(() => {
      waitFor({ ...submitted, delayed: true })
      fail('Still waiting for the saved alignment. Check the model before applying again.')
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [submitted, roads, state])

  function reset() { fail(''); notify('') }
  // Applied edits use the editor's model history. Follow Undo, Redo and a
  // colleague's edit only at a clean boundary. A dirty draft retains its base.
  useEffect(() => {
    if (saving || dirty || networkDraft || !road || road.version === current?.version) return
    set(start(current ?? roads[0]))
    selectOffset('')
    reset()
  }, [saving, dirty, networkDraft, road, current, roads])

  function withDiscard(run: () => void) {
    if (saving || construction.saving || native.saving) return
    if (dirty || networkDraft || native.dirty || construction.dirty) request({ run })
    else run()
  }
  function confirmDiscard() {
    if (saving || construction.saving || native.saving || !pending) return
    request(null)
    setNetworkDraft(null)
    native.discard()
    pending.run()
  }
  function openNative(kind: 'road' | 'junction' | 'alignment', id: string, tab: 'Horizontal' | 'Vertical' = 'Horizontal', kerb?: true | NativeJunctionEdit) {
    const focus = () => {
      if (kerb) modeTo('Kerb')
      else if (mode === 'Kerb') modeTo('Horizontal')
    }
    if (native.target?.kind === kind && native.target.id === id && typeof kerb !== 'object') return focus()
    withDiscard(() => {
      focus()
      construction.open()
      set(start(current))
      selectOffset('')
      reset()
      if (kind === 'alignment') {
        strips.open(null)
        axis.open(id, tab)
      } else {
        axis.open(null)
        strips.open({ kind, id }, typeof kerb === 'object' ? kerb : undefined)
      }
    })
  }
  function choose(target?: CorridorSummary, copy?: CorridorDesign, onChosen?: () => void) {
    withDiscard(() => {
      construction.open()
      axis.open(null)
      strips.open(null)
      const next = start(target, copy)
      set(next)
      selectOffset('')
      seek(next.design.startStationMm)
      hPoint(0); vPoint(0); selectVertex(0); reset()
      if (!target || mode === 'Kerb') modeTo('Horizontal')
      if (target && target.id !== road?.id) services.select([target.id])
      onChosen?.()
    })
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
      if (patch.junction) {
        const result = resolveJunctions(roads, draftId, next, model).get(draftId)
        if (result) return record(result)
      }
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
      const id = road?.id ?? submitted?.id ?? newId('corridor')
      const refusal = services.submit(corridorCommand(id, levelId, state.design, road?.version), road ? 'Edit alignment' : 'Create alignment')
      if (refusal) return fail(refusal)
      // The confirmed revision keeps the active road in this document.
      // Selecting a rebuilding 3D mesh here can stall the native viewer.
      waitFor({ id, draft: state, version: road?.version ?? -1, expected: JSON.stringify(corridorDesignSchema.parse(design)) })
    } catch (e) { fail(reason(e)) }
  }
  return {
    existingPreview, setExistingPreview, stormPreview, setStormPreview, model, native, axis, construction, strips, openNative, junctions, editBlocked: services.editBlocked, serverFeatures: services.serverFeatures, signalSeconds, setSignalSeconds, networks, network, selectNetwork, networkIssue,
    targetOptions, vertex, selectVertex, networkLimits, setNetworkLimits, networkDraft, setNetworkDraft, strings, highlight, selectOffset, labelled, roads, grounds, ground, setGround, road, current, design, report, section, stationMm, seek, end,
    dirty, saving, blocked, notice, problem, fail, notify, issue, reset, levelId,
    mode, modeTo, others, otherDesigns, change, record, choose, withDiscard, pending, confirmDiscard, cancelDiscard: () => request(null), apply, undo, redo, past, future,
    h: Math.min(h, design.alignment.length - 1), hPoint, v: Math.min(v, design.profile.length - 1), vPoint,
  }
}

export type CivilDesign = ReturnType<typeof useCivilDesign>

export function useCivilSession(...args: Parameters<typeof useCivilDesign>) {
  const session = useCivilDesign(...args)
  const kerb = useKerbSession(session)
  return { ...session, kerb }
}

export type CivilSession = ReturnType<typeof useCivilSession>

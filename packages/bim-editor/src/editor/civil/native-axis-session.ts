// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { elementsOfKind, type ModelState } from '@permitzip/bim-kernel'
import {
  alignmentPath, previewNativeAlignmentEdit, readNativeAlignmentEdit, roadStrips,
  type NativeAlignmentEdit,
} from '@permitzip/bim-pack-civil/ui'
import type { CivilServices } from './civil-session'

type AxisMode = 'Horizontal' | 'Vertical'
type Rows = {
  name: string, start: string
  points: { x: string, y: string, radius: string }[]
  profile: { station: string, level: string }[]
}
type Draft = { base: NativeAlignmentEdit, rows: Rows, past: Rows[], future: Rows[], last?: string }
type Target = { kind: 'alignment', id: string }
const message = (error: unknown) => error instanceof Error ? error.message : 'Check the alignment geometry.'
// Keep near-zero values in decimal notation for the editor's decimal fields.
export const axisInput = (mm: number) => (mm / 1000).toFixed(9).replace(/\.?0+$/, '')
const display = axisInput
const fields = (base: NativeAlignmentEdit): Rows => ({
  name: base.name, start: display(base.startStationMm),
  points: base.points.map(p => ({ x: display(p.x), y: display(p.y), radius: p.radiusMm === undefined ? '' : display(p.radiusMm) })),
  profile: base.profile.map(p => ({ station: display(p.stationMm), level: display(p.elevationMm) })),
})

// Preserve the original native millimetres on untouched rows, including imported sub-mm grade breaks.
function length(raw: string, label: string, saved?: number) {
  if (saved !== undefined && raw === display(saved)) return saved
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw.trim()) || !Number.isFinite(Number(raw) * 1000))
    throw new Error('Enter ' + label + ' in metres.')
  return Number(raw) * 1000
}
function parse(base: NativeAlignmentEdit, rows: Rows): NativeAlignmentEdit {
  const name = rows.name.trim()
  if (!name) throw new Error('Give the alignment a name.')
  return {
    ...base, name, startStationMm: length(rows.start, 'the start chainage', base.startStationMm),
    points: rows.points.map((p, i) => {
      const saved = base.points[i], label = 'PI ' + (i + 1)
      return { x: length(p.x, label + ' X', saved?.x), y: length(p.y, label + ' Y', saved?.y),
        ...(p.radius.trim() ? { radiusMm: length(p.radius, label + ' radius', saved?.radiusMm) } : {}) }
    }),
    profile: rows.profile.map((p, i) => ({
      stationMm: length(p.station, 'grade ' + (i + 1) + ' chainage', base.profile[i]?.stationMm),
      elevationMm: length(p.level, 'grade ' + (i + 1) + ' level', base.profile[i]?.elevationMm),
    })),
  }
}

function signature(source: NativeAlignmentEdit) {
  const { expectedRevision: _revision, ...geometry } = source
  return JSON.stringify(geometry)
}

/** The applied index is stable while editing. Keep native axes distinct from corridor and strip group ids. */
export function useNativeAxisSession(model: ModelState, services: CivilServices) {
  const [target, select] = useState<Target | null>(null)
  const [mode, modeTo] = useState<AxisMode>('Horizontal')
  const [draft, set] = useState<Draft | null>(null)
  const [pending, wait] = useState<{ revision: number, expected: string } | null>(null)
  const [problem, fail] = useState('')
  const [notice, inform] = useState('')
  const index = useMemo(() => {
    const axes = elementsOfKind(model.elements, 'component')
      .filter(item => item.category === 'alignment' && alignmentPath(model.elements, item.id))
      .map(item => ({ id: String(item.id), name: item.typeName }))
    const byRoad = new Map<string, string>()
    const names = new Map<string, string>()
    for (const strip of roadStrips(model.elements)) {
      byRoad.set(strip.roadId, strip.alignmentId)
      names.set(strip.roadId, strip.roadName)
    }
    return { axes, byRoad, names }
  }, [model.elements])
  const current = useMemo(() => {
    if (!target) return null
    try { return { value: readNativeAlignmentEdit(model, target.id) } }
    catch (e) { return { error: message(e) } }
  }, [model, target])
  const base = draft?.base ?? current?.value
  const original = useMemo(() => base ? fields(base) : undefined, [base])
  const raw = draft?.rows ?? original
  const result = useMemo(() => {
    if (!base || !raw) return null
    try { return { preview: previewNativeAlignmentEdit(model, draft ? parse(base, raw) : base) } }
    catch (e) { return { error: message(e) } }
  }, [base, raw, model, draft])
  const proposed = result?.preview
  // The solver moves an anchored endpoint when a curve changes length. Display the actual chainages,
  // but retain the original anchor in the next draft until the user changes a station explicitly.
  const rows = useMemo(() => {
    if (!raw || !proposed || !draft) return raw
    const solved = proposed.report.profile
    return { ...raw, profile: raw.profile.map((p, i) => {
      const at = solved[i]?.stationMm
      return at === undefined || Math.abs(at - Number(p.station) * 1000) < 0.000001 ? p : { ...p, station: display(at) }
    }) }
  }, [raw, proposed, draft])
  const dirty = !!draft && JSON.stringify(draft.rows) !== JSON.stringify(original)
  const issue = current?.error || result?.error || problem
  const readOnly = services.editBlocked || (pending ? 'Applying changes.' : null)
  const blocked = readOnly || issue || (!dirty || !proposed?.changed ? 'No alignment changes to apply.' : null)
  const roads = [...index.byRoad].flatMap(([id, axis]) => axis === target?.id ? [index.names.get(id) ?? id] : [])
  function discard() { set(null); fail(''); inform('') }
  function open(id: string | null, next: AxisMode = 'Horizontal') {
    if (pending) return
    discard()
    select(id ? { kind: 'alignment', id } : null)
    modeTo(next)
  }
  useEffect(() => {
    if (!pending) {
      if (draft && !dirty && draft.base.expectedRevision !== model.revision) set(null)
      return
    }
    if (model.revision !== pending.revision) {
      if (current?.value && signature(current.value) === pending.expected) {
        set(null)
        inform('Applied to model')
      } else fail('The saved alignment differs from your preview. Discard the draft and review the latest geometry.')
      wait(null)
      return
    }
    const timer = window.setTimeout(() => {
      wait(null)
      fail('The model did not confirm the edit. Check the saved alignment before retrying.')
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [pending, current, model.revision, dirty, draft])
  function apply() {
    if (!target || blocked || !proposed) return
    try {
      const expected = signature(readNativeAlignmentEdit(proposed.model, target.id))
      const refusal = services.submit(proposed.command, 'Edit native alignment')
      if (refusal) return fail(refusal)
      fail('')
      wait({ revision: model.revision, expected })
    } catch (e) { fail(message(e)) }
  }
  function change(key: string, next: Rows) {
    if (!base || !raw || !rows || readOnly) return
    fail(''); inform('')
    const sameStations = next.profile.length === rows.profile.length && next.profile.every((p, i) => p.station === rows.profile[i]?.station)
    const profile = sameStations ? next.profile.map((p, i) => ({ ...p, station: raw.profile[i]?.station ?? p.station })) : next.profile
    const past = key && draft?.last === key ? draft.past : [...(draft?.past ?? []).slice(-79), raw]
    set({ base, rows: { ...next, profile }, past, future: [], last: key })
  }
  function undo() {
    const before = draft?.past.at(-1)
    if (!pending && draft && before) {
      fail('')
      set({ ...draft, rows: before, past: draft.past.slice(0, -1), future: [draft.rows, ...draft.future], last: undefined })
    }
  }
  function redo() {
    const after = draft?.future[0]
    if (!pending && draft && after) {
      fail('')
      set({ ...draft, rows: after, past: [...draft.past, draft.rows], future: draft.future.slice(1), last: undefined })
    }
  }
  return {
    target, mode, modeTo, rows, change, base, proposed, index, roads, title: base?.name ?? target?.id ?? 'Alignment',
    issue: pending ? '' : issue, readOnly, blocked, notice, dirty, saving: !!pending, open, apply, discard,
    undo, redo, canUndo: !!draft?.past.length, canRedo: !!draft?.future.length,
  }
}
export type NativeAxisSession = ReturnType<typeof useNativeAxisSession>

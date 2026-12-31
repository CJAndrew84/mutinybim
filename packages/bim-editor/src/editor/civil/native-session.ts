// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import type { ModelState } from '@permitzip/bim-kernel'
import {
  previewNativeJunctionEdit, previewNativeRoadEdit, readNativeJunctionEdit, readNativeRoadEdit,
  roadNetwork, type NativeJunctionEdit, type NativeRoadEdit, type NativeStripEdit,
} from '@permitzip/bim-pack-civil/ui'
import type { CivilServices } from './civil-session'

type Target = { kind: 'road' | 'junction', id: string }
type Source = NativeRoadEdit | NativeJunctionEdit
type Values = Readonly<Record<string, string>>
type Draft = { base: Source, fields: Values, past: Values[], future: Values[], last?: string }

const message = (e: unknown) => e instanceof Error ? e.message : 'Cannot read this native design.'
function read(model: ModelState, target: Target): Source {
  return target.kind === 'road' ? readNativeRoadEdit(model, target.id) : readNativeJunctionEdit(model, target.id)
}
function signature(value: Source) {
  const { expectedRevision: _revision, ...fields } = value
  return JSON.stringify(fields)
}

function firstRoad(model: ModelState): Target | null {
  try {
    const edge = roadNetwork(model).edges.find(e => !e.corridorId)
    return edge ? { kind: 'road', id: edge.roadId } : null
  } catch { return null }
}

/** Untouched fields stay at their full native precision. Empty optional limits follow the alignment ends. */
function preview(model: ModelState, base: Source, fields: Values) {
  const text = (key: string, original: string) => {
    const v = fields[key] ?? original
    if (!v.trim()) throw new Error('Give the road, junction and strips non-empty names.')
    return v.trim()
  }
  const number = (key: string, fallback: number, scale = 1) => {
    const v = fields[key]
    if (v === undefined) return fallback
    if (!v.trim() || !Number.isFinite(Number(v))) throw new Error('Complete each required measurement with a finite number.')
    return Number(v) * scale
  }
  const optional = (key: string, fallback?: number, scale = 1) =>
    fields[key] === undefined ? fallback : fields[key]?.trim() ? number(key, 0, scale) : undefined
  const name = text('name', base.name)
  if ('junctionId' in base) {
    const draft = { ...base, name, leftRadiusMm: number('leftRadius', base.leftRadiusMm, 1000), rightRadiusMm: number('rightRadius', base.rightRadiusMm, 1000) }
    if ([draft.leftRadiusMm, draft.rightRadiusMm].some(r => r <= 0 || r > 1000000))
      throw new Error('Use positive kerb return radii up to 1,000 m.')
    return previewNativeJunctionEdit(model, draft)
  }
  const row = (side: 'left' | 'right') => (item: NativeStripEdit, index: number) => {
    const id = side + index
    const strip = { ...item, name: text(id + 'name', item.name), widthMm: number(id + 'width', item.widthMm, 1000),
      fallPct: number(id + 'fall', item.fallPct), stepMm: number(id + 'step', item.stepMm),
      depthMm: optional(id + 'depth', item.depthMm) }
    const label = (side === 'left' ? 'Left' : 'Right') + ' strip ' + (index + 1)
    if (strip.widthMm < 10 || strip.widthMm > 50000) throw new Error(label + ' needs a width between 0.01 and 50 m.')
    if (Math.abs(strip.fallPct) > 25) throw new Error(label + ' needs a fall between −25 and 25%.')
    if (Math.abs(strip.stepMm) > 1000) throw new Error(label + ' needs a step between −1,000 and 1,000 mm.')
    if (strip.depthMm !== undefined && (strip.depthMm < 1 || strip.depthMm > 10000))
      throw new Error(label + ' needs a depth between 1 and 10,000 mm or a blank depth.')
    return strip
  }
  return previewNativeRoadEdit(model, {
    ...base, name, left: base.left.map(row('left')), right: base.right.map(row('right')),
    fromStationMm: optional('from', base.fromStationMm, 1000), toStationMm: optional('to', base.toStationMm, 1000),
  })
}

export function useNativeSession(model: ModelState, services: CivilServices, initiallyNative: boolean) {
  const [target, select] = useState<Target | null>(() => initiallyNative ? firstRoad(model) : null)
  const [draft, set] = useState<Draft | null>(null)
  const [pending, wait] = useState<{ revision: number, expected: string } | null>(null)
  const [problem, fail] = useState('')
  const [notice, inform] = useState('')
  const current = useMemo(() => {
    if (!target) return null
    try { return { value: read(model, target) } }
    catch (e) { return { error: message(e) } }
  }, [model, target])
  const base = draft?.base ?? current?.value
  const result = useMemo(() => {
    if (!base) return null
    try { return { preview: preview(model, base, draft?.fields ?? {}) } }
    catch (e) { return { error: message(e) } }
  }, [base, draft, model])
  const proposed = result?.preview
  const issue = current?.error || result?.error || ''
  const dirty = !!draft && Object.keys(draft.fields).length > 0
  const blocked = services.editBlocked || (pending ? 'Applying changes.' : issue || (!dirty ? 'No changes to apply.' : null))
  // A draft undone to its original fields is clean. Drop its redo history if the applied model changes.
  useEffect(() => {
    if (draft && !dirty && !pending && draft.base.expectedRevision !== model.revision) set(null)
  }, [draft, dirty, pending, model.revision])
  function discard() { set(null); fail(''); inform('') }
  function open(next: Target | null) { if (!pending) { discard(); select(next) } }
  useEffect(() => {
    if (!pending) return
    if (Number(model.revision) !== pending.revision) {
      if (current?.value && signature(current.value) === pending.expected) {
        set(null)
        inform('Applied to model')
      } else fail('Another change was received. Discard and reload before editing again.')
      wait(null)
      return
    }
    const timer = window.setTimeout(() => {
      wait(null)
      fail('The model did not confirm the change. Check the saved road before retrying.')
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [pending, current, model.revision])
  function apply() {
    if (!target || !proposed || blocked) return
    try {
      const expected = signature(read(proposed.model, target))
      const reason = services.submit(proposed.command, target.kind === 'road' ? 'Edit native road' : 'Edit native junction')
      if (reason) return fail(reason)
      fail('')
      wait({ revision: model.revision, expected })
    } catch (e) { fail(message(e)) }
  }
  function change(key: string, value: string, original: string) {
    if (pending || services.editBlocked || !base) return
    fail(''); inform('')
    set(prev => {
      const fields: Record<string, string> = { ...prev?.fields }
      if (value === original) delete fields[key]
      else fields[key] = value
      const past = prev?.last === key ? prev.past : [...(prev?.past ?? []).slice(-79), prev?.fields ?? {}]
      return { base, fields, past, future: [], last: key }
    })
  }
  function undo() {
    const before = draft?.past.at(-1)
    if (!pending && before && draft) set({ ...draft, fields: before, past: draft.past.slice(0, -1), future: [draft.fields, ...draft.future], last: undefined })
  }
  function redo() {
    const after = draft?.future[0]
    if (!pending && after && draft) set({ ...draft, fields: after, past: [...draft.past, draft.fields], future: draft.future.slice(1), last: undefined })
  }
  return { target, base, open, apply, discard, dirty, saving: !!pending, blocked, issue: pending ? '' : issue || problem, notice,
    fields: draft?.fields, change, proposed, undo, redo, canUndo: !!draft?.past.length, canRedo: !!draft?.future.length,
    readOnly: services.editBlocked || (pending ? 'Applying changes.' : null) }
}
export type NativeSession = ReturnType<typeof useNativeSession>

// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import type { ModelState } from '@permitzip/bim-kernel'
import { listStringReturns, previewStringReturn, type ConstructionString, type StringReturnEdit, type StringReturnDesign } from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import type { CivilServices } from './civil-session'

export type Arm = 'entry' | 'exit'
const blank = (name: string): ConstructionString => ({ name, points: [], segment: 0, offsetMm: 0, reverse: false })
type Edit = { base: StringReturnEdit, design: StringReturnDesign, past: StringReturnDesign[], future: StringReturnDesign[] }
function start(base: StringReturnEdit): Edit {
  return { base, design: base.design, past: [], future: [] }
}
const why = (e: unknown) => e instanceof Error ? e.message : 'Check the construction strings.'
export function useStringSession(model: ModelState, services: CivilServices) {
  const [id, select] = useState('')
  const [draft, set] = useState<Edit | null>(null)
  const [pending, wait] = useState<{ revision: number, expected: string } | null>(null)
  const [error, fail] = useState('')
  const [notice, inform] = useState('')
  const [draw, drawing] = useState<Arm | null>(null)
  const { rows, fault } = useMemo(() => {
    try { return { rows: listStringReturns(model), fault: '' } }
    catch (e) { return { rows: [], fault: why(e) } }
  }, [model])
  const current = rows.find(r => r.id === id)
  const clean = !draft || (draft.base.replace && draft.base.design === draft.design)
  const active = draft && (!clean || draft.base.expectedRevision === model.revision) ? draft : null
  const base = active?.base ?? current
  const design = active?.design ?? current?.design
  const result = useMemo(() => {
    if (!base || !design) return null
    if ([design.entry, design.exit].some(a => a.points.length < 2))
      return { prompt: 'Draw or enter at least two points on each string.' }
    if (base.expectedRevision !== model.revision) return { error: 'Model changed. Discard and reselect the strings before applying.' }
    try { return { proposed: previewStringReturn(model, { ...base, design }, services.serverFeatures) } }
    catch (e) { return { error: why(e) } }
  }, [base, design, model, services.serverFeatures])
  const proposed = result?.proposed
  const issue = fault || error || result?.error || ''
  const blocked = services.editBlocked || (pending ? 'Applying changes.' : issue || result?.prompt ||
    (!proposed || clean ? 'No changes to apply.' : null))
  function reset() { fail(''); inform('') }
  function open(next?: StringReturnEdit) {
    select(next?.id ?? ''); drawing(null); reset()
    set(next && !next.replace ? start(next) : null)
  }
  function begin(levelId: string) {
    open({ id: newId('return'), levelId, expectedRevision: Number(model.revision),
      design: { name: 'Kerb return ' + (rows.length + 1), radiusMm: 6000, kerbWidthMm: 150,
        upstandMm: 125, depthMm: 305, footwayWidthMm: 0, entry: blank('Entry'), exit: blank('Exit') } })
    drawing('entry')
  }
  function patch(fields: Partial<StringReturnDesign>) {
    if (!base || !design || pending || services.editBlocked) return
    reset()
    set(old => {
      const prev = old && old.base === base ? old : start(base)
      return { ...prev, past: [...prev.past.slice(-79), prev.design], future: [], design: { ...prev.design, ...fields } }
    })
  }
  function change(arm: Arm, fields: Partial<ConstructionString>) {
    if (design) patch({ [arm]: { ...design[arm], ...fields } })
  }
  function move(back: boolean) {
    if (pending || !active) return
    const { past, future, design } = active
    const target = (back ? past : future).at(-1)
    if (!target) return
    reset(); drawing(null)
    set({ ...active, design: target, past: back ? past.slice(0, -1) : [...past, design],
      future: back ? [...future, design] : future.slice(0, -1) })
  }
  useEffect(() => {
    if (!pending) return
    if (model.revision !== pending.revision) {
      if (current && JSON.stringify(current.design) === pending.expected) {
        set(null); drawing(null); inform('Applied to model')
      } else fail('Another edit arrived. Check the saved return before you continue.')
      wait(null)
      return
    }
    const timer = window.setTimeout(() => { fail('The model did not confirm this return. Check before retrying.'); wait(null) }, 12000)
    return () => window.clearTimeout(timer)
  }, [model.revision, current, pending])
  function apply() {
    if (blocked || !proposed || !base) return
    try {
      const expected = listStringReturns(proposed.model).find(r => r.id === id)
      if (!expected) throw new Error('Preview did not produce a return.')
      const problem = services.submit(proposed.command, base.replace ? 'Edit string return' : 'Create string return')
      if (problem) return fail(problem)
      wait({ revision: model.revision, expected: JSON.stringify(expected.design) })
    } catch (e) { fail(why(e)) }
  }
  return { id, rows, current, design, draw, drawing, begin, open, patch, change, apply, blocked, proposed, issue,
    prompt: result?.prompt, saving: !!pending, notice, dirty: !clean,
    canUndo: !!active?.past.length && !pending, canRedo: !!active?.future.length && !pending,
    undo: () => move(true), redo: () => move(false) }
}

// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import {
  corridorReturnPlan, newNativeJunctionEdit, resolveJunctions,
  type CorridorDesign, type CorridorSummary,
} from '@permitzip/bim-pack-civil/ui'
import type { CivilDesign } from './civil-session'
import type { ReturnValues } from './native-session'

type Side = 'left' | 'right'
type Junction = NonNullable<CorridorDesign['junction']>

// Only show tangencies when a draft solves. A compound corner has two different setbacks.
export function returnExits(junction?: Junction, d?: CorridorDesign) {
  if (!junction) return null
  try {
    return { left: corridorReturnPlan(junction, 'left', d).exitMm, right: corridorReturnPlan(junction, 'right', d).exitMm }
  } catch { return null }
}

export function connectedSide(roads: readonly CorridorSummary[], id?: string) {
  const side = roads.filter(r => r.design.junction)
  return side.find(r => r.id === id) ?? side.find(r => r.design.junction?.mainId === id) ?? side[0]
}

/** A return belongs to its junction. Reuse the owner's draft, history, revision guard and save acknowledgement. */
export function useKerbSession(s: CivilDesign) {
  const [side, selectSide] = useState<Side>('left')
  const { strips, design, junctions, construction: strings } = s
  const linked = strings.design
  // Undo of a newly applied junction removes its record. Restore the picker until Redo.
  const native = strips.target?.kind === 'junction' && !!strips.junction
  const mode = linked ? 'strings' as const : native ? 'native' as const : !s.native.target && design.junction ? 'corridor' as const : 'create' as const
  const values: ReturnValues | undefined = linked ? { leftRadiusMm: linked.radiusMm, leftReturn: linked.design, rightRadiusMm: linked.radiusMm } : native ? strips.junction : mode === 'corridor' ? design.junction : undefined
  const saving = strings.saving || !!s.saving || s.native.saving
  const readOnly = s.editBlocked || (saving ? 'Applying changes.' : null)
  const issue = s.problem || (linked ? strings.issue : native ? strips.issue : mode === 'corridor' ? s.issue || s.blocked : '')
  const dirty = linked ? strings.dirty : native ? strips.dirty : s.dirty
  const blocked = readOnly || issue || (linked ? strings.blocked : native ? strips.blocked : !values ? 'Choose the two parent roads.' :
    !s.report ? 'Check the road connection.' : !dirty ? 'No changes to apply.' : null)

  function construction(id?: string) {
    const row = strings.rows.find(r => r.id === id)
    const level = s.levelId
    if (id && !row) return s.fail('Select a saved construction return.')
    if (!level) return s.fail('Choose a site level for the return.')
    s.choose(undefined, undefined, () => {
      s.modeTo('Kerb'); selectSide('left')
      if (row) strings.open(row)
      else strings.begin(level)
    })
  }
  function open(id: string) {
    s.openNative('junction', id, 'Horizontal', true)
  }
  function corridor(id: string) {
    const target = s.roads.find(r => r.id === id)
    if (!target) return s.fail('This road is no longer in the model.')
    if (!s.native.target && s.road?.id === id && !s.networkDraft) s.modeTo('Kerb')
    else s.choose(target, undefined, () => s.modeTo('Kerb'))
  }
  function create() {
    // Choosing no target clears the previous selection after any discard prompt.
    s.choose(undefined, undefined, () => s.modeTo('Kerb'))
  }
  function enter() {
    if (s.mode === 'Kerb') return
    if (native || (!s.native.target && design.junction && !s.networkDraft)) return s.modeTo('Kerb')
    const roadId = strips.target?.id
    const linked = junctions.find(j => j.sideRoadId === roadId || j.throughRoadId === roadId)
    const connected = connectedSide(s.roads, s.road?.id)
    const existing = linked ?? junctions[0]
    if (s.native.target && existing) return open(existing.id)
    if (connected) return corridor(connected.id)
    if (junctions[0]) return open(junctions[0].id)
    if (strings.rows[0]) return construction(strings.rows[0].id)
    create()
  }
  function leave() {
    if (native) {
      if (strips.creating) return create()
      return s.modeTo('Horizontal')
    }
    if (!s.native.target && (s.road || design.junction)) return s.modeTo('Junction')
    const first = s.axis.index.byRoad.keys().next().value
    if (!s.roads.length && first) s.openNative('road', first)
    else s.choose(s.roads[0])
  }
  function begin(throughRoadId: string, sideRoadId: string, sideEnd: 'start' | 'end', radiusMm = 6000) {
    if (readOnly) return
    try {
      const seed = newNativeJunctionEdit(s.model, throughRoadId, sideRoadId, sideEnd)
      s.openNative('junction', seed.junctionId, 'Horizontal', { ...seed, leftRadiusMm: radiusMm, rightRadiusMm: radiusMm })
    } catch (e) { s.fail(e instanceof Error ? e.message : 'Check the parent roads.') }
  }
  function connect(sideId: string, mainId: string, stationMm: number, side: Side, radiusMm: number) {
    if (readOnly) return
    const branch = s.roads.find(r => r.id === sideId)
    const main = s.roads.find(r => r.id === mainId)
    if (!main || !branch || mainId === sideId || main.levelId !== branch.levelId)
      return s.fail('Choose two different roads on the same level.')
    if (main.design.junction || branch.design.junction || s.roads.some(r => r.design.junction?.mainId === sideId))
      return s.fail('Choose a through road and an unconnected side road.')
    const junction: Junction = { mainId, stationMm, side, leftRadiusMm: radiusMm, rightRadiusMm: radiusMm }
    try {
      const result = resolveJunctions(s.roads, sideId, { ...branch.design, junction }).get(sideId)
      if (!result) return s.fail('Check the road connection.')
      s.choose(branch, undefined, () => { s.modeTo('Kerb'); s.record(result) })
    } catch (e) { s.fail(e instanceof Error ? e.message : 'Check the connection and radii.') }
  }
  function change(patch: Partial<ReturnValues>) {
    if (readOnly || !values) return
    if (linked) {
      s.reset()
      strings.patch({ radiusMm: patch.leftRadiusMm ?? linked.radiusMm, design: patch.leftReturn })
    } else if (native) { s.reset(); strips.changeReturns(patch) }
    else if (design.junction && !s.blocked) s.change({ junction: { ...design.junction, ...patch } })
  }
  function discard() {
    if (saving) return
    if (linked) { strings.open(strings.current); s.reset() }
    else if (native && !strips.creating) { strips.discard(); s.reset() }
    else if (native || !s.current) create()
    else s.choose(s.current, undefined, () => s.modeTo('Kerb'))
  }
  function apply() {
    if (blocked) return
    if (linked) strings.apply()
    else if (native) strips.apply()
    else s.apply()
  }
  return { side: linked ? 'left' as const : side, selectSide, mode, values, construction, enter, open, corridor, create, leave, begin, connect, change, discard, apply,
    junctions, dirty, blocked, readOnly, issue, saving, notice: linked ? strings.notice : native ? strips.notice : s.notice,
    canUndo: !saving && (linked ? strings.canUndo : native ? strips.canUndo : !!s.past.length),
    canRedo: !saving && (linked ? strings.canRedo : native ? strips.canRedo : !!s.future.length),
    undo: linked ? strings.undo : native ? strips.undo : s.undo, redo: linked ? strings.redo : native ? strips.redo : s.redo }
}

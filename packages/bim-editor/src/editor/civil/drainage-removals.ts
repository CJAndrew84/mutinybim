// SPDX-License-Identifier: Apache-2.0
import { civilExchange, drainageSchedule, readStormDesign, type ExistingStudy, type ChamberTreatment } from '@permitzip/bim-pack-civil/ui'
import type { ModelState } from '@permitzip/bim-kernel'
import type { CivilLayer } from './civil-dock'
import { millLaneDrainageLink } from './mill-lane-drainage-ids'

type Point = { x: number, y: number, z: number }
export type Removal = {
  id: string, kind: string, from: Point, to: Point, diameter?: number,
  abandoned: boolean, treatment?: ChamberTreatment,
}

export function removalRows(study: ExistingStudy, removed: readonly string[], abandoned: readonly string[]): Removal[] {
  const affected = new Set([...removed, ...abandoned])
  const retained = new Set(abandoned)
  const methods = new Map(study.chamberTreatments?.map(t => [t.id, t]))
  const nodes = new Map(study.network.nodes.map(n => [n.id, n]))
  const rows: Removal[] = []
  for (const { id, kind, x, y, rim, invert, diameter } of nodes.values()) {
    if (!affected.has(id)) continue
    rows.push({ id, kind, from: { x, y, z: rim }, to: { x, y, z: invert }, diameter,
      abandoned: retained.has(id), treatment: methods.get(id) })
  }
  for (const p of study.network.pipes) {
    if (!affected.has(p.id)) continue
    const a = nodes.get(p.from), b = nodes.get(p.to)
    if (!a || !b) throw Error('Check the original pipe connections for ' + p.id)
    rows.push({ id: p.id, kind: 'Pipe', diameter: p.diameter, abandoned: retained.has(p.id),
      from: { x: a.x, y: a.y, z: p.us + p.diameter / 2 }, to: { x: b.x, y: b.y, z: p.ds + p.diameter / 2 } })
  }
  return rows
}

export function inPlace(r: Removal) {
  return r.treatment ? r.treatment.method !== 'Excavate' : r.abandoned
}

export function methodText(r: Removal) {
  const access = r.kind === 'Gully' ? 'grating' : 'lid'
  switch (r.treatment?.method) {
    case 'Excavate': return 'Excavate, demolish and backfill'
    case 'Concrete': return 'Remove ' + access + ' and risers. Fill in place with concrete'
    case 'Backfill': return 'Remove ' + access + ' and risers. Fill in place with suitable backfill'
    default: return r.abandoned ? 'Abandon in place' : r.kind === 'Pipe' ? 'Remove original run' : 'Removal method to confirm'
  }
}

export function removalSchedule(rows: readonly Removal[]) {
  return drainageSchedule(rows.map(r => ({
    asset: r.id, kind: r.kind, status: 'Proposed for review', method: methodText(r),
    rimM: r.kind !== 'Pipe' ? r.from.z : undefined, invertM: r.kind !== 'Pipe' ? r.to.z : undefined,
    cutLevelM: r.treatment?.cutLevel, cutDepthFromRimM: r.treatment?.cutLevel === undefined ? undefined : r.from.z - r.treatment.cutLevel,
    surfaceReinstatement: r.treatment?.surface, notes: r.treatment?.note,
  })))
}

/** Use the saved survey, never a replacement chamber's new position. */
export function removalReview(model: ModelState, placement?: CivilLayer['placement']) {
  const design = readStormDesign(model)
  const study = design?.settings.existing
  if (!design || !study || (!design.removals.length && !design.abandoned.length)) return
  const rows = removalRows(study, design.removals, design.abandoned)
  const hide = rows.filter(r => !r.abandoned || !!r.treatment).map(r => r.id)
  const link = millLaneDrainageLink(model.modelId, study.network, hide)
  const mask = study.network.nativeSystemId ? { elementIds: hide } : link ? { link } : undefined
  const { origin } = civilExchange(model).coordinates
  const shift = link ? placement : undefined
  const angle = (shift?.rotationDeg ?? 0) * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  function local(p: Point): Point {
    const x = (p.x - origin.x) * 1000, y = (p.y - origin.y) * 1000
    return { x: c * x - s * y + (shift?.xMm ?? 0), y: s * x + c * y + (shift?.yMm ?? 0),
      z: (p.z - origin.z) * 1000 + (shift?.zMm ?? 0) }
  }
  return { rows, local, mask, inferred: link?.inferred ?? 0 }
}

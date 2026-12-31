// SPDX-License-Identifier: Apache-2.0
import { edgeTarget, type CorridorDesign, type TargetLink, type TemplateTarget } from '@permitzip/bim-pack-civil/ui'

export type Offset = NonNullable<CorridorDesign['offsets']>[number]
export type Side = 'left' | 'right'
export const edgeIndex = (d: CorridorDesign, side: Side) => side === 'left' ? d.template.length - 1 : 0
export const edgeSide = (d: CorridorDesign, index: number) => index === 0 ? 'right' : index === d.template.length - 1 ? 'left' : undefined

export function targetName(d: CorridorDesign, i: number) {
  const side = edgeSide(d, i)
  return side ? edgeTarget(d, side)?.name : d.template[i]?.target?.horizontal
}

export function targetOwner(d: CorridorDesign, path: Offset) {
  return path.pointControl ? edgeIndex(d, path.pointControl) : d.template.findIndex(p => p.target?.horizontal === path.name)
}

export function pointLabel(d: CorridorDesign, index: number) {
  const v = d.template[index]
  const label = v?.offsetMm === 0 ? 'Crown' : index === 0 ? 'Right edge' : index === d.template.length - 1 ? 'Left edge' : 'Interior'
  return (index + 1) + ' · ' + label + ' · ' + ((v?.offsetMm ?? 0) / 1000).toFixed(3) + ' m'
}

/** Targets live on the vertex so inserting an adjacent point cannot retarget an edit. */
export function setTarget(d: CorridorDesign, index: number, next: TemplateTarget): Partial<CorridorDesign> {
  const template = d.template.map((p, i) => {
    if (index !== i) return p
    const { target: _, ...base } = p
    const target = {
      ...(next.horizontal ? { horizontal: next.horizontal } : {}),
      ...(next.vertical ? { vertical: next.vertical } : {}),
      ...(next.horizontalSource ? { horizontalSource: next.horizontalSource } : {}),
      ...(next.verticalSource ? { verticalSource: next.verticalSource } : {}),
    }
    return Object.keys(target).length ? { ...base, target } : base
  })
  const side = edgeSide(d, index)
  if (!side || !d.offsets?.some(o => o.pointControl === side)) return { template }
  // Normalise only the edited legacy edge. Other old links stay untouched.
  const offsets = d.offsets.map(o => {
    if (o.pointControl !== side) return o
    const { pointControl: _, ...guide } = o
    return guide
  })
  return { template, offsets }
}

export function bindOffset(d: CorridorDesign, index: number, name?: string, source?: TargetLink) {
  const target = d.template[index]?.target
  return setTarget(d, index, { horizontal: name, horizontalSource: source,
    vertical: target?.vertical, verticalSource: target?.verticalSource })
}

export function edgeName(d: CorridorDesign, side: Side) {
  const link = d.template[edgeIndex(d, side)]?.target?.horizontalSource
  if (link) return d.targetSources?.find(item => item.id === link.id && item.kind === link.kind)?.name ?? link.id
  return edgeTarget(d, side)?.name
}

/** Seed the pre-flare widths. Copying the generated edges would widen the junction twice. */
export function createOffset(d: CorridorDesign, index: number, end: number) {
  const side = edgeSide(d, index)
  const label = side === 'left' ? 'Left pavement' : side === 'right' ? 'Right pavement' : 'Vertex ' + (index + 1)
  let name = label, count = 1
  while (d.offsets?.some(o => o.name.toLowerCase() === name.toLowerCase())) name = label + ' ' + ++count
  const offset = d.template[index]?.offsetMm ?? 0
  const original = Math.abs((offset > 0 ? d.template.at(-1) : d.template[0])?.offsetMm ?? 0)
  const controls = offset && original && d.widths?.length ? d.widths.map(w => ({
    stationMm: Math.min(end, w.stationMm), offsetMm: offset / original * (offset > 0 ? w.leftMm : w.rightMm),
  })) : [{ stationMm: d.startStationMm, offsetMm: offset }]
  const path = { name, controls }
  return { name, patch: { ...bindOffset(d, index, name), offsets: [...d.offsets ?? [], path] } }
}

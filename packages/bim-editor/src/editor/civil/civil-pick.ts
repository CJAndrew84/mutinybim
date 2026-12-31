// SPDX-License-Identifier: Apache-2.0
import type { CivilSession, Mode } from './civil-session'

type Kind = 'assembly' | 'asset' | 'offset' | 'network'
export interface CivilPick { kind: Kind; id: string; stationMm?: number }

/** Read the original feature before the plan captures the pointer for panning. */
export function planFeature(target: EventTarget | null): CivilPick | undefined {
  if (!(target instanceof Element)) return
  const node = target.closest<SVGElement>('[data-feature]')
  if (!node) return
  const { feature: kind, objectId: id, station } = node.dataset
  if (!id || (kind !== 'assembly' && kind !== 'asset' && kind !== 'offset' && kind !== 'network')) return
  return { kind, id, ...(station ? { stationMm: Number(station) } : {}) }
}

/** Browser rows and plan geometry share selection, stationing and inspector routing. */
export function pickCivilObject(s: CivilSession, show: (mode: Mode) => void, pick: CivilPick) {
  const { kind, id, stationMm } = pick
  if (kind === 'network') {
    if (s.networkDraft || !s.networks.some(n => n.id === id)) return
    show('Networks')
    s.selectNetwork(id)
    return
  }
  if (kind === 'offset') {
    const path = s.strings.find(o => o.name === id)
    if (!path) return
    show(path.kind === 'return' ? 'Kerb' : 'Offsets')
    if (path.kind === 'return') s.kerb.selectSide(path.name.startsWith('Right') ? 'right' : 'left')
    s.selectOffset(path.name)
    s.seek(path.kind === 'return' ? s.design.startStationMm + (s.design.tie?.setbackMm ?? 0) : path.points[0]?.stationMm ?? s.stationMm)
    return
  }
  const item = (kind === 'assembly' ? s.design.assemblies : s.design.assets)?.find(p => p.id === id)
  if (!item) return
  show(kind === 'assembly' ? 'Library' : 'Assets')
  s.selectOffset(kind + '/' + id)
  s.seek(stationMm ?? item.stationMm)
}

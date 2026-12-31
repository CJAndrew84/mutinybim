// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from '@permitzip/bim-kernel'
import {
  buildCorridor, kerbReturnPlan, corridorHit, corridorKerbAt, kerbAssemblyAt, stringPoints, corridorReturnPlan, corridorReturnProfile, nativeReturnEdges,
  offsetAlignments, type KerbReturnDesign, type NativeReturnPath,
} from '@permitzip/bim-pack-civil/ui'
import type { CivilSession } from './civil-session'

export type Side = 'left' | 'right'
export const sides = ['left', 'right'] as const
export const sideName = { left: 'Left', right: 'Right' }
export const other = (side: Side): Side => side === 'left' ? 'right' : 'left'
export interface EdgePoint extends Vec2 { readonly stationMm: number }
export interface ReturnEdge {
  id: string; roadId: string; name: string; run?: number; side: Side; native: boolean; points: readonly EdgePoint[]
}
export interface KerbView {
  name?: string; side: Side; throughStationMm: number; sideStationMm: number; lengthMm: number; turnDeg: number
  points: readonly (EdgePoint & { z: number })[]
  strips: NativeReturnPath['strips']
  entryStrips?: NativeReturnPath['strips']
  exitStrips?: NativeReturnPath['strips']
}
export function returnValues(s: CivilSession, side: Side) {
  const v = s.kerb.values
  return side === 'left' ? { radius: v?.leftRadiusMm, design: v?.leftReturn } : { radius: v?.rightRadiusMm, design: v?.rightReturn }
}
export function nativePair(s: CivilSession) {
  const preview = s.strips.proposed
  return s.kerb.mode === 'native' && preview && 'returns' in preview ? preview : null
}
export function kerbView(s: CivilSession, side: Side): KerbView | null {
  const linked = s.construction.design, shape = s.construction.proposed?.geometry
  if (linked) {
    if (side !== 'left' || !shape) return null
    const section = (t: number): KerbView['strips'] => {
      const a = kerbAssemblyAt(linked.design, t, linked)
      return [{ use: 'curb', widthMm: a.kerbWidthMm, innerRiseMm: a.upstandMm, riseMm: 0, depthMm: a.depthMm },
        ...(a.footwayWidthMm ? [{ use: 'sidewalk' as const, widthMm: a.footwayWidthMm, innerRiseMm: a.upstandMm, riseMm: 0, depthMm: a.depthMm }] : [])]
    }
    return { side, name: linked.name, lengthMm: shape.lengthMm, turnDeg: shape.turnDeg,
      throughStationMm: shape.entryMm, sideStationMm: shape.exitMm, points: shape.points,
      entryStrips: section(0), strips: section(.5), exitStrips: section(1) }
  }
  const native = nativePair(s)
  if (native) return { ...native.returns[side], side }
  const j = s.design.junction, tie = s.design.tie
  if (s.kerb.mode !== 'corridor' || !j || !s.report || !tie) return null
  const line = s.strings.find(p => p.kind === 'return' && p.name === sideName[side] + ' kerb return')
  const start = line?.points[0], finish = line?.points.at(-1)
  if (!start || !finish) return null
  const curve = corridorReturnPlan(j, side, s.design)
  const sign = side === 'left' ? 1 : -1
  // The parent strings contain exact tie points, with local chainage starting on the through edge.
  const end = curve.pointAt(curve.lengthMm)
  const theta = Math.atan2(finish.y - start.y, finish.x - start.x) - sign * Math.atan2(end.y, end.x)
  const c = Math.cos(theta), u = Math.sin(theta)
  const points = corridorReturnProfile(s.design, s.report, side).map(({ stationMm, elevationMm }) => {
    const { x, y } = curve.pointAt(stationMm)
    return { x: start.x + c * x - sign * u * y, y: start.y + u * x + sign * c * y, z: elevationMm, stationMm }
  })
  const main = s.roads.find(r => r.id === j.mainId)
  const section = (t: number): KerbView['strips'] => {
    const kerb = corridorKerbAt(s.design, side, t)
    return kerb ? [{ use: 'curb', widthMm: kerb.kerbWidthMm, innerRiseMm: kerb.upstandMm, riseMm: 0, depthMm: kerb.depthMm }] : []
  }
  return {
    side, points, lengthMm: curve.lengthMm, turnDeg: curve.turn * 180 / Math.PI,
    sideStationMm: s.design.startStationMm + tie.setbackMm + curve.exitMm,
    throughStationMm: main ? corridorHit(main.design.alignment, start, main.design.startStationMm).stationMm : j.stationMm,
    entryStrips: section(0), strips: section(.5), exitStrips: section(1),
  }
}

/** Clip the two approach strings at the same stations used to generate the mouth. */
function clip(points: readonly EdgePoint[], low: number, high: number) {
  const out: EdgePoint[] = []
  for (const [i, pt] of points.entries()) {
    const prev = points[i - 1]
    if (prev) for (const s of [low, high]) if (prev.stationMm < s && pt.stationMm > s) {
      const f = (s - prev.stationMm) / (pt.stationMm - prev.stationMm)
      out.push({ x: prev.x + f * (pt.x - prev.x), y: prev.y + f * (pt.y - prev.y), stationMm: s })
    }
    if (pt.stationMm >= low && pt.stationMm <= high) out.push(pt)
  }
  return out
}
export function kerbEdges(s: CivilSession): ReturnEdge[] {
  const pair = nativePair(s)
  const edges: ReturnEdge[] = []
  const pieces = new Map<string, number>()
  const insert = (roadId: string, name: string, side: Side, native: boolean, points: readonly EdgePoint[]) => {
    if (points.length < 2) return
    const key = (native ? 'n/' : 'c/') + side + '/' + roadId
    const n = (pieces.get(key) ?? 0) + 1
    pieces.set(key, n)
    edges.push({ id: String(edges.length), roadId, name, side, native, points, run: n === 1 ? undefined : n })
  }
  if (s.kerb.mode !== 'corridor') for (const e of nativeReturnEdges(s.model, pair ? sides.flatMap(t => [pair.returns[t].throughStationMm, pair.returns[t].sideStationMm]) : undefined)) {
    const { roadId, name, side, points } = e
    if (pair) {
      const { report: r, returns } = pair
      if (roadId !== r.throughRoadId && roadId !== r.sideRoadId) continue
      if (roadId === r.throughRoadId && side === returns.left.throughSide) {
        const a = returns.left.throughStationMm, b = returns.right.throughStationMm
        insert(roadId, name, side, true, clip(points, -Infinity, Math.min(a, b)))
        insert(roadId, name, side, true, clip(points, Math.max(a, b), Infinity))
        continue
      }
      if (roadId === r.sideRoadId) {
        const end = r.sideEnd === 'end'
        const at = returns[end ? side : other(side)].sideStationMm
        insert(roadId, name, side, true, end ? clip(points, -Infinity, at) : clip(points, at, Infinity))
        continue
      }
    }
    insert(roadId, name, side, true, points)
  }
  if (s.kerb.mode !== 'native') for (const road of s.roads) {
    const current = road.id === s.road?.id
    const edited = s.kerb.mode === 'corridor'
    if (edited && !current && road.id !== s.design.junction?.mainId) continue
    const d = edited && current ? s.design : edited ? s.otherDesigns[s.others.indexOf(road)] ?? road.design : road.design
    const strings = edited && current ? s.strings : offsetAlignments(d, buildCorridor(d))
    for (const path of strings) if (path.kind === 'edge')
      insert(road.id, d.name, path.pointControl ?? (path.name.startsWith('Left') ? 'left' : 'right'), false, path.points)
  }
  const custom = s.construction.design
  if (custom) for (const key of ['entry', 'exit'] as const) {
    const arm = custom[key]
    const side = key === 'entry' ? 'left' : 'right'
    try {
      const samples = stringPoints(arm)
      edges.push({ id: key, name: arm.name, roadId: key, native: false, side, points: samples })
    } catch { /* While drawing, vertices are visible even without a valid segment. */ }
  }
  return edges
}
export function editSide(s: CivilSession, side: Side, radius: number, design?: KerbReturnDesign) {
  s.kerb.change(side === 'left' ? { leftRadiusMm: radius, leftReturn: design } : { rightRadiusMm: radius, rightReturn: design })
}

/** Signed tangent motion per millimetre of radius change, with the second
 * radius (if any) held fixed. Both setbacks are linear in the radii for
 * fixed deflection and split. Use the shared solver to obtain the weights. */
export function returnGrip(curve: KerbView, radius: number, design: KerbReturnDesign | undefined, exit: boolean) {
  const start = curve.points[0], end = curve.points.at(-1), mid = curve.points[Math.floor(curve.points.length / 2)]
  if (!start || !end || !mid) return null
  const dx = end.x - start.x, dy = end.y - start.y
  const hand = (mid.x - start.x) * dy - (mid.y - start.y) * dx > 0 ? 1 : -1
  const turn = curve.turnDeg * Math.PI / 180
  const path = kerbReturnPlan(radius, turn, design)
  const local = path.pointAt(path.lengthMm)
  const heading = Math.atan2(dy, dx) - hand * Math.atan2(local.y, local.x) + (exit ? hand * turn : Math.PI)
  const exitRadius = exit ? design?.exitRadiusMm : undefined
  const separate = exitRadius !== undefined
  const changed = separate
    ? kerbReturnPlan(radius, turn, { ...design, exitRadiusMm: exitRadius + 1000 })
    : kerbReturnPlan(radius + 1000, turn, design)
  const factor = (exit ? changed.exitMm - path.exitMm : changed.entryMm - path.entryMm) / 1000
  if (!(factor > 1e-8)) return null
  const original = exitRadius ?? radius
  return {
    anchor: exit ? end : start, separate, original,
    moved(delta: Vec2) {
      const x = Math.cos(heading), y = Math.sin(heading)
      const mm = Math.max(100, Math.min(1e6, Math.round(original + (delta.x * x + delta.y * y) / factor)))
      return { mm, x: (mm - original) * factor * x, y: (mm - original) * factor * y }
    },
  }
}

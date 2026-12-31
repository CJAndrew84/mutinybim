// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from '@permitzip/bim-kernel'
import { assemblyGeometry, buildCorridor, kerbStrips, corridorHit, corridorPieces, pointAlong, type CorridorDesign, type CorridorReport } from '@permitzip/bim-pack-civil/ui'

export interface Size { width: number; height: number }
export interface View extends Vec2 { scale: number }
export type Road = ReturnType<typeof planRoad>
export type PlanTool = 'Select' | 'Draw' | 'Extend' | 'Split' | 'Pan'
export const metres = (mm: number) => Number((mm / 1000).toFixed(3)).toString()
export const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)
export const coords = (p: Vec2) => p.x + ',' + p.y

/** Use the same analytic path for drawing, picking, splitting and reporting chainage. */
export function planRoad(design: CorridorDesign, report: CorridorReport | null = buildCorridor(design)) {
  const pieces = corridorPieces(design.alignment)
  const first = pieces[0]?.from
  if (!first) throw new Error('Choose a valid alignment.')
  const stations = [design.startStationMm]
  let end = design.startStationMm
  const segments = pieces.map(p => {
    end += p.lengthMm
    stations.push(end)
    if (p.kind === 'spiral') {
      const n = Math.max(6, Math.min(2048, Math.ceil(p.lengthMm / Math.sqrt(4 * p.radiusMm))))
      return Array.from({ length: n }, (_, i) => 'L' + coords(pointAlong(p, p.lengthMm * (i + 1) / n).point)).join('')
    }
    const command = p.kind === 'line' ? 'L' :
      'A' + p.radiusMm + ' ' + p.radiusMm + ' 0 ' + (Math.abs(p.sweep) > Math.PI ? 1 : 0) + ' ' + (p.sweep > 0 ? 1 : 0) + ' '
    return command + coords(p.to)
  })
  const nodes = [first, ...pieces.map(p => p.to)]
  const sections = report?.sections ?? []
  const outline = [
    ...sections.flatMap(s => s.points.slice(0, 1)),
    ...sections.flatMap(s => s.points.slice(-1)).reverse(),
  ]
  return {
    design, nodes, stations, end, pieces, segments, sections, outline, name: design.name,
    start: design.startStationMm, d: 'M' + coords(first) + segments.join(''),
    assemblyLimits: report && design.assemblies?.length ? assemblyGeometry(design, report).flatMap(a => a.outline) : [],
    boundary: outline.map(coords).join(' '),
    // Use the actual loft sections, including the back of kerb, breaks and tapers.
    kerbs: report && design.kerb ? kerbStrips(design, report).map(strip => {
      const a = strip.sections.flatMap(row => row.points.slice(0, 1))
      const b = strip.sections.flatMap(row => row.points.slice(-1)).reverse()
      return 'M' + [...a, ...b].map(coords).join('L') + 'Z'
    }) : [],
  }
}

export function planPosition(road: Road, stationMm: number) {
  const index = road.stations.findIndex(s => s >= stationMm)
  const i = index < 0 ? road.pieces.length - 1 : Math.max(0, index - 1)
  const piece = road.pieces[i]
  return piece && pointAlong(piece, stationMm - (road.stations[i] ?? road.start))
}

export function planHit(road: Road, cursor: Vec2) {
  const hit = corridorHit(road.design.alignment, cursor, road.start)
  const next = road.stations.findIndex(station => station > hit.stationMm)
  const index = next < 0 ? road.nodes.length - 2 : next - 1
  return { ...hit, index, distanceMm: hit.stationMm - (road.stations[index] ?? road.start) }
}

export function fitRoads(roads: readonly Road[], { width, height }: Size, bounds?: Size & Vec2): View {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const { outline, nodes, assemblyLimits } of roads) {
    for (const points of [outline, nodes, assemblyLimits]) for (const { x, y } of points) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
  }
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    x0 = Math.min(x0, bounds.x)
    y0 = Math.min(y0, bounds.y)
    x1 = Math.max(x1, bounds.x + bounds.width)
    y1 = Math.max(y1, bounds.y + bounds.height)
  }
  if (!Number.isFinite(x0 + x1 + y0 + y1)) return { x: 0, y: 0, scale: 0.001 }
  const sx = Math.max(width * 0.6, width - 114) / Math.max(x1 - x0, 1000)
  const sy = Math.max(height * 0.6, height - 76) / Math.max(y1 - y0, 1000)
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale: Math.max(1e-10, Math.min(sx, sy)) }
}

export function planFrame(view: View, size: Size) {
  const { scale } = view
  const cx = size.width / 2, cy = size.height / 2
  const screen = (p: Vec2) => ({ x: cx + (p.x - view.x) * scale, y: cy - (p.y - view.y) * scale })
  const world = (p: Vec2) => ({ x: view.x + (p.x - cx) / scale, y: view.y - (p.y - cy) / scale })
  const zoom = (factor: number, centre: Vec2 = { x: cx, y: cy }) => {
    const next = Math.min(12, Math.max(1e-10, scale * factor))
    const anchor = world(centre)
    return { x: anchor.x - (centre.x - cx) / next, y: anchor.y + (centre.y - cy) / next, scale: next }
  }
  const transform = 'translate(' + cx + ' ' + cy + ') scale(' + scale + ' ' + -scale + ') translate(' + -view.x + ' ' + -view.y + ')'
  return { ...size, ...view, screen, world, zoom, transform }
}
export type Frame = ReturnType<typeof planFrame>

/** Metric scale with a 1/2/5 progression. */
export function gridPitch(mm: number) {
  const power = Math.pow(10, Math.floor(Math.log10(mm)))
  const base = mm / power
  return power * (base < 1.5 ? 1 : base < 3.5 ? 2 : base < 7.5 ? 5 : 10)
}

export function closestNode(nodes: readonly Vec2[], p: Vec2, tolerance: number) {
  let index = -1
  nodes.forEach((node, i) => {
    const d = distance(node, p)
    if (d < tolerance) { tolerance = d; index = i }
  })
  return index
}

export function snapPoint(input: Vec2, snap: string, candidates: readonly Vec2[], tolerance: number) {
  if (snap === 'nodes') {
    const target = candidates[closestNode(candidates, input, tolerance)]
    if (target) return target
  }
  const step = Number(snap) || 1
  return { x: Math.round(input.x / step) * step, y: Math.round(input.y / step) * step }
}

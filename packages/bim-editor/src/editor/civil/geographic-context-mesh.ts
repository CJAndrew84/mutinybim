// SPDX-License-Identifier: Apache-2.0
import { ShapeUtils, Vector2 } from 'three'
import type { GeographicBuilding, GeographicStudy } from '@permitzip/bim-pack-civil/ui'
import { fitMap, mapHeight, mapWidth, tileSize, visibleTiles, worldPixel, type MapView } from './geographic-map'

/** Non-indexed review geometry in the native viewer's east, up, south convention.
 * Keep full buildings or omit them, so a triangle budget never cuts through a roof. */
export function buildingMesh(buildings: readonly GeographicBuilding[], maxTriangles = 90_000) {
  const budget = Number.isFinite(maxTriangles) ? Math.max(0, Math.min(90_000, Math.floor(maxTriangles))) : 0
  const positions: number[] = [], colors: number[] = []
  let count = 0
  for (const b of buildings) {
    if (positions.length >= budget * 9) break
    const bottom = b.ground, top = bottom + b.height
    if (!Number.isFinite(bottom) || !Number.isFinite(top) || top <= bottom || !b.rings.length) continue
    if (b.rings.reduce((sum, ring) => sum + ring.length, 0) > 4096) continue
    const rings = b.rings.map((ring, index) => {
      const points = ring.map(([x, y]) => new Vector2(x, y))
      if (points.length > 1 && points[0]!.equals(points.at(-1)!)) points.pop()
      if (ShapeUtils.isClockWise(points) !== (index > 0)) points.reverse()
      return points
    })
    if (rings.some(r => r.length < 3 || !r.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) || !ShapeUtils.area(r))) continue
    const faces = ShapeUtils.triangulateShape(rings[0]!, rings.slice(1))
    const flat = rings.flat()
    if (!faces.length) continue
    if (positions.length / 9 + faces.length + 2 * flat.length > budget) break
    for (const face of faces) {
      for (const index of face) {
        const p = flat[index]!
        positions.push(p.x, top, -p.y)
        colors.push(.85, .78, .66)
      }
    }
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!, b = ring[(i + 1) % ring.length]!
        const dx = b.x - a.x, dy = b.y - a.y
        const shade = .63 + .16 * (dx - dy) / (Math.hypot(dx, dy) || 1)
        positions.push(a.x, bottom, -a.y, b.x, bottom, -b.y, b.x, top, -b.y,
          a.x, bottom, -a.y, b.x, top, -b.y, a.x, top, -a.y)
        for (let k = 0; k < 6; k++) colors.push(shade, shade * .96, shade * .89)
      }
    }
    count++
  }
  return { positions: Float32Array.from(positions), colors: Float32Array.from(colors), count, truncated: count < buildings.length }
}

export interface TerrainTile {
  z: number
  col: number
  row: number
  positions: Float32Array
  uv: Float32Array
}

type Vertex = [x: number, y: number, height: number]

/** Clip a triangle at a tile edge in model space. Interpolating height here
 * preserves the same terrain plane either side of the seam. */
function clip(points: Vertex[], axis: 0 | 1, edge: number, sign: 1 | -1): Vertex[] {
  if (!points.length) return points
  const out: Vertex[] = []
  let a = points.at(-1)!
  for (const b of points) {
    const previous = sign * (a[axis] - edge), next = sign * (b[axis] - edge)
    if (previous * next < 0) {
      const t = previous / (previous - next)
      const p: Vertex = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]
      p[axis] = edge
      out.push(p)
    }
    if (next >= 0) out.push(b)
    a = b
  }
  return out
}

/** At most twelve visible tile meshes. Each is clipped to the supplied viewport
 * and terrain, using the same sampling stride and diagonal as its host view.
 * UVs assume the default Three texture flipY. No fetching or model writes. */
export function terrainTiles(study: GeographicStudy, view?: MapView, maxSide = 120, diagonal: 'sw-ne' | 'se-nw' = 'sw-ne'): TerrainTile[] {
  const { g, p } = study
  const east = g.minX + (g.w - 1) * g.step, north = g.minY + (g.h - 1) * g.step
  const { x, y, z } = view ?? fitMap(p.ll([g.minX, north]), p.ll([east, g.minY]))
  if (!Number.isInteger(z) || z < 0 || z > 19 || !Number.isFinite(x) || !Number.isFinite(y)) return []
  const scale = tileSize * 2 ** z
  if (x < 0 || x > scale || y < 0 || y > scale) return []
  const ll = (u: number, v: number): [number, number] => [
    Math.atan(Math.sinh(Math.PI * (1 - 2 * v / scale))) * 180 / Math.PI, u / scale * 360 - 180,
  ]
  const stride = Math.max(1, Math.ceil(Math.max(g.w, g.h) / Math.max(1, Math.min(160, maxSide))))
  const vertex = (i: number, j: number): Vertex => [g.minX + i * g.step, g.minY + j * g.step, g.z[j * g.w + i]!]
  const tiles: TerrainTile[] = []
  for (const { col, row } of visibleTiles({ x, y, z })) {
    const left = col * tileSize, top = row * tileSize
    const [west, high] = p.xy(ll(Math.max(left, x - mapWidth / 2), Math.max(top, y - mapHeight / 2)))
    const [right, south] = p.xy(ll(Math.min(left + tileSize, x + mapWidth / 2), Math.min(top + tileSize, y + mapHeight / 2)))
    if (west >= east || right <= g.minX || south >= north || high <= g.minY) continue
    const positions: number[] = [], uv: number[] = []
    const push = (v: Vertex) => {
      const [u, w] = worldPixel(...p.ll([v[0], v[1]]), z)
      positions.push(v[0], v[2], -v[1])
      uv.push(Math.max(0, Math.min(1, (u - left) / tileSize)), Math.max(0, Math.min(1, 1 - (w - top) / tileSize)))
    }
    const triangle = (a: Vertex, b: Vertex, c: Vertex, inside: boolean) => {
      if (inside) { push(a); push(b); push(c); return }
      const piece = clip(clip(clip(clip([a, b, c], 0, west, 1), 0, right, -1), 1, south, 1), 1, high, -1)
      for (let k = 2; k < piece.length; k++) { push(piece[0]!); push(piece[k - 1]!); push(piece[k]!) }
    }
    const first = (value: number, origin: number) => Math.max(0, Math.floor((value - origin) / (g.step * stride)) * stride)
    for (let j = first(south, g.minY); j < g.h - 1 && g.minY + j * g.step < high; j += stride) {
      for (let i = first(west, g.minX); i < g.w - 1 && g.minX + i * g.step < right; i += stride) {
        const i2 = Math.min(g.w - 1, i + stride), j2 = Math.min(g.h - 1, j + stride)
        const a = vertex(i, j), b = vertex(i2, j), c = vertex(i2, j2), d = vertex(i, j2)
        const inside = a[0] >= west && a[1] >= south && c[0] <= right && c[1] <= high
        if (diagonal === 'sw-ne') { triangle(a, b, c, inside); triangle(a, c, d, inside) }
        else { triangle(a, b, d, inside); triangle(b, c, d, inside) }
      }
    }
    if (positions.length) tiles.push({ col, row, z, positions: Float32Array.from(positions), uv: Float32Array.from(uv) })
  }
  return tiles
}

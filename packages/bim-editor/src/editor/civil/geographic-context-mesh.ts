// SPDX-License-Identifier: Apache-2.0
import { ShapeUtils, Vector2 } from 'three'
import type { GeographicBuilding, GeographicStudy } from '@permitzip/bim-pack-civil/ui'
import { fitMap, mapHeight, mapWidth, tileSize, visibleTiles, worldPixel, type MapView } from './geographic-map'

type Diagonal = 'sw-ne' | 'se-nw'
type Terrain = { g: Pick<GeographicStudy['g'], 'w' | 'h' | 'step' | 'minX' | 'minY' | 'z'> }
function at<T>(items: ArrayLike<T>, index: number): T {
  const value = items[index]
  if (value === undefined) throw Error('Missing terrain or building vertex at index ' + index)
  return value
}

function terrainStride(g: Terrain['g'], maxSide: number) {
  return Math.max(1, Math.ceil(Math.max(g.w, g.h) / Math.max(1, Math.min(160, maxSide))))
}

/** The rendered terrain is a decimated triangle mesh. Sampling the original
 * grid here can put whole buildings underground in the strategic rail view.
 * Use the exact drape plane at each wall foot, including short edge cells. */
function terrainHeight(g: Terrain['g'], stride: number, diagonal: Diagonal, point: Vector2) {
  const u = (point.x - g.minX) / g.step, v = (point.y - g.minY) / g.step
  if (u < 0 || v < 0 || u > g.w - 1 || v > g.h - 1) return NaN
  const i = Math.floor(Math.min(u, g.w - 2) / stride) * stride
  const j = Math.floor(Math.min(v, g.h - 2) / stride) * stride
  const right = Math.min(g.w - 1, i + stride), north = Math.min(g.h - 1, j + stride)
  const x = (u - i) / (right - i), y = (v - j) / (north - j)
  const a = at(g.z, j * g.w + i), b = at(g.z, j * g.w + right)
  const c = at(g.z, north * g.w + right), d = at(g.z, north * g.w + i)
  if (diagonal === 'sw-ne') return x >= y
    ? a + (b - a) * x + (c - b) * y
    : a + (c - d) * x + (d - a) * y
  return x + y <= 1
    ? a + (b - a) * x + (d - a) * y
    : c + (d - c) * (1 - x) + (b - c) * (1 - y)
}

// Colour denotes broad OSM use, never surveyed materials.
function buildingTint(kind: string | undefined): [number, number, number] {
  switch (kind) {
    case 'house': case 'residential': case 'detached': case 'semidetached_house': case 'terrace': case 'apartments':
      return [.77, .48, .35]
    case 'industrial': case 'warehouse': case 'factory': case 'manufacture':
      return [.38, .5, .64]
    case 'commercial': case 'retail': case 'office': case 'supermarket':
      return [.34, .61, .58]
    case 'school': case 'college': case 'university': case 'hospital': case 'public': case 'civic':
      return [.61, .48, .7]
    default: return [.78, .69, .54]
  }
}

type Corner = [east: number, up: number, south: number]
type RoofFacet = [a: Corner, b: Corner, c: Corner, shade: number]
const corner = (p: Vector2, h: number): Corner => [p.x, h, -p.y]

/** Interpret only explicit roof shapes with a known rise. Four nearly
 * perpendicular sides give a defensible ridge parallel to the long side.
 * Complex footprints and courtyards retain their triangulated flat roofs. */
function pitchedRoof(rings: Vector2[][], shape: string | undefined, eaves: number, peak: number): RoofFacet[] | undefined {
  const ring = rings[0]
  if (rings.length !== 1 || !ring || ring.length !== 4 || eaves >= peak ||
      (shape !== 'gabled' && shape !== 'hipped' && shape !== 'pyramidal')) return
  const sides = ring.map((p, i) => at(ring, (i + 1) % 4).clone().sub(p))
  if (sides.some((p, i) => {
    const q = at(sides, (i + 1) % 4)
    return p.cross(q) <= 0 || Math.abs(p.dot(q)) > .1 * p.length() * q.length()
  })) return
  const start = at(sides, 0).length() > at(sides, 1).length() ? 1 : 0
  const a = at(ring, start), b = at(ring, start + 1), c = at(ring, start + 2), d = at(ring, (start + 3) % 4)
  const A = corner(a, eaves), B = corner(b, eaves), C = corner(c, eaves), D = corner(d, eaves)
  const near = a.clone().lerp(b, .5), far = c.clone().lerp(d, .5)
  const inset = shape === 'hipped' ? (a.distanceTo(b) + c.distanceTo(d)) / (4 * near.distanceTo(far)) : 0
  if (shape === 'pyramidal' || inset >= .5) {
    const tip = corner(near.lerp(far, .5), peak)
    return [[A, B, tip, .76], [B, C, tip, .92], [C, D, tip, 1], [D, A, tip, .62]]
  }
  const p = corner(near.clone().lerp(far, inset), peak), q = corner(far.lerp(near, inset), peak)
  return [[A, B, p, .72], [B, C, q, 1], [B, q, p, 1], [C, D, q, .87], [D, A, p, .63], [D, p, q, .63]]
}

/** Non-indexed review geometry in the native viewer's east, up, south convention.
 * Keep full buildings or omit them, so a triangle budget never cuts through a roof. */
export function buildingMesh(buildings: readonly GeographicBuilding[], maxTriangles = 90_000, terrain?: Terrain,
  maxSide = 120, diagonal: Diagonal = 'sw-ne') {
  const budget = Number.isFinite(maxTriangles) ? Math.max(0, Math.min(90_000, Math.floor(maxTriangles))) : 0
  const stride = terrain ? terrainStride(terrain.g, maxSide) : 1
  const positions: number[] = [], colors: number[] = []
  let count = 0
  for (const b of buildings) {
    if (positions.length >= budget * 9) break
    if (!Number.isFinite(b.ground) || !Number.isFinite(b.height) || b.height <= 0 || !b.rings.length) continue
    if (b.rings.reduce((sum, ring) => sum + ring.length, 0) > 4096) continue
    const rings = b.rings.map((ring, index) => {
      const points = ring.map(([x, y]) => new Vector2(x, y))
      if (points.length > 1 && at(points, 0).equals(at(points, points.length - 1))) points.pop()
      if (ShapeUtils.isClockWise(points) !== (index > 0)) points.reverse()
      return points
    })
    if (rings.some(r => r.length < 3 || !r.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) || !ShapeUtils.area(r))) continue
    const faces = ShapeUtils.triangulateShape(at(rings, 0), rings.slice(1))
    const flat = rings.flat()
    if (!faces.length) continue
    const feet = flat.map(p => terrain ? terrainHeight(terrain.g, stride, diagonal, p) : b.ground)
    // Display height is relative to the highest wall foot. The original
    // ground value stays in the source record. A raised part has a soffit.
    const base = Math.max(...feet), peak = base + b.height
    if (!Number.isFinite(peak)) continue
    const raised = b.minHeight && b.minHeight > 0 && b.minHeight < b.height ? b.minHeight : 0
    if (raised) feet.fill(base + raised)
    const rise = b.roofHeight && b.roofHeight > 0 && b.roofHeight < b.height - raised ? b.roofHeight : 0
    const roof = pitchedRoof(rings, b.roofShape, peak - rise, peak)
    const top = roof ? peak - rise : peak
    const needed = (roof?.length ?? faces.length) + 2 * flat.length + (raised ? faces.length : 0)
    if (positions.length / 9 + needed > budget) break
    const [red, green, blue] = buildingTint(b.kind)
    const tint = (shade: number) => colors.push(red * shade, green * shade, blue * shade)
    if (roof) {
      for (const [a, b, c, shade] of roof) {
        positions.push(...a, ...b, ...c)
        for (let i = 0; i < 3; i++) tint(shade)
      }
    } else for (const face of faces) for (const index of face) {
      const p = at(flat, index)
      positions.push(p.x, top, -p.y)
      tint(1)
    }
    if (raised) for (const face of faces) for (const index of face.slice().reverse()) {
      const p = at(flat, index)
      positions.push(p.x, base + raised, -p.y)
      tint(.45)
    }
    let offset = 0
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = at(ring, i), b = at(ring, (i + 1) % ring.length)
        const baseA = at(feet, offset + i), baseB = at(feet, offset + (i + 1) % ring.length)
        const dx = b.x - a.x, dy = b.y - a.y
        const shade = .63 + .16 * (dx - dy) / (Math.hypot(dx, dy) || 1)
        positions.push(a.x, baseA, -a.y, b.x, baseB, -b.y, b.x, top, -b.y,
          a.x, baseA, -a.y, b.x, top, -b.y, a.x, top, -a.y)
        for (let k = 0; k < 6; k++) tint(shade)
      }
      offset += ring.length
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
  let a = at(points, points.length - 1)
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
export function terrainTiles(study: GeographicStudy, view?: MapView, maxSide = 120, diagonal: Diagonal = 'sw-ne'): TerrainTile[] {
  const { g, p } = study
  const east = g.minX + (g.w - 1) * g.step, north = g.minY + (g.h - 1) * g.step
  const { x, y, z } = view ?? fitMap(p.ll([g.minX, north]), p.ll([east, g.minY]))
  if (!Number.isInteger(z) || z < 0 || z > 19 || !Number.isFinite(x) || !Number.isFinite(y)) return []
  const scale = tileSize * 2 ** z
  if (x < 0 || x > scale || y < 0 || y > scale) return []
  const ll = (u: number, v: number): [number, number] => [
    Math.atan(Math.sinh(Math.PI * (1 - 2 * v / scale))) * 180 / Math.PI, u / scale * 360 - 180,
  ]
  const stride = terrainStride(g, maxSide)
  const vertex = (i: number, j: number): Vertex => [g.minX + i * g.step, g.minY + j * g.step, at(g.z, j * g.w + i)]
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
      for (let k = 2; k < piece.length; k++) { push(at(piece, 0)); push(at(piece, k - 1)); push(at(piece, k)) }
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

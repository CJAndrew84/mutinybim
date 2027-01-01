// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { alignFinderBenchmarks, geographicBuildings, geographicStudy, type GeographicBuilding } from '@permitzip/bim-pack-civil/ui'
import { buildingMesh, terrainTiles } from './geographic-context-mesh'
import { worldPixel } from './geographic-map'

function projectedArea(positions: Float32Array) {
  let area = 0
  for (let i = 0; i < positions.length; i += 9) {
    const dx1 = positions[i + 3]! - positions[i]!, dy1 = positions[i + 2]! - positions[i + 5]!
    const dx2 = positions[i + 6]! - positions[i]!, dy2 = positions[i + 2]! - positions[i + 8]!
    area += (dx1 * dy2 - dy1 * dx2) / 2
  }
  return area
}

test('roof keeps its courtyard, walls extend from ground and the budget only admits whole buildings', () => {
  const b: GeographicBuilding = {
    id: 'demo', ground: 23, height: 9, heightSource: 'height',
    rings: [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]], [[2, 2], [6, 2], [6, 6], [2, 6]]],
  }
  const mesh = buildingMesh([b, b], 24)
  expect(mesh.count).toBe(1)
  expect(mesh.truncated).toBe(true)
  expect(mesh.positions.length).toBe(24 * 9)
  expect(mesh.colors.length).toBe(mesh.positions.length)
  expect(projectedArea(mesh.positions)).toBe(84)
  expect(new Set(mesh.positions.filter((_, i) => i % 3 === 1))).toEqual(new Set([23, 32]))
  expect(b.rings[0]).toHaveLength(5)
  expect(buildingMesh([{ ...b, height: NaN }]).count).toBe(0)
})

test('each wall foot follows the displayed triangle, including the short last grid cell', () => {
  // At stride two only the corners are sampled. The central point (1,1)
  // falls at 10 m on the SW-NE diagonal and 0 m on the opposite diagonal.
  const terrain = { g: { w: 4, h: 4, step: 1, minX: 0, minY: 0, z: Float32Array.of(
    0, 1, 0, 0,  1, -100, 1, 1,  0, 1, 20, 30,  0, 1, 40, 50) } }
  const b: GeographicBuilding = {
    id: 'building', ground: -100, height: 6, heightSource: 'height',
    rings: [[[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]],
  }
  const heights = (diagonal: 'sw-ne' | 'se-nw') => {
    const { positions } = buildingMesh([b], 90_000, terrain, 2, diagonal)
    return new Set(positions.filter((_, i) => i % 3 === 1))
  }
  expect(heights('sw-ne')).toEqual(new Set([10, 15, 50, 20, 56]))
  expect(heights('se-nw')).toEqual(new Set([0, 15, 50, 20, 56]))
  expect(b.ground).toBe(-100)
})

test('tagged rectangles have ridges or an apex and respect minimum and total heights', () => {
  const b: GeographicBuilding = {
    id: 'part', ground: 10, height: 12, heightSource: 'height', minHeight: 3, roofHeight: 4, kind: 'house',
    rings: [[[0, 0], [12, 0], [12, 6], [0, 6], [0, 0]]],
  }
  for (const [roofShape, peaks, triangles] of [
    ['gabled', [0, 12], 16], ['hipped', [3, 9], 16], ['pyramidal', [6], 14],
  ] as const) {
    const { positions, colors, count } = buildingMesh([{ ...b, roofShape }], triangles)
    expect(count).toBe(1)
    expect(positions.length).toBe(triangles * 9)
    expect(colors.length).toBe(positions.length)
    expect(projectedArea(positions)).toBe(0) // roof above a reversed suspended soffit
    expect(new Set(positions.filter((_, i) => i % 3 === 1))).toEqual(new Set([13, 18, 22]))
    expect(new Set(positions.filter((_, i) => i % 3 === 0 && positions[i + 1] === 22))).toEqual(new Set(peaks))
    expect(buildingMesh([{ ...b, roofShape }], triangles - 1).count).toBe(0)
  }
  expect(buildingMesh([b]).colors).not.toEqual(buildingMesh([{ ...b, kind: 'industrial' }]).colors)
  for (const record of [{ ...b, roofShape: 'unknown' }, { ...b, roofShape: 'gabled', roofHeight: 0 },
    { ...b, roofShape: 'hipped', rings: [...b.rings, [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]] as [number, number][]] }]) {
    const mesh = buildingMesh([record])
    expect(new Set(mesh.positions.filter((_, i) => i % 3 === 1))).toEqual(new Set([13, 22]))
  }
})

test.each(alignFinderBenchmarks.studies)('OSM buildings survive both review meshes for $id', benchmark => {
  const path = join(__dirname, '../../../demo/civil-static/geographic-data', benchmark.id)
  const study = geographicStudy(benchmark, JSON.parse(readFileSync(path + '.json', 'utf8')), false)
  const result = geographicBuildings(study, JSON.parse(readFileSync(path + '-buildings.geojson', 'utf8')))
  for (const maxSide of [45, 120]) {
    const mesh = buildingMesh(result.buildings, maxSide === 45 ? 24_000 : 90_000, study, maxSide)
    expect(mesh.count).toBe(study.strategic ? 147 : 159)
    expect(mesh.positions.every(Number.isFinite)).toBe(true)
    expect(mesh.positions).not.toEqual(buildingMesh(result.buildings).positions)
  }
})

test.each(alignFinderBenchmarks.studies)('OSM drape fits the $id terrain without gaps or reversed UVs', benchmark => {
  const file = join(__dirname, '../../../demo/civil-static/geographic-data', benchmark.id + '.json')
  const study = geographicStudy(benchmark, JSON.parse(readFileSync(file, 'utf8')), false)
  const { g, p } = study
  const tiles = terrainTiles(study)
  expect(tiles.length).toBeGreaterThan(0)
  expect(tiles.length).toBeLessThanOrEqual(12)
  const area = tiles.reduce((total, tile) => total + projectedArea(tile.positions), 0)
  expect(area / ((g.w - 1) * (g.h - 1) * g.step ** 2)).toBeCloseTo(1, 5)
  for (const { positions, uv, z, col, row } of tiles) {
    expect(uv.length).toBe(positions.length * 2 / 3)
    expect(uv.every(value => value >= 0 && value <= 1)).toBe(true)
    expect(positions.every(Number.isFinite)).toBe(true)
    const [u, v] = worldPixel(...p.ll([positions[0]!, -positions[2]!]), z)
    expect(col + uv[0]!).toBeCloseTo(u / 256, 4)
    expect(row + 1 - uv[1]!).toBeCloseTo(v / 256, 4)
  }
  expect(terrainTiles(study, { z: 15, x: 0, y: 0 })).toEqual([])
})

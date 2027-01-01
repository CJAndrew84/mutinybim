// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { alignFinderBenchmarks, geographicStudy, type GeographicBuilding } from '@permitzip/bim-pack-civil/ui'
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

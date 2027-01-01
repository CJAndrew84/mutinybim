// SPDX-License-Identifier: Apache-2.0
import { mapCentre, fitMap, mapHeight, mapWidth, visibleTiles, worldPixel, zoomMap } from './geographic-map'

describe('geographic street map', () => {
  test('Web Mercator uses true slippy-map coordinates', () => {
    expect(worldPixel(0, 0, 0)).toEqual([128, 128])
    expect(worldPixel(0, -180, 1)).toEqual([0, 256])
    expect(worldPixel(85.05112878, 0, 0)[1]).toBeCloseTo(0)
  })
  test('map centre round trips a study point after zoom', () => {
    const [x, y] = worldPixel(53.253361, -1.416107, 14)
    const [lat, lon] = mapCentre(zoomMap({ x, y, z: 14 }, 3))
    expect(lat).toBeCloseTo(53.253361, 7)
    expect(lon).toBeCloseTo(-1.416107, 7)
  })
  test.each([[[53.31, -1.47], [53.20, -1.31]], [[53.9, -2.2], [52.4, -.8]]])('fits the road and strategic rail extents without requesting offscreen tiles', (nw, se) => {
    const view = fitMap([nw[0]!, nw[1]!], [se[0]!, se[1]!])
    const a = worldPixel(nw[0]!, nw[1]!, view.z), b = worldPixel(se[0]!, se[1]!, view.z)
    expect(b[0] - a[0]).toBeLessThan(mapWidth)
    expect(b[1] - a[1]).toBeLessThan(mapHeight)
    const tiles = visibleTiles(view)
    expect(tiles.length).toBeLessThanOrEqual(12)
    for (const t of tiles) {
      expect(t.x).toBeLessThan(mapWidth); expect(t.x + 256).toBeGreaterThan(0)
      expect(t.y).toBeLessThan(mapHeight); expect(t.y + 256).toBeGreaterThan(0)
    }
    expect(zoomMap(zoomMap(view, 1), -1)).toEqual(view)
  })
})

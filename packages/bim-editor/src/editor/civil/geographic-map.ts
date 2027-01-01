// SPDX-License-Identifier: Apache-2.0
/** Slippy-map coordinates in Web Mercator pixels; no requests or provider coupling. */
export const mapWidth = 768, mapHeight = 512, tileSize = 256
export type MapPoint = readonly [number, number]
export function worldPixel(lat: number, lon: number, zoom: number): MapPoint {
  const scale = tileSize * 2 ** zoom
  const radians = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180
  return [(lon + 180) / 360 * scale, (1 - Math.asinh(Math.tan(radians)) / Math.PI) * scale / 2]
}
export function mapCentre({x, y, z}: MapView): [number, number] {
  const span = tileSize * 2 ** z
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / span))) * 180 / Math.PI, x / span * 360 - 180]
}
export function fitMap(nw: MapPoint, se: MapPoint) {
  const a = worldPixel(...nw, 0), b = worldPixel(...se, 0)
  const z = Math.max(0, Math.min(19, Math.floor(Math.log2(Math.min((mapWidth - 48) / Math.max(1e-9, b[0] - a[0]), (mapHeight - 48) / Math.max(1e-9, b[1] - a[1]))))))
  return { z, x: (a[0] + b[0]) / 2 * 2 ** z, y: (a[1] + b[1]) / 2 * 2 ** z }
}
export type MapView = ReturnType<typeof fitMap>
/** Only tiles intersecting the displayed viewport. No prefetch. */
export function visibleTiles({ x, y, z }: MapView) {
  const left = x - mapWidth / 2, top = y - mapHeight / 2, limit = 2 ** z
  const tiles: { x: number; y: number; col: number; row: number }[] = []
  for (let row = Math.floor(top / tileSize); row < Math.ceil((top + mapHeight) / tileSize); row++) {
    if (row < 0 || row >= limit) continue
    for (let col = Math.floor(left / tileSize); col < Math.ceil((left + mapWidth) / tileSize); col++) {
      tiles.push({ x: col * tileSize - left, y: row * tileSize - top, col: ((col % limit) + limit) % limit, row })
    }
  }
  return tiles
}
export function zoomMap(view: MapView, delta: number): MapView {
  const z = Math.max(0, Math.min(19, view.z + delta)), scale = 2 ** (z - view.z)
  return { z, x: view.x * scale, y: view.y * scale }
}

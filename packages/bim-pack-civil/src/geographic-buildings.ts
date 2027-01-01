// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { osmFeatureCollection } from './geographic-osm'
import type { GeographicGrid, GeographicStudy } from './geographic-optioneering'

type XY = [number, number]
/** Study-local east/north metres, closed exterior then courtyard rings. Ground
 * and height are metres. This read-only context never creates model elements. */
export interface GeographicBuilding {
  id: string
  rings: XY[][]
  ground: number
  height: number
  minHeight?: number
  roofShape?: string
  roofHeight?: number
  kind?: string
  heightSource: 'height' | 'levels' | 'assumed'
}
export interface GeographicBuildingResult {
  buildings: GeographicBuilding[]
  truncated: boolean
  skipped: number
}

const liveLimit = 12000, maxBytes = 24 * 1024 * 1024
const lat = z.number().min(-90).max(90), lon = z.number().min(-180).max(180)
const tags = z.looseObject({
  building: z.union([z.string(), z.boolean(), z.number()]).optional(),
  height: z.unknown().optional(), 'building:levels': z.unknown().optional(),
})
const identifier = z.union([z.number(), z.string().max(256)])
const way = z.object({
  type: z.literal('way'), id: identifier, tags,
  geometry: z.array(z.object({ lat, lon })).min(4).max(1024),
})
const polygon = z.array(z.array(z.tuple([lon, lat]).rest(z.number())).min(4).max(1024)).min(1).max(128)
const feature = z.object({
  type: z.literal('Feature'), id: identifier.optional(), properties: tags,
  geometry: z.discriminatedUnion('type', [
    z.object({ type: z.literal('Polygon'), coordinates: polygon }),
    z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).max(128).min(1) }),
  ]),
})
const collection = z.union([
  z.object({ elements: z.array(z.unknown()).max(150000), remark: z.string().optional() }),
  z.object({ type: z.literal('FeatureCollection'), features: z.array(z.unknown()).max(150000) }),
])

function heightOf(values: z.infer<typeof tags>): Pick<GeographicBuilding, 'height' | 'heightSource'> {
  const raw = values.height ?? values['building:height']
  const match = typeof raw === 'string' && raw.length < 48
    ? /^\s*(\d+(?:\.\d+)?)\s*(m|ft|feet|')?\s*$/i.exec(raw) : null
  const h = typeof raw === 'number' ? raw : match ? Number(match[1]) * (match[2] && match[2].toLowerCase() !== 'm' ? .3048 : 1) : 0
  if (h > 0 && h <= 1000) return { height: h, heightSource: 'height' }
  const levels = values['building:levels'] ?? values.num_floors ?? values.levels
  const n = typeof levels === 'number' ? levels : typeof levels === 'string' && /^\s*\d{1,3}(?:\.\d+)?\s*$/.test(levels) ? Number(levels) : 0
  if (n > 0 && n <= 250) return { height: n * 3, heightSource: 'levels' }
  return { height: 6, heightSource: 'assumed' }
}

function sample(g: GeographicGrid, x: number, y: number) {
  const u = (x - g.minX) / g.step, v = (y - g.minY) / g.step
  const i = Math.min(g.w - 2, Math.floor(u)), j = Math.min(g.h - 2, Math.floor(v))
  const row = (k: number) => (g.z[k] ?? NaN) * (1 - (u - i)) + (g.z[k + 1] ?? NaN) * (u - i)
  return row(j * g.w + i) * (1 - (v - j)) + row((j + 1) * g.w + i) * (v - j)
}

function same(a: XY, b: XY) { return a[0] === b[0] && a[1] === b[1] }

function footprint(study: GeographicStudy, coordinates: readonly (readonly (readonly number[])[])[]) {
  const { g, p } = study
  const rings: XY[][] = []
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity, vertices = 0
  for (const source of coordinates) {
    const ring: XY[] = []
    let area = 0
    for (const ll of source) {
      const [longitude, latitude] = ll
      if (longitude === undefined || latitude === undefined) return null
      const pt = p.xy([latitude, longitude]), [x, y] = pt
      if (x < g.minX || y < g.minY || x > g.minX + (g.w - 1) * g.step || y > g.minY + (g.h - 1) * g.step) return null
      const prev = ring.at(-1)
      if (prev && same(prev, pt)) continue
      if (++vertices > 1024) return null
      if (prev) area += prev[0] * y - x * prev[1]
      if (!rings.length) {
        xmin = Math.min(xmin, x); xmax = Math.max(xmax, x)
        ymin = Math.min(ymin, y); ymax = Math.max(ymax, y)
      } else if (x < xmin || x > xmax || y < ymin || y > ymax) return null
      ring.push(pt)
    }
    const first = ring[0], last = ring.at(-1)
    if (ring.length < 4 || !first || !last || !same(first, last) || Math.abs(area) < .02) return null
    rings.push(ring)
  }
  const ground = sample(g, (xmin + xmax) / 2, (ymin + ymax) / 2)
  return Number.isFinite(ground) ? { rings, ground, vertices } : null
}

/** Accept tagged building polygons only. Skip broken/out-of-grid features
 * individually, but never interpret a damaged file or failed query as an empty study. */
export function geographicBuildings(study: GeographicStudy, raw: unknown, expanded = false): GeographicBuildingResult {
  const limit = expanded ? 75000 : 1500, maxVertices = expanded ? 1200000 : 36000
  const parsed = collection.safeParse(raw)
  if (!parsed.success) throw Error('Expected a WGS84 GeoJSON FeatureCollection or Overpass building response.')
  const data = parsed.data
  if ('remark' in data && data.remark) throw Error('Overpass could not finish the building query. Try a smaller area.')
  const rows = 'elements' in data ? data.elements : data.features
  const buildings: GeographicBuilding[] = []
  let skipped = 0, vertices = 0, truncated = false
  outer: for (const [i, row] of rows.entries()) {
    if (buildings.length >= limit) { truncated = true; break }
    const record = 'elements' in data ? way.safeParse(row) : feature.safeParse(row)
    if (!record.success) { skipped++; continue }
    const f = record.data, props = f.type === 'way' ? f.tags : f.properties
    const kind = props.building ?? props['building:part']
    if (!kind || ['no', 'false', '0', 'demolished', 'razed', 'roof', 'construction'].includes(String(kind).trim().toLowerCase())) {
      skipped++; continue
    }
    const polygons = f.type === 'way' ? [[f.geometry.map(q => [q.lon, q.lat])]]
      : f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const [part, poly] of polygons.entries()) {
      const shape = footprint(study, poly)
      if (!shape) { skipped++; continue }
      if (vertices + shape.vertices > maxVertices || buildings.length >= limit) { truncated = true; break outer }
      vertices += shape.vertices
      const id = (f.type === 'way' ? 'way/' : 'feature/') + (f.id ?? i) + (polygons.length > 1 ? '/' + part : '')
      const measured = heightOf(props)
      const metres = (value: unknown) => {
        const raw = String(value ?? '').trim()
        return /^\d+(?:\.\d+)?\s*m?$/.test(raw) ? parseFloat(raw) : 0
      }
      const bottom = metres(props.min_height) || 3 * metres(props['building:min_level'])
      const roof = metres(props['roof:height']) || 3 * metres(props['roof:levels'])
      buildings.push({ id, rings: shape.rings, ground: shape.ground, ...measured, kind:String(kind),
        minHeight:bottom < measured.height ? bottom : 0,
        roofShape: typeof props['roof:shape'] === 'string' ? props['roof:shape'] : undefined,
        roofHeight: roof + bottom < measured.height ? roof : 0 })
    }
  }
  return { buildings, truncated, skipped }
}

async function readBuildings(response: Response): Promise<unknown> {
  if (!response.ok) throw Error('OSM buildings unavailable (HTTP ' + response.status + '). Try again later or import GeoJSON.')
  const reader = response.body?.getReader()
  if (!reader) throw Error('No OSM building response body.')
  const decoder = new TextDecoder()
  let bytes = 0, json = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > maxBytes) {
      await reader.cancel()
      throw Error('Building download exceeds 24 MiB. Try a smaller area.')
    }
    json += decoder.decode(value, { stream: true })
  }
  try { return JSON.parse(json + decoder.decode()) }
  catch { throw Error('Invalid OSM building response. Try again later or import GeoJSON.') }
}

/** Explicit user request only. Send one study point, never route geometry or model IDs. */
export async function fetchGeographicBuildings(study: GeographicStudy, focus: readonly [number, number], signal?: AbortSignal, radiusM = 750): Promise<GeographicBuildingResult> {
  if (!focus.every(Number.isFinite) || study.g.index([focus[0], focus[1]]) < 0) throw Error('Choose a point inside this study.')
  if (!Number.isFinite(radiusM) || radiusM < 1 || radiusM > 3000) throw Error('Choose a radius from 1 to 3000 metres.')
  const [latitude, longitude] = study.p.ll([focus[0], focus[1]])
  const near = '(around:' + Math.round(radiusM) + ',' + latitude.toFixed(7) + ',' + longitude.toFixed(7) + ')'
  const query = '[out:json][timeout:30];(way["building"]["building"!="no"]' + near +
    ';relation["type"="multipolygon"]["building"]' + near + ';);out geom ' + (liveLimit + 1) + ';'
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  const timeout = setTimeout(cancel, 36000)
  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', body: new URLSearchParams({ data: query }), signal: controller.signal, credentials: 'omit',
    })
    const raw = await readBuildings(response)
    const collection = osmFeatureCollection(raw)
    const result = geographicBuildings(study, collection, true)
    result.skipped += collection.skipped
    if (z.object({ elements: z.array(z.unknown()).min(liveLimit + 1) }).safeParse(raw).success) result.truncated = true
    return result
  } catch (error) {
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw Error('OSM buildings timed out. Try a smaller area or import GeoJSON.')
    throw error
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
  }
}

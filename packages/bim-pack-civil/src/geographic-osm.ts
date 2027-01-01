// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'

// Both the 3D layer and the option screening grid consume lon, lat GeoJSON.
// Bounds apply to expanded references as well as source records.
const maxElements = 600000, maxFeatures = 150000, maxVertices = 2000000
const lon = z.number().min(-180).max(180), lat = z.number().min(-90).max(90)
const point = z.tuple([lon, lat]).rest(z.number())
const line = z.array(point).min(2).max(200000)
const ring = line.min(4).refine(closedRing)
const polygon = z.array(ring).min(1)
const id = z.union([z.number().int(), z.string().min(1).max(256)])
const tags = z.record(z.string(), z.unknown())
const source = z.object({ name: z.string(), snapshot: z.string().optional(), license: z.string().optional() })
const feature = z.object({
  type: z.literal('Feature'), id: id.optional(), properties: tags,
  geometry: z.discriminatedUnion('type', [
    z.object({ type: z.literal('Point'), coordinates: point }),
    z.object({ type: z.literal('MultiPoint'), coordinates: z.array(point).min(1) }),
    z.object({ type: z.literal('LineString'), coordinates: line }),
    z.object({ type: z.literal('MultiLineString'), coordinates: z.array(line).min(1) }),
    z.object({ type: z.literal('Polygon'), coordinates: polygon }),
    z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1) }),
  ]),
})
export type OsmFeature = z.infer<typeof feature>
export type OsmCollection = {
  type: 'FeatureCollection'
  features: OsmFeature[]
  skipped: number
  source?: z.infer<typeof source>
}
const coordinate = z.object({ lon, lat })
const geometry = z.array(coordinate).min(2).max(200000)
const member = z.object({ type: z.string(), ref: id, role: z.string().optional(), geometry: geometry.optional() })
const element = z.discriminatedUnion('type', [
  coordinate.extend({ type: z.literal('node'), id, tags: tags.optional() }),
  z.object({ type: z.literal('way'), id, tags: tags.optional(), geometry: geometry.optional(), nodes: z.array(id).min(2).max(200000).optional() }),
  z.object({ type: z.literal('relation'), id, tags, members: z.array(member).min(1).max(10000) }),
])
const envelope = z.union([
  z.object({ type: z.literal('FeatureCollection'), features: z.array(z.unknown()).max(maxFeatures), source: z.unknown().optional() }),
  z.object({ elements: z.array(z.unknown()).max(maxElements), remark: z.string().optional() }),
])
type XY = [number, number]
type Way = Extract<z.infer<typeof element>, { type: 'way' }>
type Relation = Extract<z.infer<typeof element>, { type: 'relation' }>

function same(a: readonly number[], b: readonly number[]) { return a[0] === b[0] && a[1] === b[1] }
function closedRing(path: readonly (readonly number[])[]) {
  const start = path[0], end = path.at(-1)
  return !!start && !!end && same(start, end)
}
function xy(v: z.infer<typeof coordinate>): XY { return [v.lon, v.lat] }
function isArea(t: Record<string, unknown>) {
  if (t.area === 'no') return false
  if (t.area === 'yes' || t.building || t.landuse || t.water || t['building:part']) return true
  if (t.highway || t.railway || t.junction || t.power === 'line' || t.man_made === 'pipeline') return false
  if (t.waterway) return t.waterway === 'riverbank'
  return !!(t.amenity || t.leisure || t.boundary || t.natural && !['coastline', 'cliff', 'ridge'].includes(String(t.natural)))
}

/** Join members at their shared ends. A missing or ambiguous join rejects the
 * relation so a partial boundary cannot silently turn into a filled area. */
function joinRings(parts: XY[][]): XY[][] | null {
  const result: XY[][] = [], ends = new Map<string, number[]>()
  const used = new Set<number>()
  for (const [i, part] of parts.entries()) {
    const start = part[0], end = part.at(-1)
    if (!start || !end) return null
    if (same(start, end)) {
      if (part.length < 4) return null
      result.push(part)
      used.add(i)
    } else for (const p of [start, end]) {
      const k = p.join(','), list = ends.get(k) ?? []
      if (list.length === 2) return null
      list.push(i)
      ends.set(k, list)
    }
  }
  for (const [i, part] of parts.entries()) {
    if (used.has(i)) continue
    used.add(i)
    const path = [...part]
    while (!closedRing(path)) {
      const last = path.at(-1)
      if (!last) return null
      const next = ends.get(last.join(','))?.find(j => !used.has(j))
      if (next === undefined) return null
      used.add(next)
      const segment = parts[next]
      if (!segment?.[0]) return null
      const ordered = same(last, segment[0]) ? segment : [...segment].reverse()
      for (const p of ordered.slice(1)) path.push(p)
    }
    if (path.length < 4 || path.length > 200000) return null
    result.push(path)
  }
  return result
}

function contains(ring: XY[], [x, y]: XY) {
  let inside = false
  let previous = ring.at(-1)
  for (const p of ring) {
    if (!previous) return false
    const [ax, ay] = previous, [bx, by] = p
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
    previous = p
  }
  return inside
}

function multipolygon(relation: Relation, ways: Map<string, XY[]>, spend: (n: number) => void) {
  const outer: XY[][] = [], inner: XY[][] = []
  for (const member of relation.members) {
    if (member.type !== 'way' || member.role && !['outer', 'inner'].includes(member.role)) continue
    const path = member.geometry?.map(xy) ?? ways.get(String(member.ref))
    if (!path) return null
    spend(path.length)
    if (member.role === 'inner') inner.push(path)
    else outer.push(path)
  }
  const shells = joinRings(outer), holes = joinRings(inner)
  if (!shells?.length || !holes) return null
  const polygons = shells.map(shell => [shell])
  // Bound containment work on malformed or exceptionally complex relations.
  const perimeter = shells.reduce((n, shell) => n + shell.length, 0)
  if (perimeter * holes.length > 5000000) return null
  for (const hole of holes) {
    const first = hole[0]
    if (!first) return null
    const owner = polygons.find(p => p[0] && contains(p[0], first))
    if (!owner) return null
    owner.push(hole)
  }
  return polygons
}

function fromOsm(records: unknown[]): OsmCollection {
  const features: OsmFeature[] = [], nodes = new Map<string, XY>(), ways = new Map<string, XY[]>()
  const pending: Way[] = [], relations: Relation[] = [], covered = new Set<string>()
  let skipped = 0, remaining = maxVertices
  const spend = (n: number) => {
    remaining -= n
    if (remaining < 0) throw Error('OSM geometry exceeds 2 million coordinates. Split the extract by area.')
  }
  function add(id: string, properties: Record<string, unknown>, geometry: OsmFeature['geometry']) {
    if (features.length >= maxFeatures) throw Error('More than 150,000 mapped features. Split the extract by area.')
    features.push({ type: 'Feature', id, properties, geometry })
  }
  for (const raw of records) {
    const row = element.safeParse(raw)
    if (!row.success) { skipped++; continue }
    const item = row.data
    if (item.type === 'node') {
      const p = xy(item)
      nodes.set(String(item.id), p)
      if (item.tags && Object.keys(item.tags).length) add('node/' + item.id, item.tags, { type: 'Point', coordinates: p })
    } else if (item.type === 'way') pending.push(item)
    else if (item.tags.type === 'multipolygon' || item.tags.type === 'boundary') relations.push(item)
    else skipped++
  }
  for (const way of pending) {
    const ref = String(way.id)
    if (way.geometry) {
      spend(way.geometry.length)
      ways.set(ref, way.geometry.map(xy))
    } else if (way.nodes) {
      spend(way.nodes.length)
      const path: XY[] = []
      for (const key of way.nodes) {
        const p = nodes.get(String(key))
        if (!p) break
        path.push(p)
      }
      if (path.length === way.nodes.length) ways.set(ref, path)
      else skipped++
    } else skipped++
  }
  for (const relation of relations) {
    const polys = multipolygon(relation, ways, spend)
    if (!polys?.[0]) { skipped++; continue }
    add('relation/' + relation.id, relation.tags, polys.length === 1
      ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys })
    // A tagged outer building way must not fill a courtyard a second time.
    if (relation.tags.building) for (const part of relation.members) {
      if (part.type === 'way' && (!part.role || part.role === 'outer')) covered.add(String(part.ref))
    }
  }
  for (const way of pending) {
    const path = ways.get(String(way.id)), properties = way.tags
    if (!path || !properties || !Object.keys(properties).length || (properties.building && covered.has(String(way.id)))) continue
    const area = isArea(properties), closed = closedRing(path)
    if (area && closed && path.length >= 4) add('way/' + way.id, properties, { type: 'Polygon', coordinates: [path] })
    else if (properties.building && properties.building !== 'no') skipped++
    else add('way/' + way.id, properties, { type: 'LineString', coordinates: path })
  }
  return { type: 'FeatureCollection', features, skipped, source: { name: 'OpenStreetMap contributors', license: 'ODbL 1.0' } }
}

/** Accept OSM 0.6 JSON, Overpass out geom or WGS84 GeoJSON. Invalid individual
 * features are counted. A service error must not replace a previous import. */
export function osmFeatureCollection(raw: unknown): OsmCollection {
  const input = envelope.safeParse(raw)
  if (!input.success) throw Error('Expected WGS84 GeoJSON (up to 150,000 features) or OSM JSON (up to 600,000 elements).')
  const file = input.data
  if ('elements' in file) {
    if (file.remark) throw Error('Overpass could not finish the query. Try a smaller area.')
    return fromOsm(file.elements)
  }
  const features: OsmFeature[] = []
  for (const row of file.features) {
    const f = feature.safeParse(row)
    if (!f.success) continue
    const p = f.data.properties
    if (p.tags) {
      const nested = tags.safeParse(p.tags)
      if (nested.success) f.data.properties = { ...nested.data, ...p }
    }
    features.push(f.data)
  }
  return { type: 'FeatureCollection', features, skipped: file.features.length - features.length, source: source.safeParse(file.source).data }
}

function parseXml(text: string) {
  if (typeof DOMParser === 'undefined') throw Error('Open OSM XML in the browser or supply OSM JSON.')
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) throw Error('OSM XML must not include a document type or entity declarations.')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.documentElement.localName !== 'osm' || doc.getElementsByTagName('parsererror').length) throw Error('Invalid OSM XML.')
  const elements: unknown[] = []
  function coord(e: Element) {
    const attr = (key: string) => Number(e.getAttribute(key)?.trim() || NaN)
    return { lat: attr('lat'), lon: attr('lon') }
  }
  for (const e of doc.documentElement.children) {
    const type = e.localName
    if (type === 'remark') throw Error('Overpass could not finish the OSM XML query.')
    if (!['node', 'way', 'relation'].includes(type)) continue
    if (elements.length >= maxElements) throw Error('More than 600,000 OSM elements. Split the extract by area.')
    const entries: [string, string][] = [], nodes: (string | null)[] = [], members: unknown[] = [], points: unknown[] = []
    for (const child of e.children) {
      if (child.localName === 'tag') {
        const k = child.getAttribute('k'), v = child.getAttribute('v')
        if (k && v !== null) entries.push([k, v])
      } else if (child.localName === 'nd') {
        nodes.push(child.getAttribute('ref'))
        if (child.hasAttribute('lat')) points.push(coord(child))
      } else if (child.localName === 'member') {
        const line = Array.from(child.children).filter(n => n.localName === 'nd').map(coord)
        members.push({ type: child.getAttribute('type'), ref: child.getAttribute('ref'),
          role: child.getAttribute('role') ?? '', geometry: line.length ? line : undefined })
      }
    }
    const base = { type, id: e.getAttribute('id'), tags: entries.length ? Object.fromEntries(entries) : undefined }
    if (type === 'node') elements.push({ ...base, ...coord(e) })
    else if (type === 'way') elements.push(points.length && points.length === nodes.length ? { ...base, geometry: points } : { ...base, nodes })
    else elements.push({ ...base, members })
  }
  return { elements }
}

export function parseOsmFile(text: string): OsmCollection {
  if (text.length > 64 * 1024 * 1024) throw Error('OSM text exceeds 64 MiB. Split the extract by area.')
  const content = text.trimStart()
  if (content.startsWith('<')) return osmFeatureCollection(parseXml(content))
  let raw: unknown
  try { raw = JSON.parse(content) }
  catch { throw Error('Invalid file. Choose an OSM XML, OSM JSON or WGS84 GeoJSON extract.') }
  return osmFeatureCollection(raw)
}

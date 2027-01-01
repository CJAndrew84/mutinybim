// SPDX-License-Identifier: Apache-2.0
import { parseOsmPbf } from './geographic-pbf'
import { parseOsmFile, type OsmCollection, type OsmFeature } from './geographic-osm'
import type { GeographicBuilding, GeographicBuildingResult } from './geographic-buildings'

export type StudyPoint = readonly [number, number]
export type ContextPath = { name: string; points: readonly StudyPoint[] }
export const osmImportTypes = '.osm,.pbf,.xml,.geojson,.json,.gz'
const maxSize = 64 * 1024 * 1024
/** Limit expanded bytes even when the file is gzipped. */
export async function readMapFile(blob: Blob): Promise<OsmCollection> {
  if (blob.size > maxSize) throw Error('Split the file into areas below 64 MiB each.')
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  if (magic[0] === 0 && magic[1] === 0) return parseOsmPbf(blob)
  let stream = blob.stream()
  if (magic[0] === 31 && magic[1] === 139) {
    if (typeof DecompressionStream === 'undefined') throw Error('Unzip this extract before importing it in this browser.')
    stream = stream.pipeThrough(new DecompressionStream('gzip'))
  }
  const reader = stream.getReader(), decoder = new TextDecoder()
  let size = 0, data = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxSize) {
      await reader.cancel()
      throw Error('Expanded extract exceeds 64 MiB. Split the file into smaller areas.')
    }
    data += decoder.decode(value, { stream: true })
  }
  return parseOsmFile(data + decoder.decode())
}

function identity(f: OsmFeature) {
  const id = f.id ?? f.properties['@id']
  if (typeof id === 'string' && /^(way|node|relation)\/\d+$/.test(id)) return id
  return JSON.stringify([id, f.geometry, f.properties])
}
/** Last observation wins when an OSM object appears in adjoining extracts. */
export function mergeOsm(parts: readonly OsmCollection[]): OsmCollection {
  const rows = new Map<string, OsmFeature>()
  let skipped = 0
  for (const part of parts) {
    skipped += part.skipped
    for (const f of part.features) {
      rows.set(identity(f), f)
      if (rows.size > 150000) throw Error('Over 150,000 features. Choose a smaller set of extracts.')
    }
  }
  return { type: 'FeatureCollection', features: Array.from(rows.values()), skipped }
}

export function buildingFeatures(data: OsmCollection): OsmCollection {
  return {type:'FeatureCollection', skipped: data.skipped, features:data.features.filter(f =>
    (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') && !!(f.properties.building || f.properties['building:part']))}
}

/** Interpolate by horizontal distance on the actual option, including curves. */
export function alongPath(path: ContextPath, fraction: number) {
  const points = path.points, last = points.at(-1)
  if (!last || !Number.isFinite(fraction)) throw Error('Select a valid route position.')
  const length = (a: StudyPoint, b: StudyPoint) => Math.hypot(b[0]-a[0], b[1]-a[1])
  const at = (i: number) => {
    const point = points[i]
    if (!point) throw Error('Route contains a missing point.')
    return point
  }
  let total = 0
  for (let i=1;i<points.length;i++) total += length(at(i-1),at(i))
  const station = Math.max(0,Math.min(1,fraction))*total
  let remaining = station
  for (let i=1;i<points.length;i++) {
    const a=at(i-1), b=at(i), d=length(a,b)
    if (d>0 && remaining<=d) {
      const t=remaining/d
      return { station, total, xy: [a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])] as [number,number] }
    }
    remaining-=d
  }
  return { station,total,xy:[last[0],last[1]] as [number,number] }
}

export function mergeBuildings(old: GeographicBuildingResult, next: GeographicBuildingResult): GeographicBuildingResult {
  const map = new Map<string, GeographicBuilding>()
  const key = (b: GeographicBuilding) => {
    const osm = b.id.replace(/^feature\//,'')
    return /^(way|relation)\/\d+(\/\d+)?$/.test(osm) ? osm : JSON.stringify(b.rings)
  }
  for (const b of old.buildings) map.set(key(b),b)
  for (const b of next.buildings) map.set(key(b),b)
  if (map.size > 75000) throw Error('Over 75,000 buildings. Replace the layer or use a smaller extract.')
  return { buildings: Array.from(map.values()), skipped:old.skipped+next.skipped, truncated:old.truncated||next.truncated }
}

/** The draw budget is independent of the import. Sample the whole area in
 * overview and take nearest buildings first when inspecting a chainage. */
export function visibleBuildings(rows: readonly GeographicBuilding[], focus?: {x:number;y:number;radius:number}) {
  if (!focus) {
    if (rows.length <= 1200) return rows
    const spread: GeographicBuilding[]=[]
    for (let j=0;j<41;j++) for (let i=j;i<rows.length;i+=41) {
      const row = rows[i]
      if (row) spread.push(row)
    }
    return spread
  }
  const visible: {b:GeographicBuilding; distance:number}[]=[]
  for (const b of rows) {
    const p=b.rings[0]?.[0]
    if (!p) continue
    const distance=Math.hypot(p[0]-focus.x,p[1]-focus.y)
    if (distance < focus.radius*2.5) visible.push({b,distance})
  }
  return visible.sort((a,b)=>a.distance-b.distance).map(v=>v.b)
}

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import path from 'node:path'
import benchmarks from '../src/alignfinder-shared/benchmarks.js'
import { geographicStudy, type GeographicStudy } from '../src/geographic-optioneering'
import { geographicBuildings, fetchGeographicBuildings } from '../src/geographic-buildings'

function fixture(index = 0) {
  const b = benchmarks.studies[index]!
  const file = path.join(__dirname, '../../bim-editor/demo/civil-static/geographic-data', b.id + '.json')
  return geographicStudy(b, JSON.parse(readFileSync(file, 'utf8')), false)
}
function box(s: GeographicStudy, x = 0, y = 0, side = 10) {
  return [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]].map(([a, b]) => {
    const [lat, lon] = s.p.ll([s.a[0] + a!, s.a[1] + b!])
    return [lon, lat]
  })
}
function way(s: GeographicStudy) {
  return { type: 'way', id: 7, tags: { building: 'house' }, geometry: box(s).map(([lon, lat]) => ({ lon, lat })) }
}

test.each([0, 1])('places buildings over study %i terrain using local east, north and bilinear height', index => {
  const s = fixture(index), w = way(s)
  const g = s.g
  for (let i = 0; i < g.n; i++) {
    const [x, y] = g.point(i)
    g.z[i] = 50 + (x - s.a[0]) / 10 + (y - s.a[1]) / 20
  }
  const mask = g.mask.slice()
  const result = geographicBuildings(s, { elements: [w, { ...w, id: 8, tags: { ...w.tags, height: '12.5 m' } },
    { ...w, id: 9, tags: { ...w.tags, height: 'bad', 'building:levels': '3' } },
    { ...w, id: 10, tags: { ...w.tags, height: '30 ft' } }] })
  expect(result.buildings.map(b => b.heightSource)).toEqual(['assumed', 'height', 'levels', 'height'])
  expect(result.buildings.map(b => b.height)).toEqual([6, 12.5, 9, 30 * .3048])
  const b = result.buildings[0]!
  expect(b.rings[0]![1]![0]).toBeCloseTo(s.a[0] + 10)
  expect(b.rings[0]![1]![1]).toBeCloseTo(s.a[1])
  expect(b.ground).toBeCloseTo(50.75, 3)
  expect(g.mask).toEqual(mask)
})

test('retains GeoJSON courtyards and individual multipolygon components, skipping unrelated and broken records', () => {
  const s = fixture()
  const f = { type: 'Feature', id: 'courtyard', properties: { building: 'yes', height: 11 }, geometry: {
    type: 'MultiPolygon', coordinates: [[box(s), box(s, 2, 2, 3)], [box(s, 20, 20)]] } }
  const result = geographicBuildings(s, { type: 'FeatureCollection', features: [
    f, { ...f, properties: { landuse: 'residential' } }, { ...f, properties: { building: 'no' } },
    { ...f, geometry: { type: 'Polygon', coordinates: [box(s).slice(0, 4)] } },
    { ...f, geometry: { type: 'Polygon', coordinates: [box(s, 500000, 500000)] } },
    { ...f, geometry: { type: 'Polygon', coordinates: [box(s, 0, 0, 0)] } },
  ] })
  expect(result.skipped).toBe(5)
  expect(result.buildings.map(b => b.rings.length)).toEqual([2, 1])
  expect(result.buildings.map(b => b.id)).toEqual(['feature/courtyard/0', 'feature/courtyard/1'])
  expect(result.buildings[0]!.height).toBe(11)
})

test('reports truncation and refuses ambiguous, broken or incomplete responses', () => {
  const s = fixture(), w = way(s)
  expect(() => geographicBuildings(s, { elements: [], remark: 'timed out' })).toThrow('could not finish')
  expect(() => geographicBuildings(s, { foo: [] })).toThrow('WGS84')
  const result = geographicBuildings(s, { elements: Array.from({ length: 1501 }, (_, id) => ({ ...w, id })) })
  expect(result.truncated).toBe(true)
  expect(result.buildings).toHaveLength(1500)
})

test('requests a bounded focus once, observes cancellation and surfaces service failures', async () => {
  const s = fixture()
  const spy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ elements: [way(s)] })))
  const cancelled = new AbortController()
  cancelled.abort()
  await expect(fetchGeographicBuildings(s, s.a, cancelled.signal)).rejects.toThrow()
  await expect(fetchGeographicBuildings(s, s.a, undefined, 3001)).rejects.toThrow('radius')
  await expect(fetchGeographicBuildings(s, [NaN, 0])).rejects.toThrow('inside')
  expect(spy).not.toHaveBeenCalled()
  const result = await fetchGeographicBuildings(s, s.a)
  expect(result.buildings).toHaveLength(1)
  const body = spy.mock.calls[0]![1]?.body
  expect(body).toBeInstanceOf(URLSearchParams)
  expect(body instanceof URLSearchParams && body.get('data')).toContain('(around:750,53.2533610,-1.4161070)')
  spy.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(fetchGeographicBuildings(s, s.a)).rejects.toThrow('429')
  spy.mockResolvedValueOnce(new Response('<html>'))
  await expect(fetchGeographicBuildings(s, s.a)).rejects.toThrow('Invalid OSM')
})

test.each([[0, 159, 0, 1], [1, 147, 26, 16]])('real OSM start sample %i parses without loss and keeps its height evidence', (index, count, heights, levels) => {
  const s = fixture(index)
  const file = path.join(__dirname, '../../bim-editor/demo/civil-static/geographic-data', s.study.id + '-buildings.geojson')
  const sample = geographicBuildings(s, JSON.parse(readFileSync(file, 'utf8')))
  expect(sample.truncated).toBe(false)
  expect(sample.skipped).toBe(0)
  expect(sample.buildings).toHaveLength(count)
  expect(sample.buildings.filter(b => b.heightSource === 'height')).toHaveLength(heights)
  expect(sample.buildings.filter(b => b.heightSource === 'levels')).toHaveLength(levels)
  expect(sample.buildings.every(b => Number.isFinite(b.ground) && b.height > 0)).toBe(true)
  expect(new Set(sample.buildings.map(b => b.id)).size).toBe(count)
})

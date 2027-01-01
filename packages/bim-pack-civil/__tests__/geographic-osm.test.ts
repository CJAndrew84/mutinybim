/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import path from 'node:path'
import benchmarks from '../src/alignfinder-shared/benchmarks.js'
import { geographicStudy } from '../src/geographic-optioneering'
import { geographicBuildings } from '../src/geographic-buildings'
import { rasterizeGeographicContext } from '../src/geographic-context'
import { osmFeatureCollection, parseOsmFile } from '../src/geographic-osm'

const square = (lon: number, lat: number, d: number) => [
  { lon, lat }, { lon: lon + d, lat }, { lon: lon + d, lat: lat + d }, { lon, lat: lat + d }, { lon, lat },
]
const shell = square(-1.416, 53.253, .001), hole = square(-1.4158, 53.2532, .0002)
const nodes = shell.slice(0, -1).map((p, i) => ({ type: 'node', id: i + 1, ...p }))
const house = { type: 'way', id: 12, tags: { building: 'house' }, nodes: [1, 2, 3, 4, 1] }
const road = { type: 'way', id: 15, tags: { highway: 'primary', name: 'A test road' }, nodes: [1, 2] }
const member = (ref: number, role: string, geometry?: typeof shell) => ({ type: 'way', ref, role, geometry })
const relation = { type: 'relation', id: 33, tags: { type: 'multipolygon', building: 'yes', height: '14' },
  members: [member(12, 'outer'), member(13, 'inner', hole)] }

test('resolves OSM node references in any order for both route screening and 3D context', () => {
  const fc = parseOsmFile(JSON.stringify({ elements: [relation, house, road, ...nodes] }))
  expect(fc.skipped).toBe(0)
  expect(fc.features.map(f => f.id)).toEqual(['relation/33', 'way/15'])
  const b = benchmarks.studies[0]!
  const file = path.join(__dirname, '../../bim-editor/demo/civil-static/geographic-data', b.id + '.json')
  const study = geographicStudy(b, JSON.parse(readFileSync(file, 'utf8')), false)
  const buildings = geographicBuildings(study, fc).buildings
  expect(buildings).toHaveLength(1)
  expect(buildings[0]!.rings).toHaveLength(2)
  expect(buildings[0]!.height).toBe(14)
  const overlay = rasterizeGeographicContext(study, fc, 'OSM')
  expect(overlay.mask.some(m => m & (1 << 3))).toBe(true)
  expect(overlay.mask.some(m => m & (1 << 10))).toBe(true)
  expect(overlay.crossings).toMatchObject([{ kind: 'road', name: 'A test road' }])
})

test('joins reversed fragments from Overpass and assigns each courtyard to its own building', () => {
  const fc = osmFeatureCollection({ elements: [{ ...relation, members: [
    member(10, 'outer', square(-1.42, 53.253, .001)), member(11, 'outer', shell.slice(0, 3)),
    member(12, 'outer', shell.slice(2).reverse()), member(13, 'inner', hole),
  ] }] })
  expect(fc.features[0]?.geometry).toEqual({ type: 'MultiPolygon', coordinates: [
    [square(-1.42, 53.253, .001).map(p => [p.lon, p.lat])],
    [shell.map(p => [p.lon, p.lat]), hole.map(p => [p.lon, p.lat])],
  ] })
})

test('retains tagged nodes and circular roads, counts broken ways and rejects incomplete relations', () => {
  const fc = osmFeatureCollection({ elements: [
    { type: 'node', id: 99, tags: { power: 'tower' }, ...shell[0] },
    { ...road, geometry: shell }, { ...house, nodes: [8, 9, 8] }, relation,
    { type: 'node', id: 100, lon: 181, lat: 0 }, { ...house, id: 16, geometry: shell.slice(1) },
  ] })
  expect(fc.features.map(f => [f.id, f.geometry.type])).toEqual([['node/99', 'Point'], ['way/15', 'LineString']])
  expect(fc.skipped).toBe(4)
})

test('accepts OSM XML and escaped names, refusing damaged files and incomplete server results', () => {
  const text = ' <osm version="0.6"><way id="5"><nd ref="1"/><nd ref="2"/><tag k="name" v="A &amp; B"/><tag k="railway" v="rail"/></way>' +
    '<node id="1" lat="53" lon="-1"/><node id="2" lat="53.2" lon="-1.2"/></osm>'
  expect(parseOsmFile(text).features).toEqual([{ type: 'Feature', id: 'way/5', properties: { name: 'A & B', railway: 'rail' },
    geometry: { type: 'LineString', coordinates: [[-1, 53], [-1.2, 53.2]] } }])
  expect(() => parseOsmFile('<osm>')).toThrow('Invalid OSM XML')
  expect(() => parseOsmFile('<!DOCTYPE osm><osm/>')).toThrow('document type')
  expect(() => parseOsmFile('<html/>')).toThrow('Invalid OSM XML')
  expect(() => parseOsmFile('nonsense')).toThrow('Invalid file')
  expect(() => osmFeatureCollection({ elements: [], remark: 'timed out' })).toThrow('could not finish')
})

test('accepts flat and nested GeoJSON properties and skips invalid WGS84 coordinates', () => {
  const f = { type: 'Feature', id: 'way/558', properties: { tags: { landuse: 'forest' }, name: 'Wood' },
    geometry: { type: 'Polygon', coordinates: [shell.map(p => [p.lon, p.lat])] } }
  const fc = osmFeatureCollection({ type: 'FeatureCollection', source: { name: 'Extract' }, features: [
    f, { ...f, geometry: { type: 'Point', coordinates: [411111, 399999] } },
    { ...f, properties: { waterway: 'river' }, geometry: { type: 'LineString', coordinates: [[1, 1], [2, 2]] } },
  ] })
  expect(fc.source?.name).toBe('Extract')
  expect(fc.skipped).toBe(1)
  expect(fc.features.map(f => f.properties)).toMatchObject([{ landuse: 'forest', name: 'Wood' }, { waterway: 'river' }])
})

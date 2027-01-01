/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { deflateSync } from 'node:zlib'
import { parseOsmPbf } from '../src/geographic-pbf'

// Small explicit wire-format fixtures, independent of the reader.
function integer(n: number) {
  let value = BigInt.asUintN(64, BigInt(n))
  const out: number[] = []
  while (value > 127) {
    out.push(Number(value & 127n) | 128)
    value >>= 7n
  }
  return [...out, Number(value)]
}
function field(key: number, value: number | number[] | string) {
  if (typeof value === 'number') return [...integer(key * 8), ...integer(value)]
  const data = typeof value === 'string' ? [...Buffer.from(value)] : value
  return [...integer(key * 8 + 2), ...integer(data.length), ...data]
}
const zig = (n: number) => n < 0 ? -2 * n - 1 : 2 * n
const vector = (key: number, values: number[]) => field(key, values.flatMap(integer))
function frame(type: string, payload: number[]) {
  const header = [...field(1, type), ...field(3, payload.length)]
  return Uint8Array.from([0, 0, 0, header.length, ...header, ...payload])
}
function header(extra = 'DenseNodes') {
  return frame('OSMHeader', field(1, [...field(4, 'OsmSchema-V0.6'), ...field(4, extra)]))
}
const strings = field(1, ['', 'building', 'house', 'power', 'pole', 'type', 'multipolygon', 'outer'].flatMap(s => field(1, s)))
const dense = [
  ...vector(1, [9000000001, 1, 1, 1].map(zig)),
  ...vector(8, [530000000, 0, 10, 0].map(zig)),
  ...vector(9, [-10000000, 10, 0, -10].map(zig)),
  ...vector(10, [3, 4, 0, 0, 0, 0]),
]
const way = [...field(1, 55), ...vector(8, [9000000001, 1, 1, 1, -3].map(zig))]
const relation = [
  ...field(1, 42), ...vector(2, [5, 1]), ...vector(3, [6, 2]),
  ...vector(8, [7]), ...vector(9, [zig(55)]), ...vector(10, [1]),
]
const data = [...strings, ...field(2, field(2, dense))]
const more = [...strings, ...field(2, field(3, way)), ...field(2, field(4, relation))]
function compressed(raw: number[], delta = 0) {
  return frame('OSMData', [...field(2, raw.length + delta), ...field(3, [...deflateSync(Uint8Array.from(raw))])])
}

test('reads zlib dense nodes, 64-bit deltas and raw cross-block multipolygon references', async () => {
  const fc = await parseOsmPbf(new Blob([header(), compressed(data), frame('OSMData', field(1, more))]))
  expect(fc.skipped).toBe(0)
  expect(fc.features).toEqual([
    { type: 'Feature', id: 'node/9000000001', properties: { power: 'pole' }, geometry: { type: 'Point', coordinates: [-1, 53] } },
    { type: 'Feature', id: 'relation/42', properties: { type: 'multipolygon', building: 'house' },
      geometry: { type: 'Polygon', coordinates: [[[-1, 53], [-.999999, 53], [-.999999, 53.000001], [-1, 53.000001], [-1, 53]]] } },
  ])
})

test('decodes simple nodes and inline way coordinates with signed offsets and custom scale', async () => {
  const node = [...field(1, zig(7)), ...field(2, 3), ...field(3, 4), ...field(8, zig(1)), ...field(9, zig(-2))]
  const locations = [...way, ...field(2, 1), ...field(3, 2), ...vector(9, [0, 0, 2, 0, 1]), ...vector(10, [0, 2, 0, 1, 0])]
  const block = [...strings, ...field(2, field(1, node)), ...field(2, field(3, locations)),
    ...field(17, 1000), ...field(19, 53000000000), ...field(20, -1000000000)]
  const fc = await parseOsmPbf(new Blob([header(), compressed(block)]))
  expect(fc.features[0]?.geometry.coordinates).toEqual([-1.000002, 53.000001])
  expect(fc.features[1]?.geometry.type).toBe('Polygon')
})

test('rejects unsupported snapshots, compression, malformed field lengths and excess expansion', async () => {
  const blob = new Blob([header(), compressed(data)])
  await expect(parseOsmPbf(blob.slice(0, blob.size - 1))).rejects.toThrow('length')
  await expect(parseOsmPbf(new Blob([header('HistoricalInformation')]))).rejects.toThrow('HistoricalInformation')
  await expect(parseOsmPbf(new Blob([compressed(data)]))).rejects.toThrow('header')
  await expect(parseOsmPbf(new Blob([header(), frame('OSMData', field(7, [1]))]))).rejects.toThrow('zlib')
  await expect(parseOsmPbf(new Blob([header(), compressed(data, -1)]))).rejects.toThrow('compressed data')
  await expect(parseOsmPbf(new Blob([header(), compressed(data, 1)]))).rejects.toThrow('expanded size')
  const bomb = frame('OSMData', [...field(2, 32 * 1024 * 1024), ...field(3, [0])])
  await expect(parseOsmPbf(new Blob([header(), bomb]))).rejects.toThrow('smaller area')
  await expect(parseOsmPbf(new Blob([header(), compressed([...strings, ...field(2, field(2, vector(1, [2])))])]))).rejects.toThrow('dense node vectors')
  await expect(parseOsmPbf(new Blob([header(), compressed([...strings, 128])]))).rejects.toThrow('varint')
})

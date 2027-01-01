// SPDX-License-Identifier: Apache-2.0
import { osmFeatureCollection, type OsmCollection } from './geographic-osm'

// OSM snapshot subset of https://wiki.openstreetmap.org/wiki/PBF_Format.
// Each fileblock has its own string table, coordinate origin and scaling.
// Only the decoded entities survive between blocks, so way references can
// span them without keeping the decompressed file in memory.
const MiB = 1024 * 1024, maxFile = 64 * MiB, maxBlock = 32 * MiB
const decoder = new TextDecoder('utf-8', { fatal: true })
const invalid = (what: string) => Error('Invalid OSM PBF ' + what + '.')
const tooLarge = () => Error('OSM PBF exceeds import limits. Clip to a smaller area with complete ways.')
type Value = number | Uint8Array

function checked(n: number) {
  if (!Number.isSafeInteger(n)) throw invalid('integer')
  return n
}

class Reader {
  pos = 0
  constructor(readonly data: Uint8Array) {}
  take(n: number) {
    if (n < 0 || n > this.data.length - this.pos) throw invalid('length')
    const start = this.pos
    this.pos += n
    return this.data.subarray(start, this.pos)
  }
  int() {
    // Common OSM identifiers are wider than 32 bits. Use exact arithmetic
    // through seven bytes and handle signed int64 offsets separately.
    let n = 0, scale = 1
    for (let i = 0; i < 7; i++) {
      const b = this.data[this.pos++]
      if (b === undefined) throw invalid('varint')
      n += (b & 127) * scale
      if (b < 128) return n
      scale *= 128
    }
    let big = BigInt(n)
    for (let i = 7; i < 10; i++) {
      const b = this.data[this.pos++]
      if (b === undefined || (i === 9 && b > 1)) throw invalid('varint')
      big |= BigInt(b & 127) << BigInt(7 * i)
      if (b < 128) return checked(Number(BigInt.asIntN(64, big)))
    }
    throw invalid('varint')
  }
}

function bytes(value: Value | undefined) {
  if (value === undefined || typeof value === 'number') throw invalid('message')
  return value
}
function number(value: Value | undefined) {
  if (typeof value !== 'number') throw invalid('field')
  return value
}
function signed(v: number) {
  if (v < 0) throw invalid('signed value')
  return v % 2 ? -(v + 1) / 2 : v / 2
}
function message(data: Uint8Array) {
  const input = new Reader(data), fields = new Map<number, Value[]>()
  let count = 0
  while (input.pos < data.length) {
    const key = input.int(), field = Math.floor(key / 8), wire = key % 8
    if (field <= 0 || field > 536870911) throw invalid('field number')
    if (++count > 250000) throw tooLarge()
    if (wire === 1 || wire === 5) { input.take(wire === 1 ? 8 : 4); continue }
    if (wire !== 0 && wire !== 2) throw invalid('wire type')
    const value = wire === 0 ? input.int() : input.take(input.int())
    const list = fields.get(field)
    if (list) list.push(value)
    else fields.set(field, [value])
  }
  function all(key: number) { return fields.get(key) ?? [] }
  function one(key: number) {
    const values = all(key)
    if (values.length > 1) throw invalid('duplicate field')
    return values[0]
  }
  function vector(key: number, max: number, delta = false) {
    const out: number[] = []
    let current = 0
    function push(n: number) {
      if (out.length >= max) throw tooLarge()
      current = delta ? checked(current + signed(n)) : n
      out.push(current)
    }
    for (const arg of all(key)) {
      if (typeof arg === 'number') push(arg)
      else {
        const input = new Reader(arg)
        while (input.pos < arg.length) push(input.int())
      }
    }
    return out
  }
  return { one, all, vector }
}

async function unpack(data: Uint8Array, remaining: number) {
  const blob = message(data), raw = blob.one(1), compressed = blob.one(3)
  if ([4, 5, 6, 7].some(key => blob.one(key) !== undefined)) throw Error('Only raw or zlib OSM PBF extracts are supported.')
  if ((raw === undefined) === (compressed === undefined)) throw invalid('compression')
  const size = number(blob.one(2) ?? bytes(raw).length)
  if (size <= 0 || size >= maxBlock || size > remaining) throw tooLarge()
  if (raw !== undefined) {
    if (bytes(raw).length !== size) throw invalid('raw size')
    return bytes(raw)
  }
  if (typeof DecompressionStream === 'undefined') throw Error('This browser cannot inflate OSM PBF. Import OSM JSON instead.')
  const source = new Blob([Uint8Array.from(bytes(compressed))])
  const reader = source.stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const result = new Uint8Array(size)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.byteLength > size) { await reader.cancel(); throw invalid('expanded size') }
      result.set(value, offset)
      offset += value.byteLength
    }
  } catch { throw invalid('compressed data') }
  if (offset !== size) throw invalid('expanded size')
  return result
}

type Snapshot = { elements: unknown[]; refs: number; tags: number }
function readBlock(data: Uint8Array, state: Snapshot) {
  const block = message(data), table = message(bytes(block.one(1))).all(1)
  const strings = table.map(v => {
    if (bytes(v).length > 65536) throw tooLarge()
    return decoder.decode(bytes(v))
  })
  if (strings[0] !== '') throw invalid('string table')
  const scale = number(block.one(17) ?? 100), lat0 = number(block.one(19) ?? 0), lon0 = number(block.one(20) ?? 0)
  if (scale <= 0 || scale > 2147483647) throw invalid('granularity')
  function coordinate(y: number | undefined, x: number | undefined) {
    if (x === undefined || y === undefined) throw invalid('coordinates')
    const lat = checked(lat0 + checked(scale * y)) / 1e9, lon = checked(lon0 + checked(scale * x)) / 1e9
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw invalid('coordinates')
    return { lat, lon }
  }
  function lookup(i: number | undefined) {
    if (i === undefined || strings[i] === undefined) throw invalid('string index')
    return strings[i]
  }
  function tag(keys: number[], vals: number[]) {
    if (keys.length !== vals.length) throw invalid('tag pairs')
    state.tags += keys.length
    if (keys.length > 4096 || state.tags > 1000000) throw tooLarge()
    return keys.length ? Object.fromEntries(keys.map((key, i) => [lookup(key), lookup(vals[i])])) : undefined
  }
  const add = (object: unknown) => {
    if (state.elements.length >= 600000) throw tooLarge()
    state.elements.push(object)
  }
  const memberTypes = ['node', 'way', 'relation']
  for (const part of block.all(2)) {
    const group = message(bytes(part))
    if (group.all(5).length) throw Error('Import an OSM PBF snapshot without changesets.')
    for (const kind of [1, 2, 3, 4]) for (const row of group.all(kind)) {
      const r = message(bytes(row))
      if (kind === 2) {
        const n = 600000 - state.elements.length
        const ids = r.vector(1, n, true), lat = r.vector(8, n, true), lon = r.vector(9, n, true)
        const pairs = r.vector(10, 2600000)
        if (ids.length !== lat.length || ids.length !== lon.length) throw invalid('dense node vectors')
        let cursor = 0
        for (const [i, id] of ids.entries()) {
          let tags
          if (pairs.length) {
            const keys: number[] = [], vals: number[] = []
            while (pairs[cursor] !== 0) {
              if (keys.length >= 4096) throw tooLarge()
              keys.push(number(pairs[cursor++]))
              vals.push(number(pairs[cursor++]))
            }
            cursor++
            tags = tag(keys, vals)
          }
          add({ type: 'node', id, tags, ...coordinate(lat[i], lon[i]) })
        }
        if (cursor !== pairs.length) throw invalid('dense tags')
        continue
      }
      const id = number(r.one(1)), tags = tag(r.vector(2, 4096), r.vector(3, 4096))
      if (kind === 1) {
        add({ type: 'node', id: signed(id), tags, ...coordinate(signed(number(r.one(8))), signed(number(r.one(9)))) })
        continue
      }
      const refs = kind === 3 ? r.vector(8, 200000, true) : r.vector(9, 10000, true)
      state.refs += refs.length
      if (state.refs > 2000000) throw tooLarge()
      if (kind === 3) {
        const lat = r.vector(9, refs.length, true), lon = r.vector(10, refs.length, true)
        if ((lat.length || lon.length) && (lat.length !== refs.length || lon.length !== refs.length)) throw invalid('way coordinates')
        const geometry = lat.length ? lat.map((y, i) => coordinate(y, lon[i])) : undefined
        add({ type: 'way', id, tags, nodes: refs, geometry })
      } else {
        const roles = r.vector(8, refs.length), types = r.vector(10, refs.length)
        if (refs.length !== roles.length || refs.length !== types.length) throw invalid('relation members')
        const members = refs.map((ref, i) => {
          const type = memberTypes[number(types[i])]
          if (!type) throw invalid('member type')
          return { type, role: lookup(roles[i]), ref }
        })
        add({ type: 'relation', id, tags, members })
      }
    }
  }
}

/** Read a bounded raw or zlib-compressed OSM 0.6 snapshot, including dense
 * nodes, ways with inline locations, and multipolygon relation membership. */
export async function parseOsmPbf(blob: Blob): Promise<OsmCollection> {
  if (blob.size > maxFile) throw tooLarge()
  let offset = 0, expanded = 0, blocks = 0, header = false
  const state: Snapshot = { elements: [], refs: 0, tags: 0 }
  async function read(n: number) {
    if (n <= 0 || n > blob.size - offset) throw invalid('block length')
    const result = await blob.slice(offset, offset + n).arrayBuffer()
    offset += n
    return new Uint8Array(result)
  }
  while (offset < blob.size) {
    if (++blocks > 4096) throw tooLarge()
    const length = new DataView((await read(4)).buffer).getUint32(0)
    if (length >= 65536) throw invalid('header length')
    const framing = message(await read(length)), kind = decoder.decode(bytes(framing.one(1)))
    const size = number(framing.one(3))
    if (size > maxBlock) throw tooLarge()
    const payload = await read(size)
    if (kind !== 'OSMHeader' && kind !== 'OSMData') continue
    const content = await unpack(payload, maxFile - expanded)
    expanded += content.length
    if (kind === 'OSMHeader') {
      if (header) throw invalid('duplicate header')
      const required = message(content).all(4).map(v => decoder.decode(bytes(v)))
      const unsupported = required.find(s => !['OsmSchema-V0.6', 'DenseNodes'].includes(s))
      if (unsupported !== undefined) throw Error('Unsupported OSM PBF requirement ' + unsupported.slice(0, 100) + '. Import a current snapshot.')
      if (!required.includes('OsmSchema-V0.6')) throw invalid('schema')
      header = true
    } else {
      if (!header) throw invalid('missing header')
      readBlock(content, state)
    }
  }
  if (!header || !state.elements.length) throw invalid('empty snapshot')
  return osmFeatureCollection({ elements: state.elements })
}

// SPDX-License-Identifier: Apache-2.0
import type { DynamicInput } from '@permitzip/bim-pack-civil/ui'

export interface StormSeries {
  id: string
  unit: string
  values: number[]
}

/** Read the pinned EPA 5.2 binary layout for routed flow only. Reject a
 * different solver, pollutant columns, errors or incomplete timesteps. */
export function readSwmmOutput(bytes: Uint8Array, ids: DynamicInput['ids']) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const int = (address: number) => view.getInt32(address, true)
  const trailer = view.byteLength - 24
  if (trailer < 28 || int(0) !== 516114522 || int(trailer + 20) !== int(0) ||
    int(trailer + 16) || int(4) !== 52002 || int(8) !== 4 || int(12) || int(24)) {
    throw Error('Expected complete SWMM 5.2.2 hydraulic output in L/s.')
  }
  const n = int(16), m = int(20)
  const start = int(trailer + 8), count = int(trailer + 12)
  const system = n * 6 + m * 5
  const stride = 8 + 4 * (system + 15)
  if (start < 28 || count < 1 || n < 1 || m < 1 || start + count * stride !== trailer ||
    n + m !== Object.keys(ids).length) throw Error('Inconsistent SWMM result dimensions.')
  const interval = int(start - 4)
  let at = int(trailer)
  const columns = new Map<string, number>()
  const series: StormSeries[] = []
  function track(id: string, unit: string, column: number) {
    const values: number[] = []
    for (let i = 0; i < count; i++) {
      const q = view.getFloat32(start + i * stride + 8 + column * 4, true)
      if (!Number.isFinite(q)) throw Error('Non-finite result for ' + id)
      values.push(q)
    }
    series.push({ id, unit, values })
  }
  track('Inflow', 'L/s', system + 9)
  track('Outflow', 'L/s', system + 11)
  track('Flooding', 'L/s', system + 10)
  track('Stored', 'm³', system + 12)
  for (let i = 0; i < n + m; i++) {
    const end = at + 4 + int(at)
    const key = new TextDecoder().decode(bytes.subarray(at + 4, end))
    if (!ids[key] || columns.has(key) || end > int(trailer + 4)) throw Error('Unexpected SWMM asset key.')
    at = end
    columns.set(key, i)
    if (i < n) {
      track(ids[key] + ' · HGL', 'm', 6 * i + 1)
      track(ids[key] + ' · depth', 'm', 6 * i)
      track(ids[key] + ' · flooding', 'L/s', 6 * i + 5)
    } else track(ids[key] + ' · flow', 'L/s', 6 * n + 5 * (i - n))
  }
  return { series, interval, count }
}

/** RPT summaries include events between binary reporting intervals. */
export function routingSummary(report: string, ids: DynamicInput['ids']) {
  const lines = report.split(/\r?\n/).map(s => s.trim())
  function metric(label: string) {
    const row = lines.find(s => s.startsWith(label))
    const value = Number(row?.split(/\s+/).pop())
    if (!Number.isFinite(value)) throw Error('Missing SWMM statistic ' + label)
    return value
  }
  function section(label: string) {
    const start = lines.indexOf(label)
    const table = new Map<string, string[]>()
    if (start < 0) return table
    for (const row of lines.slice(start + 2)) {
      if (row.startsWith('***')) break
      const [key, ...columns] = row.split(/\s+/)
      if (key && (key === 'System' || Object.hasOwn(ids, key))) table.set(key, columns)
    }
    return table
  }
  const levels = section('Node Depth Summary')
  const surcharge = section('Node Surcharge Summary')
  const flooding = section('Node Flooding Summary')
  const flows = section('Link Flow Summary')
  const full = section('Conduit Surcharge Summary')
  const outfalls = section('Outfall Loading Summary')
  const peakLps = Number(outfalls.get('System')?.[2])
  if (!Number.isFinite(peakLps) || !levels.size || !flows.size) throw Error('Incomplete SWMM routing report.')
  const nodes = Array.from(levels, ([key, row]) => ({
    key, id: ids[key], type: row[0], maxDepthM: Number(row[2]), maxHglM: Number(row[3]),
    surchargeHours: Number(surcharge.get(key)?.[1] ?? 0), surcharged: surcharge.has(key),
    flooded: flooding.has(key), peakFloodLps: Number(flooding.get(key)?.[1] ?? 0),
    floodedM3: Number(flooding.get(key)?.[4] ?? 0) * 1000,
  }))
  const links = Array.from(flows, ([key, row]) => ({
    key, id: ids[key], type: row[0], peakLps: Number(row[1]), fullHours: Number(full.get(key)?.[0] ?? 0),
    maxVelocityMps: row[0] === 'CONDUIT' ? row[4] : undefined,
    depthRatio: row[0] === 'CONDUIT' ? row[6] : undefined,
  }))
  let category = ''
  const warnings: string[] = []
  for (const row of lines) {
    if (row === 'Time-Step Critical Elements') category = ''
    if (['Highest Continuity Errors', 'Highest Flow Instability Indexes', 'Most Frequent Nonconverging Nodes'].includes(row)) category = row
    if (row.startsWith('WARNING')) warnings.push(row)
    else if (category && /^(Link|Node) \S+ \(/.test(row)) {
      warnings.push(category + ' · ' + row.replace(/^(Link|Node) (\S+)/, (_, type: string, key: string) => type + ' ' + (ids[key] ?? key)))
    }
  }
  return {
    peakLps, nodes, links, continuityPct: metric('Continuity Error'), nonConvergingPct: metric('% of Steps Not Converging'),
    inflowM3: metric('External Inflow') * 1000, outflowM3: metric('External Outflow') * 1000,
    initialM3: metric('Initial Stored Volume') * 1000, floodM3: metric('Flooding Loss') * 1000, storedM3: metric('Final Stored Volume') * 1000,
    warnings,
  }
}

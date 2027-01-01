/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { assessHydraulics, downstreamPath, drainageExampleSettings, existingNetworkSchema } from '@permitzip/bim-pack-civil/ui'
import { millLaneChanges, millLaneDrainage, millLaneProposed } from '../src/editor/civil/mill-lane-drainage'

test('R08 survey traces flow on both references and does not invent an outlet or storage credit', () => {
  const tags = (n: typeof millLaneDrainage) => [...n.nodes, ...n.pipes].map(q => q.id).sort()
  expect(Object.keys(millLaneChanges).sort()).toEqual(tags(millLaneDrainage))
  expect(Object.values(millLaneChanges).sort()).toEqual(tags(millLaneProposed))
  expect(Object.entries(millLaneChanges).filter(([a, b]) => a === b)).toHaveLength(53)
  for (const data of [millLaneDrainage, millLaneProposed]) {
    const network = existingNetworkSchema.parse(data)
    expect(network.nodes.filter(n => n.kind === 'Gully')).toHaveLength(24)
    expect(network.pipes).toHaveLength(42)
    const report = assessHydraulics(network, drainageExampleSettings, { replaced: [], additions: [] })
    expect(report.rows.filter(r => r.kind === 'Outfall').map(r => [r.id, r.capacity]).sort()).toEqual([
      ['SW-N-MH08', undefined], ['SW-S-MH08', undefined],
    ])
    expect(report.rows.filter(r => r.kind === 'Pipe').every(r => (r.gradient ?? 0) > 0)).toBe(true)
    expect(report.warnings.join(' ')).toMatch(/study boundary/)
  }
  expect(downstreamPath(millLaneDrainage, 'SW-M-P01')).toEqual([
    'SW-M-P01', 'SW-N-MH05', 'SW-N-P05', 'SW-N-MH06', 'SW-N-P06', 'SW-N-MH07', 'SW-N-P07', 'SW-N-MH08',
  ])
  const baseline = assessHydraulics(millLaneDrainage, drainageExampleSettings, { replaced: [], additions: [] })
  expect(baseline.existing).toBeCloseTo(32.36906, 4)
  expect(baseline.blocked).toEqual([])
})

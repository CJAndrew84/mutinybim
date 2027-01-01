/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { assessHydraulics, downstreamPath, drainageExampleSettings, existingNetworkSchema } from '@permitzip/bim-pack-civil/ui'
import { millLaneChanges, millLaneDrainage, millLaneProposed } from '../src/editor/civil/mill-lane-drainage'
import { millLaneDrainageLink } from '../src/editor/civil/mill-lane-drainage-ids'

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

test('R08 SW01 links target the correct IFC objects and count inferred counterparts once', () => {
  const survey = existingNetworkSchema.parse(millLaneDrainage)
  survey.nodes.reverse()
  for (const n of survey.nodes) { n.condition = 'Good'; n.offsiteLps = 0.5 }
  const tags = Object.keys(millLaneChanges)
  const existing = millLaneDrainageLink('mill-lane-existing', survey, tags)
  const proposed = millLaneDrainageLink('mill-lane-proposed', survey, tags)
  expect(existing?.inferred).toBe(0)
  expect(proposed?.inferred).toBe(33)
  for (const link of [existing, proposed]) expect(new Set(link?.globalIds).size).toBe(86)
  const ids = ['SW-N-MH01', 'SW-M-GL01', 'SW-M-GL01']
  expect(millLaneDrainageLink('mill-lane-existing', survey, ids)).toEqual({
    referenceId: 'mill-lane-existing', inferred: 0, globalIds: ['2vaiEW_rDUKhkpb7ozSTVZ', '21bduA3NXKYOxF9mrArZv3'],
  })
  expect(millLaneDrainageLink('mill-lane-studies', survey, ids)).toEqual({
    referenceId: 'mill-lane-proposed', inferred: 1, globalIds: ['2vaiEW_rDUKhkpb7ozSTVZ', '3k80D7afbVl8$xsYA4GbX_'],
  })
})

test('R08 SW01 lookup rejects unrelated sources, unknown IDs and changes to survey geometry or connectivity', () => {
  const stage = 'mill-lane-proposed'
  const ids = ['SW-M-GL01']
  expect(millLaneDrainageLink('unrelated', millLaneDrainage, ids)).toBeUndefined()
  expect(millLaneDrainageLink(stage, millLaneDrainage, [...ids, 'SW-M-GL01A'])).toBeUndefined()
  for (const survey of [
    millLaneProposed,
    { ...millLaneDrainage, nativeSystemId: 'local' },
    { ...millLaneDrainage, source: 'Another SW01 survey' },
    { ...millLaneDrainage, nodes: millLaneDrainage.nodes.map(n => ({ ...n, x: n.x + 0.001 })) },
    { ...millLaneDrainage, pipes: millLaneDrainage.pipes.map(p => ({ ...p, from: p.to })) },
  ]) expect(millLaneDrainageLink(stage, survey, ids)).toBeUndefined()
})

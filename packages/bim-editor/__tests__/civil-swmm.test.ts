/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { defaultDynamicSettings, drainageExampleSettings, existingStudy, type DrainageJob } from '@permitzip/bim-pack-civil/ui'
import { routeStorm } from '../src/editor/civil/swmm-engine'
import { readSwmmOutput, routingSummary } from '../src/editor/civil/swmm-results'
import { millLaneDrainage } from '../src/editor/civil/mill-lane-drainage'

// The web-only Emscripten bootstrap looks for a script URL before using
// its embedded wasm. Keep Node's TextDecoder and standard memory APIs.
beforeAll(() => Object.assign(globalThis, { window: {}, document: { currentScript: null } }))
afterAll(() => {
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'document')
})
const settings = { ...drainageExampleSettings, existing: existingStudy(millLaneDrainage) }

test('route R08 in the shipped browser engine and compare binary ordinates to the independent text report', async () => {
  const job = { Settings: settings, Units: 'm' } as DrainageJob
  const result = await routeStorm(job, 'existing', defaultDynamicSettings, new AbortController().signal)
  expect(result.report).toContain('Build 5.2.2')
  expect(result.summary.peakLps).toBeCloseTo(32.37, 1)
  expect(result.summary.nodes.some(n => n.flooded)).toBe(false)
  expect(result.series.slice(0, 3).map(s => Math.max(...s.values))).toEqual([
    expect.closeTo(32.37, 1), expect.closeTo(32.37, 1), 0,
  ])
  expect(result.series.some(s => s.id === 'SW-S-MH06 · HGL')).toBe(true)
  expect(result.series.some(s => s.id === 'SW-M-P01 · flow' && Math.max(...s.values) > 0)).toBe(true)
  expect(Math.abs(result.summary.continuityPct)).toBeLessThan(.5)
}, 30000)

test('show overload between samples and reject incomplete outputs', async () => {
  const job = { Settings: { ...settings, rain: 900 }, Units: 'm' } as DrainageJob
  const result = await routeStorm(job, 'existing', { ...defaultDynamicSettings, profile: 'triangular' }, new AbortController().signal)
  expect(result.summary.nodes.some(n => n.flooded && n.peakFloodLps > 0)).toBe(true)
  expect(result.summary.floodM3).toBeGreaterThan(0)
  expect(result.series[2]?.values.some(v => v > 0)).toBe(true)
  expect(() => readSwmmOutput(new Uint8Array(24), {})).toThrow()
  expect(() => routingSummary('', {})).toThrow()
  const controller = new AbortController()
  controller.abort()
  await expect(routeStorm(job, 'existing', defaultDynamicSettings, controller.signal)).rejects.toThrow()
}, 30000)

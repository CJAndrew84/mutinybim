/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { PlanReferences } from '../src/editor/civil/CivilExplorer'
import { ReferencePosition } from '../demo/civil-static/ReferencePosition'
import { usePlacedLayers } from '../demo/civil-static/plan-links'
import { staticLinks } from '../demo/civil-static/static-links'

const oldFetch = global.fetch
const base = [{ name: 'Paving', paths: ['M0,0 500,0'] }, { name: 'Studies', paths: ['M100,0 220,0'] }]
beforeEach(() => {
  localStorage.clear()
  const records = ['site', 'study'].map(id => ({ models: ['study'], id, label: id, bytes: 12, sourceBytes: 45, issued: '2026-12-25T11:10:59Z' }))
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => records })
})
afterEach(() => { global.fetch = oldFetch; localStorage.clear() })

it('moves the selected link in the plan and 3D viewer, persists per workspace and resets to the original coordinates', async () => {
  const linked = (await staticLinks('study', 'slot-a'))!
  const refresh = jest.fn()
  const off = linked.subscribe(refresh)
  function Host() {
    const layers = usePlacedLayers(linked, base)
    return <MutinyThemeProvider colorScheme="light">
      <ReferencePosition linked={linked} />
      <svg><PlanReferences layers={layers} hidden={[]} /></svg>
    </MutinyThemeProvider>
  }
  render(<Host />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  function change(label: string, value: string) { fireEvent.change(screen.getByLabelText(label), { target: { value } }) }
  click('Position references')
  change('Reference model', 'study')
  change('Move east (m)', '2.25')
  change('Move north (m)', '-0.75')
  change('Move up (m)', '0.45')
  change('Rotation (°)', '360')
  click('Save position')
  expect(screen.getByRole('alert')).toHaveTextContent('Rotation')
  expect(refresh).not.toHaveBeenCalled()
  change('Rotation (°)', '90')
  click('Save position')
  expect(refresh).toHaveBeenCalledTimes(1)
  const plan = screen.getByLabelText('Reference geometry')
  expect(plan.children[0]).not.toHaveAttribute('transform')
  expect(plan.children[1]).toHaveAttribute('transform', 'translate(2250 -750) rotate(90)')
  const [fixed, moved] = await linked.sessionReferences('study')
  expect(fixed?.ifcPlacement).toBeNull()
  expect(moved?.ifcPlacement).toEqual([
    [expect.closeTo(0), -1, 0, 2.25], [1, expect.closeTo(0), 0, -.75], [0, 0, 1, .45], [0, 0, 0, 1],
  ])
  const reopened = (await staticLinks('study', 'slot-a'))!, other = (await staticLinks('study', 'slot-b'))!
  expect((await reopened.sessionReferences('study'))[1]?.ifcPlacement).toEqual(moved?.ifcPlacement)
  expect((await other.sessionReferences('study'))[1]?.ifcPlacement).toBeNull()
  click('Position references')
  click('Reset to origin')
  click('Save position')
  expect(plan.children[1]).not.toHaveAttribute('transform')
  expect((await linked.sessionReferences('study'))[1]?.ifcPlacement).toBeNull()
  off()
})

it('rejects unknown reference IDs and non-finite positions', async () => {
  const linked = (await staticLinks('study', 'slot-c'))!
  expect(() => linked.place('not-a-file', { x: 0, y: 0, z: 0, rotationDeg: 0 })).toThrow('Choose a linked model')
  expect(() => linked.place('site', { x: NaN, y: 4, z: 0, rotationDeg: 0 })).toThrow()
  expect(localStorage.length).toBe(0)
})

it('isolates the live 3D corridor without losing reference placement or the plan controls', async () => {
  const linked = (await staticLinks('study', 'slot-visible'))!
  linked.place('study', { x: 1, y: 2, z: 3, rotationDeg: 0 })
  const files = await linked.sessionReferences('study')
  const refresh = jest.fn()
  const off = linked.subscribe(refresh)
  render(<MutinyThemeProvider><ReferencePosition linked={linked} /></MutinyThemeProvider>)
  const toggle = screen.getByRole('button', { name: 'Linked IFC in 3D' })
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(await linked.sessionReferences('study')).toEqual([])
  expect(linked.snapshot()).toHaveLength(2)
  fireEvent.click(toggle)
  expect(await linked.sessionReferences('study')).toEqual(files)
  expect(refresh).toHaveBeenCalledTimes(2)
  off()
})

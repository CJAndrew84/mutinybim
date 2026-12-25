/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { siteOf, type Command } from '@permitzip/bim-kernel'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { ProjectGrid } from '../src/editor/civil/ProjectGrid'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

function setup() {
  const model = twoLevels('civil-grid-test')
  model.ok(corridorCommand('test-road', 'L1', toDesign(toDraft())))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const saved = jest.fn()
  const view = (blocked = false) => <MutinyThemeProvider>
    <ProjectGrid model={model.head} services={{ submit }} blocked={blocked} onSubmitted={saved} />
  </MutinyThemeProvider>
  const u = render(view())
  return { model, submit, saved, refresh: (blocked = false) => u.rerender(view(blocked)) }
}

const button = (name: string) => screen.getByRole('button', { name })
const set = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })

test('the grid preview, shared base point and north are one atomic edit that keeps every local design coordinate', () => {
  const { model, saved, submit, refresh } = setup()
  model.ok({ type: 'set_project_origin', mode: 'move_point', position: { x: 2000, y: 3000, z: 4000 } })
  refresh()
  const before = listCorridors(model.head)
  const revision = model.head.revision
  fireEvent.click(button('Project grid'))
  expect(button('Apply grid')).toBeDisabled()
  set('Projected CRS', '27700')
  set('Grid name', 'Training grid')
  set('Horizontal datum', 'OSGB36')
  set('Vertical datum', 'Newlyn')
  set('Grid scale', '0.9996')
  set('CRS unit', 'm')
  set('Base easting (m)', '425000')
  set('Base northing (m)', '370000')
  set('Base level (m)', '100')
  set('True north (°)', '90')
  expect(screen.getByLabelText('Proposed model origin')).toHaveTextContent('E 425003.0000 · N 369998.0000')
  expect(screen.getByLabelText('Proposed model origin')).toHaveTextContent('Level 96.0000')
  expect(submit).not.toHaveBeenCalled()
  fireEvent.click(button('Apply grid'))
  expect(submit).toHaveBeenCalledTimes(1)
  expect(saved).toHaveBeenCalledTimes(1)
  expect(model.head.revision).toBe(revision + 1)
  expect(listCorridors(model.head)).toEqual(before)
  expect(siteOf(model.head)).toMatchObject({
    crs: { crsCode: 'EPSG:27700', crsLabel: 'Training grid', gridScaleFactor: .9996, horizontalDatum: 'OSGB36', verticalDatum: 'Newlyn', linearUnit: 'm' },
    basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
    basePoint: { x: 2000, y: 3000, z: 4000 }, trueNorthDeg: 90,
  })
  refresh()
  fireEvent.click(button('Project grid'))
  expect(button('Apply grid')).toBeDisabled()
  set('Vertical datum', 'Demo')
  fireEvent.click(button('Apply grid'))
  expect(submit.mock.calls[1]?.[0]).toMatchObject({ commands: [{ type: 'set_site_crs', crs: { verticalDatum: 'Demo' } }] })
  expect(siteOf(model.head).crs?.crsCode).toBe('EPSG:27700')
})

test('invalid values, cancelled edits, stale previews and read-only projects do not change the site', () => {
  const { model, submit, refresh } = setup()
  fireEvent.click(button('Project grid'))
  set('Horizontal datum', 'OSGB36')
  expect(button('Apply grid')).toBeEnabled()
  for (const [field, value] of [['Grid scale', '0'], ['True north (°)', '361'], ['Base easting (m)', ''], ['Base northing (m)', '1e12'],
    ['Projected CRS', 'EPSG:'], ['Base level (m)', 'Infinity']] as const) {
    const input = screen.getByLabelText(field)
    const old = input instanceof HTMLInputElement ? input.value : ''
    set(field, value)
    expect(button('Apply grid')).toBeDisabled()
    set(field, old)
    expect(button('Apply grid')).toBeEnabled()
  }
  model.ok({ type: 'set_true_north', angleDeg: 32 })
  refresh()
  expect(button('Apply grid')).toBeDisabled()
  fireEvent.click(button('Cancel'))
  refresh(true)
  expect(button('Project grid')).toBeDisabled()
  expect(submit).not.toHaveBeenCalled()
  expect(siteOf(model.head).trueNorthDeg).toBe(32)
})

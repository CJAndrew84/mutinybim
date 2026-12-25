/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { Command } from '@permitzip/bim-kernel'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { CivilWorkspace } from '../src/editor/civil/CivilWorkspace'
import { waitingRibbon } from '../src/editor/civil/civil-tab'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

function fixture(initialAssemblyId?: string) {
  const model = twoLevels('workspace')
  const design = toDesign(toDraft())
  model.submit(corridorCommand('sample', 'L1', design))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const services = { submit, selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  const view = (blocked: string | null = null) => <MutinyThemeProvider>
    <CivilWorkspace initialAssemblyId={initialAssemblyId} model={model.head} services={{ ...services, editBlocked: blocked }} actions={waitingRibbon('Unavailable')} dock={null} onClose={jest.fn()} />
  </MutinyThemeProvider>
  const result = render(view())
  return { model, submit, renderModel: (blocked?: string) => result.rerender(view(blocked)) }
}

function set(label: string, value: string) {
  const control = screen.getByLabelText(label)
  fireEvent.focus(control)
  fireEvent.change(control, { target: { value } })
  fireEvent.blur(control)
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('shares stationing, properties, schedules, undo, edit restrictions and versioned model writes', () => {
  const { model, submit, renderModel } = fixture()
  click('Vertical')
  set('Chainage (m)', '24')
  click('Insert PVI at 24.000')
  set('PVI level (m)', '0.8')
  set('Length (m)', '20')
  click('Alignment geometry table')
  const table = screen.getByRole('table', { name: 'Profile geometry' })
  expect(within(table).getByText('2 · crest')).toBeInTheDocument()
  expect(within(table).getByText('14.000')).toBeInTheDocument()
  click('Plan elements')
  expect(screen.getByRole('table', { name: 'Plan elements' })).toHaveTextContent('1 · Line')
  click('Close geometry table')
  click('Sections')
  set('Chainage (m)', '25.7')
  expect(screen.getByText(/Ch. 25.700 m/)).toBeInTheDocument()
  click('Corridor')
  set('Depth (m)', '0.45')
  click('Undo design edit')
  expect(screen.getByLabelText('Depth (m)')).toHaveValue('0.35')
  click('Redo design edit')
  expect(screen.getByLabelText('Depth (m)')).toHaveValue('0.45')
  expect(submit).not.toHaveBeenCalled()
  renderModel('Read only')
  expect(screen.getByTestId('apply-design')).toBeDisabled()
  renderModel()
  click('Apply')
  expect(submit).toHaveBeenCalledTimes(1)
  renderModel()
  expect(screen.getByText('Applied to model')).toBeInTheDocument()
  expect(listCorridors(model.head)[0]?.design.profile[1]).toMatchObject({ stationMm: 24000, curveLengthMm: 20000, elevationMm: 800 })
})

it('keeps an unsaved draft when another revision arrives and blocks stale writes', () => {
  const { model, submit, renderModel } = fixture()
  set('Easting (m)', '2')
  const road = listCorridors(model.head)[0]
  if (!road) throw new Error('No road')
  model.submit(corridorCommand(road.id, road.levelId, { ...road.design, name: 'Edited elsewhere' }, road.version))
  renderModel()
  expect(screen.getByRole('alert')).toHaveTextContent('alignment has changed')
  expect(screen.getByTestId('apply-design')).toBeDisabled()
  expect(screen.getByLabelText('Easting (m)')).toHaveValue('2')
  expect(submit).not.toHaveBeenCalled()
})

it('opens a library preset in Civil and keeps its properties, section and quantities linked', () => {
  const { model, renderModel } = fixture('bus-stop')
  expect(screen.getByRole('button', { name: 'Library' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('Assembly or component')).toHaveValue('bus-stop')
  set('Insertion Ch. (m)', '25')
  click('Place on corridor')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('25')
  click('Sections')
  expect(screen.getByText('Component levels · m')).toBeInTheDocument()
  click('Quantities')
  expect(screen.getByText('Assembly quantities CSV')).toBeInTheDocument()
  click('Apply')
  renderModel()
  expect(listCorridors(model.head)[0]?.design.assemblies?.[0]?.definition.id).toBe('bus-stop')
})

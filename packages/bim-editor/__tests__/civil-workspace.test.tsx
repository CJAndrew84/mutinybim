/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, screen, within } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { Command } from '@permitzip/bim-kernel'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { renderCivil } from './fixtures/civil-workflow'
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
  const host = renderCivil(model.head, { submit, selectedIds: ['sample'] }, initialAssemblyId ? {
    enabled: true, layers: [], initialAssemblyId, setDirty: jest.fn(), setEnabled: jest.fn(),
  } : null)
  if (!initialAssemblyId) host.command('workspace')
  const renderModel = (editBlocked: string | null = null) => host.update({ editBlocked, model: model.head })
  return { ...host, model, submit, renderModel }
}

function set(label: string, value: string) {
  const control = screen.getByLabelText(label)
  fireEvent.focus(control)
  fireEvent.change(control, { target: { value } })
  fireEvent.blur(control)
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('shares stationing, properties, schedules, undo, edit restrictions and versioned model writes', () => {
  const { model, submit, renderModel, document, command, services } = fixture()
  fireEvent.click(screen.getByTestId('ribbon-civil-vertical'))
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
  command('sections')
  set('Chainage (m)', '25.7')
  expect(screen.getByText(/Ch. 25.700 m/)).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('ribbon-civil-template'))
  set('Depth (m)', '0.45')
  expect(document().history?.undoLabel).toBe('design edit')
  act(() => document().history?.undo())
  expect(screen.getByLabelText('Depth (m)')).toHaveValue('0.35')
  expect(document().history?.redoLabel).toBe('design edit')
  act(() => document().history?.redo())
  expect(screen.getByLabelText('Depth (m)')).toHaveValue('0.45')
  expect(submit).not.toHaveBeenCalled()
  renderModel('Read only')
  expect(screen.getByTestId('ribbon-civil-apply')).toBeDisabled()
  renderModel()
  click('Apply')
  expect(submit).toHaveBeenCalledTimes(1)
  renderModel()
  expect(screen.getByText('Applied to model')).toBeInTheDocument()
  expect(document().history).toBeUndefined()
  expect(services.select).not.toHaveBeenCalled()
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
  expect(screen.getByTestId('ribbon-civil-apply')).toBeDisabled()
  expect(screen.getByLabelText('Easting (m)')).toHaveValue('2')
  expect(submit).not.toHaveBeenCalled()
})

it('opens a library preset in Civil and keeps its properties, section and quantities linked', () => {
  const { model, renderModel, command } = fixture('bus-stop')
  expect(screen.getByTestId('ribbon-civil-library')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('Assembly or component')).toHaveValue('bus-stop')
  set('Insertion Ch. (m)', '25')
  click('Place on corridor')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('25')
  command('horizontal')
  set('Chainage (m)', '10')
  const plan = screen.getByLabelText('Alignment plan')
  const component = plan.querySelector('[data-feature="assembly"]')!
  const pointer = (target: Element, type: string, clientX: number) =>
    fireEvent(target, new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 190 }))
  // Pointer capture finishes on the plan. A pan over a stop must not select it.
  pointer(component, 'pointerdown', 350)
  pointer(plan, 'pointermove', 410)
  pointer(plan, 'pointerup', 410)
  expect(screen.getByTestId('ribbon-civil-horizontal')).toHaveAttribute('aria-pressed', 'true')
  pointer(component, 'pointerdown', 410)
  pointer(plan, 'pointerup', 410)
  expect(screen.getByTestId('ribbon-civil-library')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('25')
  command('sections')
  expect(screen.getByText('Component levels · m')).toBeInTheDocument()
  command('quantities')
  expect(screen.getByText('Assembly quantities CSV')).toBeInTheDocument()
  click('Apply')
  renderModel()
  expect(listCorridors(model.head)[0]?.design.assemblies?.[0]?.definition.id).toBe('bus-stop')
})

it('keeps the current draft through 3D and only discards on an explicit close confirmation', () => {
  const { document, outlet, services, submit } = fixture()
  set('Easting (m)', '2')
  expect(document().dirty).toBe(true)
  click('View applied road in 3D')
  expect(services.openModel).toHaveBeenCalledWith('3d')
  expect(document()).toMatchObject({ active: false, dirty: true })
  expect(screen.getByTestId('civil-workspace')).not.toBeVisible()
  act(document().activate)
  expect(screen.getByLabelText('Easting (m)')).toHaveValue('2')
  act(document().close)
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Discard civil edits?')
  click('Cancel')
  expect(document().dirty).toBe(true)
  expect(screen.getByLabelText('Easting (m)')).toHaveValue('2')
  act(document().close)
  click('Discard edits')
  expect(outlet.data()?.document).toBeUndefined()
  expect(screen.queryByTestId('civil-workspace')).toBeNull()
  expect(submit).not.toHaveBeenCalled()
})

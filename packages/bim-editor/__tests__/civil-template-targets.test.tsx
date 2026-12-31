/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, screen } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { renderCivil } from './fixtures/civil-workflow'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

it('previews, undoes, applies and releases a named pavement control independently of fixed IFC layers', () => {
  const model = twoLevels('controlled')
  const design = {
    ...toDesign({ ...toDraft(), widths: [['0', '3.4', '3'], ['60', '3.4', '3']] }),
    kerb: { widthMm: 125, upstandMm: 100 },
  }
  expect(model.submit(corridorCommand('road', 'L1', design)).ok).toBe(true)
  const host = renderCivil(model.head, { selectedIds: ['road'], submit(command) {
    const result = model.submit(command)
    return result.ok ? null : result.message
  } }, {
    enabled: true, layers: [{ name: 'Paving', paths: ['M0 0 L1 1'] }], setDirty: jest.fn(), setEnabled: jest.fn(),
  })
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const pavement = () => document.querySelector('[data-corridor="Access road"]')?.getAttribute('points')
  const kerbs = () => screen.getByLabelText('Access road · model kerbs').innerHTML
  host.command('offsets')
  const original = [pavement(), kerbs()]
  expect(original[0]).toBeTruthy()
  expect(screen.getByLabelText('Compare IFC road layers')).toHaveAttribute('aria-pressed', 'false')
  click('Compare IFC road layers')
  expect(screen.getByLabelText('Compare IFC road layers')).toHaveAttribute('aria-pressed', 'true')
  expect([pavement(), kerbs()]).toEqual(original)
  click('Target left edge')
  expect(screen.getByLabelText('Target point')).toHaveValue('2')
  const point = screen.getByLabelText('Offset (m) 1')
  fireEvent.focus(point)
  fireEvent.change(point, { target: { value: '3.8' } })
  fireEvent.blur(point)
  expect(pavement()).not.toEqual(original[0])
  expect(kerbs()).not.toEqual(original[1])
  expect(listCorridors(model.head)[0]?.design.offsets).toBeUndefined()
  act(() => host.document().history?.undo())
  expect([pavement(), kerbs()]).toEqual(original)
  act(() => host.document().history?.redo())
  expect(pavement()).not.toEqual(original[0])
  click('Apply changes')
  host.update({ model: model.head })
  const saved = listCorridors(model.head)[0]?.design
  expect(saved?.template.at(-1)?.target?.horizontal).toBe('Left pavement')
  expect(saved?.offsets?.[0]).toMatchObject({ controls: [{ offsetMm: 3800 }, { offsetMm: 3400 }] })
  expect(saved?.widths).toEqual(design.widths)
  fireEvent.change(screen.getByLabelText('Target point'), { target: { value: '' } })
  expect([pavement(), kerbs()]).toEqual(original)
})

it('targets a picked vertex on both axes, keeps names linked and releases each component independently', () => {
  const model = twoLevels('targeted')
  model.ok(corridorCommand('road', 'L1', toDesign(toDraft())))
  const host = renderCivil(model.head, { selectedIds: ['road'], submit(command) {
    const result = model.submit(command)
    return result.ok ? null : result.message
  } })
  const field = (name: string) => screen.getByLabelText(name)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  function edit(label: string, value: string) {
    const box = field(label)
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value } })
    fireEvent.blur(box)
  }
  host.command('workspace')
  host.command('targets')
  click('Select template point 2')
  expect(field('Template point')).toHaveValue('1')
  click('Create offset target')
  edit('Target offset (m) 1', '0.25')
  edit('Vertical target', 'relative')
  edit('Target height (m) 1', '0.075')
  edit('Chainage (m)', '25')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.250 m · Z 0.075 m')
  click('Add height at 25.000 m')
  edit('Target height (m) 2', '0.125')
  expect(field('Solved template point')).toHaveTextContent('Z 0.125 m')
  host.command('offsets')
  edit('Offset name', 'Crown string')
  expect(screen.getByRole('button', { name: 'Remove offset alignment' })).toBeDisabled()
  host.command('targets')
  expect(field('Horizontal target')).toHaveValue('Crown string')
  expect(field('Vertical target')).toHaveValue('relative')
  edit('Target offset (m) 1', '4')
  expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled()
  act(() => host.document().history?.undo())
  click('Apply changes')
  host.update({ model: model.head })
  const saved = listCorridors(model.head)[0]?.design
  expect(saved?.template[1]?.target).toMatchObject({
    horizontal: 'Crown string', vertical: { mode: 'relative', controls: [{ levelMm: 75 }, { stationMm: 25000, levelMm: 125 }] },
  })
  edit('Horizontal target', '')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.000 m · Z 0.125 m')
  edit('Vertical target', 'absolute')
  expect(field('Target level (m) 2')).toHaveValue('0.125')
  edit('Target level (m) 2', '0.33')
  expect(field('Solved template point')).toHaveTextContent('Z 0.330 m')
  edit('Horizontal target', 'Crown string')
  edit('Vertical target', '')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.250 m · Z 0.000 m')
  click('Release both targets')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.000 m · Z 0.000 m')
})

it('keeps an old edge binding editable and migrates only that edge when a height is added', () => {
  const model = twoLevels('legacy')
  model.ok(corridorCommand('road', 'L1', { ...toDesign(toDraft()), offsets: [{
    name: 'North side', pointControl: 'left', controls: [{ stationMm: 0, offsetMm: 3800 }],
  }] }))
  const host = renderCivil(model.head, { selectedIds: ['road'], submit(command) {
    const result = model.submit(command)
    return result.ok ? null : result.message
  } })
  host.command('workspace')
  host.command('targets')
  fireEvent.change(screen.getByLabelText('Template point'), { target: { value: '2' } })
  expect(screen.getByLabelText('Horizontal target')).toHaveValue('North side')
  fireEvent.change(screen.getByLabelText('Vertical target'), { target: { value: 'relative' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
  host.update({ model: model.head })
  const saved = listCorridors(model.head)[0]?.design
  expect(saved?.offsets?.[0]?.pointControl).toBeUndefined()
  expect(saved?.template.at(-1)?.target).toMatchObject({ horizontal: 'North side', vertical: { mode: 'relative' } })
})

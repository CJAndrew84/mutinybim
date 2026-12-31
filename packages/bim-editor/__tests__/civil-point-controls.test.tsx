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
  click('Control left edge')
  expect(screen.getByLabelText('Point control')).toHaveValue('left')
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
  expect(saved?.offsets?.[0]).toMatchObject({ pointControl: 'left', controls: [{ offsetMm: 3800 }, { offsetMm: 3400 }] })
  expect(saved?.widths).toEqual(design.widths)
  fireEvent.change(screen.getByLabelText('Point control'), { target: { value: '' } })
  expect([pavement(), kerbs()]).toEqual(original)
})

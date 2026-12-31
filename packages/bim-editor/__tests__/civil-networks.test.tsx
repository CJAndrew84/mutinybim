/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { Command, ModelState } from '@permitzip/bim-kernel'
import { corridorCommand, listCivilNetworks, networkCommand } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { NetworkDesigner, NetworkOverlay } from '../src/editor/civil/NetworkDesigner'
import { useCivilSession, type CivilServices } from '../src/editor/civil/civil-session'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

beforeAll(() => installFirstPartyAddOns())

function Host({ model, services }: {model: ModelState, services: CivilServices}) {
  const s = useCivilSession(model, services)
  return <MutinyThemeProvider>
    <svg><NetworkOverlay model={model} s={s} /></svg>
    <NetworkDesigner model={model} s={s} services={services} />
    {s.problem && <div role="alert">{s.problem}</div>}
  </MutinyThemeProvider>
}
function fixture() {
  const model = twoLevels('workspace-networks')
  const design = toDesign(toDraft())
  model.submit(corridorCommand('sample', 'L1', design))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const services = { submit, selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  const view = (blocked: string | null = null) => <Host model={model.head} services={{ ...services, editBlocked: blocked }} />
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

test('builds a saved network from chainage, redraws native runs and refuses stale network edits', () => {
  const { model, submit, renderModel } = fixture()
  click('New network')
  set('Node offset (m)', '4')
  click('Move to Ch.')
  set('Bore (mm)', '450')
  renderModel('Read only')
  expect(screen.getByRole('button', { name: 'Save network' })).toBeDisabled()
  renderModel()
  click('Save network')
  expect(submit).toHaveBeenCalledTimes(1)
  renderModel()
  expect(screen.queryByRole('alert')).toBeNull()
  const saved = listCivilNetworks(model.head)[0]
  expect(saved?.design?.diameterMm).toBe(450)
  expect(screen.getByLabelText('Drainage and utility networks').querySelectorAll('line')).toHaveLength(1)
  click('Edit network')
  set('Bore (mm)', '375')
  model.submit(networkCommand('water', 'L1', { name: 'Supply', material: 'hdpe', service: 'water', diameterMm: 100, nodes: [
    { name: 'W1', xMm: 15000, yMm: -5000, rimMm: 0, invertMm: -900 },
    { name: 'W2', xMm: 15000, yMm: 5000, rimMm: 0, invertMm: -900 },
  ] }))
  renderModel()
  expect(screen.getByRole('button', { name: 'Save network' })).toBeDisabled()
  click('Cancel draft')
  expect(screen.getByRole('img', { name: 'Pipe crossing long section' })).toBeInTheDocument()
  click('Locate crossing')
  set('Vertical (mm)', '10000')
  expect(screen.getByText(/1 checked · 1 findings/)).toBeInTheDocument()
})

test('removal confirms the selected network and rejects a changed revision', () => {
  const { model, submit, renderModel } = fixture()
  click('New network')
  click('Save network')
  renderModel()
  click('Remove network')
  expect(screen.getByRole('alertdialog')).toHaveTextContent('pipe runs')
  click('Cancel')
  expect(submit).toHaveBeenCalledTimes(1)
  click('Remove network')
  model.ok(networkCommand('water', 'L1', { name: 'Supply', material: 'hdpe', service: 'water', diameterMm: 100, nodes: [
    { name: 'W1', xMm: 15000, yMm: -5000, rimMm: 0, invertMm: -900 },
    { name: 'W2', xMm: 15000, yMm: 5000, rimMm: 0, invertMm: -900 },
  ] }))
  renderModel()
  expect(screen.getByRole('alertdialog')).toHaveTextContent('The model changed.')
  expect(screen.getByRole('button', { name: 'Remove network' })).toBeDisabled()
  click('Cancel')
  click('Remove network')
  click('Remove network')
  renderModel()
  expect(submit).toHaveBeenCalledTimes(2)
  expect(listCivilNetworks(model.head)).toHaveLength(1)
})

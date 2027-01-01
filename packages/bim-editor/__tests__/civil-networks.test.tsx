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

test('explains how to enable drainage generation in an empty project', () => {
  const model = twoLevels('no-roads')
  const services = { submit: jest.fn(), selectedIds: [], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  render(<Host model={model.head} services={services} />)
  const generate = screen.getByRole('button', { name: 'Generate highway drainage' })
  expect(generate).toBeDisabled()
  expect(generate).toHaveAccessibleDescription(/Apply a road corridor/)
})

function drainageFixture() {
  const model = twoLevels('highway-drainage')
  model.ok({ type: 'set_project_origin', mode: 'relocate_project',
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } })
  model.ok({ type: 'set_site_crs', crs: { crsCode: 'EPSG:27700', verticalDatum: 'Newlyn', gridScaleFactor: 1 } })
  model.ok(corridorCommand('road', 'L1', {
    name: 'Study road', startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [{ offsetMm: -3500, deltaMm: -70 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3500, deltaMm: -70 }],
  }))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const services = { submit, selectedIds: ['road'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  const view = (editBlocked: string | null = null) => <Host model={model.head} services={{ ...services, editBlocked }} />
  const result = render(view())
  return { model, submit, result, view }
}

function outfall() {
  set('Easting (m)', '425140')
  set('Northing (m)', '369992')
  set('Ground (m)', '99.35')
  set('Invert (m)', '96.65')
}

test('reveals a generation error, supports retry and separates read-only preview from apply', async () => {
  const { submit, result, view } = drainageFixture()
  click('Generate highway drainage')
  expect(await screen.findByText(/Could not generate highway drainage.*fixed outfall/)).toBeVisible()
  expect(document.activeElement).toHaveTextContent(/Check fixed outfall/)
  outfall()
  result.rerender(view('Read only'))
  expect(screen.getByRole('button', { name: 'Generate highway drainage' })).toHaveAccessibleDescription(/Preview only.*Read only/)
  click('Generate highway drainage')
  expect(await screen.findByLabelText('Drainage option')).toBeVisible()
  expect(document.activeElement).toHaveTextContent(/drainage options · preview 1/)
  expect(screen.getByRole('button', { name: 'Apply network' })).toBeDisabled()
  expect(screen.getByText(/Cannot apply this network.*Read only/)).toBeVisible()
  click('Close preview')
  expect(document.activeElement).toHaveTextContent(/Generate highway drainage/)
  expect(submit).not.toHaveBeenCalled()
})

test('previews a proposed storm network in Civil and applies only an explicit choice', async () => {
  const { model, submit, result, view } = drainageFixture()
  outfall()
  click('Generate highway drainage')
  const options = await screen.findByLabelText('Drainage option')
  expect(submit).not.toHaveBeenCalled()
  fireEvent.change(options, { target: { value: '2' } })
  click('Apply network')
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ type: 'civil.design_storm', rank: 2, systemVersion: 0 }), expect.any(String))
  result.rerender(view())
  expect(screen.getByText(/Linked to applied roads · option 2 · Saved/)).toBeInTheDocument()
  expect(listCivilNetworks(model.head)).toHaveLength(1)
  click('Review highway drainage')
  expect(await screen.findByRole('button', { name: 'Applied' })).toBeDisabled()
  expect(screen.getByLabelText('Drainage option')).toHaveValue('2')
  expect(submit).toHaveBeenCalledTimes(1)
})

test('a changed saved structure permits generation but keeps replacement and removal locked', async () => {
  const { model, submit, result, view } = drainageFixture()
  outfall()
  click('Generate highway drainage')
  fireEvent.click(await screen.findByRole('button', { name: 'Apply network' }))
  const id = listCivilNetworks(model.head)[0]?.nodes[0]?.id
  if (!id) throw Error('Expected a drainage structure')
  model.ok({ type: 'set_element_values', elementIds: [id], values: { 'civil.rim_elevation': 230 } })
  result.rerender(view())
  const generate = screen.getByRole('button', { name: 'Generate highway drainage' })
  expect(generate).toHaveAccessibleDescription(/edited or removed/)
  fireEvent.click(generate)
  expect(await screen.findByRole('button', { name: 'Replace network' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
  expect(screen.getByText(/Cannot apply this network.*edited or removed/)).toBeVisible()
  expect(submit).toHaveBeenCalledTimes(1)
})

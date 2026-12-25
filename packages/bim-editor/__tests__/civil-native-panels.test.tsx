/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { Button, MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { ModelState } from '@permitzip/bim-kernel'
import { civilAssemblies, corridorCommand, defaultRoadAsset, networkCommand } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { CivilExplorer } from '../src/editor/civil/CivilExplorer'
import { CivilProperties } from '../src/editor/civil/CivilProperties'
import { useRoadReview } from '../src/editor/civil/RoadReview'
import { useCivilSession, type CivilServices } from '../src/editor/civil/civil-session'
import { waitingRibbon } from '../src/editor/civil/civil-tab'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

function Host({ model, services }: { model: ModelState, services: CivilServices }) {
  const s = useCivilSession(model, services)
  const [hidden, hide] = useState<readonly string[]>([])
  const review = useRoadReview(s, model)
  return <MutinyThemeProvider>
    <CivilExplorer s={s} hidden={hidden} hide={hide} layers={[{ name: 'Contours', paths: [] }]} />
    <CivilProperties s={s} services={services} review={review} model={model} actions={waitingRibbon('Unavailable')} exit={() => false} />
    <Button onClick={() => s.modeTo('Terrain')}>Terrain tools</Button>
    <Button onClick={() => s.modeTo('Tracking')}>Track vehicle</Button>
    <output data-testid="station">{s.stationMm}</output>
  </MutinyThemeProvider>
}

function fixture() {
  const model = twoLevels('native-panels')
  const definition = civilAssemblies.find(a => a.id === 'vehicle-access')
  if (!definition) throw new Error('Missing assembly')
  model.ok(corridorCommand('sample', 'L1', {
    ...toDesign(toDraft()), kerb: { widthMm: 150, upstandMm: 125 },
    assemblies: [{ id: 'AP01', stationMm: 24500, side: 'left', definition }],
    assets: [defaultRoadAsset('sign', 'T01', 18000, 4200, 18000), defaultRoadAsset('sign', 'T02', 37000, 4200, 37000)],
  }))
  for (const [id, name, xMm] of [['water1', 'Main supply', 15000], ['water2', 'Branch supply', 23000]] as const) {
    model.ok(networkCommand(id, 'L1', { name, material: 'hdpe', service: 'water', diameterMm: 100, nodes: [
      { name: 'W1', xMm, yMm: -5000, rimMm: 0, invertMm: -900 },
      { name: 'W2', xMm, yMm: 5000, rimMm: 0, invertMm: -900 },
    ] }))
  }
  const services = { submit: jest.fn(), selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  render(<Host model={model.head} services={services} />)
  return {
    explorer: within(screen.getByLabelText('Civil project explorer')),
    properties: within(screen.getByLabelText('Design properties')),
    submit: services.submit,
  }
}

test('shared Browser sections focus the selected corridor feature in Properties and follow chainage', () => {
  const { explorer, properties, submit } = fixture()
  expect(properties.getByLabelText('Alignment name')).toHaveValue('Access road')
  const search = explorer.getByLabelText('Search civil objects')
  fireEvent.change(search, { target: { value: 'AP01' } })
  expect(explorer.queryByText('T01 · sign')).toBeNull()
  fireEvent.click(explorer.getByRole('button', { name: /Vehicular access/ }))
  expect(properties.getByLabelText('Placed assembly')).toHaveValue('AP01')
  expect(screen.getByTestId('station')).toHaveTextContent('24500')
  fireEvent.change(search, { target: { value: 'T01' } })
  fireEvent.click(explorer.getByRole('button', { name: /T01/ }))
  expect(properties.getByLabelText('Active road asset')).toHaveValue('T01')
  expect(screen.getByTestId('station')).toHaveTextContent('18000')
  expect(properties.getByTestId('panel-section-civil-assets')).toBeInTheDocument()
  expect(submit).not.toHaveBeenCalled()
})

test('the native collapse control retains the active selection and reference layer state', () => {
  const { explorer, properties, submit } = fixture()
  const contours = explorer.getByRole('button', { name: 'Contours' })
  fireEvent.click(contours)
  expect(contours).toHaveAttribute('aria-pressed', 'false')
  const toggle = explorer.getByTestId('panel-section-toggle-civil-alignments')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(contours).toHaveAttribute('aria-pressed', 'false')
  expect(properties.getByLabelText('Alignment name')).toHaveValue('Access road')
  expect(submit).not.toHaveBeenCalled()
})

test('the selected network is shared and an open draft prevents switching', () => {
  const { explorer, properties, submit } = fixture()
  const main = explorer.getByRole('button', { name: /Main supply/ })
  const branch = explorer.getByRole('button', { name: /Branch supply/ })
  fireEvent.click(branch)
  const saved = properties.getByLabelText('Saved networks')
  expect(saved).toHaveValue('water2')
  expect(branch).toHaveAttribute('aria-pressed', 'true')
  fireEvent.change(saved, { target: { value: 'water1' } })
  expect(main).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(properties.getByRole('button', { name: 'Edit network' }))
  expect(branch).toBeDisabled()
  fireEvent.click(explorer.getByRole('button', { name: /Access road/ }))
  expect(properties.queryByLabelText('Network name')).toBeNull()
  fireEvent.click(explorer.getByRole('button', { name: /Main supply Draft/ }))
  expect(properties.getByLabelText('Network name')).toHaveValue('Main supply')
  fireEvent.click(properties.getByRole('button', { name: 'Cancel draft' }))
  expect(branch).toBeEnabled()
  expect(submit).not.toHaveBeenCalled()
})

test('vehicle tracking supports keyboard scrubbing with the native slider', () => {
  const { properties, submit } = fixture()
  fireEvent.click(screen.getByRole('button', { name: 'Track vehicle' }))
  const slider = properties.getByRole('slider', { name: 'Vehicle progress' })
  expect(slider).toHaveAttribute('aria-valuenow', '0')
  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(slider).toHaveAttribute('aria-valuenow', '1')
  expect(submit).not.toHaveBeenCalled()
})

test('local terrain import only submits on explicit confirmation', async () => {
  const { properties, submit } = fixture()
  fireEvent.click(screen.getByRole('button', { name: 'Terrain tools' }))
  const xml = [
    '<LandXML version="1.2"><Units><Metric linearUnit="meter"/></Units>',
    '<Surfaces><Surface name="Survey"><Definition surfType="TIN">',
    '<Pnts><P id="1">0 0 5</P><P id="2">0 20 5</P><P id="3">30 20 5</P></Pnts>',
    '<Faces><F>1 2 3</F></Faces></Definition></Surface></Surfaces></LandXML>',
  ].join('')
  const file = new File([xml], 'terrain.xml')
  Object.defineProperty(file, 'text', { value: async () => xml })
  const browse = () => fireEvent.change(properties.getByLabelText('Surface XML'), { target: { files: [file] } })
  browse()
  const prompt = await screen.findByRole('alertdialog')
  expect(prompt).toHaveTextContent('Survey')
  fireEvent.keyDown(prompt, { key: 'Escape' })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(submit).not.toHaveBeenCalled()
  browse()
  fireEvent.click(await screen.findByRole('button', { name: 'Add surfaces' }))
  expect(submit).toHaveBeenCalledTimes(1)
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    type: 'civil.import_landxml_surfaces', levelId: 'L1', landXml: xml,
  }), 'Import terrain')
})

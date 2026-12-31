/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fireEvent, screen, within } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { DEFAULT_SITE } from '@permitzip/bim-kernel'
import { corridorCommand, readAlignmentRecords } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { renderCivil } from './fixtures/civil-workflow'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

function edit(label: string, value: string) {
  const control = screen.getByLabelText(label)
  fireEvent.focus(control)
  fireEvent.change(control, { target: { value } })
  fireEvent.blur(control)
}

function openNetwork(model: ReturnType<typeof twoLevels>, selected: string) {
  const host = renderCivil(model.head, { selectedIds: [selected] })
  host.command('workspace')
  const toggle = screen.getByTestId('panel-section-toggle-civil-road-network')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(toggle)
  return { ...host, panel: within(screen.getByTestId('panel-section-civil-road-network')) }
}

it('opens the applied Dale Road and Mill Lane junction at each axis chainage, preserving drafts on Cancel', () => {
  const model = twoLevels('road-network-junction')
  const source = readFileSync(join(__dirname, '../../../tools/civil-json/Check/MillLane.json'), 'utf8')
  const [dale, mill] = readAlignmentRecords(source, toDesign(toDraft()), {
    ...DEFAULT_SITE, crs: { crsCode: 'EPSG:27700', verticalDatum: 'Newlyn', gridScaleFactor: 1 },
    basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
  })
  if (!dale || !mill) throw new Error('Missing Mill Lane example')
  model.ok(corridorCommand('dale', 'L1', dale.design))
  model.ok(corridorCommand('mill', 'L1', { ...mill.design, junction: {
    mainId: 'dale', side: 'left', stationMm: 1200000, leftRadiusMm: 6200, rightRadiusMm: 6200,
  } }))
  const { panel, services, document } = openNetwork(model, 'mill')
  expect(panel.getByText('2 roads · 1 junction · 3 stretches')).toBeInTheDocument()
  edit('Chainage (m)', '15')
  edit('Alignment name', 'Unsaved')
  const daleJunction = panel.getByRole('button', { name: /Dale Road at 1200.000 m/ })
  fireEvent.click(daleJunction)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Alignment name')).toHaveValue('Unsaved')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('15')
  expect(services.select).not.toHaveBeenCalled()
  fireEvent.click(daleJunction)
  fireEvent.click(screen.getByRole('button', { name: 'Discard edits' }))
  expect(document().title).toContain('Dale Road')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('1200')
  expect(screen.getByText('Ch. 1200.000 m · looking ahead')).toBeInTheDocument()
  fireEvent.click(panel.getByRole('button', { name: /Mill Lane at 0.000 m/ }))
  expect(document().title).toContain('Mill Lane')
  expect(screen.getByLabelText('Chainage (m)')).toHaveValue('0')
  expect(screen.getByLabelText('Mainline Ch. (m)')).toHaveValue('1200')
  expect(services.submit).not.toHaveBeenCalled()
})

it('inspects a native section without treating its roadId as a matching corridor id or losing the draft', () => {
  const model = twoLevels('road-network-native')
  model.ok(corridorCommand('shared', 'L1', toDesign(toDraft())))
  model.ok({ type: 'civil.create_alignment', levelId: 'L2', id: 'axis', name: 'Axis',
    points: [{ x: 20000, y: -30000 }, { x: 20000, y: 30000 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 60000, elevationMm: 600 }] })
  const lane = [{ use: 'lane', widthMm: 3500, fallPct: 2 }]
  model.ok({ type: 'civil.layout_road', roadId: 'shared', name: 'Overpass', alignmentId: 'axis', left: lane, right: lane })
  const { panel, services, document } = openNetwork(model, 'shared')
  expect(panel.getByText(/Unjoined .*different levels/)).toBeInTheDocument()
  edit('Alignment name', 'Keep this name')
  fireEvent.change(screen.getByLabelText('Search civil objects'), { target: { value: 'Overpass' } })
  expect(screen.queryByText('No matching civil objects.')).toBeNull()
  expect(panel.getByRole('button', { name: 'Edit native road Overpass' })).toBeInTheDocument()
  fireEvent.click(panel.getByRole('button', { name: /0.000 – 60.000 m/ }))
  const section = panel.getByRole('table', { name: 'Native road section' })
  // L2 is 4 m above datum. At 30 m the centre rises 300 mm, and each lane falls outwards 70 mm.
  expect(section).toHaveTextContent('4.300')
  expect(section).toHaveTextContent('4.230')
  edit('Native chainage (m)', '10')
  expect(section).toHaveTextContent('4.030')
  edit('Native chainage (m)', '70')
  expect(panel.getByRole('alert')).toHaveTextContent(/isn't on Overpass/)
  expect(panel.queryByRole('table')).toBeNull()
  fireEvent.click(panel.getByRole('button', { name: /0.000 – 60.000 m/ }))
  expect(panel.getByRole('table')).toHaveTextContent('4.300')
  expect(document().dirty).toBe(true)
  expect(screen.getByLabelText('Alignment name')).toHaveValue('Keep this name')
  expect(services.select).not.toHaveBeenCalled()
  expect(services.submit).not.toHaveBeenCalled()
})

function editable() {
  const model = twoLevels('native-strip-edit')
  model.ok({ type: 'civil.create_alignment', levelId: 'L1', id: 'axis', name: 'Dale',
    points: [{ x: -120000, y: 0 }, { x: 120000, y: 0 }], startStationMm: 1080000,
    profile: [{ stationMm: 1080000, elevationMm: 0 }, { stationMm: 1320000, elevationMm: 0 }] })
  const lane = [{ use: 'lane', widthMm: 5000, fallPct: 2.5, depthMm: 475, materialId: 'civil.asphalt_paving' }]
  model.ok({ type: 'civil.layout_road', roadId: 'dale', name: 'Dale Road', alignmentId: 'axis', left: lane, right: lane })
  return model
}

it('previews a native lane and saves replacement strips on the original axis', () => {
  const model = editable()
  const host = renderCivil(model.head)
  host.command('workspace')
  expect(screen.getByLabelText('Native road name')).toHaveValue('Dale Road')
  edit('Left 1 width (m)', '5.2')
  expect(host.document().dirty).toBe(true)
  expect(screen.getByLabelText('Native quantities')).toHaveTextContent('1248.00 m² · 592.800 m³')
  expect(host.services.submit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Apply road' }))
  expect(host.services.submit).toHaveBeenCalledWith(expect.objectContaining({
    type: 'civil.layout_road', roadId: 'dale', alignmentId: 'axis', replace: true, expectedRevision: model.head.revision,
    left: [expect.objectContaining({ widthMm: 5200, fallPct: 2.5, depthMm: 475, materialId: 'civil.asphalt_paving' })],
  }), 'Edit native road')
  const [command] = (host.services.submit as jest.Mock).mock.calls[0] ?? []
  model.ok(command)
  host.update({ model: model.head })
  expect(host.document().dirty).toBe(false)
  expect(screen.getByLabelText('Left 1 width (m)')).toHaveValue('5.2')
  expect(screen.getByLabelText('Right 1 width (m)')).toHaveValue('5')
})

it('keeps invalid native edits out of the model, including after a conflicting change', () => {
  const model = editable()
  const host = renderCivil(model.head)
  host.command('workspace')
  edit('Left 1 width (m)', '')
  const apply = screen.getByRole('button', { name: 'Apply road' })
  expect(apply).toBeDisabled()
  edit('Left 1 width (m)', '5.3')
  expect(apply).toBeEnabled()
  model.ok({ type: 'create_level', levelId: 'LX', name: 'Other', elevationMm: 12000 })
  host.update({ model: model.head })
  expect(apply).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(/changed/)
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
  expect(screen.getByLabelText('Left 1 width (m)')).toHaveValue('5')
  host.update({ model: model.head, editBlocked: 'Read only' })
  expect(screen.getByLabelText('Left 1 width (m)')).toBeDisabled()
  expect(host.services.submit).not.toHaveBeenCalled()
})

it('edits a native plan and profile as one guarded command through the Civil ribbon', () => {
  const model = editable()
  const host = renderCivil(model.head)
  host.command('workspace')
  host.command('horizontal')
  expect(screen.getByLabelText('Native alignment name')).toHaveValue('Dale')
  edit('PI 2 X (m)', '130')
  expect(screen.getByLabelText('Native alignment properties')).toHaveTextContent('250.000 m')
  host.command('vertical')
  expect(screen.getByLabelText('Grade 2 chainage (m)')).toHaveValue('1330')
  edit('Grade 2 level (m)', '2.5')
  expect(host.document().dirty).toBe(true)
  host.command('horizontal')
  expect(screen.getByLabelText('PI 2 X (m)')).toHaveValue('130')
  expect(host.services.submit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Edit native road Dale Road' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  host.command('apply')
  expect(host.services.submit).toHaveBeenCalledTimes(1)
  const [command] = (host.services.submit as jest.Mock).mock.calls[0] ?? []
  expect(command).toMatchObject({ type: 'civil.edit_alignment', alignmentId: 'axis', expectedRevision: model.head.revision })
  model.ok(command)
  host.update({ model: model.head })
  expect(host.document().dirty).toBe(false)
  host.command('vertical')
  expect(screen.getByLabelText('Grade 2 level (m)')).toHaveValue('2.5')
  expect(screen.getByLabelText('Grade 2 chainage (m)')).toHaveValue('1330')
  fireEvent.click(screen.getByRole('button', { name: 'Edit native road Dale Road' }))
  expect(screen.getByLabelText('Native quantities')).toHaveTextContent('1250.00 m²')
})

it('handles native insertion, invalid chainage, discard and stale draft without submitting', () => {
  const model = editable()
  const host = renderCivil(model.head)
  host.command('workspace')
  fireEvent.click(screen.getByRole('button', { name: 'Edit native alignment Dale Road' }))
  fireEvent.click(screen.getByRole('button', { name: 'Insert PI after 1' }))
  expect(screen.getByLabelText('PI 2 X (m)')).toHaveValue('0')
  edit('PI 2 Y (m)', '2')
  edit('PI 2 radius (m)', '50')
  expect(screen.getByLabelText('Native alignment plan').querySelector('path')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
  host.command('vertical')
  fireEvent.click(screen.getByRole('button', { name: 'Insert grade after 1' }))
  expect(screen.getByLabelText('Grade 2 chainage (m)')).toHaveValue('1200')
  edit('Grade 2 chainage (m)', '1080')
  const apply = screen.getByRole('button', { name: 'Apply alignment' })
  expect(apply).toBeDisabled()
  edit('Grade 2 chainage (m)', '1190')
  expect(apply).toBeEnabled()
  model.ok({ type: 'create_level', levelId: 'LX', name: 'Another', elevationMm: 300 })
  host.update({ model: model.head })
  expect(apply).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(/changed/)
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
  expect(screen.getByLabelText('Grade 2 chainage (m)')).toHaveValue('1320')
  host.update({ model: model.head, editBlocked: 'Read only' })
  expect(screen.getByLabelText('Grade 2 level (m)')).toBeDisabled()
  expect(host.services.submit).not.toHaveBeenCalled()
})

it('previews a parabolic crest and inserts a new PVI on the available tangent', () => {
  const host = renderCivil(editable().head)
  host.command('workspace')
  host.command('vertical')
  fireEvent.click(screen.getByRole('button', { name: 'Insert grade after 1' }))
  edit('Grade 2 level (m)', '1.2')
  edit('Grade 2 curve (m)', '60')
  const details = screen.getByLabelText('Vertical curve details')
  expect(details).toHaveTextContent('PVI 2 · crest')
  expect(details).toHaveTextContent('BVC 1170.000 m')
  expect(details).toHaveTextContent('EVC 1230.000 m')
  expect(details).toHaveTextContent('K 30.000 m/%')
  expect(details).toHaveTextContent('High point 1.050 m at Ch 1200.000 m')
  expect(screen.getByLabelText('Native alignment profile').querySelector('path[d*="Q"]')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Insert grade after 1' }))
  expect(screen.getByLabelText('Grade 2 chainage (m)')).toHaveValue('1125')
  expect(screen.getByLabelText('Grade 2 level (m)')).toHaveValue('0.45')
  expect(screen.getByLabelText('Grade 3 curve (m)')).toHaveValue('60')
  edit('Grade 3 curve (m)', '160')
  expect(screen.getByRole('button', { name: 'Apply alignment' })).toBeDisabled()
  expect(screen.queryByLabelText('Native alignment profile')).toBeNull()
  edit('Grade 3 curve (m)', '')
  expect(screen.getByRole('button', { name: 'Apply alignment' })).toBeEnabled()
  expect(screen.getByLabelText('Native alignment profile').querySelector('path[d*="Q"]')).toBeNull()
  expect(host.services.submit).not.toHaveBeenCalled()
})

it('edits a pair of native clothoids together with a sag and reopens their lengths', () => {
  const model = editable()
  const host = renderCivil(model.head)
  host.command('workspace')
  host.command('horizontal')
  fireEvent.click(screen.getByRole('button', { name: 'Insert PI after 1' }))
  edit('PI 2 Y (m)', '15')
  edit('PI 2 transition (m)', '8')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a radius at PI 2')
  edit('PI 2 radius (m)', '100')
  expect(screen.getByLabelText('Native alignment properties')).toHaveTextContent('Clothoids · 2')
  expect(screen.getByLabelText('Transition chainages')).toHaveTextContent(/TS .*SC .*CS .*ST /)
  host.command('vertical')
  fireEvent.click(screen.getByRole('button', { name: 'Insert grade after 1' }))
  edit('Grade 2 level (m)', '-1.2')
  edit('Grade 2 curve (m)', '40')
  expect(screen.getByLabelText('Vertical curve details')).toHaveTextContent('PVI 2 · sag')
  host.command('horizontal')
  edit('PI 2 transition (m)', '80')
  expect(screen.queryByLabelText('Native alignment plan')).toBeNull()
  expect(screen.getByRole('button', { name: 'Apply alignment' })).toBeDisabled()
  edit('PI 2 transition (m)', '12')
  host.command('apply')
  expect(host.services.submit).toHaveBeenCalledTimes(1)
  const [command] = (host.services.submit as jest.Mock).mock.calls[0] ?? []
  expect(command.points[1]).toMatchObject({ transitionLengthMm: 12000, radiusMm: 100000 })
  expect(command.profile[1]).toMatchObject({ curveLengthMm: 40000, elevationMm: -1200 })
  model.ok(command)
  host.update({ model: model.head })
  expect(host.document().dirty).toBe(false)
  expect(screen.getByLabelText('PI 2 transition (m)')).toHaveValue('12')
  host.command('vertical')
  expect(screen.getByLabelText('Grade 2 curve (m)')).toHaveValue('40')
  edit('Grade 2 curve (m)', '0')
  expect(screen.getByLabelText('Native alignment properties')).toHaveTextContent('Parabolas · 0')
  host.command('horizontal')
  edit('PI 2 transition (m)', '')
  expect(screen.getByLabelText('Native alignment properties')).toHaveTextContent('Clothoids · 0')
  expect(screen.getByLabelText('Native alignment properties')).toHaveTextContent('Arcs · 1')
})

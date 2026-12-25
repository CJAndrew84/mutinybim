/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { Command, ModelState } from '@permitzip/bim-kernel'
import { alignmentRecords, corridorCommand, defaultRoadAsset, listCorridors, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { ProjectExchange } from '../src/editor/civil/ProjectExchange'
import { useCivilSession, type CivilServices } from '../src/editor/civil/civil-session'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

beforeAll(() => installFirstPartyAddOns())
const base = toDesign(toDraft())
const road: CorridorDesign = {
  ...base, assets: [defaultRoadAsset('sign', 'S1', 16000, 4200, 16000)],
  offsets: [{ name: 'Verge', controls: [{ stationMm: 0, offsetMm: 4000 }, { stationMm: 60000, offsetMm: 4400 }] }],
}

function Host({ model, services }: { model: ModelState, services: CivilServices }) {
  const s = useCivilSession(model, services)
  return <MutinyThemeProvider>
    <ProjectExchange s={s} model={model} services={services} />
    <button onClick={s.apply} disabled={!s.dirty || !s.report || !!s.blocked || !!s.saving}>Commit draft</button>
    <button onClick={s.undo}>Undo</button>
    <output data-testid="draft">{JSON.stringify(s.design)}</output>
    {(s.problem || s.issue) && <div role="alert">{s.problem || s.issue}</div>}
  </MutinyThemeProvider>
}

function fixture(junction = false) {
  const model = twoLevels('return-file')
  model.ok(corridorCommand('sample', 'L1', road))
  if (junction) model.ok(corridorCommand('spur', 'L1', {
    ...base, name: 'Branch', junction: { mainId: 'sample', stationMm: 30000, side: 'left', leftRadiusMm: 4500, rightRadiusMm: 4500 },
  }))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const services = { submit, selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  const view = (blocked: string | null = null) => <Host model={model.head} services={{ ...services, editBlocked: blocked }} />
  const result = render(view())
  return { model, submit, refresh: (blocked?: string) => result.rerender(view(blocked)) }
}

function incoming(name = 'ACCESS ROAD', station = 2500) {
  const source = twoLevels('cad')
  source.ok(corridorCommand('from-cad', 'L1', {
    ...base, name, startStationMm: station,
    alignment: base.alignment.map(p => ({ ...p, yMm: p.yMm + 1000 })),
    profile: base.profile.map(p => ({ ...p, stationMm: p.stationMm + station, elevationMm: p.elevationMm + 500 })),
  }))
  return alignmentRecords(source.head)
}
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const draft = () => JSON.parse(screen.getByTestId('draft').textContent ?? '') as CorridorDesign
function browse(data: unknown) {
  const file = new File([JSON.stringify(data)], 'cad.json')
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify(data) })
  fireEvent.change(screen.getByLabelText('Alignment JSON file'), { target: { files: [file] } })
}

test('CAD revisions are undoable and preserve native controls, asset placement and the original road ID', async () => {
  const { model, submit, refresh } = fixture()
  const before = model.head
  browse(incoming())
  await screen.findByLabelText('Alignment JSON profile')
  expect(screen.getByText(/Grid unspecified/)).toBeInTheDocument()
  expect(button('Commit draft')).toBeDisabled()
  refresh('Read only')
  expect(button('Review as revision')).toBeDisabled()
  refresh()
  click('Review as revision')
  expect(model.head).toBe(before)
  expect(draft()).toMatchObject({ name: road.name, template: road.template, startStationMm: 2500 })
  expect(draft().profile[0]?.elevationMm).toBeCloseTo(250)
  expect(draft().alignment[0]?.yMm).toBeCloseTo(-7000)
  expect(draft().assets?.[0]?.stationMm).toBe(18500)
  expect(draft().offsets?.[0]?.controls[0]?.stationMm).toBe(2500)
  expect(button('Review as new road')).toBeDisabled()
  click('Undo')
  expect(draft().startStationMm).toBe(0)
  expect(submit).not.toHaveBeenCalled()
  click('Review as revision')
  click('Commit draft')
  expect(button('Review as revision')).toBeDisabled()
  refresh()
  expect(listCorridors(model.head)).toMatchObject([{ id: 'sample', design: { startStationMm: 2500, name: road.name } }])
  expect(submit).toHaveBeenCalledTimes(1)
})

test('declining a different alignment name keeps the existing road intact and allows a new draft', async () => {
  const { submit } = fixture()
  browse(incoming('Another road'))
  await screen.findByLabelText('Alignment JSON profile')
  click('Review as revision')
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/Another road.*Access road/)
  click('Cancel')
  expect(button('Commit draft')).toBeDisabled()
  click('Review as new road')
  expect(draft().name).toBe('Another road')
  expect(draft().assets).toBeUndefined()
  expect(submit).not.toHaveBeenCalled()
})

test('a named revision requires a separate confirmation and still opens as an editable draft', async () => {
  const { submit } = fixture()
  browse(incoming('Another road'))
  await screen.findByLabelText('Alignment JSON profile')
  click('Review as revision')
  click('Review revision')
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(draft().name).toBe('Access road')
  expect(draft().startStationMm).toBe(2500)
  expect(submit).not.toHaveBeenCalled()
})

test('a return that loses the mainline opening cannot be applied', async () => {
  const { submit } = fixture(true)
  browse(incoming('Access road', 100000))
  await screen.findByText(/Connected roads and kerb openings/)
  click('Review as revision')
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(button('Commit draft')).toBeDisabled()
  expect(submit).not.toHaveBeenCalled()
  click('Undo')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('an alignment without a profile requires two explicit local levels before review', async () => {
  const { submit } = fixture()
  browse(incoming().map(row => ({ ...row, Profiles: [] })))
  await screen.findByLabelText('Start level (m)')
  expect(button('Use end levels')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Start level (m)'), { target: { value: '0' } })
  expect(button('Use end levels')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('End level (m)'), { target: { value: '-1.5' } })
  click('Use end levels')
  expect(screen.getByLabelText('Alignment JSON profile')).toHaveTextContent('User-supplied end levels')
  click('Review as revision')
  expect(draft().profile).toEqual([{ stationMm: 2500, elevationMm: 0 }, { stationMm: 62500, elevationMm: -1500 }])
  expect(submit).not.toHaveBeenCalled()
})

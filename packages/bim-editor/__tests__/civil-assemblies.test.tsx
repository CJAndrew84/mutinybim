/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider, Button } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import type { Command, ModelState } from '@permitzip/bim-kernel'
import {
  assemblyLibraryJson, civilAssemblies, corridorCommand, listCorridors, type CorridorDesign,
} from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { useCivilSession, type CivilServices } from '../src/editor/civil/civil-session'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { CivilLibrary } from '../src/editor/civil/CivilLibrary'
import { AssemblyLevels, AssemblyOverlay, AssemblyQuantities } from '../src/editor/civil/AssemblyDrawing'
import { SectionDrawing } from '../src/editor/civil/SectionDrawing'

beforeAll(() => installFirstPartyAddOns())

function Host({ model, services }: { model: ModelState, services: CivilServices }) {
  const s = useCivilSession(model, services, undefined, 'vehicle-access')
  return <MutinyThemeProvider>
    {s.mode === 'Library' && <CivilLibrary s={s} />}
    <svg><AssemblyOverlay s={s} openAssembly={() => {}} /></svg>
    <SectionDrawing s={s} />
    <AssemblyLevels s={s} />
    <AssemblyQuantities s={s} />
    <Button onClick={s.apply} disabled={!s.dirty || !s.report || !!s.blocked || !!s.saving}>Commit draft</Button>
    <Button onClick={s.undo}>Undo</Button>
    <Button onClick={() => s.choose(s.others[0])}>Other road</Button>
    <output data-testid="draft">{JSON.stringify(s.design)}</output>
    {(s.problem || s.issue) && <div role="alert">{s.problem || s.issue}</div>}
  </MutinyThemeProvider>
}

function fixture() {
  const model = twoLevels('civil-assemblies')
  const d = toDesign(toDraft())
  model.ok(corridorCommand('sample', 'L1', d))
  model.ok(corridorCommand('second', 'L1', { ...d, name: 'Other' }))
  const submit = jest.fn((command: Command) => {
    const result = model.submit(command)
    return result.ok ? null : result.message
  })
  const services = { submit, selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null }
  const view = () => <Host model={model.head} services={services} />
  const result = render(view())
  return { model, refresh: () => result.rerender(view()) }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const draft = () => JSON.parse(screen.getByTestId('draft').textContent ?? '') as CorridorDesign
function change(name: string, value: string) { fireEvent.change(screen.getByLabelText(name), { target: { value } }) }
function input(name: string, value: string) {
  change(name, value)
  fireEvent.blur(screen.getByLabelText(name))
}

test('places a vehicle access on a kerbless road, projects its components and applies the draft in one command', () => {
  const { model, refresh } = fixture()
  expect(screen.getByLabelText('Assembly or component')).toHaveValue('vehicle-access')
  input('Insertion Ch. (m)', '17.5')
  change('Road side', 'right')
  click('Place on corridor')
  expect(draft().assemblies?.[0]).toMatchObject({ stationMm: 17500, side: 'right', definition: { id: 'vehicle-access' } })
  expect(draft().kerb).toEqual({ widthMm: 150, upstandMm: 125 })
  expect(screen.getByLabelText('Corridor assemblies').querySelectorAll('polygon')).toHaveLength(4)
  expect(screen.getByLabelText('Cross section looking ahead').querySelectorAll('polygon')).toHaveLength(5)
  expect(screen.getByText('Assembly quantities CSV')).toBeInTheDocument()
  input('Insertion Ch. (m)', '22')
  change('Road side', 'left')
  click('Remove')
  expect(draft().assemblies).toHaveLength(0)
  click('Undo')
  click('Commit draft')
  refresh()
  expect(listCorridors(model.head).find(r => r.id === 'sample')?.design.assemblies?.[0]).toMatchObject({ side: 'left', stationMm: 22000 })
})

test('authors a custom arrangement, retains placed snapshots and shares saved revisions across roads', () => {
  const { refresh } = fixture()
  change('Search civil library', 'Dropped kerb')
  change('Assembly or component', 'dropped-kerb')
  click('Duplicate & customise')
  change('Assembly name', 'School crossing')
  change('Component to add', 'bollard')
  click('Add component')
  input('Offset (mm)', '3100')
  click('Save assembly')
  const first = draft().assemblyLibrary?.[0]
  expect(first?.components.at(-1)).toMatchObject({ offsetMm: 3100, name: 'Bollard' })
  click('Place on corridor')
  click('Catalogue')
  click('Edit r1')
  input('Upstand (mm)', '12')
  click('Save assembly')
  expect(draft().assemblies?.[0]?.definition).toEqual(first)
  click('Placed (1)')
  click('Update this placement to r2')
  expect(draft().assemblies?.[0]?.definition.components[0]?.levelMm).toBe(12)
  click('Commit draft')
  refresh()
  click('Other road')
  change('Search civil library', 'School crossing')
  expect(screen.getByLabelText('Assembly or component')).toHaveValue(first?.id)
  click('Place on corridor')
  expect(draft().assemblies?.[0]?.definition.revision).toBe(2)
})

test('rejects malformed library files and imports a starter definition as a separate editable copy', async () => {
  fixture()
  function upload(text: string) {
    const file = new File([text], 'assembly.json')
    Object.defineProperty(file, 'text', { value: async () => text })
    fireEvent.change(screen.getByLabelText('Assembly library file'), { target: { files: [file] } })
  }
  upload('not json')
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid JSON')
  expect(draft().assemblyLibrary).toBeUndefined()
  upload(assemblyLibraryJson(civilAssemblies.slice(0, 1)))
  await screen.findByText('Edit r1')
  expect(draft().assemblyLibrary?.[0]?.id).not.toEqual(civilAssemblies[0]?.id)
  expect(draft().assemblyLibrary?.[0]?.components).toEqual(civilAssemblies[0]?.components)
  click('Delete')
  expect(draft().assemblyLibrary).toHaveLength(0)
})

test('repeats and swaps individual placements and leaves a conflicting kerb draft undoable', () => {
  fixture()
  input('Insertion Ch. (m)', '12')
  click('Place on corridor')
  click('Place again')
  click('Place on corridor')
  expect(draft().assemblies?.map(p => p.stationMm)).toEqual([12000, 18000])
  change('Replace placement', 'crossing')
  expect(draft().assemblies?.map(p => p.definition.id)).toEqual(['vehicle-access', 'crossing'])
  input('Insertion Ch. (m)', '13')
  expect(screen.getByRole('alert')).toHaveTextContent(/overlaps/)
  expect(screen.getByRole('button', { name: 'Commit draft' })).toBeDisabled()
  click('Undo')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Commit draft' })).toBeEnabled()
})

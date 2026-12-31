// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { civilAssemblies, corridorCommand, readAssemblyLibrary } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import PartLibrary, { type ComponentLibraryPage, type LibrarySection } from '../src/editor/parts-list/PartLibrary'
import { sharedValue } from '../src/editor/contributions/host-slots'
import { renderCivil } from './fixtures/civil-workflow'
import { CivilLibraryPage } from '../src/editor/civil/CivilLibraryPage'
import { download } from '../src/editor/civil/CivilTools'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

jest.mock('../src/contracts/bim/part-geometry', () => ({ initPartGeometry: () => new Promise(() => {}) }))
jest.mock('../src/editor/civil/CivilTools', () => ({
  ...jest.requireActual('../src/editor/civil/CivilTools'), download: jest.fn(),
}))

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

test('a docked example project can start on a named Civil preset without changing the model', () => {
  const dock = { enabled: true, layers: [], initialAssemblyId: 'bus-stop', setEnabled: jest.fn(), setDirty: jest.fn() }
  const { services, document } = renderCivil(twoLevels('library').head, {}, dock)
  expect(document()).toMatchObject({ active: true, tab: 'civil', dirty: false })
  expect(screen.getByLabelText('Assembly or component')).toHaveValue('bus-stop')
  expect(screen.getByTestId('ribbon-civil-library')).toHaveAttribute('aria-pressed', 'true')
  expect(services.submit).not.toHaveBeenCalled()
})

test('a contributed tab preserves the parts search and hands the chosen preset to the Civil workspace', () => {
  const { services, outlet } = renderCivil(twoLevels('library').head)
  expect(outlet.data()?.document).toBeUndefined()
  const page = sharedValue<ComponentLibraryPage>(outlet.data()!.shared, 'componentLibrary')
  const props = {
    entries: [], selectedId: null, title: 'Model', canEdit: true, usePlan: true, firm: { state: 'none' as const },
    retry: jest.fn(), onPlace: jest.fn(), onClose: jest.fn(), onEdit: jest.fn(), onNew: jest.fn(), onSectionChange: jest.fn(),
  }
  const library = (section: LibrarySection, componentLibrary: ComponentLibraryPage | null = page) => <MutinyThemeProvider>
    <PartLibrary {...props} componentLibrary={componentLibrary} section={section} />
  </MutinyThemeProvider>
  const view = render(library('parts', null))
  expect(screen.queryByText('Civil assemblies')).toBeNull()
  fireEvent.change(screen.getByLabelText('Search parts'), { target: { value: 'Door' } })
  view.rerender(library('parts'))
  fireEvent.click(screen.getByRole('button', { name: 'Civil assemblies' }))
  expect(props.onSectionChange).toHaveBeenCalledWith('components')
  view.rerender(library('components'))
  const target = civilAssemblies.find(a => /bus stop platform/i.test(a.name))!
  fireEvent.change(screen.getByLabelText('Search civil assemblies'), { target: { value: 'no such part' } })
  expect(screen.getByText(/No civil assemblies/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  fireEvent.click(screen.getByRole('button', { name: target.name }))
  expect(within(screen.getByRole('table', { name: 'Civil components' })).getAllByRole('row')).toHaveLength(target.components.length + 1)
  fireEvent.click(screen.getByRole('button', { name: 'Open in Civil' }))
  expect(props.onClose).toHaveBeenCalledTimes(1)
  expect(outlet.data()?.document?.active).toBe(true)
  expect(screen.getByLabelText('Assembly or component')).toHaveValue(target.id)
  fireEvent.change(screen.getByLabelText('Search civil library'), { target: { value: 'bollard' } })
  // Reopen the shared library with the now-active document's contribution.
  view.rerender(library('parts'))
  view.rerender(library('components', sharedValue<ComponentLibraryPage>(outlet.data()!.shared, 'componentLibrary')))
  const second = civilAssemblies.find(a => a.id === 'dropped-kerb')!
  fireEvent.click(screen.getByRole('button', { name: second.name }))
  fireEvent.click(screen.getByRole('button', { name: 'Open in Civil' }))
  expect(screen.getByLabelText('Search civil library')).toHaveValue('')
  expect(screen.getByLabelText('Assembly or component')).toHaveValue(second.id)
  expect(services.submit).not.toHaveBeenCalled()
  view.rerender(library('parts'))
  expect(screen.getByLabelText('Search parts')).toHaveValue('Door')
})

test('a saved corridor contributes its custom definition, with a round-trip JSON download', () => {
  const model = twoLevels('project-library')
  const custom = { ...civilAssemblies[0]!, id: 'mill-lane', name: 'Mill Lane variant', category: 'Bespoke', revision: 4 }
  const result = model.submit(corridorCommand('sample', 'L1', { ...toDesign(toDraft()), assemblyLibrary: [custom] }))
  expect(result.ok).toBe(true)
  render(<MutinyThemeProvider><CivilLibraryPage model={model.head} selectedIds={['sample']} onOpen={jest.fn()} /></MutinyThemeProvider>)
  fireEvent.change(screen.getByLabelText('Civil source'), { target: { value: 'Project' } })
  fireEvent.change(screen.getByLabelText('Civil category'), { target: { value: custom.category } })
  fireEvent.change(screen.getByLabelText('Search civil assemblies'), { target: { value: custom.components[0]!.material } })
  expect(screen.getByRole('heading', { name: custom.name })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }))
  expect(download).toHaveBeenCalledWith('mill-lane.json', 'application/json', expect.any(String))
  expect(readAssemblyLibrary(jest.mocked(download).mock.calls[0]![2])).toEqual([custom])
})

/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { MousePointer2 } from 'lucide-react'
import { TooltipProvider } from '../src/ui/tooltip'
import { civilTab, waitingRibbon, type CivilDesignTools, type CivilRibbon } from '../src/editor/civil/civil-tab'
import { TRADE_TAB_ORDER } from '../src/editor/ribbon/trade-tab'
import { ToolSearchList } from '../src/editor/ribbon/ToolSearchList'
import { ToolTray } from '../src/editor/ribbon/Studio'
import { searchEntries, type RibbonGroup } from '../src/editor/ribbon/types'

beforeAll(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  }
  if (!HTMLElement.prototype.hasPointerCapture) HTMLElement.prototype.hasPointerCapture = () => false
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = jest.fn()
})

const select: RibbonGroup = {
  id: 'select', label: 'Select', shared: true,
  commands: [{ id: 'select', label: 'Select', description: 'Select a model element', icon: MousePointer2, testId: 'ribbon-select' }],
}

const action = (blocked: string | null = null) => ({ blocked, run: jest.fn() })
function fixture(patch: Partial<CivilDesignTools> = {}) {
  const design: CivilDesignTools = {
    mode: 'Vertical', open: true, dirty: true, active: true, selection: 'Mill Lane', show: jest.fn(),
    select: action(), apply: action(), discard: action(), newRoad: action(), model: action(), table: action(), ...patch,
  }
  const ribbon: CivilRibbon = {
    workspace: action(), corridor: action(), routePipe: action(), placePart: () => action(),
    browseCatalog: action(), openSchedule: () => action(), design,
  }
  const tab = civilTab(ribbon, select)
  return { tab, design, ribbon, commands: searchEntries([tab]).map(entry => entry.command) }
}

test('all sixteen modes are direct searchable commands even before opening a civil document', () => {
  const { tab, commands, design } = fixture({ active: false, open: false, mode: null, dirty: false })
  expect(tab.groups[0]).toBe(select)
  expect([...new Set(tab.groups.map(g => g.section ?? g.id))]).toEqual(TRADE_TAB_ORDER)
  expect(new Set(commands.map(c => c.id)).size).toBe(commands.length)
  const modes = {
    horizontal: 'Horizontal', vertical: 'Vertical', template: 'Corridor', library: 'Library', junction: 'Junction', kerb: 'Kerb',
    offsets: 'Offsets', networks: 'Networks', checks: 'Checks', tracking: 'Tracking', quantities: 'Quantities',
    terrain: 'Terrain', assets: 'Assets', site: 'Site', sections: 'Sections', exchange: 'Exchange',
  }
  for (const [id, expected] of Object.entries(modes)) {
    const command = commands.find(c => c.id === 'civil.' + id)
    expect(command?.pressed).toBe(false)
    expect(command?.disabledReason).toBeNull()
    command?.run?.()
    expect(design.show).toHaveBeenLastCalledWith(expected)
  }
  expect(commands.find(c => c.id === 'civil.apply')?.shortcut).toBeUndefined()
})

test.each([
  ['bus stop', 'Civil assemblies', 'Library'],
  ['kerb return', 'Kerb Return Alignment Designer', 'Kerb'],
  ['road junction', 'Road junction', 'Junction'],
  ['PVI', 'Vertical alignment', 'Vertical'],
  ['ORD', 'Civil data exchange', 'Exchange'],
])('Find a tool resolves %s and switches to the Civil tab', async (term, label, mode) => {
  const { tab, design } = fixture()
  const onTab = jest.fn()
  render(<ToolSearchList tabs={[tab]} quick={[]} onOpenChange={jest.fn()} onChosen={jest.fn()} onTab={onTab} />)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: term } })
  await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(label))
  fireEvent.click(screen.getAllByRole('option')[0]!)
  expect(onTab).toHaveBeenLastCalledWith('civil')
  expect(design.show).toHaveBeenLastCalledWith(mode)
})

test('native tray takes selection and apply actions from the live document and exposes the active mode', async () => {
  const { tab, design, commands, ribbon } = fixture({ tableOpen: true })
  const byId = (id: string) => commands.find(c => c.id === 'civil.' + id)
  expect(byId('apply')?.shortcut).toBe('Ctrl+S')
  expect(byId('table')?.pressed).toBe(true)
  expect(byId('table')?.description).toContain('vertical geometry table for Mill Lane')
  render(<MutinyThemeProvider><TooltipProvider><ToolTray title="Mill Lane" tabs={[tab]} value="civil" /></TooltipProvider></MutinyThemeProvider>)
  expect(screen.getByRole('button', { name: 'Vertical alignment' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByTestId('ribbon-select'))
  expect(design.select.run).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  expect(design.apply.run).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Connect' }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Offset alignments' }))
  expect(design.show).toHaveBeenCalledWith('Offsets')
  byId('corridor')?.run?.()
  expect(ribbon.corridor.run).toHaveBeenCalledTimes(1)
})

test('waiting states and edit refusals remain explicit in search', () => {
  const tab = civilTab(waitingRibbon('Loading Civil'), select)
  const items = searchEntries([tab]).filter(entry => entry.command.id.startsWith('civil.'))
  expect(items.length).toBeGreaterThan(15)
  expect(items.every(({ command }) => command.disabledReason === 'Loading Civil')).toBe(true)
  const { commands, ribbon } = fixture({ apply: action('View only') })
  expect(commands.find(c => c.id === 'civil.apply')?.disabledReason).toBe('View only')
  expect(commands.find(c => c.id === 'civil.quantities')?.disabledReason).toBeNull()
  const loading = civilTab({ ...ribbon, workspace: action('Loading model') }, select)
  const entries = searchEntries([loading])
  for (const id of ['horizontal', 'vertical', 'template', 'table', 'new-road', 'exchange']) {
    expect(entries.find(row => row.command.id === 'civil.' + id)?.command.disabledReason).toBe('Loading model')
  }
})

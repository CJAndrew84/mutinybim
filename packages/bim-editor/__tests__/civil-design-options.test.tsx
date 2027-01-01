/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { asRevision, DEFAULT_SETTINGS, type ModelState } from '@permitzip/bim-kernel'
import { InMemoryBranchHost } from '@permitzip/bim-sync'
import type { EditorIfcExportPort } from '@permitzip/bim-editor-host'
import { DesignOptions } from '../demo/civil-static/DesignOptions'
import type { openLocal } from '../demo/civil-static/store'

beforeAll(() => {
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = jest.fn()
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver { observe() {} unobserve() {} disconnect() {} }
  }
})

async function sessionForTest(): Promise<Awaited<ReturnType<typeof openLocal>>> {
  const model: ModelState = { modelId: 'mill-lane-proposed', revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS }
  const host = await InMemoryBranchHost.start(model)
  return {
    model, host, slot: 'qa-design-options',
    drain: () => host.drain(),
    drainForBackup: () => host.drain(),
    saveStatus: () => 'idle',
    subscribeSave: () => () => {},
  }
}
const ifcExport: EditorIfcExportPort = { list: jest.fn(), start: jest.fn(), download: jest.fn() }
it('opens the real Design Options dialog, launches both original studies, and closes and reopens without changing Main', async () => {
  const session = await sessionForTest()
  const before = JSON.stringify(await session.host.main.store.head())
  render(<MutinyThemeProvider presentation="standalone" initialStudioPreset="mutiny">
    <div data-testid="model-surface">Model remains mounted</div>
    <DesignOptions session={session} branchId={null} userId="qa" locked={false} ifcExport={ifcExport} />
  </MutinyThemeProvider>)
  const trigger = () => screen.getByRole('button', { name:'Design options and scenarios' })
  fireEvent.click(trigger())
  const dialog = await screen.findByRole('dialog', { name:'Design options and scenarios' })
  expect(within(dialog).getByText('AlignFinder · native route optioneering')).toBeInTheDocument()
  const local = within(dialog).getByRole('button', { name:'Chesterfield–Staveley bypass' })
  const rail = within(dialog).getByRole('button', { name:'HS2 · Birmingham–Leeds' })
  await waitFor(() => expect(local).toBeEnabled())
  fireEvent.click(local)
  await waitFor(() => expect(within(dialog).getByTitle('Integrated AlignFinder optioneering workbench')).toHaveAttribute('src','/alignfinder/index.html?embedded=1&benchmark=chesterfield-staveley'))
  fireEvent.click(rail)
  await waitFor(() => expect(within(dialog).getByTitle('Integrated AlignFinder optioneering workbench')).toHaveAttribute('src','/alignfinder/index.html?embedded=1&benchmark=hs2-birmingham-leeds'))
  fireEvent.click(within(dialog).getByRole('button', { name:'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByTestId('model-surface')).toBeInTheDocument()
  fireEvent.click(trigger())
  await screen.findByRole('dialog', { name:'Design options and scenarios' })
  expect(screen.queryByTitle('Integrated AlignFinder optioneering workbench')).toBeNull()
  expect(JSON.stringify(await session.host.main.store.head())).toBe(before)
})

it('contains a failing options panel instead of unmounting the model and allows a retry', async () => {
  const session = await sessionForTest()
  const faulty = { ...session, model: { ...session.model, get elements(): ModelState['elements'] { throw new Error('Deliberate panel fault') } } }
  const wrapper = (value: Awaited<ReturnType<typeof openLocal>>) => <MutinyThemeProvider presentation="standalone" initialStudioPreset="mutiny">
    <div data-testid="model-surface">Model remains mounted</div>
    <DesignOptions session={value} branchId={null} userId="qa" locked={false} ifcExport={ifcExport}/>
  </MutinyThemeProvider>
  const expectedError = jest.spyOn(console,'error').mockImplementation(()=>{})
  try {
    const view=render(wrapper(faulty))
    fireEvent.click(screen.getByRole('button',{name:'Design options and scenarios'}))
    expect(await screen.findByRole('alert')).toHaveTextContent('Deliberate panel fault')
    expect(screen.getByTestId('model-surface')).toBeInTheDocument()
    view.rerender(wrapper(session))
    fireEvent.click(screen.getByRole('button',{name:'Retry design options'}))
    fireEvent.click(screen.getByRole('button',{name:'Design options and scenarios'}))
    expect(await screen.findByRole('dialog',{name:'Design options and scenarios'})).toBeInTheDocument()
    await waitFor(()=>expect(screen.getByRole('button',{name:'Chesterfield–Staveley bypass'})).toBeEnabled())
  } finally { expectedError.mockRestore() }
})

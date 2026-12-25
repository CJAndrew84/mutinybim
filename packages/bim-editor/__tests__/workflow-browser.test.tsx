/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import '@testing-library/jest-dom'
import { fireEvent, render, screen } from '@testing-library/react'
import { EditorHostProvider } from '../src/host'
import { createLocalEditorHost } from '../src/host/local'
import { TooltipProvider } from '../src/ui/tooltip'
import { SurfaceRail, type SurfaceRailProps } from '../src/editor/SurfaceRail'
import { ModelStore } from '../src/editor/model-store'
import { ResizableSideRail } from '../src/editor/layout/ResizableSideRail'
import { WorkspaceProvider } from '../src/editor/layout/Workspace'

// The discipline pages and rails are exercised here. No external reference source is required.
jest.mock('@permitzip/bim-editor/client-only', () => ({ clientOnly: () => () => null }))

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

function fixture(width: number) {
  const host = createLocalEditorHost({ authorityUrl: 'ws://127.0.0.1:3095/sync' })
  const props: SurfaceRailProps = {
    projectId: 'project', userId: 'editor', store: new ModelStore(), loadError: null, canEdit: true, blockedReason: '',
    open: { kind: 'model', mode: 'plan' }, onOpen: jest.fn(), onRequest: jest.fn(), spaces: null, addonRail: null,
    notPlaced: null, parts: null, route: null, level: 'all', onLevel: jest.fn(), referenceLevels: [], openView: null,
    showDrawing: false, displayContext: {}, onGroupVisibility: jest.fn(), freeDisplay: {}, onFreeDisplay: jest.fn(),
    onEditFilters: jest.fn(), references: [], unplaced: new Map(), linkOpen: false, onLinkOpenChange: jest.fn(),
    onViewChange: jest.fn(), onCanEditChange: jest.fn(), fixtureReferences: [],
    linkedDisplay: {
      surface: '3d', targetLabel: '3D', entry: jest.fn(), setPreset: jest.fn(), setTransparency: jest.fn(), setVisible: jest.fn(),
      setCategory: jest.fn(), setPen: jest.fn(), setElementsHidden: jest.fn(),
    },
  }
  const activation = jest.fn()
  const container = document.createElement('div')
  container.setAttribute('data-rail-container', '')
  Object.defineProperty(container, 'clientWidth', { value: width })
  document.body.append(container)
  const tree = (active: boolean | null, expandNonce = 0) => (
    <EditorHostProvider host={host}>
      <TooltipProvider>
        <WorkspaceProvider>
          <SurfaceRail {...props} workflow={active === null ? null : {
            id: 'roads', label: 'Roads', browser: <div>Design objects</div>, active, activate: activation,
          }} />
          <ResizableSideRail side="right" surface="properties" title="Properties" defaultWidthPx={288} expandNonce={expandNonce}>
            Selection
          </ResizableSideRail>
        </WorkspaceProvider>
      </TooltipProvider>
    </EditorHostProvider>
  )
  const { rerender } = render(tree(null), { container })
  return { activation, change: (active: boolean | null, nonce?: number) => rerender(tree(active, nonce)) }
}

test('activation reveals the workflow without taking over the rest of the Browser', () => {
  const { activation, change } = fixture(1400)
  const page = (name: string) => screen.getByRole('tab', { name })
  const choose = (name: string) => fireEvent.mouseDown(page(name), { button: 0 })
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  fireEvent.keyDown(window, { key: '[' })
  expect(screen.getByRole('button', { name: 'Show Browser' })).toBeInTheDocument()
  change(true)
  expect(page('Roads')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Roads' })).toHaveTextContent('Design objects')
  choose('Drawings')
  change(true)
  expect(page('Drawings')).toHaveAttribute('aria-selected', 'true')
  expect(activation).not.toHaveBeenCalled()
  change(false)
  choose('Roads')
  expect(activation).toHaveBeenCalledTimes(1)
  change(true)
  change(false)
  expect(page('Drawings')).toHaveAttribute('aria-selected', 'true')
  change(true)
  change(null)
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  expect(page('Drawings')).toHaveAttribute('aria-selected', 'true')
})

test('a narrow workspace reveals only one drawer at a time, starting with neither', () => {
  const { change } = fixture(412)
  const browser = screen.getByTestId('building-model-rail')
  const inspector = screen.getByTestId('side-rail-properties')
  change(true)
  expect(browser).toHaveAttribute('data-collapsed', 'true')
  expect(inspector).toHaveAttribute('data-collapsed', 'true')
  fireEvent.keyDown(window, { key: '[' })
  expect(browser).toHaveAttribute('data-collapsed', 'false')
  change(true, 1)
  expect(inspector).toHaveAttribute('data-collapsed', 'false')
  expect(browser).toHaveAttribute('data-collapsed', 'true')
  fireEvent.keyDown(window, { key: '[' })
  expect(browser).toHaveAttribute('data-collapsed', 'false')
  expect(inspector).toHaveAttribute('data-collapsed', 'true')
})

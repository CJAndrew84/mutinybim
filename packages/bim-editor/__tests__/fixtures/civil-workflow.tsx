// SPDX-License-Identifier: Apache-2.0
import { act, render } from '@testing-library/react'
import type { ModelState } from '@permitzip/bim-kernel'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { TooltipProvider } from '../../src/ui/tooltip'
import { CivilDockContext, type CivilDock } from '../../src/editor/civil/civil-dock'
import { civilTab, type CivilRibbon } from '../../src/editor/civil/civil-tab'
import { WorkflowHost } from '../../src/editor/civil/workflow-host'
import { OutletView, WorkflowOutlet } from '../../src/editor/contributions/host-slots'
import type { WorkflowData, WorkflowServices, WorkflowView } from '../../src/editor/contributions/types'
import { ToolTray } from '../../src/editor/ribbon/Studio'
import { searchEntries } from '../../src/editor/ribbon/types'

const tabFor = (data: WorkflowData) => civilTab(data.ribbon as CivilRibbon, { id: 'select', label: 'Select', commands: [] })

/** Exercise the real workflow through the same data and view outlets as BuildingModelSurface. */
export function renderCivil(model: ModelState, overrides: Partial<WorkflowServices> = {}, dock: CivilDock | null = null) {
  const outlet = new WorkflowOutlet<WorkflowView, WorkflowData>(view => view.data)
  const services: WorkflowServices = {
    projectId: 'sample', model, selectedIds: [], levelId: 'L1', editBlocked: null, modelToolsOff: false,
    activeTab: 'civil', submit: jest.fn(), select: jest.fn(), choosePlace: jest.fn(), placeType: jest.fn(), routeAs: jest.fn(),
    openModel: jest.fn(), notify: jest.fn(), openSheetId: null, onOpenSheet: jest.fn(), newScheduleRequested: false,
    onNewScheduleClosed: jest.fn(), openDiagram: jest.fn(), previewParts: jest.fn(), framePlan: jest.fn(),
    pickPartAt: jest.fn(), pickPlanPointAt: jest.fn(), ...overrides,
  }
  const view = (next: WorkflowServices) => <MutinyThemeProvider><TooltipProvider>
    <CivilDockContext.Provider value={dock}>
      <WorkflowHost services={next} outlet={outlet} />
      <OutletView outlet={outlet} render={({ data }) => data.document?.active
        ? <ToolTray title={data.document.title} tabs={[tabFor(data)]} value={data.document.tab} />
        : null} />
      <OutletView outlet={outlet} render={({ data, panels }) => data.document?.active && panels?.browser} />
      <OutletView outlet={outlet} render={({ data, panels }) => <div hidden={!data.document?.active}>{panels?.canvas}</div>} />
      <OutletView outlet={outlet} render={({ data, panels }) => data.document?.active && panels?.inspector} />
    </CivilDockContext.Provider>
  </TooltipProvider></MutinyThemeProvider>
  const rendered = render(view(services))
  const document = () => {
    const doc = outlet.data()?.document
    if (!doc) throw new Error('No Civil document open')
    return doc
  }
  const command = (id: string) => {
    const data = outlet.data()
    const entry = data && searchEntries([tabFor(data)]).find(r => r.command.id === 'civil.' + id)
    if (!entry?.command.run || entry.command.disabledReason) throw new Error(entry?.command.disabledReason ?? 'Missing command ' + id)
    act(entry.command.run)
  }
  return { outlet, services, document, command,
    update: (next: Partial<WorkflowServices>) => rendered.rerender(view({ ...services, ...next })),
  }
}

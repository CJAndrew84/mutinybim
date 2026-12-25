'use client'

import { useContext, useMemo, useState, type ReactNode } from 'react'
import { usePublishWorkflow } from '../contributions/host-slots'
import type { WorkflowHostProps } from '../contributions/types'
import type { ComponentLibraryPage } from '../parts-list/PartLibrary'
import { CivilLibraryPage } from './CivilLibraryPage'
import { CivilWorkspace } from './CivilWorkspace'
import { CivilDockContext } from './civil-dock'
import { CorridorDialog } from './CorridorDialog'
import type { CivilAction, CivilRibbon } from './civil-tab'

const NOTHING = (): void => undefined

/** Civil add-on workflow host: bridges Civil ribbon commands onto the shared placement, pipe routing, and live schedule services. */
export function WorkflowHost({ services, outlet }: WorkflowHostProps): ReactNode {
  const dock = useContext(CivilDockContext)
  const [local, setLocal] = useState(false)
  const [initialAssemblyId, setInitialAssemblyId] = useState<string>()
  const setWorkspace = dock?.setEnabled ?? setLocal
  const [corridorOpen, setCorridorOpen] = useState(false)
  const { editBlocked, modelToolsOff, routeAs, placeType, choosePlace, openNewSchedule, notify } = services

  const ribbon = useMemo<CivilRibbon>(() => {
    const modelBlocked = editBlocked ?? (modelToolsOff ? 'Open a site plan or the 3D view from Views and sheets to place civil elements.' : null)
    const workspace = { blocked: null, run: () => { setInitialAssemblyId(undefined); setWorkspace(true) } }
    const corridor: CivilAction = {
      blocked: modelBlocked,
      run: () => {
        if (!modelBlocked) setCorridorOpen(true)
      },
    }
    const routePipe: CivilAction = {
      blocked: modelBlocked,
      run: () => {
        if (modelBlocked) return
        routeAs('pipe')
      },
    }
    const browseCatalog: CivilAction = {
      blocked: modelBlocked,
      run: () => {
        if (modelBlocked) return
        choosePlace()
      },
    }
    const placePart = (typeId: string, label: string): CivilAction => ({
      blocked: modelBlocked,
      run: () => {
        if (modelBlocked) return
        const refusal = placeType(typeId)
        if (refusal) notify(`Could not arm ${label}: ${refusal}`, 'error')
      },
    })
    const openSchedule = (pick: string): CivilAction => ({
      blocked: editBlocked ?? (openNewSchedule ? null : 'Open Schedules from the Views and sheets panel.'),
      run: openNewSchedule ? () => openNewSchedule(pick) : NOTHING,
    })
    return { workspace, corridor, routePipe, placePart, browseCatalog, openSchedule }
  }, [setWorkspace, editBlocked, modelToolsOff, routeAs, placeType, choosePlace, openNewSchedule, notify])

  const componentLibrary: ComponentLibraryPage = {
    title: 'Civil assemblies',
    render: close => <CivilLibraryPage model={services.model} selectedIds={services.selectedIds} onOpen={id => {
      setInitialAssemblyId(id)
      close()
      setWorkspace(true)
    }} />,
  }
  usePublishWorkflow(outlet, { data: { ribbon, autoTab: null, shared: { componentLibrary } } })
  if ((dock?.enabled ?? local) && services.model) {
    return <CivilWorkspace key={services.model.modelId} services={services} model={services.model}
      actions={ribbon} dock={dock} initialAssemblyId={initialAssemblyId ?? dock?.initialAssemblyId}
      onClose={() => { setInitialAssemblyId(undefined); setWorkspace(false) }} />
  }
  return corridorOpen && services.model ? <CorridorDialog key={services.model.modelId} model={services.model} services={services} onClose={() => setCorridorOpen(false)} /> : null
}

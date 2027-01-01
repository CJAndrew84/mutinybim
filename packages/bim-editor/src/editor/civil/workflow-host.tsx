// SPDX-License-Identifier: Apache-2.0
'use client'

import { useContext, useMemo, useState, type ReactNode } from 'react'
import { usePublishWorkflow } from '../contributions/host-slots'
import type { WorkflowHostProps, WorkflowView } from '../contributions/types'
import type { ComponentLibraryPage } from '../parts-list/PartLibrary'
import { CivilLibraryPage } from './CivilLibraryPage'
import { CivilWorkspace, type CivilStart } from './CivilWorkspace'
import { CivilDockContext } from './civil-dock'
import { CorridorDialog } from './CorridorDialog'
import { DrainageRemovals } from './DrainageRemovals'
import type { CivilAction, CivilRibbon } from './civil-tab'

function Idle({ outlet, value }: Pick<WorkflowHostProps, 'outlet'> & { value: WorkflowView }) {
  usePublishWorkflow(outlet, value)
  return null
}

export function WorkflowHost(props: WorkflowHostProps): ReactNode {
  return <ProjectWorkflow key={props.services.model?.modelId} {...props} />
}

/** Lazy even in the shared shell. A suspended document owns its draft until
 * explicitly closed, regardless of which camera, sheet or tool is in front. */
function ProjectWorkflow({ services, outlet }: WorkflowHostProps) {
  const dock = useContext(CivilDockContext)
  const [start, open] = useState<CivilStart | null>(() => dock?.enabled ? {
    assembly: dock.initialAssemblyId, placement: dock.initialPlacementId,
  } : null)
  const [local, setLocal] = useState(false)
  const active = dock?.enabled ?? local
  const setActive = dock?.setEnabled ?? setLocal
  const [corridorOpen, setCorridorOpen] = useState(false)
  const { model, editBlocked, modelToolsOff, routeAs, placeType, choosePlace, openNewSchedule, notify } = services

  const ribbon = useMemo<CivilRibbon>(() => {
    const blocked = editBlocked ?? (modelToolsOff ? 'Open a site plan or the 3D view from Views and sheets to place civil elements.' : null)
    const workspace = { blocked: model ? null : 'Loading model', run: () => { open(previous => previous ?? {}); setActive(true) } }
    return {
      workspace,
      corridor: { blocked, run: () => { if (!blocked) setCorridorOpen(true) } },
      routePipe: { blocked, run: () => { if (!blocked) { setActive(false); routeAs('pipe') } } },
      browseCatalog: { blocked, run: () => { if (!blocked) { setActive(false); choosePlace() } } },
      placePart: (typeId, label) => ({
        blocked, run: () => {
          if (blocked) return
          const refusal = placeType(typeId)
          if (refusal) notify('Could not arm ' + label + ' · ' + refusal, 'error')
          else setActive(false)
        },
      }),
      openSchedule: pick => ({
        blocked: editBlocked ?? (openNewSchedule ? null : 'Open Schedules from the Views and sheets panel.'),
        run: () => { if (!editBlocked && openNewSchedule) { setActive(false); openNewSchedule(pick) } },
      }),
    }
  }, [setActive, model, editBlocked, modelToolsOff, routeAs, placeType, choosePlace, openNewSchedule, notify])

  const library = (pick: (id: string) => void): ComponentLibraryPage => ({
    title: 'Civil assemblies',
    render: close => <CivilLibraryPage model={model} selectedIds={services.selectedIds} onOpen={id => {
      close()
      pick(id)
    }} />,
  })
  const begin = (next: CivilStart) => {
    if (!model) return
    open(next)
    setActive(true)
  }
  const off: CivilAction = { blocked: 'Open a civil design first.', run: () => undefined }
  const launch: CivilRibbon = { ...ribbon, design: {
    open: false, active: false, dirty: false, mode: null, show: mode => begin({ mode }),
    table: { blocked: null, run: () => begin({ table: true }) },
    newRoad: { blocked: editBlocked, run: () => begin({ blank: true }) },
    select: off, apply: off, discard: off,
    model: { blocked: null, run: () => services.openModel?.('3d') },
  } }
  return <>
    {start && model ?
      <CivilWorkspace services={services} model={model} outlet={outlet} actions={ribbon} dock={dock} library={library}
        active={active} setActive={setActive} start={start} onClose={() => { setActive(false); dock?.setDirty(false); open(null) }} /> :
      <Idle outlet={outlet} value={{ data: { ribbon: launch, autoTab: null,
        shared: { componentLibrary: library(assembly => begin({ assembly })) } } }} />}
    {!active && model && services.view3d && <DrainageRemovals key={services.modelCopy?.scope} model={model}
      viewer={services.view3d} maskIn3d={services.maskIn3d} placement={dock?.layers.find(layer => layer.name === 'Drainage')?.placement} />}
    {corridorOpen && model && <CorridorDialog key={model.modelId} model={model} services={services} onClose={() => setCorridorOpen(false)} />}
  </>
}

// SPDX-License-Identifier: Apache-2.0
'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Eye, EyeOff, Maximize2, Minimize2, TableProperties, X } from 'lucide-react'
import { Alert, AlertDescription, Button, cn, ScrollStrip } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import { usePublishWorkflow } from '../contributions/host-slots'
import type { WorkflowHostProps, WorkflowServices, WorkflowDocument } from '../contributions/types'
import type { ComponentLibraryPage } from '../parts-list/PartLibrary'
import { NativeAlignmentEditor, NativeAlignmentProperties } from './NativeAlignmentEditor'
import { NativeEditor, NativeQuantities } from './NativeEditor'
import { KerbReturnDesigner, KerbReturnProperties } from './KerbReturnDesigner'
import { NetworkOverlay } from './NetworkDesigner'
import { RoadAssetsOverlay } from './RoadAssets'
import { AssemblyOverlay } from './AssemblyDrawing'
import { ReviewOverlay, useRoadReview } from './RoadReview'
import { CorridorDetails } from './CorridorDetails'
import { OffsetOverlay } from './JunctionDesigner'
import { AlignmentTable } from './AlignmentTable'
import { CivilExplorer, PlanReferences } from './CivilExplorer'
import { CivilProperties, civilSelection } from './CivilProperties'
import { CivilConfirmation } from './CivilConfirmation'
import { SurfacePlan } from './CivilTools'
import { PlanDrawing, type PlanCommands } from './PlanDrawing'
import { ProfileDrawing } from './ProfileDrawing'
import { SectionDrawing, StationBar } from './SectionDrawing'
import type { CivilDock } from './civil-dock'
import type { CivilRibbon, CivilDesignTools } from './civil-tab'
import { pickCivilObject } from './civil-pick'
import { civilModes } from './civil-modes'
import { metres, useCivilSession, type Mode } from './civil-session'

export interface CivilStart {
  mode?: Mode
  assembly?: string
  placement?: string
  table?: boolean
  blank?: boolean
}
type Props = {
  start: CivilStart
  services: WorkflowServices
  model: ModelState
  actions: CivilRibbon
  outlet: WorkflowHostProps['outlet']
  dock: CivilDock | null
  active: boolean
  setActive: (value: boolean) => void
  library: (choose: (id: string) => void) => ComponentLibraryPage
  onClose: () => void
}
const headings = { plan: 'Plan', profile: 'Long section', section: 'Cross section' }
type Panel = keyof typeof headings
const roadLayers = ['Paving', 'Kerbs', 'Markings']

function Plot({ panel, expanded, toggle, choose, summary, compare, children }: {
  panel: Panel, expanded: boolean, toggle: () => void, choose: () => void, summary: string, compare?: ReactNode, children: ReactNode
}) {
  const Icon = expanded ? Minimize2 : Maximize2
  const title = headings[panel]
  return <section className="flex min-h-0 min-w-0 flex-col bg-(--mutiny-canvas)" aria-label={title}>
    <div className="flex h-8 shrink-0 items-center gap-2 border-y border-(--mutiny-border) bg-(--mutiny-surface) px-2">
      <Button variant="ghost" size="sm" onClick={choose} className="h-6 px-1 text-xs font-semibold">{title}</Button>
      <span className="truncate text-[11px] text-(--mutiny-muted)">{summary}</span>
      {compare}
      <Button className="ml-auto" variant="ghost" size="icon-sm" onClick={toggle}
        aria-label={(expanded ? 'Restore ' : 'Maximise ') + title}><Icon /></Button>
    </div>
    <div className="min-h-0 flex-1">{children}</div>
  </section>
}

/** The workflow owns editing state. The host draws its document, Browser,
 * tool groups and Properties through outlets, including in the local demo. */
export function CivilWorkspace({ model, services, actions, outlet, dock, start, active, setActive, library, onClose }: Props) {
  const s = useCivilSession(model, services, dock?.setDirty, start.assembly, start.placement, start.mode, start.blank)
  const { design, stationMm, seek, report, mode } = s
  const review = useRoadReview(s, model)
  const plan = useRef<PlanCommands>(null)
  const [showTable, setTable] = useState(!!start.table)
  const [full, maximise] = useState<Panel | null>(null)
  const [hidden, hide] = useState<readonly string[]>(() => ['Utilities', 'Drainage', ...(s.roads.length ? roadLayers : [])])
  const [inspectorRequest, inspect] = useState(start.mode === 'Kerb' ? 1 : 0)
  const [libraryPick, resetCatalogue] = useState(0)
  const layers = dock?.layers ?? []
  const refs = layers.filter(l => roadLayers.includes(l.name))
  const comparing = refs.some(l => !hidden.includes(l.name))
  const comparison = refs.length > 0 && <Button variant="ghost" size="sm" className="h-6 shrink-0 px-1.5 text-xs"
    aria-pressed={comparing} aria-label="Compare IFC road layers" title="Compare fixed IFC paving, kerbs and markings with the Civil design"
    onClick={() => hide([...hidden.filter(name => !roadLayers.includes(name)), ...(comparing ? roadLayers : [])])}>
    {comparing ? <Eye /> : <EyeOff />} Original IFC {comparing ? 'on' : 'off'}
  </Button>
  const kerb = mode === 'Kerb' ? s.kerb : null
  const native = s.native.target ? s.native : null
  const dirty = kerb ? kerb.dirty || kerb.saving : native ? native.dirty || native.saving : s.dirty || !!s.saving || !!s.networkDraft
  const applyBlocked = kerb ? kerb.blocked : native ? native.blocked : s.blocked || s.issue || (!report ? 'Check the alignment.' : s.saving ? 'Applying changes.' :
    !s.dirty && s.road ? 'No alignment changes to apply.' : null)
  const selection = s.construction.design?.name ?? (kerb?.mode === 'create' ? 'Kerb returns' : native ? native.base?.name ?? native.target?.id : civilSelection(s))
  const table = showTable && (mode === 'Horizontal' || mode === 'Vertical') && !!report && !full
  const section = mode === 'Targets' || mode === 'Library' || mode === 'Sections' || mode === 'Corridor' || mode === 'Quantities'
  const alert = s.problem || s.issue || s.blocked
  const requestInspector = () => inspect(n => n + 1)
  const activate = () => {
    setActive(true)
    if (!active && !dirty && !native && !kerb) {
      const selected = s.roads.find(r => services.selectedIds.includes(r.id))
      if (selected && selected.id !== s.road?.id) s.choose(selected)
    }
  }
  const suspend = () => {
    review.play(false)
    setActive(false)
    return true
  }
  function show(next: Mode) {
    if (next === 'Kerb') {
      setActive(true)
      setTable(false)
      maximise(null)
      s.kerb.enter()
      requestInspector()
      return
    }
    if (kerb && native && next === 'Junction') {
      setActive(true)
      kerb.leave()
      return
    }
    if (native && (next === 'Horizontal' || next === 'Vertical')) {
      if (s.axis.target) {
        setActive(true)
        s.axis.modeTo(next)
        requestInspector()
        return
      }
      if (native.target?.kind === 'road') {
        const id = s.axis.index.byRoad.get(native.target.id)
        if (id) {
          setActive(true)
          s.openNative('alignment', id, next)
          requestInspector()
          return
        }
      }
    }
    if (native || kerb?.mode === 'strings') {
      s.choose(s.current ?? s.roads[0], undefined, () => { setActive(true); s.modeTo(next); requestInspector() })
      return
    }
    activate()
    s.modeTo(next)
    s.selectOffset('')
    if (next !== mode) setTable(false)
    maximise(null)
    requestInspector()
  }
  const modelView = () => {
    suspend()
    services.openModel?.('3d')
  }
  const select = () => {
    setActive(true)
    plan.current?.select()
    s.selectOffset('')
    s.reset()
  }
  function toggleTable() {
    activate()
    if (mode !== 'Vertical' && mode !== 'Horizontal') s.modeTo('Horizontal')
    maximise(null)
    setTable(!table)
  }
  const selectionKey = [mode, kerb?.mode, kerb?.side, kerb && s.strips.target?.id, s.road?.id, s.highlight, s.ground, s.network?.id, s.h, s.v].join('/')
  const previousSelection = useRef(selectionKey)
  useEffect(() => {
    if (active && previousSelection.current !== selectionKey) inspect(n => n + 1)
    previousSelection.current = selectionKey
  }, [selectionKey, active])
  const focus = (panel: Panel) => ({
    panel, expanded: !!full, toggle: () => maximise(full ? null : panel),
    choose: () => show(panel === 'plan' ? 'Horizontal' : panel === 'profile' ? 'Vertical' : 'Sections'),
  })
  const controls = { design, change: s.change, seek, stationMm, report, expanded: !!full }
  const apply = kerb ? kerb.apply : native ? native.apply : s.apply
  const tools: CivilDesignTools = {
    mode: kerb ? 'Kerb' : s.axis.target ? s.axis.mode : native ? null : mode, show, open: true, active, dirty, selection: selection ?? design.name, tableOpen: table,
    apply: { blocked: applyBlocked, run: apply },
    discard: kerb ? { blocked: kerb.saving ? 'Applying changes.' : dirty || kerb.issue ? null : 'No edits to discard.', run: kerb.discard } :
      native ? { blocked: native.saving ? 'Applying changes.' : dirty || native.issue ? null : 'No edits to discard.', run: native.discard } : { blocked: s.saving ? 'Applying changes.' : dirty || s.blocked ? null : 'No edits to discard.',
      run: () => s.choose(s.current ?? s.roads[0]) },
    table: { blocked: kerb ? 'Open a centreline to view its geometry table.' : native ? 'Select a Civil alignment to open its table.' : report ? null : 'Check the alignment.', run: toggleTable },
    model: { blocked: s.saving ? 'Applying changes.' : (native || kerb) && dirty ? 'Apply or discard changes before opening 3D.' : null, run: modelView },
    select: { blocked: null, run: select },
    newRoad: { blocked: services.editBlocked, run: () => { setActive(true); s.choose(); requestInspector() } },
  }
  const document: WorkflowDocument = {
    id: 'civil-design', title: 'Civil · ' + (s.construction.design?.name ?? (kerb?.mode === 'create' ? 'Kerb returns' : native?.base?.name ?? design.name)), label: 'Civil', tab: 'civil', active, dirty,
    activate, suspend, close: () => s.withDiscard(onClose), select,
    fit: () => { if (full && full !== 'plan') maximise(null); plan.current?.fit() },
    apply: () => { if (active && !applyBlocked) apply() }, inspectorRequest,
    ...(kerb?.mode === 'strings' ? (dirty || kerb.canRedo ? { history: {
      undoLabel: kerb.canUndo ? 'string return' : null, redoLabel: kerb.canRedo ? 'string return' : null,
      undo: kerb.undo, redo: kerb.redo,
    } } : {}) : native ? (native.dirty || native.saving || native.canRedo ? { history: {
      undoLabel: native.canUndo && !native.saving ? 'native edit' : null,
      redoLabel: native.canRedo && !native.saving ? 'native edit' : null,
      undo: native.undo, redo: native.redo,
    } } : {}) : (dirty || s.past.length || s.future.length) ? { history: {
      undoLabel: s.past.length && !s.saving ? 'design edit' : null,
      redoLabel: s.future.length && !s.saving ? 'design edit' : null,
      undo: s.undo, redo: s.redo,
    } } : {}),
  }
  const canvas = <div data-testid="civil-workspace" aria-label="Civil design" role="region"
    className="absolute inset-0 flex min-h-0 min-w-0 flex-col overflow-hidden bg-(--mutiny-panel) text-xs text-(--mutiny-text)">
    {alert && <Alert variant="destructive" className="flex shrink-0 items-center gap-2 px-3 py-1.5">
      <AlertDescription className="flex-1">{alert}
        {s.dirty && s.issue && !s.report && ' No valid preview. Other roads show their applied geometry.'}
      </AlertDescription>
      {s.blocked && s.current && <Button size="sm" variant="outline" onClick={() => s.choose(s.current)}>Reload</Button>}
      {s.problem && <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={s.reset}><X /></Button>}
    </Alert>}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className={cn('grid min-h-0 flex-1 grid-cols-1', full ? 'grid-rows-1' :
          table ? 'grid-rows-[3fr_2fr]' : mode === 'Vertical' ? 'grid-rows-[2fr_3fr]' : 'grid-rows-[3fr_2fr]')}>
          {((!full && (!table || mode !== 'Vertical')) || full === 'plan') && <Plot {...focus('plan')} summary={design.name} compare={comparison}>
            <PlanDrawing commands={plan} key={s.road?.id ?? 'new'} {...controls} index={s.h} select={i => { s.hPoint(i); if (mode !== 'Horizontal' && !section) show('Horizontal') }}
              overlay={<><CorridorDetails model={model} s={s} /><OffsetOverlay s={s} /><NetworkOverlay s={s} model={model} /><AssemblyOverlay s={s} /><RoadAssetsOverlay s={s} /><ReviewOverlay review={review} /></>}
              onPick={pick => pickCivilObject(s, show, pick)} others={s.otherDesigns} onChoose={i => s.choose(s.others[i])}
              underlay={<><PlanReferences layers={layers} hidden={hidden} /><SurfacePlan id={s.ground} model={model} /></>} />
          </Plot>}
          {(full === 'profile' || (!full && !section && (!table || mode === 'Vertical'))) && <Plot {...focus('profile')} summary={metres(design.startStationMm) + ' – ' + metres(s.end) + ' m'}>
            <ProfileDrawing key={s.road?.id ?? 'new'} {...controls} index={s.v} select={i => { s.vPoint(i); if (mode !== 'Vertical') show('Vertical') }} />
          </Plot>}
          {table && <AlignmentTable s={s} close={() => setTable(false)} />}
          {(full === 'section' || (!full && section)) && <Plot {...focus('section')} summary={'Ch. ' + metres(stationMm) + ' m · looking ahead'}>
            <SectionDrawing s={s} />
          </Plot>}
        </div>
        <StationBar s={s} />
      </div>
    <ScrollStrip label="Design status" className="flex-none" rowClassName="h-8 gap-3 border-t border-(--mutiny-border) bg-(--mutiny-surface) px-2 text-xs whitespace-nowrap tabular-nums">
      <span className="font-medium">{civilModes[mode].label}</span>
      <span role="status" className="text-(--mutiny-muted)">{s.saving ? 'Applying' : s.networkDraft ? 'Network draft' : s.dirty ? 'Preview · unapplied' : s.notice || (s.road ? 'Saved design' : 'New alignment')}</span>
      {s.dirty && <Button size="sm" className="h-6" disabled={!!applyBlocked} title={applyBlocked || 'Apply changes (Ctrl+S)'} onClick={s.apply}>Apply changes</Button>}
      {report && <span className="hidden text-(--mutiny-muted) xl:inline">{metres(report.lengthMm)} m · {report.sections.length} sections · {report.volumeM3.toFixed(2)} m³ pavement</span>}
      <span className="ml-auto text-(--mutiny-muted)">m · r{model.revision}</span>
      <Button size="icon-sm" variant="ghost" title="Alignment geometry table" aria-label="Alignment geometry table" aria-pressed={table}
        disabled={!report} onClick={toggleTable}><TableProperties /></Button>
      <Button size="sm" variant="ghost" onClick={modelView} disabled={!!s.saving} aria-label="View applied road in 3D"
        title={s.dirty ? 'Apply changes first to see this preview in 3D' : 'View the applied model in 3D'}><Box />{s.dirty ? 'Saved 3D' : '3D'}</Button>
    </ScrollStrip>
  </div>
  usePublishWorkflow(outlet, {
    data: {
      document, ribbon: { ...actions, workspace: { blocked: null, run: activate }, design: tools },
      autoTab: active ? 'civil' : null,
      shared: { componentLibrary: library(id => {
        // A filter left in the inspector must not hide a new choice from the project library.
        resetCatalogue(n => n + 1)
        show('Library')
        s.selectOffset('preset/' + id)
      }) },
    },
    panels: {
      canvas: kerb ? <KerbReturnDesigner s={s} view={modelView} /> :
        s.axis.target ? <NativeAlignmentEditor key={s.axis.target.id} n={s.axis} view={modelView} /> :
        s.strips.target ? <NativeEditor key={s.strips.target.kind + '/' + s.strips.target.id} n={s.strips} view={modelView} kerbs={() => show('Kerb')} /> : canvas,
      browser: <CivilExplorer s={s} show={show} layers={layers} hidden={hidden} hide={hide} />,
      inspector: kerb ? <KerbReturnProperties s={s} /> :
        s.axis.target ? <NativeAlignmentProperties n={s.axis} /> :
        s.strips.target ? <NativeQuantities n={s.strips} /> : <CivilProperties key={mode + '/' + (s.road?.id ?? '') + '/' + libraryPick} s={s} model={model} services={services} actions={actions} review={review} exit={suspend} />,
    },
  })
  return s.pending ? <CivilConfirmation title="Discard civil edits?" description="This will discard unapplied changes to the current design and any unfinished network."
    confirmLabel="Discard edits" destructive onCancel={s.cancelDiscard} onConfirm={s.confirmDiscard} /> : null
}

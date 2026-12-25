// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Box, Calculator, ChartSpline, Check, Construction, DraftingCompass, HardHat, Layers3, LibraryBig, Maximize2,
  Minimize2, Mountain, PanelLeft, PanelRight, Redo2, Route, ScanLine, Spline, TableProperties, Undo2, X,
} from 'lucide-react'
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input, NativeSelect, cn } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import { NetworkDesigner, NetworkOverlay } from './NetworkDesigner'
import { RoadAssets, RoadAssetsOverlay } from './RoadAssets'
import { CivilLibrary } from './CivilLibrary'
import { AssemblyOverlay, AssemblyQuantities, AssemblyLevels } from './AssemblyDrawing'
import { ProjectExchange } from './ProjectExchange'
import { RoadReview, ReviewOverlay, useRoadReview } from './RoadReview'
import { GitMerge, ListChecks, Waypoints, Cable, TrafficCone, Truck, ArrowRightLeft } from 'lucide-react'
import { JunctionDesigner, OffsetDesigner, OffsetOverlay } from './JunctionDesigner'
import { CriteriaDesigner } from './CriteriaDesigner'
import { AlignmentTable } from './AlignmentTable'
import { CivilExplorer, PlanReferences } from './CivilExplorer'
import { Exchange, Quantities, SiteTools, SurfacePlan, Terrain } from './CivilTools'
import { HorizontalDesigner } from './HorizontalDesigner'
import { VerticalDesigner } from './VerticalDesigner'
import { TemplateDesigner } from './TemplateDesigner'
import { PlanDrawing } from './PlanDrawing'
import { ProfileDrawing } from './ProfileDrawing'
import { SectionDrawing, StationBar } from './SectionDrawing'
import type { CivilDock } from './civil-dock'
import type { CivilRibbon } from './civil-tab'
import { metres, useCivilSession, type Mode, type CivilSession, type CivilServices } from './civil-session'

const modes = [
  ['Horizontal', Spline, 'Horizontal alignment'], ['Vertical', ChartSpline, 'Vertical alignment'],
  ['Junction', GitMerge, 'Road junction'], ['Offsets', Waypoints, 'Offset alignments'],
  ['Corridor', Construction, 'Corridor template'], ['Library', LibraryBig, 'Civil component library'], ['Sections', ScanLine, 'Cross sections'],
  ['Terrain', Mountain, 'Terrain & earthworks'], ['Quantities', Calculator, 'Quantities'], ['Checks', ListChecks, 'Design checks'],
  ['Networks', Cable, 'Drainage & utilities'], ['Assets', TrafficCone, 'Road assets & signals'],
  ['Tracking', Truck, 'Vehicle tracking'], ['Site', HardHat, 'Site & utilities'], ['Exchange', ArrowRightLeft, 'Civil data exchange'],
] as const
const headings = { plan: 'Plan', profile: 'Long section', section: 'Cross section' }
type Panel = keyof typeof headings
type Props = { initialAssemblyId?: string, model: ModelState, services: CivilServices, actions: CivilRibbon, dock: CivilDock | null, onClose: () => void }

function Plot({ panel, expanded, toggle, choose, summary, children }: {
  panel: Panel, expanded: boolean, toggle: () => void, choose: () => void, summary: string, children: ReactNode
}) {
  const Icon = expanded ? Minimize2 : Maximize2
  const title = headings[panel]
  return <section className="flex min-h-0 min-w-0 flex-col bg-(--mutiny-canvas)" aria-label={title}>
    <div className="flex h-8 shrink-0 items-center gap-2 border-y border-(--mutiny-border) bg-(--mutiny-surface) px-2">
      <Button variant="ghost" size="sm" onClick={choose} className="h-6 px-1 text-xs font-semibold">{title}</Button>
      <span className="truncate text-[11px] text-(--mutiny-muted)">{summary}</span>
      <Button className="ml-auto" variant="ghost" size="icon-sm" onClick={toggle}
        aria-label={(expanded ? 'Restore ' : 'Maximise ') + title}><Icon /></Button>
    </div>
    <div className="min-h-0 flex-1">{children}</div>
  </section>
}

function Inspector({ s, services, model, review, actions, exit, close }: Pick<Props, 'actions' | 'services' | 'model'> & {
  review: ReturnType<typeof useRoadReview>
  s: CivilSession, exit: () => boolean, close: () => void
}) {
  const { design, mode, change, seek, stationMm } = s
  const row = modes.find(m => m[0] === mode)
  const Icon = row?.[1] ?? DraftingCompass
  const controls = { design, change, seek, stationMm }
  return <aside aria-label="Design properties" className="flex h-full w-[312px] max-w-full flex-col border-l border-(--mutiny-border) bg-(--mutiny-panel)">
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-(--mutiny-border) px-3">
      <Icon size={16} /><strong>{row?.[2]}</strong>
      <Button className="ml-auto" variant="ghost" size="icon-sm" onClick={close} aria-label="Hide design properties"><X /></Button>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 [&>*]:shrink-0" key={mode + s.road?.id}>
      <Input key={design.name} className="h-8 text-xs font-medium" aria-label="Alignment name" maxLength={120} defaultValue={design.name}
        onBlur={e => {
          const name = e.currentTarget.value.trim()
          if (name && name !== design.name) change({ name })
          else e.currentTarget.value = design.name
        }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      {mode === 'Horizontal' && <HorizontalDesigner {...controls} index={s.h} select={s.hPoint} />}
      {mode === 'Vertical' && <VerticalDesigner {...controls} index={s.v} select={s.vPoint} />}
      {mode === 'Corridor' && <>
        <Button variant="outline" size="sm" onClick={() => s.modeTo('Library')}><LibraryBig /> Components & assemblies ({design.assemblies?.length ?? 0})</Button>
        <TemplateDesigner {...controls} />
      </>}
      {mode === 'Library' && <CivilLibrary s={s} />}
      {mode === 'Sections' && s.section && <>
        <strong>Chainage {metres(stationMm)} m</strong>
        <span>Looking ahead · positive offset left</span>
        <table className="text-right text-xs tabular-nums">
          <thead><tr>{['Offset', 'Design', 'Formation'].map(label => <th key={label}>{label} (m)</th>)}</tr></thead>
          <tbody>{[...s.section.points].reverse().map(p => <tr key={p.offsetMm} className="border-t border-(--mutiny-border)">
            <td className="py-2">{metres(p.offsetMm)}</td><td>{metres(p.z)}</td><td>{metres(p.z - design.depthMm)}</td>
          </tr>)}</tbody>
        </table>
        <AssemblyLevels s={s} />
        <NativeSelect aria-label="Recorded cross sections" className="h-8 text-xs" value={stationMm} onChange={e => seek(Number(e.target.value))}>
          {!s.report?.sections.includes(s.section) && <option value={stationMm}>Custom chainage</option>}
          {s.report?.sections.map(row => <option key={row.stationMm} value={row.stationMm}>Ch. {metres(row.stationMm)} m · {row.gradePct.toFixed(2)}%</option>)}
        </NativeSelect>
      </>}
      {mode === 'Junction' && <JunctionDesigner s={s} />}
      {mode === 'Offsets' && <OffsetDesigner s={s} />}
      {mode === 'Checks' && <CriteriaDesigner design={design} change={change} seek={seek} />}
      {mode === 'Terrain' && <Terrain s={s} services={services} />}
      {mode === 'Quantities' && <><Quantities s={s} /><AssemblyQuantities s={s} /></>}
      {mode === 'Site' && <SiteTools actions={actions} exit={exit} />}
      {mode === 'Networks' && <NetworkDesigner s={s} services={services} model={model} />}
      {mode === 'Assets' && <RoadAssets s={s} />}
      {mode === 'Tracking' && <RoadReview review={review} />}
      {mode === 'Exchange' && <ProjectExchange s={s} model={model} services={services} />}
      {mode !== 'Library' && mode !== 'Exchange' && mode !== 'Networks' && mode !== 'Assets' && mode !== 'Tracking' && <Exchange s={s} />}
    </div>
  </aside>
}

export function CivilWorkspace({ model, services, actions, dock, onClose, initialAssemblyId }: Props) {
  const s = useCivilSession(model, services, dock?.setDirty, initialAssemblyId, dock?.initialPlacementId)
  const { design, seek, stationMm, report, mode } = s
  const review = useRoadReview(s, model)
  const [showTable, setTable] = useState(false)
  const [left, toggleLeft] = useState(() => window.innerWidth >= 1200)
  const [right, toggleRight] = useState(() => !!initialAssemblyId || window.innerWidth >= 900)
  const [full, maximise] = useState<Panel | null>(null)
  const [hidden, hide] = useState<readonly string[]>(['Utilities', 'Drainage'])
  const layers = dock?.layers ?? []
  function exit() {
    if (!s.allow()) return false
    dock?.setDirty(false)
    onClose()
    return true
  }
  function show(next: Mode) {
    s.modeTo(next)
    s.selectOffset('')
    maximise(null)
    toggleRight(true)
    if (window.innerWidth < 1200) toggleLeft(false)
  }
  function openAssembly(id: string, station: number) {
    show('Library')
    s.selectOffset('assembly/' + id)
    s.seek(station)
  }
  const table = showTable && (mode === 'Horizontal' || mode === 'Vertical') && !!report && !full
  const section = mode === 'Library' || mode === 'Sections' || mode === 'Corridor' || mode === 'Quantities'
  const focus = (panel: Panel) => ({
    panel, expanded: !!full, toggle: () => maximise(full ? null : panel),
    choose: () => show(panel === 'plan' ? 'Horizontal' : panel === 'profile' ? 'Vertical' : 'Sections'),
  })
  const controls = { design, change: s.change, seek, stationMm, report, expanded: !!full }
  const alert = s.problem || s.issue || s.blocked
  const workspace = <div data-testid="civil-workspace" className="absolute inset-0 flex min-h-0 min-w-0 flex-col overflow-hidden bg-(--mutiny-panel) text-xs text-(--mutiny-text)"
    onKeyDown={e => {
      e.stopPropagation()
      if (!(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        if (e.target instanceof HTMLInputElement) e.target.blur()
        else s.apply()
      }
      if (e.target instanceof HTMLInputElement) return
      if (key === 'z' || key === 'y') { e.preventDefault(); if (key === 'y' || e.shiftKey) s.redo(); else s.undo() }
    }}>
    <div className={cn('flex shrink-0 flex-wrap items-center gap-1 border-b py-1 md:py-1.5 border-(--mutiny-border) px-2', !dock && 'pr-12')}>
      <Button variant="ghost" size="icon-sm" title="Project explorer" aria-label="Project explorer" aria-pressed={left}
        onClick={() => { toggleLeft(!left); if (window.innerWidth < 1200) toggleRight(false) }}><PanelLeft /></Button>
      <nav aria-label="Civil design" className="grid min-w-0 flex-[1_1_740px] grid-cols-3 items-center gap-0.5 sm:grid-cols-5 md:grid-cols-8 min-[1940px]:flex">
        {modes.map(([name, Icon, title]) => <Button variant="ghost" size="sm" key={name} title={title} aria-pressed={mode === name}
          className={cn('h-8 min-w-0 justify-start px-1.5 text-xs', mode === name && 'border-(--mutiny-selection) bg-(--mutiny-accent-subtle) font-semibold')}
          onClick={() => show(name)}><Icon />{name}</Button>)}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-1 border-l border-(--mutiny-border) pl-1">
        <Button size="icon-sm" variant="ghost" title="Alignment geometry table" aria-label="Alignment geometry table" aria-pressed={table}
          disabled={!report} onClick={() => {
            if (mode !== 'Vertical' && mode !== 'Horizontal') s.modeTo('Horizontal')
            maximise(null)
            setTable(!table)
          }}><TableProperties /></Button>
        <Button size="icon-sm" variant="ghost" disabled={!s.past.length || !!s.saving} aria-label="Undo design edit" title="Undo" onClick={s.undo}><Undo2 /></Button>
        <Button size="icon-sm" variant="ghost" className="hidden sm:inline-flex" disabled={!s.future.length || !!s.saving} aria-label="Redo design edit" title="Redo" onClick={s.redo}><Redo2 /></Button>
        {s.dirty && <Button size="icon-sm" variant="ghost" aria-label="Discard design edits" title="Discard draft and reload saved design"
          onClick={() => s.choose(s.current ?? s.roads[0])}><X /></Button>}
        <Button size="sm" disabled={!!s.saving || !!s.blocked || !report || (!s.dirty && !!s.road)} onClick={s.apply} data-testid="apply-design">
          <Check />{s.saving ? 'Applying' : s.road ? 'Apply' : 'Create'}
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Design properties" title="Design properties" aria-pressed={right}
          onClick={() => { toggleRight(!right); if (window.innerWidth < 1200) toggleLeft(false) }}><PanelRight /></Button>
        <Button variant="outline" size="sm" onClick={exit} aria-label="BIM model" title="Open the full BIM editor"><Box /><span className="hidden sm:inline">BIM model</span></Button>
      </div>
    </div>
    {alert && <div role="alert" className="flex shrink-0 items-center gap-2 border-b border-(--mutiny-border) px-3 py-1 text-(--mutiny-danger)">
      <span className="flex-1">{alert}</span>
      {s.blocked && s.current && <Button size="sm" variant="outline" onClick={() => s.choose(s.current)}>Reload</Button>}
      {s.problem && <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={s.reset}><X /></Button>}
    </div>}
    <div className="relative flex min-h-0 flex-1">
      {left && <div className="absolute inset-y-0 left-0 z-20 shadow-md xl:static xl:shadow-none">
        <CivilExplorer s={s} openAssembly={openAssembly} layers={layers} hidden={hidden} hide={hide} close={() => toggleLeft(false)} />
      </div>}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className={cn('grid min-h-0 flex-1 grid-cols-1', full ? 'grid-rows-1' :
          table ? 'grid-rows-[3fr_2fr]' : mode === 'Vertical' ? 'grid-rows-[2fr_3fr]' : 'grid-rows-[3fr_2fr]')}>
          {((!full && (!table || mode !== 'Vertical')) || full === 'plan') && <Plot {...focus('plan')} summary={design.name}>
            <PlanDrawing key={s.road?.id ?? 'new'} {...controls} index={s.h} select={s.hPoint}
              overlay={<><OffsetOverlay s={s} /><NetworkOverlay s={s} model={model} /><AssemblyOverlay s={s} openAssembly={openAssembly} /><RoadAssetsOverlay s={s} /><ReviewOverlay review={review} /></>} others={s.otherDesigns} onChoose={i => s.choose(s.others[i])}
              underlay={<><PlanReferences layers={layers} hidden={hidden} /><SurfacePlan id={s.ground} model={model} /></>} />
          </Plot>}
          {(full === 'profile' || (!full && !section && (!table || mode === 'Vertical'))) && <Plot {...focus('profile')} summary={metres(design.startStationMm) + ' – ' + metres(s.end) + ' m'}>
            <ProfileDrawing key={s.road?.id ?? 'new'} {...controls} index={s.v} select={s.vPoint} />
          </Plot>}
          {table && <AlignmentTable s={s} close={() => setTable(false)} />}
          {(full === 'section' || (!full && section)) && <Plot {...focus('section')} summary={'Ch. ' + metres(stationMm) + ' m · looking ahead'}>
            <SectionDrawing s={s} />
          </Plot>}
        </div>
        <StationBar s={s} />
      </div>
      {right && <div className="absolute inset-y-0 right-0 z-10 max-w-full shadow-md md:static md:shadow-none">
        <Inspector model={model} review={review} services={services} actions={actions} s={s} exit={exit} close={() => toggleRight(false)} />
      </div>}
    </div>
    <div className="flex h-7 shrink-0 items-center gap-4 overflow-hidden border-t border-(--mutiny-border) bg-(--mutiny-surface) px-3 text-[11px] whitespace-nowrap tabular-nums">
      <span className="flex items-center gap-1 font-medium"><Route size={13} />{s.saving ? 'Applying' : s.networkDraft ? 'Network draft' : s.dirty ? 'Unapplied edits' : s.notice || (s.road ? 'Saved design' : 'New alignment')}</span>
      {report && <><span>{metres(report.lengthMm)} m</span><span>{report.sections.length} sections</span><span>{report.volumeM3.toFixed(2)} m³ pavement</span></>}
      <span className="ml-auto inline-flex items-center gap-1 text-(--mutiny-muted)"><Layers3 size={13} />Local grid · metres · revision {model.revision}</span>
    </div>
  </div>
  if (dock) return dock.mount ? createPortal(workspace, dock.mount) : null
  return <Dialog open onOpenChange={open => { if (!open) exit() }}>
    <DialogContent className="h-dvh max-h-dvh w-full max-w-none overflow-hidden rounded-none p-0" onEscapeKeyDown={e => e.preventDefault()}>
      <DialogTitle className="sr-only">Civil infrastructure</DialogTitle>
      <DialogDescription className="sr-only">Design and review alignments, corridors and terrain.</DialogDescription>
      {workspace}
    </DialogContent>
  </Dialog>
}

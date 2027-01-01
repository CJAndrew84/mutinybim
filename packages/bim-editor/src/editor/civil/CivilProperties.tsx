// SPDX-License-Identifier: Apache-2.0
'use client'

import { LibraryBig } from 'lucide-react'
import { Button, Input, Label, NativeSelect, cn } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import { LayoutSection } from '../layout/LayoutSection'
import { PROPERTIES_SURFACE } from '../layout/ResizableSideRail'
import { NetworkDesigner } from './NetworkDesigner'
import { RoadAssets } from './RoadAssets'
import { CivilLibrary } from './CivilLibrary'
import { AssemblyQuantities, AssemblyLevels } from './AssemblyDrawing'
import { ProjectExchange } from './ProjectExchange'
import { RoadReview, type useRoadReview } from './RoadReview'
import { JunctionDesigner, OffsetDesigner } from './JunctionDesigner'
import { CriteriaDesigner } from './CriteriaDesigner'
import { Exchange, Quantities, SiteTools, Terrain } from './CivilTools'
import { HorizontalDesigner } from './HorizontalDesigner'
import { VerticalDesigner } from './VerticalDesigner'
import { TemplateTargets } from './TemplateTargets'
import { TemplateDesigner } from './TemplateDesigner'
import type { CivilRibbon } from './civil-tab'
import { civilModes } from './civil-modes'
import { metres, type CivilSession, type CivilServices } from './civil-session'

/** Name the selected sub-object within its owning alignment. The model still
 * carries one editable corridor, even when a specific component has focus. */
export function civilSelection(s: CivilSession) {
  switch (s.mode) {
    case 'Library': return s.design.assemblies?.find(p => 'assembly/' + p.id === s.highlight)?.definition.name
    case 'Assets': {
      const asset = s.design.assets?.find(a => 'asset/' + a.id === s.highlight) ?? s.design.assets?.at(-1)
      return asset && asset.id + ' · ' + asset.kind
    }
    case 'Targets': return 'Template point ' + (s.vertex + 1)
    case 'Junction':
    case 'Offsets': return s.strings.find(o => o.name === s.highlight)?.name
    case 'Terrain': return s.grounds.find(g => g.id === s.ground)?.name
    case 'Networks': return s.networkDraft?.design.name ?? s.network?.name
    case 'Horizontal': return 'Control point ' + (s.h + 1)
    case 'Vertical': return 'Profile point ' + (s.v + 1)
    default: return undefined
  }
}

export function CivilProperties({ s, services, model, review, actions, exit }: {
  s: CivilSession
  services: CivilServices
  model: ModelState
  review: ReturnType<typeof useRoadReview>
  actions: CivilRibbon
  exit: () => boolean
}) {
  const { design, mode, change, seek, stationMm } = s
  const controls = { design, change, seek, stationMm }
  const selected = civilSelection(s)
  return <section aria-label="Design properties" className="@container/civil flex min-w-0 flex-col gap-3 text-xs [overflow-wrap:anywhere]">
    <div className="flex min-w-0 flex-col gap-2">
      {selected && <span className="text-sm font-medium">{selected}</span>}
      <Label className="flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)">
        Alignment
        <Input key={design.name} className="h-8 text-xs font-medium" aria-label="Alignment name" maxLength={120} defaultValue={design.name}
          onBlur={e => {
            const name = e.currentTarget.value.trim()
            if (name && name !== design.name) change({ name })
            else e.currentTarget.value = design.name
          }} onKeyDown={e => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') e.currentTarget.value = design.name
            e.currentTarget.blur()
          }} />
      </Label>
    </div>
    <LayoutSection surface={PROPERTIES_SURFACE} id={'civil-' + mode.toLowerCase()} title={civilModes[mode].label}
      key={mode + s.road?.id} className="min-w-0 border-t border-(--mutiny-border) pt-1">
      <div className={cn(
        'flex min-w-0 flex-col gap-3 [&_label]:min-w-0 [&_table]:w-full [&_button]:min-w-0 [&_button]:whitespace-normal',
        '[&_button[data-size=sm]]:h-auto [&_button[data-size=sm]]:min-h-7 [&_button[data-size=sm]]:shrink [&_button[data-size=sm]]:py-1',
        '@max-[245px]/civil:[&_.grid-cols-2]:grid-cols-1 @max-[245px]/civil:[&_.col-span-2]:col-span-1',
        '@max-[245px]/civil:[&_button]:px-1 @max-[245px]/civil:[&_.flex.items-center.justify-between]:flex-wrap',
      )}>
        {mode === 'Horizontal' && <HorizontalDesigner {...controls} index={s.h} select={s.hPoint} />}
        {mode === 'Vertical' && <VerticalDesigner {...controls} index={s.v} select={s.vPoint} />}
        {mode === 'Corridor' && <>
          <Button variant="outline" size="sm" onClick={() => s.modeTo('Library')}><LibraryBig /> Components & assemblies ({design.assemblies?.length ?? 0})</Button>
          <Button variant="outline" size="sm" onClick={() => s.modeTo('Targets')}>Template targets</Button>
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
        {mode === 'Targets' && <TemplateTargets s={s} />}
        {mode === 'Offsets' && <OffsetDesigner s={s} />}
        {mode === 'Checks' && <CriteriaDesigner design={design} change={change} seek={seek} />}
        {mode === 'Terrain' && <Terrain s={s} services={services} />}
        {mode === 'Quantities' && <><Quantities s={s} /><AssemblyQuantities s={s} /></>}
        {mode === 'Site' && <SiteTools actions={actions} exit={exit} />}
        {mode === 'Networks' && s.network && !s.networkDraft && services.openModel && <Button size="sm" variant="outline"
          disabled={s.dirty || !!s.saving || !s.network.pipes.length} onClick={() => {
            const network = s.network
            if (!network || !exit()) return
            services.openModel?.('3d')
            services.select([...network.nodes, ...network.pipes].map(item => item.id))
          }}>Select network in 3D</Button>}
        {mode === 'Networks' && <NetworkDesigner s={s} services={services} model={model} />}
        {mode === 'Assets' && <RoadAssets s={s} />}
        {mode === 'Tracking' && <RoadReview review={review} />}
        {mode === 'Exchange' && <ProjectExchange s={s} model={model} services={services} />}
      </div>
    </LayoutSection>
    {mode !== 'Library' && mode !== 'Exchange' && mode !== 'Networks' && mode !== 'Assets' && mode !== 'Tracking' &&
      <LayoutSection surface={PROPERTIES_SURFACE} id="civil-design-exchange" title="Design exchange"
        className="min-w-0 border-t border-(--mutiny-border) pt-1">
        <Exchange s={s} />
      </LayoutSection>}
  </section>
}

// SPDX-License-Identifier: Apache-2.0
import { memo, useMemo, useState } from 'react'
import { Copy, Eye, EyeOff, Plus, Route } from 'lucide-react'
import { Button, Input, cn } from '@permitzip/bim-ui'
import { corridorLengthMm } from '@permitzip/bim-pack-civil/ui'
import { LayoutSection } from '../layout/LayoutSection'
import { serviceLabel, services } from './NetworkReport'
import { RoadNetworkPanel, useAppliedRoads } from './RoadNetworkPanel'
import { civilModes } from './civil-modes'
import type { CivilLayer } from './civil-dock'
import { pickCivilObject, type CivilPick } from './civil-pick'
import type { CivilSession, Mode } from './civil-session'

const styles: Record<string, [string, number, number]> = {
  Contours: ['muted', 0, 0.30],
  Landscape: ['viewer-axis-y', 0.12, 0.55],
  'Buildings & boundaries': ['muted', 0.13, 0.70],
  Paving: ['muted', 0.23, 0.5],
  'Bridge & rail': ['text', 0.07, 0.58],
  Kerbs: ['text', 0.38, 0.80],
  Markings: ['canvas', 1, 0.94],
  'Street furniture': ['warning', 0.62, 0.9],
  Drainage: ['viewer-axis-z', 0.16, 0.7],
  Utilities: ['danger', 0.15, 0.65],
  Studies: ['warning', 0.14, 0.8],
}
const colour = (key: string) => 'var(--mutiny-' + key + ')'
const fallback: [string, number, number] = ['muted', 0.08, 0.5]
const order = Object.keys(styles)
type LayerProps = { layers: readonly CivilLayer[], hidden: readonly string[] }
export const PlanReferences = memo(function PlanReferences({ layers, hidden }: LayerProps) {
  const ordered = [...layers].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
  return <g aria-label="Reference geometry" pointerEvents="none">
    {ordered.filter(layer => !hidden.includes(layer.name)).map(({ name, paths, placement }) => {
      const [token, tint, opacity] = styles[name] ?? fallback
      const transform = placement ? 'translate(' + placement.xMm + ' ' + placement.yMm + ') rotate(' + placement.rotationDeg + ')' : undefined
      return <g key={name} data-reference-layer={name} transform={transform} stroke={colour(token)} fill={colour(token)} fillOpacity={tint} fillRule="evenodd"
        strokeOpacity={opacity} strokeWidth={name === 'Contours' ? 0.65 : 0.9} strokeLinejoin="round">
        {paths.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}
      </g>
    })}
  </g>
})

const Spline = civilModes.Horizontal.icon
const OffsetIcon = civilModes.Offsets.icon
const KerbIcon = civilModes.Kerb.icon
const AssemblyIcon = civilModes.Library.icon
const AssetIcon = civilModes.Assets.icon
const NetworkIcon = civilModes.Networks.icon
const TerrainIcon = civilModes.Terrain.icon
const row = 'h-8 min-w-0 w-full justify-start px-1.5 text-xs font-normal aria-pressed:bg-(--mutiny-accent-subtle) aria-pressed:font-medium'
const list = 'flex min-w-0 flex-col gap-0.5'

function StationLabel({ name, stationMm, side }: { name: string, stationMm: number, side?: string }) {
  return <span className="flex min-w-0 flex-1 gap-x-1 text-left @max-[200px]/browser:flex-col">
    <span className="truncate">{name}</span>
    <span className="shrink-0 text-(--mutiny-muted) tabular-nums @[200px]/browser:ml-auto">
      {(stationMm / 1000).toFixed(2)} {side ? (side === 'left' ? 'L' : 'R') : 'm'}
    </span>
  </span>
}

/** Shared browser tab. The rail owns resizing, scrolling, collapsing and keyboard shortcuts. */
export function CivilExplorer({ s, layers, hidden, hide, show = s.modeTo }: LayerProps & {
  show?: (mode: Mode) => void
  s: CivilSession, hide: (layers: readonly string[]) => void
}) {
  const pick = (object: CivilPick) => pickCivilObject(s, show, object)
  const [query, search] = useState('')
  const filter = query.trim().toLowerCase()
  const matches = (label: string) => label.toLowerCase().includes(filter)
  const alignments = useMemo(() => s.roads.map(road => ({
    road, length: (corridorLengthMm(road.design.alignment) / 1000).toFixed(2),
    Icon: road.design.alignment.some(p => p.bulge) ? Spline : Route,
  })), [s.roads])
  const roads = alignments.filter(({ road }) => matches(road.id === s.road?.id ? s.design.name : road.design.name))
  const axes = s.axis.index.axes.filter(axis => matches('native alignment ' + axis.name + ' ' + axis.id))
  const applied = useAppliedRoads(s.model, filter)
  const strings = s.native.target || s.construction.design ? [] : s.strings.filter(path => matches(path.name))
  const assemblies = s.native.target ? [] : s.design.assemblies?.filter(p => matches(p.definition.name + ' ' + p.id + ' ' + p.side)) ?? []
  const assets = s.native.target ? [] : s.design.assets?.filter(a => matches(a.id + ' ' + a.kind)) ?? []
  const draftNetwork = s.networkDraft
  const networks = s.networks.filter(n => n.id !== draftNetwork?.id && matches(n.name + ' ' + serviceLabel(n.serviceKind)))
  const showDraft = draftNetwork && matches(draftNetwork.design.name + ' ' + services[draftNetwork.design.service])
  const networkCount = networks.length + (showDraft ? 1 : 0)
  const grounds = s.grounds.filter(g => matches(g.name))
  const references = layers.filter(layer => matches(layer.name))
  const returns = s.construction.rows.filter(r => matches('construction strings kerb ' + r.design.name))
  const drainage = matches('drainage & utilities highway storm networks pipes gullies manholes')
  const kerbs = matches('kerb return alignment designer curb fillet radius junction construction strings')
  const draft = s.mode !== 'Kerb' && !s.native.target && !s.road && matches(s.design.name)
  const empty = !draft && !kerbs && !drainage && !returns.length && !axes.length && !roads.length && !applied && !strings.length && !assemblies.length && !assets.length && !networkCount && !grounds.length && !references.length
  return <section aria-label="Civil project explorer" className="@container/browser flex min-w-0 flex-col gap-2 text-xs">
    <Input type="search" placeholder="Search civil objects" aria-label="Search civil objects" className="h-8 text-xs"
      value={query} onChange={e => search(e.target.value)} />
    {kerbs && <Button size="sm" variant="outline" className={row} aria-label="Kerb returns"
      aria-pressed={s.mode === 'Kerb'} title={civilModes.Kerb.label} disabled={!!s.saving || s.native.saving}
      onClick={() => show('Kerb')}><KerbIcon />Kerb returns</Button>}
    {drainage && <Button size="sm" variant="outline" className={row} aria-pressed={s.mode === 'Networks'}
      title={civilModes.Networks.description} disabled={!!s.saving || s.native.saving}
      onClick={() => show('Networks')}><NetworkIcon />{civilModes.Networks.label}</Button>}
    {!!returns.length && <LayoutSection surface="rail" id="civil-string-returns" title="String returns" meta={returns.length}>
      {returns.map(r => <Button key={r.id} size="sm" variant="ghost" className={row}
        aria-pressed={r.id === s.construction.id} disabled={s.kerb.saving} onClick={() => s.kerb.construction(r.id)}>
        <KerbIcon /><span className="truncate">{r.design.name}</span>
      </Button>)}
    </LayoutSection>}
    {empty && <span role="status" className="py-1 text-(--mutiny-muted)">No matching civil objects.</span>}
    <LayoutSection surface="rail" id="civil-alignments" title="Alignments" meta={roads.length + axes.length + Number(draft)}
      action={<Button size="icon-sm" variant="ghost" aria-label="New alignment" title="New alignment"
        disabled={!!s.saving} onClick={() => { search(''); s.choose() }}><Plus /></Button>}>
      <div className={list}>
        {draft && <Button size="sm" variant="ghost" className={row} aria-pressed onClick={() => show('Horizontal')}>
          <Spline size={15} /><span className="truncate">{s.design.name}</span><span className="ml-auto">New</span>
        </Button>}
        {axes.map(axis => <Button key={'axis/' + axis.id} size="sm" variant="ghost"
          className={cn(row, 'h-auto gap-2 py-1.5 text-left')} aria-label={'Open native axis ' + axis.name}
          aria-pressed={s.axis.target?.id === axis.id} title={axis.name}
          disabled={!!s.saving || s.native.saving} onClick={() => s.openNative('alignment', axis.id)}>
          <Spline size={15} /><span className="truncate">{axis.name}</span>
          <span className="ml-auto text-(--mutiny-muted)">Native</span>
        </Button>)}
        {roads.map(({ road, length, Icon }) => {
          const active = !s.native.target && s.road?.id === road.id
          const d = active ? s.design : road.design
          return <Button key={road.id} variant="ghost" size="sm" aria-pressed={active} title={d.name}
            onClick={() => {
              if (!active) s.choose(road)
              else { show('Horizontal'); s.selectOffset('') }
            }} className={cn(row, 'h-auto gap-2 py-1.5 text-left')}>
            <Icon />
            <span className="flex min-w-0 flex-col">
              <span className="truncate">{d.name}</span>
              <span className="truncate text-(--mutiny-muted) tabular-nums">
                {active ? ((s.end - d.startStationMm) / 1000).toFixed(2) : length} m · {d.alignment.length - 1} {d.alignment.length === 2 ? 'element' : 'elements'}
              </span>
            </span>
          </Button>
        })}
        {!filter && !s.native.target && <Button size="sm" variant="ghost" className="h-auto w-full justify-start px-1.5 py-2 text-xs font-normal whitespace-normal"
          title="Duplicate active design" disabled={!!s.saving} onClick={() => s.choose(undefined, {
            ...s.design, junction: undefined, openings: undefined, tie: undefined, name: s.design.name.slice(0, 111) + ' copy',
          })}><Copy /> Duplicate alignment</Button>}
      </div>
    </LayoutSection>
    {applied && <RoadNetworkPanel s={s} show={show} applied={applied} searching={!!filter} />}
    {!!strings.length && <LayoutSection surface="rail" id="civil-strings" title="Offset alignments" meta={strings.length}>
      <div className={list}>
        {strings.map((path, i) => <Button variant="ghost" size="sm" key={i} className={row} title={path.name}
          aria-pressed={s.highlight === path.name} onClick={() => pick({ kind: 'offset', id: path.name })}><OffsetIcon /><span className="truncate">{path.name}</span></Button>)}
      </div>
    </LayoutSection>}
    {!!assemblies.length && <LayoutSection surface="rail" id="civil-assemblies" title="Assemblies" meta={assemblies.length}>
      <div className={list}>
        {assemblies.map(p => <Button variant="ghost" size="sm" key={p.id} className={cn(row, '@max-[200px]/browser:h-11')}
          title={p.definition.name + ' · ' + p.id + ' · ' + p.side}
          aria-pressed={s.highlight === 'assembly/' + p.id} onClick={() => pick({ kind: 'assembly', id: p.id })}>
          <AssemblyIcon /><StationLabel name={p.definition.name} stationMm={p.stationMm} side={p.side} />
        </Button>)}
      </div>
    </LayoutSection>}
    {!!assets.length && <LayoutSection surface="rail" id="civil-assets" title="Road assets" meta={assets.length}>
      <div className={list}>
        {assets.map(a => <Button key={a.id} variant="ghost" size="sm" className={cn(row, '@max-[200px]/browser:h-11')} title={a.id + ' · ' + a.kind}
          aria-pressed={s.highlight === 'asset/' + a.id} onClick={() => pick({ kind: 'asset', id: a.id })}>
          <AssetIcon /><StationLabel name={a.id + ' · ' + a.kind} stationMm={a.stationMm} />
        </Button>)}
      </div>
    </LayoutSection>}
    {!!networkCount && <LayoutSection surface="rail" id="civil-networks" title="Networks" meta={networkCount}>
      <div className={list}>
        {draftNetwork && showDraft && <Button variant="ghost" size="sm" className={row} aria-pressed={s.mode === 'Networks'}
          title={draftNetwork.design.name} onClick={() => show('Networks')}>
          <NetworkIcon /><span className="truncate">{draftNetwork.design.name || 'New network'}</span>
          <span className="ml-auto text-(--mutiny-muted)">Draft</span>
        </Button>}
        {networks.map(n => <Button key={n.id} variant="ghost" size="sm" className={cn(row, 'h-auto gap-2 py-1.5 text-left')}
          aria-pressed={s.mode === 'Networks' && !draftNetwork && s.network?.id === n.id} disabled={!!draftNetwork}
          title={draftNetwork ? 'Save or cancel the network draft before switching' : n.name}
          onClick={() => pick({ kind: 'network', id: n.id })}>
          <NetworkIcon />
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{n.name}</span>
            <span className="truncate text-(--mutiny-muted)">{serviceLabel(n.serviceKind)} · {n.nodes.length} nodes</span>
          </span>
        </Button>)}
      </div>
    </LayoutSection>}
    {!!grounds.length && <LayoutSection surface="rail" id="civil-terrain" title="Surfaces" meta={grounds.length}>
      <div className={list}>
        {grounds.map(g => <Button key={g.id} size="sm" variant="ghost" aria-pressed={g.id === s.ground}
          className={row} onClick={() => { show('Terrain'); s.selectOffset(''); s.setGround(g.id) }}>
          <TerrainIcon /><span className="truncate">{g.name}</span>
        </Button>)}
      </div>
    </LayoutSection>}
    {!!references.length && <LayoutSection surface="rail" id="civil-layers" title="Reference layers"
      meta={references.filter(l => !hidden.includes(l.name)).length + '/' + references.length}>
      <div className={list}>
        {references.map(({ name }) => {
          const muted = hidden.includes(name)
          const Icon = muted ? EyeOff : Eye
          const token = (styles[name] ?? fallback)[0]
          return <Button key={name} size="sm" variant="ghost" aria-pressed={!muted} title={'Toggle ' + name} onClick={() =>
            hide(muted ? hidden.filter(id => id !== name) : [...hidden, name])}
            className={cn('w-full min-w-0 justify-start gap-2 px-1.5 text-xs font-normal', muted && 'text-(--mutiny-muted)')}>
            <Icon />
            <svg viewBox="0 0 15 8" width={15} height={8} aria-hidden="true">
              <rect x="1" y="1" width="13" height="6" fill={colour(token)} stroke="var(--mutiny-border)" />
            </svg>
            <span className="truncate">{name}</span>
          </Button>
        })}
        <p className="px-1 py-2 text-(--mutiny-muted)">Read-only IFC geometry. Use the plan header to compare road layers.</p>
      </div>
    </LayoutSection>}
  </section>
}

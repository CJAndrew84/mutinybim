// SPDX-License-Identifier: Apache-2.0
import { memo, useState } from 'react'
import { Copy, Eye, EyeOff, Layers3, Boxes, Plus, Route, Spline, X } from 'lucide-react'
import { Button, cn } from '@permitzip/bim-ui'
import { corridorLengthMm } from '@permitzip/bim-pack-civil/ui'
import type { CivilLayer } from './civil-dock'
import type { CivilSession } from './civil-session'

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
      return <g key={name} transform={transform} stroke={colour(token)} fill={colour(token)} fillOpacity={tint} fillRule="evenodd"
        strokeOpacity={opacity} strokeWidth={name === 'Contours' ? 0.65 : 0.9} strokeLinejoin="round">
        {paths.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}
      </g>
    })}
  </g>
})

export function CivilExplorer({ s, layers, hidden, hide, close, openAssembly }: LayerProps & {
  openAssembly: (id: string, station: number) => void
  s: CivilSession, hide: (layers: readonly string[]) => void, close: () => void
}) {
  const [show, expand] = useState(true)
  return <aside aria-label="Civil project explorer" className="flex h-full w-[228px] flex-col overflow-hidden border-r border-(--mutiny-border) bg-(--mutiny-panel)">
    <div className="flex h-10 shrink-0 items-center justify-between border-b border-(--mutiny-border) px-3">
      <strong>Project explorer</strong>
      <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Hide project explorer"><X /></Button>
    </div>
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex items-center gap-1 px-2 py-2">
        <Button size="sm" className="flex-1" variant="outline" onClick={() => s.choose()}><Plus /> New alignment</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Duplicate alignment" title="Duplicate active design"
          onClick={() => s.choose(undefined, { ...s.design, junction: undefined, openings: undefined, tie: undefined, name: (s.design.name.slice(0, 111) + ' copy') })}><Copy /></Button>
      </div>
      <div className="flex items-center justify-between px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-(--mutiny-muted)">
        Alignments <span>{s.roads.length}</span>
      </div>
      {!s.road && <div className="flex items-center gap-2 bg-(--mutiny-accent-subtle) px-3 py-2"><Spline size={15} /> New design</div>}
      {s.roads.map(r => {
        const d = r.design
        const active = s.road?.id === r.id
        const Icon = d.alignment.some(p => p.bulge) ? Spline : Route
        return <Button key={r.id} variant="ghost" size="sm" aria-pressed={active} onClick={() => { if (!active) s.choose(r) }}
          className={cn('h-auto w-full justify-start gap-2 rounded-none border-l-2 px-3 py-2 text-left text-xs whitespace-normal',
            active && 'border-l-(--mutiny-selection) bg-(--mutiny-accent-subtle)')}>
          <Icon className="self-start mt-0.5" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="leading-4">{d.name}</span>
            <span className="text-[11px] font-normal text-(--mutiny-muted)">{(corridorLengthMm(d.alignment) / 1000).toFixed(2)} m · {d.alignment.length - 1} {d.alignment.length === 2 ? 'element' : 'elements'}</span>
          </span>
        </Button>
      })}
      {!!s.strings.length && <div className="mt-2 border-t border-(--mutiny-border) px-2 pt-2">
        <div className="flex items-center justify-between px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-(--mutiny-muted)">
          Offset alignments <span>{s.strings.length}</span>
        </div>
        {s.strings.map((path, i) => <Button variant="ghost" size="sm" key={i} className="h-7 w-full justify-start text-xs font-normal"
          aria-pressed={s.highlight === path.name} onClick={() => {
            s.modeTo(path.kind === 'return' ? 'Junction' : 'Offsets')
            s.selectOffset(path.name)
            s.seek(path.kind === 'return' ? s.design.startStationMm + (s.design.tie?.setbackMm ?? 0) : path.points[0]?.stationMm ?? s.stationMm)
            if (window.innerWidth < 1200) close()
          }}><Spline size={14} /><span className="truncate">{path.name}</span></Button>)}
      </div>}
      {!!s.design.assemblies?.length && <div className="mt-2 border-t border-(--mutiny-border) px-2 pt-2">
        <div className="flex items-center justify-between px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-(--mutiny-muted)">
          Assemblies <span>{s.design.assemblies.length}</span>
        </div>
        {s.design.assemblies.map(p => <Button variant="ghost" size="sm" key={p.id} className="h-7 w-full justify-start text-xs font-normal"
          aria-pressed={s.highlight === 'assembly/' + p.id} onClick={() => openAssembly(p.id, p.stationMm)}>
          <Boxes /><span className="truncate">{p.definition.name}</span>
          <span className="ml-auto text-(--mutiny-muted)">{(p.stationMm / 1000).toFixed(2)} {p.side === 'left' ? 'L' : 'R'}</span>
        </Button>)}
      </div>}
      {!!layers.length && <div className="mt-3 border-t border-(--mutiny-border) px-2 pt-2">
        <Button variant="ghost" size="sm" aria-expanded={show} className="w-full justify-start gap-2 px-1 text-xs font-semibold" onClick={() => expand(!show)}>
          <Layers3 /> Reference layers <span className="ml-auto text-(--mutiny-muted)">{layers.length - hidden.filter(id => layers.some(l => l.name === id)).length}/{layers.length}</span>
        </Button>
        {show && layers.map(({ name }) => {
          const muted = hidden.includes(name)
          const Icon = muted ? EyeOff : Eye
          const token = (styles[name] ?? fallback)[0]
          return <Button key={name} size="sm" variant="ghost" aria-pressed={!muted} title={'Toggle ' + name} onClick={() =>
            hide(muted ? hidden.filter(id => id !== name) : [...hidden, name])}
            className={cn('w-full justify-start gap-2 px-1 text-xs font-normal', muted && 'text-(--mutiny-muted)')}>
            <Icon />
            <svg viewBox="0 0 15 8" width={15} height={8} aria-hidden="true">
              <rect x="1" y="1" width="13" height="6" fill={colour(token)} stroke="var(--mutiny-border)" />
            </svg>
            {name}
          </Button>
        })}
        <p className="px-1 py-2 text-[11px] leading-4 text-(--mutiny-muted)">Position links using References</p>
      </div>}
    </div>
  </aside>
}

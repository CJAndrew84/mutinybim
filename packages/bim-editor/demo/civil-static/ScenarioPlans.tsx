// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { Button } from '@permitzip/bim-ui'
import { listCorridors, buildCorridor } from '@permitzip/bim-pack-civil/ui'
import type { ModelState } from '@permitzip/bim-kernel'

export function ScenarioPlans({ rows }: { rows: readonly { name: string, model: ModelState }[] }) {
  const [overlay, setOverlay] = useState(false)
  const { plans, bounds } = useMemo(() => {
    const plans = rows.map(({ name, model }) => ({ name, roads: listCorridors(model).map(road => {
      const sections = buildCorridor(road.design).sections
      const firsts = sections.flatMap(s => s.points[0] ? [s.points[0]] : [])
      const lasts = sections.flatMap(s => { const p = s.points.at(-1); return p ? [p] : [] })
      return [...firsts, ...lasts.reverse()].map(p => ({ x:p.x / 1000,y:-p.y / 1000 }))
    }) }))
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
    for (const plan of plans) for (const road of plan.roads) for (const p of road) {
      minX=Math.min(minX,p.x); minY=Math.min(minY,p.y); maxX=Math.max(maxX,p.x); maxY=Math.max(maxY,p.y)
    }
    const pad = Math.max(1,(maxX-minX)*.05,(maxY-minY)*.05)
    const bounds = Number.isFinite(pad) ? [minX-pad,minY-pad,maxX-minX+pad*2,maxY-minY+pad*2].join(' ') : ''
    return { plans, bounds }
  }, [rows])
  if (!bounds) return null
  return <section className="grid gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Corridor plan comparison · same scale and model origin</h3>
      <Button size="sm" variant="outline" aria-pressed={overlay} onClick={() => setOverlay(v => !v)}>{overlay ? 'Side by side' : 'Overlay'}</Button></div>
    {overlay ? <svg className="h-60 w-full rounded border border-(--mutiny-border) bg-(--mutiny-canvas)" viewBox={bounds} role="img" aria-label="Overlaid corridor envelopes">
      {plans.map((plan,i) => <g key={i} opacity={i === 0 ? .34 : .75}>{plan.roads.map((road,j) => <polygon key={j} points={road.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke={i === 0 ? 'var(--mutiny-muted)' : 'var(--mutiny-accent)'} strokeDasharray={i === 0 ? '3 2' : undefined} strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>)}</g>)}
    </svg> : <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {plans.map(({name,roads},i)=><figure key={i} className="rounded border border-(--mutiny-border) bg-(--mutiny-canvas) p-2">
        <figcaption className="text-xs font-medium">{name}</figcaption>
        <svg className="h-40 w-full" viewBox={bounds} role="img" aria-label={name+' corridor envelope'}>{roads.map((road,j)=><polygon key={j} points={road.map(p=>p.x+','+p.y).join(' ')} fill="var(--mutiny-subtle)" stroke="var(--mutiny-accent)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>)}</svg>
      </figure>)}
    </div>}
    <p className="text-xs text-muted-foreground">Outer corridor envelopes from the native cross-sections. Not a detailed design drawing; use the native Branch/Compare tools for full 3D and sheet review.</p>
  </section>
}

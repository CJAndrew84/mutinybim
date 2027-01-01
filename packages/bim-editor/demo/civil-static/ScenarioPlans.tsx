// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { Button } from '@permitzip/bim-ui'
import { listCorridors, buildCorridor, alignmentPath } from '@permitzip/bim-pack-civil/ui'
import { pathPieces, spiralChords, type ModelState } from '@permitzip/bim-kernel'

export function ScenarioPlans({ rows }: { rows: readonly { name: string, model: ModelState }[] }) {
  const [overlay, setOverlay] = useState(false)
  const { plans, bounds } = useMemo(() => {
    const plans = rows.map(({ name, model }) => ({ name, roads: listCorridors(model).map(road => {
      const sections = buildCorridor(road.design).sections
      const firsts = sections.flatMap(s => s.points[0] ? [s.points[0]] : [])
      const lasts = sections.flatMap(s => { const p = s.points.at(-1); return p ? [p] : [] })
      return [...firsts, ...lasts.reverse()].map(p => ({ x:p.x / 1000,y:-p.y / 1000 }))
    }), axes:Object.values(model.elements).flatMap(e=>{
      const a=alignmentPath(model.elements,e.id);if(!a)return [];
      const pts=pathPieces(a.path).flatMap(p=>p.kind==="line"?[p.from,p.to]:p.kind==="spiral"?[p.from,...spiralChords(p,10)]:Array.from({length:33},(_,i)=>{const angle=p.startAngle+p.sweep*i/32;return {x:p.center.x+p.radiusMm*Math.cos(angle),y:p.center.y+p.radiusMm*Math.sin(angle)};}));
      return [pts.map(p=>({x:p.x/1000,y:-p.y/1000}))];
    }) }))
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
    for (const plan of plans) for (const road of [...plan.roads,...plan.axes]) for (const p of road) {
      minX=Math.min(minX,p.x); minY=Math.min(minY,p.y); maxX=Math.max(maxX,p.x); maxY=Math.max(maxY,p.y)
    }
    const pad = Math.max(1,(maxX-minX)*.05,(maxY-minY)*.05)
    const bounds = Number.isFinite(pad) ? [minX-pad,minY-pad,maxX-minX+pad*2,maxY-minY+pad*2].join(' ') : ''
    return { plans, bounds }
  }, [rows])
  if (!bounds) return null
  return <section className="grid gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Civil alignment and corridor plan comparison · same scale and model origin</h3>
      <Button size="sm" variant="outline" aria-pressed={overlay} onClick={() => setOverlay(v => !v)}>{overlay ? 'Side by side' : 'Overlay'}</Button></div>
    {overlay ? <svg className="h-60 w-full rounded border border-(--mutiny-border) bg-(--mutiny-canvas)" viewBox={bounds} role="img" aria-label="Overlaid native alignments and corridor envelopes">
      {plans.map((plan,i) => <g key={i} opacity={i === 0 ? .34 : .75}>{plan.roads.map((road,j) => <polygon key={j} points={road.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke={i === 0 ? 'var(--mutiny-muted)' : 'var(--mutiny-accent)'} strokeDasharray={i === 0 ? '3 2' : undefined} strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>)}{plan.axes.map((axis,j)=><polyline key={"axis"+j} points={axis.map(p=>p.x+","+p.y).join(" ")} fill="none" stroke={["#f1bb4b","#40c8e9","#e87cc4","#a6e67e"][i%4]??"var(--mutiny-accent)"} strokeWidth="2" vectorEffect="non-scaling-stroke"/> )}</g>)}
    </svg> : <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {plans.map(({name,roads,axes},i)=><figure key={i} className="rounded border border-(--mutiny-border) bg-(--mutiny-canvas) p-2">
        <figcaption className="text-xs font-medium">{name}</figcaption>
        <svg className="h-40 w-full" viewBox={bounds} role="img" aria-label={name+' native alignments and corridor envelopes'}>{roads.map((road,j)=><polygon key={j} points={road.map(p=>p.x+','+p.y).join(' ')} fill="var(--mutiny-subtle)" stroke="var(--mutiny-accent)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>)}{axes.map((axis,j)=><polyline key={"axis"+j} points={axis.map(p=>p.x+","+p.y).join(" ")} fill="none" stroke="var(--mutiny-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}</svg>
      </figure>)}
    </div>}
    <p className="text-xs text-muted-foreground">Native centreline paths and outer corridor envelopes from native cross-sections. Not a detailed design drawing; use the native Branch/Compare tools for full 3D and sheet review.</p>
  </section>
}

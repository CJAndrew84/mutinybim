// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import type { KerbReturnDesign } from '@permitzip/bim-pack-civil/ui'
import { type CivilSession, metres } from './civil-session'
import { Measure } from './CivilMeasure'
import { ReturnSection } from './KerbReturnPlots'
import type { KerbView } from './kerb-geometry'

type Assembly = NonNullable<KerbReturnDesign['assembly']>
type Props = {
  s: CivilSession, curve: KerbView | null, design?: KerbReturnDesign, change: (p: Partial<KerbReturnDesign>) => void
}
export function ReturnAssembly({ s, curve, design, change }: Props) {
  const [location, show] = useState('middle')
  const strips = design?.assembly && location !== 'middle' ? (location === 'entry' ? curve?.entryStrips : curve?.exitStrips) : curve?.strips
  const kerb = strips?.find(p => p.use === 'curb')
  const footway = strips?.find(p => p.use === 'sidewalk')
  const a = design?.assembly
  const own = s.construction.design
  const depth = kerb?.depthMm ?? own?.depthMm ?? 305
  const width = kerb?.widthMm ?? own?.kerbWidthMm ?? 150
  const height = kerb ? kerb.innerRiseMm + kerb.riseMm : own?.upstandMm ?? 125
  const walk = footway?.widthMm ?? own?.footwayWidthMm
  const update = (fields: Partial<Assembly>) => { if (a) change({ assembly: { ...a, ...fields } }) }
  const transition = (key: keyof Assembly, title: string, fallback: number) =>
    <Measure title={title} value={a?.[key] ?? fallback} reject={s.fail} commit={v => update({ [key]: v })} />
  const customDepth = design?.depthMm !== undefined
  return <div className="flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-3">
    <strong>Return assembly</strong>
    {own && <div className="grid grid-cols-2 gap-2">
      <Measure title="Tie width (mm)" value={own.kerbWidthMm} reject={s.fail} commit={v => s.construction.patch({ kerbWidthMm: v })} />
      <Measure title="Tie upstand (mm)" value={own.upstandMm} reject={s.fail} commit={v => s.construction.patch({ upstandMm: v })} />
      <Measure title="Tie depth (mm)" value={own.depthMm} reject={s.fail} commit={v => s.construction.patch({ depthMm: v })} />
      <Measure title="Tie footway (mm)" value={own.footwayWidthMm} reject={s.fail} commit={v => s.construction.patch({ footwayWidthMm: v })} />
    </div>}
    {a && <NativeSelect aria-label="Inspect assembly section" value={location} className="h-8 text-xs" onChange={e => show(e.target.value)}>
      <option value="entry">Entry section · 0%</option>
      <option value="middle">Middle section · 50%</option>
      <option value="exit">Exit section · 100%</option>
    </NativeSelect>}
    {curve && strips && <ReturnSection curve={{ ...curve, strips }} />}
    {strips?.map((p, i) => <div key={i} className="flex flex-wrap justify-between tabular-nums">
      <span className="capitalize">{p.use === 'curb' ? 'Kerb' : p.use.replaceAll('_', ' ')}</span>
      <span>{Number(p.widthMm.toFixed(2))} mm wide</span></div>)}
    {kerb && <div className="flex justify-between"><span>Upstand</span><span>{Number(height.toFixed(2))} mm</span></div>}
    {a && kerb && <div className="flex justify-between"><span>Depth</span><span>{Number(depth.toFixed(2))} mm</span></div>}
    {(a || customDepth || kerb || own || !curve) && <>
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Section control
        <NativeSelect aria-label="Kerb assembly" className="h-8 text-xs" value={a ? 'transition' : customDepth ? 'local' : 'parent'}
          onChange={e => change({ depthMm: e.target.value === 'local' ? depth : undefined,
            assembly: e.target.value === 'transition' ? { inPct: 25, outPct: 25, kerbWidthMm: width, upstandMm: height, depthMm: depth,
              ...(walk ? { footwayWidthMm: walk } : {}) } : undefined })}>
          <option value="parent">{own ? 'Constant section' : 'Match road kerb'}</option>
          <option value="local">Custom kerb depth</option>
          <option value="transition">Independent transition</option>
        </NativeSelect>
      </Label>
      {a ? <>
        <div className="grid grid-cols-2 gap-2">
          {transition('inPct', 'Entry taper (%)', 25)}
          {transition('outPct', 'Exit taper (%)', 25)}
          {transition('kerbWidthMm', 'Target width (mm)', width)}
          {transition('upstandMm', 'Target upstand (mm)', height)}
          {transition('depthMm', 'Target depth (mm)', depth)}
          {(walk || a.footwayWidthMm !== undefined) ? transition('footwayWidthMm', 'Target footway (mm)', walk || 0) : null}
        </div>
        <FieldHint>Each taper is a percentage of return length. The two together can use up to 100%. Depth is measured from the top.</FieldHint>
        {curve && <div className="space-y-1 tabular-nums" aria-label="Assembly transition stations">
          <strong>Local chainage</strong>
          {[['Entry taper', 0, a.inPct], ['Target', a.inPct, 100 - a.outPct], ['Exit taper', 100 - a.outPct, 100]].map(([label, from, to]) =>
            <div key={label} className="flex flex-wrap justify-between gap-1"><span>{label}</span>
              <span>{metres(Number(from) * curve.lengthMm / 100)} – {metres(Number(to) * curve.lengthMm / 100)} m</span></div>)}
        </div>}
      </> : customDepth ? <Measure title="Total kerb depth (mm)" value={design.depthMm ?? 305} reject={s.fail} commit={v => change({ depthMm: v })} /> :
        <div className="flex justify-between"><span>Depth</span><span>{kerb || own ? depth + ' mm' : 'Unspecified'}</span></div>}
    </>}
    {!kerb && curve && <FieldHint>The parent road has no kerb. Add a kerb to its section first.</FieldHint>}
  </div>
}

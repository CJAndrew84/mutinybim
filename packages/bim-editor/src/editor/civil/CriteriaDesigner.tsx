// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useState } from 'react'
import { Crosshair, Download, Plus, X } from 'lucide-react'
import { Alert, Button, FieldHint } from '@permitzip/bim-ui'
import { designChecks, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { download } from './CivilTools'

type Limits = NonNullable<CorridorDesign['criteria']>
interface Props {
  design: CorridorDesign
  change: (patch: Partial<CorridorDesign>) => void
  seek: (s: number) => void
}
const example: Required<Limits> = {
  minRadiusMm: 100000, maxGradePct: 5, minCrestK: 10, minSagK: 8,
  maxCrossfallPct: 7, maxRunoffPct: 0.5, maxKinkDeg: 0.01,
  minReturnRadiusMm: 6000, maxLeftTaperPct: 5, maxRightTaperPct: 5,
}
const controls = [
  ['minRadiusMm', 'Min radius (m)'], ['maxKinkDeg', 'Max kink (°)'],
  ['minCrestK', 'Min crest K (m/%)'], ['minSagK', 'Min sag K (m/%)'],
  ['maxGradePct', 'Max gradient (%)'], ['maxCrossfallPct', 'Max edge fall (%)'],
  ['maxRunoffPct', 'Max runoff (%)'], ['minReturnRadiusMm', 'Min return R (m)'],
  ['maxLeftTaperPct', 'Max left taper (%)'], ['maxRightTaperPct', 'Max right taper (%)'],
] as const

export function CriteriaDesigner({ design, change, seek }: Props) {
  const [error, reject] = useState('')
  const { criteria } = design
  const { rows, issue } = useMemo(() => {
    try { return { rows: designChecks(design), issue: '' } }
    catch (e) { return { rows: [], issue: e instanceof Error ? e.message : 'Review the alignment before checking.' } }
  }, [design])
  if (!criteria) return <div className="flex flex-col gap-2">
    <strong>Design checks are off</strong>
    <FieldHint>Set limits for this alignment. The example values are illustrative. Replace them with the approved project criteria.</FieldHint>
    <Button size="sm" variant="outline" onClick={() => { reject(''); change({ criteria: example }) }}>Start with example limits</Button>
  </div>
  function csv() {
    const values = rows.map(r => [r.stationMm / 1000, r.kind, r.message, r.actual, r.limit, r.unit].join(','))
    download(design.name.replace(/[^a-z0-9_-]+/gi, '-') + '-checks.csv', 'text/csv;charset=utf-8',
      '\uFEFF' + ['Chainage (m),Rule,Check,Measured,Limit,Unit', ...values].join('\r\n') + '\r\n')
  }
  return <div className="flex min-w-0 flex-col gap-3 text-xs tabular-nums">
    <div className="flex items-center justify-between"><strong>Project limits</strong>
      <Button size="sm" variant="ghost" className="text-xs" onClick={() => change({ criteria: undefined })}>Remove limits</Button>
    </div>
    <FieldHint>Check the limits against the project criteria before use. This screening does not certify compliance.</FieldHint>
    <div className="grid grid-cols-2 gap-2">
      {controls.map(([key, label]) => {
        const scale = key === 'minRadiusMm' || key === 'minReturnRadiusMm' ? 1000 : 1
        const value = criteria[key]
        const optional = key === 'minReturnRadiusMm' || key === 'maxLeftTaperPct' || key === 'maxRightTaperPct'
        if (value === undefined) return <Button size="sm" variant="outline" key={key} className="self-end px-1 text-xs"
          onClick={() => change({ criteria: { ...criteria, [key]: example[key] } })}><Plus /> {label}</Button>
        return <div className="relative" key={key}>
          {optional && <Button variant="ghost" size="icon-sm" className="absolute -right-1 -top-1 size-5"
            aria-label={'Disable ' + label} onClick={() => change({ criteria: { ...criteria, [key]: undefined } })}><X /></Button>}
          <Measure title={label} value={value / scale} reject={reject} commit={v => {
            if (v < 0 || !Number.isFinite(v * scale)) return reject('Use a non-negative limit.')
            reject('')
            change({ criteria: { ...criteria, [key]: v * scale } })
          }} />
        </div>
      })}
    </div>
    <FieldHint>Kinks are bearing changes at joins. Edge falls run from the axis to the outer edges. Runoff checks each edge gradient relative to the centreline, including width changes. Taper is the change in half width divided by the run. Return radii are checked on the side road.</FieldHint>
    {(error || issue) && <Alert variant="destructive" className="text-xs">{error || issue}</Alert>}
    {!issue && <>
      <div className="flex items-center justify-between border-t border-(--mutiny-border) pt-2">
        <strong role="status">{rows.length ? rows.length + (rows.length === 1 ? ' exceedance' : ' exceedances') : 'Within these limits'}</strong>
        <Button size="sm" variant="ghost" className="text-xs" onClick={csv} disabled={!rows.length}><Download /> Checks CSV</Button>
      </div>
      {rows.map((row, i) => <div className="flex items-center justify-between border-b border-(--mutiny-border) pb-2" key={i}>
        <div>
          <div>{row.message}</div>
          <span className="font-medium text-(--mutiny-danger)">{Number(row.actual.toFixed(5))} {row.unit}</span>
          <span className="text-(--mutiny-muted)"> · limit {row.limit} {row.unit}</span>
        </div>
        <Button size="sm" variant="outline" className="px-2 text-xs" onClick={() => seek(row.stationMm)}>
          <Crosshair /> {(row.stationMm / 1000).toFixed(3)}
        </Button>
      </div>)}
    </>}
  </div>
}

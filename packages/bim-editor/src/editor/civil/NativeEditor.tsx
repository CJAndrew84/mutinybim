// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { Box, Check, Radius, RotateCcw } from 'lucide-react'
import { Button, FieldHint, Input, Label } from '@permitzip/bim-ui'
import { roadReport, type NativeRoadEdit, type RoadReport, type RoadJunctionReport } from '@permitzip/bim-pack-civil/ui'
import type { NativeSession } from './native-session'
import { metres } from './civil-session'

type Props = { n: NativeSession }
const shown = (v: number | null, decimals = 2) => v == null ? '—' : v.toFixed(decimals)
const numeric = (x?: number) => x === undefined ? '' : String(Number(x.toFixed(9)))
const asMetres = (x?: number) => x === undefined ? '' : numeric(x / 1000)
const panel = 'rounded-md border border-(--mutiny-border) bg-(--mutiny-surface) p-3'

function Field({ n, field, label, original, caption = label, placeholder }: Props & {
  field: string, label: string, original: string, caption?: string, placeholder?: string
}) {
  return <Label className="flex min-w-0 flex-col items-stretch gap-1 text-xs font-normal">
    <span className="text-(--mutiny-muted)">{caption}</span>
    <Input aria-label={label} className="h-8 min-w-0 px-2 text-xs tabular-nums" placeholder={placeholder}
      value={n.fields?.[field] ?? original} disabled={!!n.readOnly}
      inputMode={field.endsWith('name') ? 'text' : 'decimal'}
      onChange={e => n.change(field, e.target.value, original)} />
  </Label>
}

function StripGroup({ n, base, side }: Props & { base: NativeRoadEdit, side: 'left' | 'right' }) {
  if (!base[side].length) return null
  const group = side === 'left' ? 'Left' : 'Right'
  return <section className={panel} aria-label={group + ' strips'}>
    <h3 className="font-semibold">{group} of centreline</h3>
    {base[side].map((item, index) => {
      const key = side + index, prefix = group + ' ' + (index + 1) + ' '
      return <div key={key} className="mt-2 grid grid-cols-2 items-end gap-2 border-t border-(--mutiny-border) pt-2 @min-[590px]/native:grid-cols-[minmax(8rem,1.8fr)_repeat(4,minmax(0,1fr))]">
        <div className="col-span-2 @min-[590px]/native:col-span-1">
          <Field n={n} field={key + 'name'} original={item.name} label={prefix + 'strip name'} caption={(index + 1) + ' · ' + item.use.replaceAll('_', ' ')} />
        </div>
        <Field n={n} field={key + 'width'} original={asMetres(item.widthMm)} label={prefix + 'width (m)'} caption="Width (m)" />
        <Field n={n} field={key + 'fall'} original={numeric(item.fallPct)} label={prefix + 'fall (%)'} caption="Fall (%)" />
        <Field n={n} field={key + 'step'} original={numeric(item.stepMm)} label={prefix + 'step (mm)'} caption="Step (mm)" />
        <Field n={n} field={key + 'depth'} original={numeric(item.depthMm)} label={prefix + 'depth (mm)'} caption="Depth (mm)" placeholder="Unset" />
      </div>
    })}
  </section>
}

function CrossSection({ n, report }: Props & { report: RoadReport }) {
  const [value, set] = useState<string | null>(null)
  const lo = report.fromStationMm, hi = report.toStationMm
  const midpoint = lo === null || hi === null ? '' : asMetres((lo + hi) / 2)
  const at = value ?? midpoint
  const model = n.proposed?.model
  const section = useMemo(() => {
    if (!model || !at.trim() || !Number.isFinite(Number(at))) return null
    return roadReport(model, { roadId: report.roadId, stationsMm: [Number(at) * 1000] })
  }, [model, at, report.roadId])
  const points = section && !('refused' in section) ? section.sections[0]?.points ?? [] : []
  const xs = points.map(p => -p.offsetMm)
  const left = Math.min(...xs, 0), width = Math.max(...xs, 0) - left || 1
  const top = Math.max(...points.map(p => p.elevationMm))
  const bottom = Math.min(...points.map(p => p.elevationMm))
  const scale = Math.min(5, .15 * width / (top - bottom || 1))
  const x = (offset: number) => 40 + 720 * (-offset - left) / width
  const y = (elevation: number) => 34 + 720 * scale * (top - elevation) / width
  return <div className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Cross section · looking ahead</strong>
      <Label className="flex items-center gap-2 text-xs">Chainage (m)
        <Input aria-label="Preview chainage (m)" inputMode="decimal" className="h-7 w-28 text-xs" value={at} onChange={e => set(e.target.value)} />
      </Label>
    </div>
    {points.length ? <>
      <svg role="img" aria-label="Native road surface section" viewBox="0 0 800 182" className="mt-2 max-h-52 w-full bg-(--mutiny-canvas)">
        <line x1={x(0)} x2={x(0)} y1="8" y2="162" stroke="var(--mutiny-muted)" strokeDasharray="4 4" />
        {points.map((p, i) => {
          const q = points[i + 1]
          if (!q || p.elementId !== q.elementId) return null
          const strip = report.strips.find(r => r.elementId === p.elementId)
          return <g key={p.elementId}>
            <title>{strip?.name} · {metres(p.elevationMm)} to {metres(q.elevationMm)} m</title>
            <path d={'M' + x(p.offsetMm) + ' ' + y(p.elevationMm) + 'L' + x(q.offsetMm) + ' ' + y(q.elevationMm)}
              fill="none" stroke={strip?.side === 'left' ? 'var(--mutiny-viewer-axis-z)' : 'var(--mutiny-viewer-axis-y)'} strokeWidth="4" />
            <circle cx={x(p.offsetMm)} cy={y(p.elevationMm)} r="3" fill="var(--mutiny-text)" />
            <circle cx={x(q.offsetMm)} cy={y(q.elevationMm)} r="3" fill="var(--mutiny-text)" />
          </g>
        })}
        <g fill="var(--mutiny-text)" fontSize="15">
          <text x="10" y="174">Left</text><text x="790" y="174" textAnchor="end">Right</text>
          <text x="400" y="174" textAnchor="middle">Vertical ×{scale.toFixed(2)}</text>
        </g>
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
        {points.filter(p => p.edge === 'far').map(p => <span key={p.elementId}>
          {report.strips.find(row => row.elementId === p.elementId)?.name} · {metres(p.elevationMm)} m
        </span>)}
      </div>
    </> : <FieldHint>{!section ? 'Enter a chainage.' : 'refused' in section ? section.refused : 'No strips here. Choose a station beyond the junction mouth.'}</FieldHint>}
  </div>
}

function Returns({ report }: { report: RoadJunctionReport }) {
  const compound = report.corners.some(c => c.exitRadiusMm !== undefined)
  return <div className={panel}>
    <h3 className="mb-2 font-semibold">Tangency stations{report.angleDeg !== null && ' · Junction angle ' + Number(report.angleDeg.toFixed(3)) + '°'}</h3>
    <table className="w-full text-right tabular-nums" aria-label="Native kerb return tangencies">
      <thead><tr><th className="text-left">Return</th><th>{compound ? 'Entry / exit (m)' : 'Radius (m)'}</th><th>Through (m)</th><th>Side (m)</th></tr></thead>
      <tbody>{report.corners.map(c => <tr key={c.corner} className="h-8 border-t border-(--mutiny-border)">
        <td className="text-left capitalize">{c.corner}</td>
        <td title={'Turn ' + Number(c.turnDeg.toFixed(3)) + '°' + (c.splitPct === undefined ? '' : ' · Entry share ' + c.splitPct + '%')}>
          {metres(c.radiusMm)}{c.exitRadiusMm !== undefined && ' / ' + metres(c.exitRadiusMm)}
        </td>
        <td>{metres(c.throughStationMm)}</td><td>{metres(c.sideStationMm)}</td>
      </tr>)}</tbody>
    </table>
    {report.mouthStationMm !== null && <p className="mt-2">Mouth at side-road Ch {metres(report.mouthStationMm)} m</p>}
  </div>
}

export function NativeEditor({ n, view, kerbs }: Props & { view: () => void, kerbs: () => void }) {
  const base = n.base, report = n.proposed?.report
  const road = n.target?.kind === 'road'
  return <section role="region" aria-label="Native road design" data-testid="civil-workspace"
    className="@container/native absolute inset-0 flex min-h-0 min-w-0 flex-col bg-(--mutiny-panel) text-xs text-(--mutiny-text)">
    <div className="flex flex-wrap items-center gap-2 border-b border-(--mutiny-border) bg-(--mutiny-surface) p-2">
      <strong className="mr-auto truncate">{road ? 'Native road' : 'Native junction'} · {base?.name}</strong>
      <Button size="sm" variant="outline" disabled={n.saving} onClick={kerbs}><Radius />Design kerb returns</Button>
      <Button size="sm" variant="outline" disabled={n.saving || (!n.dirty && !n.issue)} onClick={n.discard}><RotateCcw />Discard</Button>
      <Button size="sm" variant="default" title={n.blocked || undefined} disabled={!!n.blocked} onClick={n.apply}>
        <Check />{road ? 'Apply road' : 'Apply junction'}
      </Button>
      <Button size="sm" variant="ghost" disabled={n.saving || n.dirty} onClick={view} aria-label="View applied road in 3D"><Box />3D</Button>
    </div>
    <div role="status" className="border-b border-(--mutiny-border) px-3 py-2">
      {n.readOnly || (n.dirty ? 'Draft · quantities and sections preview your edits' : n.notice || 'Applied model')}
    </div>
    {n.issue && <div role="alert" className="border-b border-(--mutiny-danger) px-3 py-2 text-(--mutiny-danger)">{n.issue}</div>}
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        {base && <div className={panel}>
          <Field n={n} field="name" original={base.name} label={road ? 'Native road name' : 'Native junction name'} />
          {'roadId' in base ? <>
            <div className="my-2 grid grid-cols-2 gap-2">
              <Field n={n} field="from" label="Start chainage (m)" original={asMetres(base.fromStationMm)} placeholder="Alignment start" />
              <Field n={n} field="to" label="End chainage (m)" original={asMetres(base.toStationMm)} placeholder="Alignment end" />
            </div>
            <FieldHint>Blank limits follow the alignment. Strips run outwards from the centreline. Positive fall slopes down and positive step rises.</FieldHint>
          </> : <>
            <div className="my-2 grid grid-cols-2 gap-2">
              <Field n={n} field="leftRadius" label="Left radius (m)" caption={n.junction?.leftReturn?.exitRadiusMm ? 'Left entry radius (m)' : undefined} original={asMetres(base.leftRadiusMm)} />
              <Field n={n} field="rightRadius" label="Right radius (m)" caption={n.junction?.rightReturn?.exitRadiusMm ? 'Right entry radius (m)' : undefined} original={asMetres(base.rightRadiusMm)} />
            </div>
            <FieldHint>Left and right are viewed along the side road towards the through road.</FieldHint>
          </>}
        </div>}
        {base && 'roadId' in base && <><StripGroup n={n} base={base} side="left" /><StripGroup n={n} base={base} side="right" /></>}
        {report && ('strips' in report ? <CrossSection report={report} n={n} /> : <Returns report={report} />)}
      </div>
    </div>
  </section>
}

export function NativeQuantities({ n }: Props) {
  const report = n.proposed?.report
  if (!report) return <div className="p-3 text-xs">Resolve the edit before reviewing quantities.</div>
  const rows = 'strips' in report ? report.strips : report.parts
  return <section aria-label="Native quantities" className="flex min-w-0 flex-col gap-2 overflow-auto p-2 text-xs">
    <strong>{n.dirty ? 'Preview quantities' : 'Applied quantities'}</strong>
    {'strips' in report && <span>Alignment · {report.alignmentId}<br />Length · {shown(report.lengthM, 3)} m</span>}
    {rows.map(row => <div key={row.elementId} className="border-t border-(--mutiny-border) py-1 tabular-nums">
      <strong className="break-words">{row.name}</strong>
      <div>{row.materialName ?? 'Material unset'}</div>
      <div>{shown(row.areaM2)} m² · {shown(row.volumeM3, 3)} m³</div>
    </div>)}
    {report.problems.map((p, i) => <FieldHint key={i}>{typeof p === 'string' ? p : p.message}</FieldHint>)}
    <FieldHint>Plan areas exclude junction cuts. A dash indicates a missing quantity.</FieldHint>
  </section>
}

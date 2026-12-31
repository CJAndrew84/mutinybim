// SPDX-License-Identifier: Apache-2.0
'use client'

import { useState } from 'react'
import { Measure } from './CivilMeasure'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Alert, Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import {
  editVertical, insertVertical, verticalElements,
  type CorridorDesign, type VerticalEdit, type VerticalElement,
} from '@permitzip/bim-pack-civil/ui'

export interface VerticalProps {
  readonly design: CorridorDesign
  readonly index: number
  readonly select: (i: number) => void
  readonly change: (patch: Partial<CorridorDesign>) => void
  readonly seek: (stationMm: number) => void
  readonly stationMm: number
}

const metres = (value: number) => (value / 1000).toFixed(3)
const muted = 'text-xs text-(--mutiny-muted)'

function Numeric({ label, value, edit, disabled, reject }: {
  label: string, value: number | null, edit: (n: number) => void, disabled?: boolean, reject: (message: string) => void
}) {
  if (value != null) return <Measure title={label} value={value} disabled={disabled} commit={edit} reject={reject} />
  return <Label className="flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)">
    {label}
    <Input className="h-8 px-2 text-xs" aria-label={label} inputMode="decimal" disabled={disabled}
      placeholder="—" onKeyDown={e => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') e.currentTarget.value = ''
        e.currentTarget.blur()
      }}
      onBlur={e => {
        const text = e.currentTarget.value.trim()
        e.currentTarget.value = ''
        if (text) edit(Number(text))
      }} />
  </Label>
}

function CurveReadout({ v, seek }: { v: VerticalElement, seek: VerticalProps['seek'] }) {
  const level = (v.beginLevelMm + 2 * v.elevationMm + v.endLevelMm) / 4
  const points = [
    { label: 'BVC', station: v.beginMm, level: v.beginLevelMm },
    { label: 'At PVI', station: v.stationMm, level },
    ...(v.turningStationMm == null || v.turningLevelMm == null ? [] :
      [{ label: v.kind === 'crest' ? 'High' : 'Low', station: v.turningStationMm, level: v.turningLevelMm }]),
    { label: 'EVC', station: v.endMm, level: v.endLevelMm },
  ]
  return <div className="border-t border-(--mutiny-border) pt-2">
    <div className="grid grid-cols-3 px-1 text-right text-(--mutiny-muted)"><span className="text-left">Curve</span><span>Ch. (m)</span><span>Level (m)</span></div>
    {points.map(p => <Button key={p.label} variant="ghost" size="sm" onClick={() => seek(p.station)}
      title="Locate on the profile" className="grid w-full grid-cols-3 gap-0 px-1 text-right text-xs tabular-nums">
      <span className="text-left">{p.label}</span><span>{metres(p.station)}</span><span>{metres(p.level)}</span>
    </Button>)}
  </div>
}

function read(profile: CorridorDesign['profile']) {
  try { return { ok: true, elements: verticalElements(profile) } as const }
  catch (e) { return { ok: false, message: e instanceof Error ? e.message : 'Invalid profile.' } as const }
}

export function VerticalDesigner({ design, index, select, change, seek, stationMm }: VerticalProps) {
  const [error, setError] = useState('')
  const { profile } = design
  const i = Math.max(0, Math.min(index, profile.length - 1))
  const point = profile[i]
  if (!point) return <FieldHint>Choose a profile with at least two points.</FieldHint>
  const data = read(profile)
  const v = data.ok ? data.elements[i] : null
  const endpoint = i === 0 || i === profile.length - 1
  const prev = profile[i - 1], next = profile[i + 1]
  const available = prev && next ? Math.max(0, 2 * Math.min(
    point.stationMm - prev.stationMm - (prev.curveLengthMm ?? 0) / 2,
    next.stationMm - point.stationMm - (next.curveLengthMm ?? 0) / 2)) : 0
  function focus(j: number, source = profile) {
    const p = source[j]
    if (!p) return
    setError('')
    select(j)
    seek(p.stationMm)
  }
  function apply(get: () => CorridorDesign['profile'], j: number) {
    try {
      const updated = get()
      change({ profile: updated })
      focus(j, updated)
    } catch (e) { setError(e instanceof Error ? e.message : 'Invalid profile edit.') }
  }
  function input(label: string, key: keyof VerticalEdit, n: number | null, disabled = false, scale = 1) {
    return <Numeric key={i + key + String(n)} label={label} reject={setError} value={n == null ? null : n / scale} disabled={disabled}
      edit={value => {
        if (!Number.isFinite(value)) return setError('Enter a finite number for ' + label + '.')
        if (key === 'k' && value <= 0) return setError('K must be positive.')
        if (key === 'curveLengthMm' && value < 0) return setError('Enter a non-negative curve length.')
        apply(() => editVertical(profile, i, { [key]: value * scale }), i)
      }} />
  }

  // Favour the live station. If it's on a curve or a PVI, bisect the next available tangent.
  const gaps = data.ok ? data.elements.flatMap((a, j) => {
    const b = data.elements[j + 1]
    return b && b.beginMm - a.endMm > 0.002 ? [{ j, lo: a.endMm, hi: b.beginMm }] : []
  }) : []
  const here = gaps.find(g => stationMm > g.lo + 0.001 && stationMm < g.hi - 0.001)
  const gap = here ?? gaps.find(g => g.j >= i) ?? gaps.at(-1)
  const target = !gap ? null : here ? stationMm : (gap.lo + gap.hi) / 2
  return <div className="flex min-w-0 flex-col gap-3 text-xs tabular-nums">
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon-sm" aria-label="Previous profile point" disabled={!prev} onClick={() => focus(i - 1)}><ChevronLeft /></Button>
      <NativeSelect className="h-8 px-1.5 text-xs" aria-label="Profile intersection" value={i} onChange={e => focus(Number(e.target.value))}>
        {profile.map((p, j) => <option key={j} value={j}>{j === 0 ? 'Start' : j === profile.length - 1 ? 'End' : 'PVI ' + j} · Ch. {metres(p.stationMm)}</option>)}
      </NativeSelect>
      <Button variant="outline" size="icon-sm" aria-label="Next profile point" disabled={!next} onClick={() => focus(i + 1)}><ChevronRight /></Button>
    </div>
    <div className="flex items-center gap-1.5">
      <Button className="flex-1 text-xs" size="sm" disabled={!gap || profile.length >= 500}
        title="Use the active chainage or the midpoint of a free tangent"
        onClick={() => { if (gap && target != null) apply(() => insertVertical(profile, target), gap.j + 1) }}>
        <Plus /> Insert PVI{target != null ? ' at ' + metres(target) : ''}
      </Button>
      <Button size="icon-sm" variant="outline" disabled={endpoint} aria-label="Remove PVI" title="Remove PVI"
        onClick={() => apply(() => profile.filter((_, j) => j !== i), i - 1)}><Trash2 /></Button>
    </div>
    {(error || !data.ok) && <Alert variant="destructive" className="text-xs">{error || (!data.ok && data.message)}</Alert>}
    <div className="grid grid-cols-2 gap-2">
      {input('PVI chainage (m)', 'stationMm', point.stationMm, endpoint, 1000)}
      {input('PVI level (m)', 'elevationMm', point.elevationMm, false, 1000)}
      {input('Grade in (%)', 'inGradePct', v?.inGradePct ?? null, !prev || !data.ok)}
      {input('Grade out (%)', 'outGradePct', v?.outGradePct ?? null, !next || !data.ok)}
    </div>
    <FieldHint>A grade edit moves the adjacent point vertically. Hold Shift while dragging a point to lock its chainage.</FieldHint>
    {!endpoint && <>
      <div className="flex items-baseline justify-between border-t border-(--mutiny-border) pt-2">
        <span className="font-semibold">Vertical curve</span>
        <span className="capitalize text-(--mutiny-selection)">{v?.kind === 'break' ? 'Grade break' : v?.kind}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {input('Length (m)', 'curveLengthMm', point.curveLengthMm ?? 0, false, 1000)}
        {input('K (m/%)', 'k', v?.k ?? null, !data.ok || v?.kind === 'tangent')}
      </div>
      <span className={muted}>Maximum length {metres(available)} m · Set 0 for a grade break.</span>
      {v && v.lengthMm > 0 && <CurveReadout v={v} seek={seek} />}
    </>}
  </div>
}

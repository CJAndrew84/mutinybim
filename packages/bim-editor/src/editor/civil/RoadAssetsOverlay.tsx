// SPDX-License-Identifier: Apache-2.0
'use client'

import { useEffect, useMemo, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button, FieldHint } from '@permitzip/bim-ui'
import {
  roadAssetSchedule, signalStateAt, STOP_WIDTH_MM, type RoadAsset, type RoadAssetInstance, type RoadSignal, type AssetPoint,
} from '@permitzip/bim-pack-civil/ui'
import { AssetHandles } from './RoadAssetsDrag'
import { Measure } from './CivilMeasure'
import type { CivilSession } from './civil-session'

const lamp = { green: 'var(--mutiny-viewer-axis-y)', amber: 'var(--mutiny-warning)', red: 'var(--mutiny-danger)' }
const symbol = { lighting: 'viewer-axis-z', sign: 'warning', marking: 'text', signal: 'text', barrier: 'warning' }

function Stroke({ points, width }: { points: readonly AssetPoint[], width: number }) {
  const path = points.map(p => p.x + ',' + p.y).join(' ')
  return <>
    <polyline points={path} strokeWidth={width} />
    <polyline points={path} vectorEffect="non-scaling-stroke" strokeWidth="1.4" />
  </>
}

function SymbolPlan({ asset: a, row, seconds }: { asset: RoadAsset, row: RoadAssetInstance, seconds: number }) {
  const p = row.points[0]
  if (!p) return null
  if (a.kind === 'marking' || a.kind === 'barrier') return <Stroke points={row.points} width={a.widthMm} />
  const turn = 'translate(' + p.x + ' ' + p.y + ') rotate(' + p.directionDeg + ')'
  if (a.kind === 'sign') return <g transform={turn}>
    <rect x={-160} y={-a.widthMm / 2} width={320} height={a.widthMm} strokeWidth={100} />
    <circle cx={0} cy={0} r={220} fill="currentColor" />
  </g>
  if (a.kind === 'lighting') {
    const arm = p.offsetMm >= 0 ? -a.armMm : a.armMm
    return <g transform={turn}>
      <circle cx={0} cy={0} r={450} fill="var(--mutiny-panel)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      <line x1={0} y1={0} x2={0} y2={arm} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <ellipse cy={arm} rx={250} ry={400} fill="currentColor" />
    </g>
  }
  const state = signalStateAt(a, seconds)
  return <>
    {row.stopLine && <Stroke points={row.stopLine} width={STOP_WIDTH_MM} />}
    <g transform={turn} aria-label={a.id + ' ' + state}>
      <rect x={-1080} y={-470} width={2160} height={940} rx={240} fill="var(--mutiny-panel)" strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
      {(['red', 'amber', 'green'] as const).map((value, i) =>
        <circle key={value} cx={(i - 1) * 670} r={275} fill={state === value ? lamp[value] : 'var(--mutiny-muted)'} stroke="none" />)}
    </g>
  </>
}

export function RoadAssetsOverlay({ s }: { s: CivilSession }) {
  const { design, report, otherDesigns } = s
  const rows = useMemo(() => [design, ...otherDesigns].flatMap((d, index) => {
    if (!d.assets?.length || (!index && !report)) return []
    const assets = new Map(d.assets.map(a => [a.id, a]))
    return roadAssetSchedule(d, !index && report ? report : undefined).map(row => ({ row, index, asset: assets.get(row.assetId) }))
  }), [design, report, otherDesigns])
  const selected = s.mode === 'Assets' && report ? design.assets?.find(a => 'asset/' + a.id === s.highlight) : undefined
  return <g fill="none" aria-label="Road asset geometry">
    {rows.map(({ row, index, asset }) => {
      if (!asset) return null
      const active = !index && s.mode === 'Assets' && s.highlight === 'asset/' + asset.id
      const ink = 'var(--mutiny-' + (active ? 'accent' : symbol[row.kind]) + ')'
      return <g key={index + '/' + row.id} color={ink} stroke="currentColor"
        pointerEvents={!index && s.mode === 'Assets' ? 'painted' : 'none'}
        className={!index && s.mode === 'Assets' ? 'cursor-pointer' : undefined}
        onPointerDown={e => {
          if (index || s.mode !== 'Assets' || e.button !== 0) return
          e.stopPropagation()
          s.selectOffset('asset/' + asset.id)
          s.seek(row.points[0]?.stationMm ?? asset.stationMm)
        }}
        opacity={row.stage === 'remove' ? .35 : !index || row.kind === 'signal' ? 1 : .65}>
        <title>{row.id} · {asset.kind}</title>
        {'foundation' in asset && asset.foundation && row.points[0] && <rect
          transform={'translate(' + row.points[0].x + ' ' + row.points[0].y + ') rotate(' + row.points[0].directionDeg + ')'}
          x={-asset.foundation.lengthMm / 2} y={-asset.foundation.widthMm / 2}
          width={asset.foundation.lengthMm} height={asset.foundation.widthMm} strokeDasharray="3 2"
          vectorEffect="non-scaling-stroke" strokeWidth="1.2" />}
        <SymbolPlan asset={asset} row={row} seconds={s.signalSeconds} />
      </g>
    })}
    {selected && <AssetHandles key={selected.id} s={s} asset={selected} />}
  </g>
}

function Phase({ signal, now }: { signal: RoadSignal, now: number }) {
  const { cycleSeconds, greenStartSeconds, greenSeconds, amberSeconds } = signal
  const state = signalStateAt(signal, now)
  return <div className="grid grid-cols-[6rem_minmax(0,1fr)_3rem] items-center gap-2">
    <span className="truncate" title={signal.controller + ' · ' + signal.id}>{signal.id} / {signal.phase}</span>
    <svg viewBox={'0 0 ' + cycleSeconds + ' 10'} preserveAspectRatio="none" className="h-3 w-full" aria-label={'Cycle for ' + signal.id}>
      <rect width={cycleSeconds} height={10} fill={lamp.red} />
      {[greenStartSeconds, greenStartSeconds - cycleSeconds].map(start => <g key={start}>
        <rect x={start} width={greenSeconds} height={10} fill={lamp.green} />
        <rect x={start + greenSeconds} width={amberSeconds} height={10} fill={lamp.amber} />
      </g>)}
      <line x1={now % cycleSeconds} x2={now % cycleSeconds} y1={0} y2={10} vectorEffect="non-scaling-stroke" stroke="var(--mutiny-text)" strokeWidth="2" />
    </svg>
    <strong className="text-right">{state}</strong>
  </div>
}

export function SignalPreview({ s }: { s: CivilSession }) {
  const [playing, toggle] = useState(false)
  const { signalSeconds, setSignalSeconds } = s
  const heads = [s.design, ...s.otherDesigns].flatMap(d => (d.assets ?? []).filter((a): a is RoadSignal => a.kind === 'signal' && a.stage !== 'remove'))
  const running = playing && !!heads.length && !s.issue
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setSignalSeconds(v => v + 1), 1000)
    return () => window.clearInterval(timer)
  }, [running, setSignalSeconds])
  if (!heads.length) return null
  return <div className="flex flex-col gap-2 border-t border-(--mutiny-border) pt-3">
    <strong>Signal preview · all roads</strong>
    <div className="flex items-end gap-2">
      <Measure title="Elapsed (s)" value={signalSeconds} reject={s.fail}
        commit={t => Number.isSafeInteger(t) && t >= 0 ? setSignalSeconds(t) : s.fail('Use whole seconds from zero.')} />
      <Button size="sm" variant="outline" disabled={!!s.issue} onClick={() => toggle(!playing)}>
        {playing ? <Pause /> : <Play />}{playing ? 'Pause' : 'Play signals'}</Button>
    </div>
    {!s.issue && heads.map((head, i) => <Phase key={i} signal={head} now={signalSeconds} />)}
    <FieldHint>Different phases on one controller are mutually exclusive. Three-state timing is illustrative. Check clearance and movement conflicts separately.</FieldHint>
  </div>
}

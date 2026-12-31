// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, FieldHint, Label, NativeSelect, Slider } from '@permitzip/bim-ui'
import { Download, Pause, Play } from 'lucide-react'
import type { ModelState, Vec2 } from '@permitzip/bim-kernel'
import { finiteJson, roadTracking, trackingSchema, type TrackingOptions } from '@permitzip/bim-pack-civil/ui'
import { reason, type CivilSession } from './civil-session'
import { Measure } from './CivilMeasure'
import { download } from './CivilTools'

export function useRoadReview(s: CivilSession, model: ModelState) {
  const [options, set] = useState<TrackingOptions>({ vehicle: 'car', offsetMm: 1500, clearanceMm: 300, reverseRoute: false })
  const [destination, select] = useState('')
  const [frame, step] = useState(0)
  const [playing, play] = useState(false)
  const [error, fail] = useState('')
  const branches = s.otherDesigns.filter(b => s.road && b.junction?.mainId === s.road.id)
  const branch = branches.find(b => b.name === destination)
  const result = useMemo(() => {
    if (s.mode !== 'Tracking' || !s.report) return {}
    try { return { track: roadTracking(s.design, options, model, branch) } }
    catch (e) { return { issue: reason(e) } }
  }, [s.mode, s.report, s.design, options, branch, model])
  const track = result.track
  const last = (track?.poses.length ?? 1) - 1
  const pose = track?.poses[Math.min(last, frame)]
  useEffect(() => { play(false); step(0) }, [track])
  useEffect(() => {
    if (!track || !playing) return
    const timer = window.setInterval(() => step(old => (old + 1) % track.poses.length), 42)
    return () => window.clearInterval(timer)
  }, [track, playing])
  function change(patch: Partial<TrackingOptions>) {
    const parsed = trackingSchema.safeParse({ ...options, ...patch })
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check tracking dimensions.')
    fail('')
    set(parsed.data)
  }
  return { ...result, error, fail, options, change, playing, play, frame, step, pose, last, branches, branch, select }
}
type Props = { review: ReturnType<typeof useRoadReview> }
const points = (list: readonly Vec2[]) => list.map(p => [p.x, p.y].join(',')).join(' ')
export function ReviewOverlay({ review: { track, pose } }: Props) {
  if (!track || !pose) return null
  return <g pointerEvents="none" aria-label="Vehicle swept path" strokeWidth="55" strokeLinejoin="round">
    <polygon points={points(track.clearanceEnvelopeMm)} stroke="var(--mutiny-warning)" strokeDasharray="300 200" fill="none" />
    <polygon points={points(track.bodyEnvelopeMm)} stroke="var(--mutiny-viewer-axis-z)" fill="var(--mutiny-viewer-axis-z)" fillOpacity=".15" />
    {[track.leftTireTrackMm, track.rightTireTrackMm].map((p, i) => <polyline key={i} points={points(p)} stroke="var(--mutiny-text)" fill="none" />)}
    <g fill="var(--mutiny-accent)" stroke="var(--mutiny-text)" fillOpacity=".85">
      <polygon points={points(pose.tractorCorners)} />
      {pose.trailerCorners && <polygon points={points(pose.trailerCorners)} />}
      <circle cx={pose.frontAxle.x} cy={pose.frontAxle.y} r="220" fill="var(--mutiny-panel)" />
    </g>
  </g>
}

export function RoadReview({ review: r }: Props) {
  const { options: o, track: t } = r
  return <>
    <Label>Design vehicle</Label>
    <NativeSelect className="h-8 text-xs" aria-label="Design vehicle" value={o.vehicle} onChange={e => {
      const vehicle = trackingSchema.shape.vehicle.safeParse(e.target.value)
      if (vehicle.success) r.change({ vehicle: vehicle.data })
    }}>
      <option value="car">Example car · 4.65 m</option>
      <option value="su_30">SU-30 · rigid</option>
      <option value="refuse_truck">Refuse truck</option>
      <option value="fire_apparatus">Fire appliance</option>
      <option value="wb_50">WB-50 · articulated</option>
      <option value="wb_67">WB-67 · articulated</option>
    </NativeSelect>
    <Label>Route</Label>
    <NativeSelect className="h-8 text-xs" aria-label="Tracking destination" value={r.branch?.name ?? ''} onChange={e => {
      r.select(e.target.value)
      r.change({ turnRadiusMm: e.target.value ? 8000 : undefined })
    }}>
      <option value="">Follow alignment</option>
      {r.branches.map(b => <option key={b.name} value={b.name}>Turn into {b.name}</option>)}
    </NativeSelect>
    <NativeSelect className="h-8 text-xs" aria-label="Tracking direction" value={o.reverseRoute ? 'back' : 'forward'}
      onChange={e => r.change({ reverseRoute: e.target.value === 'back' })}>
      <option value="forward">Increasing chainage</option><option value="back">Decreasing chainage</option>
    </NativeSelect>
    <div className="grid grid-cols-2 gap-2">
      <Measure title="Lane offset (m)" value={o.offsetMm / 1000} commit={x => r.change({ offsetMm: x * 1000 })} reject={r.fail} />
      <Measure title="Clearance (m)" value={o.clearanceMm / 1000} commit={x => r.change({ clearanceMm: x * 1000 })} reject={r.fail} />
      {r.branch && <Measure title="Turn radius (m)" value={(o.turnRadiusMm ?? 0) / 1000} commit={x => r.change({ turnRadiusMm: x * 1000 })} reject={r.fail} />}
    </div>
    {(r.error || r.issue) && <Alert variant="destructive" className="text-xs">{r.error || r.issue}</Alert>}
    {t && r.pose && <>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => r.play(!r.playing)}>{r.playing ? <><Pause /> Pause</> : <><Play /> Play route</>}</Button>
        <span>{(r.pose.stationMm / 1000).toFixed(2)} m · {r.pose.steerAngleDeg.toFixed(1)}°</span>
      </div>
      <Slider aria-label="Vehicle progress" min={0} max={Math.max(1, r.last)} disabled={r.last === 0}
        value={[r.frame]} onValueChange={frames => { r.play(false); r.step(frames[0] ?? 0) }} />
      <strong>{t.steerSaturated ? 'Steering limit exceeded' : 'Within steering limit'} · {t.maxSteerAngleUsedDeg.toFixed(1)}°</strong>
      <span>Body envelope and tyre tracks · {t.conflicts.length} model conflicts</span>
      {t.conflicts.slice(0, 6).map((c, i) => <span key={i}>{c.message}</span>)}
      <FieldHint>Plan screening only. Positive offset is left in the direction of travel. Linked context and road furniture are outside this collision check.</FieldHint>
      <Button size="sm" variant="outline" onClick={() => download('swept-path.json', 'application/json', finiteJson({
        format: 'MutinyBIM.SweptPath', version: 1, coordinates: 'local mm', options: o, ...t,
      }))}><Download /> Tracking JSON</Button>
    </>}
  </>
}

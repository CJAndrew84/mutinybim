// SPDX-License-Identifier: Apache-2.0
'use client'

import { useMemo, useState, type PointerEvent } from 'react'
import {
  corridorHit, corridorSectionAt, projectRoadSection, type CorridorDesign, type RoadAsset,
} from '@permitzip/bim-pack-civil/ui'
import { reason, type CivilSession } from './civil-session'

type Position = { x: number, y: number }
type Handle = 'start' | 'end' | 'stop'
type Drag = { target: Handle, pointer: number, initial: Position, point: Position }

/** Invert the authored section ray. For parallel sections the axis projection along
 * the perpendicular direction is strictly monotonic by the corridor constraint. */
export function assetPosition(d: CorridorDesign, point: Position, end: number) {
  const begin = d.startStationMm + (d.tie?.setbackMm ?? 0)
  const hit = corridorHit(d.alignment, point, d.startStationMm)
  let stationMm = Math.max(begin, Math.min(end, hit.stationMm))
  if (d.sectionDirectionDeg !== undefined) {
    const a = d.sectionDirectionDeg * Math.PI / 180
    let lo = begin, hi = end
    for (let i = 0; i < 42 && hi - lo > .0001; i++) {
      const mid = (lo + hi) / 2
      const origin = projectRoadSection(corridorSectionAt(d, mid), 0)
      const along = (point.x - origin.x) * Math.sin(a) - (point.y - origin.y) * Math.cos(a)
      if (along > 0) lo = mid
      else hi = mid
    }
    stationMm = (lo + hi) / 2
  }
  const row = corridorSectionAt(d, stationMm)
  const p = projectRoadSection(row, 0), left = projectRoadSection(row, 1000)
  const offsetMm = ((left.x - p.x) * (point.x - p.x) + (left.y - p.y) * (point.y - p.y)) / 1000
  return { stationMm, offsetMm }
}

function world(e: PointerEvent<SVGCircleElement>) {
  const frame = e.currentTarget.getScreenCTM()
  if (!frame) throw new Error('Restore the plan to position the asset.')
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(frame.inverse())
}

export function AssetHandles({ s, asset }: { s: CivilSession, asset: RoadAsset }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const { design, end } = s
  const handles = useMemo(() => {
    const handle = (target: Handle, station: number, offset: number) => ({
      target, point: projectRoadSection(corridorSectionAt(design, station), offset),
    })
    const list = [handle('start', asset.stationMm, asset.offsetMm)]
    if ('endStationMm' in asset && asset.endStationMm !== asset.stationMm) list.push(handle('end', asset.endStationMm, asset.offsetMm))
    if (asset.kind === 'signal') list.push(handle('stop', asset.stopStationMm, 0))
    return list
  }, [design, asset])

  function finish(e: PointerEvent<SVGCircleElement>) {
    if (!drag || e.pointerId !== drag.pointer) return
    e.stopPropagation()
    setDrag(null)
    if (Math.hypot(e.clientX - drag.initial.x, e.clientY - drag.initial.y) < 3) return
    try {
      const { stationMm, offsetMm } = assetPosition(design, world(e), end)
      if (Math.abs(offsetMm) > 100000) return s.fail('Place the asset within 100 m of the axis.')
      let updated: RoadAsset = { ...asset, stationMm, offsetMm }
      if ('endStationMm' in asset && drag.target === 'end') updated = { ...asset, endStationMm: stationMm }
      else if (asset.kind === 'signal' && drag.target === 'stop') updated = { ...asset, stopStationMm: stationMm }
      else if (asset.kind === 'lighting' && asset.endStationMm === asset.stationMm)
        updated = { ...asset, stationMm, offsetMm, endStationMm: stationMm }
      s.change({ assets: design.assets?.map(a => a.id === asset.id ? updated : a) })
      s.seek(stationMm)
    } catch (error) { s.fail(reason(error)) }
  }

  return <g stroke="var(--mutiny-accent)" fill="none">
    {handles.map(({ target, point }) => {
      const moved = drag?.target === target ? drag.point : point
      return <circle key={target} aria-label={asset.id + ' ' + target + ' grip'} cx={moved.x} cy={moved.y}
        r={780} strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents="all" className="cursor-move"
        onPointerDown={e => {
          if (e.button !== 0 || s.saving) return
          e.stopPropagation()
          e.currentTarget.setPointerCapture?.(e.pointerId)
          setDrag({ target, pointer: e.pointerId, initial: { x: e.clientX, y: e.clientY }, point })
        }}
        onPointerMove={e => {
          if (!drag || e.pointerId !== drag.pointer) return
          e.stopPropagation()
          try { setDrag({ ...drag, point: world(e) }) }
          catch (error) { setDrag(null); s.fail(reason(error)) }
        }} onPointerCancel={() => setDrag(null)} onPointerUp={finish}>
        <title>Drag {target} of {asset.id}</title>
      </circle>
    })}
  </g>
}

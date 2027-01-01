// SPDX-License-Identifier: Apache-2.0
import { useMemo, useRef, useState } from 'react'
import { Button } from '@permitzip/bim-ui'
import { geographicPalette, geographicPriority, type GeographicStudy } from '@permitzip/bim-pack-civil/ui'
import { mapCentre, fitMap, mapHeight, mapWidth, visibleTiles, worldPixel, zoomMap, type MapPoint } from './geographic-map'

type Route = { name: string; color: string; points: readonly MapPoint[] }

/** Browser-display-only OSM raster map. Source data for routing remains separate.
 * Mount only after a user explicitly chooses Street map. */
export function GeographicStreetMap({ study, routes, filter, overlay, heat = true, onBuildings, onSection }: {
  onSection?: (focus:[number,number])=>void;
  onBuildings?: (focus: [number, number]) => void;
  study: GeographicStudy; routes: readonly Route[]; filter: number; overlay?: readonly number[]; heat?: boolean
}) {
  const g = study.g
  const { nw, se, fit } = useMemo(() => {
    const nw = study.p.ll([g.minX - g.step / 2, g.minY + (g.h - .5) * g.step])
    const se = study.p.ll([g.minX + (g.w - .5) * g.step, g.minY - g.step / 2])
    return { nw, se, fit: fitMap(nw, se) }
  }, [study.p, g])
  const [view, setView] = useState(fit), [opacity, setOpacity] = useState(.32), [error, setError] = useState(false)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ x: number; y: number; scale: number; id: number } | null>(null)
  const left = view.x - mapWidth / 2, top = view.y - mapHeight / 2
  const a = worldPixel(...nw, view.z), b = worldPixel(...se, view.z)
  const image = useMemo(() => {
    if (!heat) return ''
    const canvas = document.createElement('canvas')
    canvas.width = g.w; canvas.height = Math.max(g.h, 512)
    const c = canvas.getContext('2d'); if (!c) return ''
    const yNorth = worldPixel(...nw, 0)[1], ySouth = worldPixel(...se, 0)[1]
    const row = (y: number) => (worldPixel(...study.p.ll([g.minX, g.minY + (y - .5) * g.step]), 0)[1] - yNorth) / (ySouth - yNorth) * canvas.height
    for (let y = 0; y < g.h; y++) {
      const top = Math.floor(row(y + 1)), bottom = Math.ceil(row(y))
      for (let x = 0; x < g.w; x++) {
        const i = y * g.w + x, mask = (g.mask[i] ?? 0) | (1 << (g.land[i] ?? 0)) | (overlay?.[i] ?? 0)
        const code = filter === -1 ? geographicPriority.find(k => mask & (1 << k)) : filter >= 0 && (mask & (1 << filter)) ? filter : undefined
        if (g.blocked[i]) c.fillStyle = '#b92d42'
        else if (code !== undefined) c.fillStyle = geographicPalette[code] ?? 'transparent'
        else continue
        c.fillRect(x, top, 1, Math.max(1, bottom - top))
      }
    }
    return canvas.toDataURL()
  }, [study, g, nw, se, filter, overlay, heat])
  const point = (p: MapPoint) => { const xy = worldPixel(...study.p.ll([p[0], p[1]]), view.z); return (xy[0] - left).toFixed(2) + ',' + (xy[1] - top).toFixed(2) }
  const pan = (x: number, y: number) => { setError(false); setView(v => ({ ...v, x: v.x + x, y: v.y + y })) }
  return <div className="flex min-h-0 flex-col gap-1 rounded border bg-background text-foreground p-1 text-xs" data-testid="geographic-street-map">
    <div className="flex flex-wrap items-center gap-1">
      <Button size="sm" variant="outline" aria-label="Zoom in" disabled={view.z === 19} onClick={() => { setError(false); setView(v => zoomMap(v, 1)) }}>+</Button>
      <Button size="sm" variant="outline" aria-label="Zoom out" disabled={view.z === 0} onClick={() => { setError(false); setView(v => zoomMap(v, -1)) }}>−</Button>
      <Button size="sm" variant="outline" onClick={() => { setError(false); setView(fit) }}>Fit study</Button>
      <Button size="sm" variant="outline" aria-label="Pan west" onClick={() => pan(-256, 0)}>←</Button>
      <Button size="sm" variant="outline" aria-label="Pan east" onClick={() => pan(256, 0)}>→</Button>
      <Button size="sm" variant="outline" aria-label="Pan north" onClick={() => pan(0, -256)}>↑</Button>
      <Button size="sm" variant="outline" aria-label="Pan south" onClick={() => pan(0, 256)}>↓</Button>
      {heat && <label className="flex items-center gap-1">Heatmap opacity <input type="range" min="0" max=".8" step=".04" aria-label="Heatmap opacity" value={opacity} onChange={e => setOpacity(+e.target.value)} /></label>}
      <span>Zoom {view.z}</span>
      {onSection&&<Button size="sm" onClick={()=>onSection(study.p.xy(mapCentre(view)))}>View section at centre</Button>}
      {onBuildings&&<Button size="sm" variant="outline" onClick={()=>onBuildings(study.p.xy(mapCentre(view)))}>Load 3D buildings at centre</Button>}
    </div>
    <svg role="img" aria-label="OpenStreetMap street context and proposed routes" viewBox={`0 0 ${mapWidth} ${mapHeight}`} className="w-full shrink-0 rounded bg-[#d8e0d7]" style={{ touchAction: 'none', aspectRatio:'3 / 2', minHeight:'150px', maxHeight: 'min(58dvh, 640px)' }}
      onPointerDown={e => { const scale = e.currentTarget.getScreenCTM()?.a; if (!scale || !e.isPrimary) return; start.current = { x: e.clientX, y: e.clientY, scale, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ x: 0, y: 0 }) }}
      onPointerMove={e => { const s = start.current; if (s?.id === e.pointerId) setDrag({ x: (e.clientX - s.x) / s.scale, y: (e.clientY - s.y) / s.scale }) }}
      onPointerUp={e => { const s = start.current; if (s?.id !== e.pointerId) return; start.current = null; setDrag(null); pan(-(e.clientX - s.x) / s.scale, -(e.clientY - s.y) / s.scale) }}
      onPointerCancel={() => { start.current = null; setDrag(null) }}>
      <g transform={drag ? `translate(${drag.x},${drag.y})` : undefined}>
        {visibleTiles(view).map(t => <image key={view.z + '/' + t.col + '/' + t.row + '/' + t.x} href={`https://tile.openstreetmap.org/${view.z}/${t.col}/${t.row}.png`} x={t.x} y={t.y} width="256" height="256" onError={() => setError(true)}/>)}
        {image && <image href={image} x={a[0] - left} y={a[1] - top} width={b[0] - a[0]} height={b[1] - a[1]} opacity={opacity} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }}/>}
        {routes.map((r, i) => <g key={i}><polyline points={r.points.map(point).join(' ')} stroke="#17252c" strokeWidth="5" fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/><polyline points={r.points.map(point).join(' ')} stroke={r.color} strokeWidth="3" fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke"><title>{r.name}</title></polyline></g>)}
      </g>
      {onBuildings&&<g pointerEvents="none" transform={`translate(${mapWidth/2} ${mapHeight/2})`}>
        <circle r="11" stroke="white" strokeWidth="4" fill="none"/><circle r="11" stroke="#17252c" strokeWidth="2" fill="none"/>
        <circle r="3" fill="#17252c"/>
      </g>}
    </svg>
    <div className="flex flex-wrap justify-between gap-1"><a className="underline" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a><a className="underline" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/fixthemap">Report map issue</a></div>
    {error && <p role="status">Street tiles unavailable. Local context and routes remain available; use the classified plan or 3D view.</p>}
    <p className="text-muted-foreground">Street imagery is visual context only, not survey, property boundaries or routing input. Live tiles require internet access.</p>
  </div>
}

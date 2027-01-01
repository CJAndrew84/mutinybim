// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@permitzip/bim-ui'
import { fetchGeographicBuildings, geographicBuildings, type GeographicStudy, type GeographicBuildingResult } from '@permitzip/bim-pack-civil/ui'
import { buildingMesh, terrainTiles, type TerrainTile } from './geographic-context-mesh'
import { fitMap } from './geographic-map'

export type LocalFocus = { x: number; y: number; elevation: number; radius: number }
type LoadedTile = TerrainTile & { image: HTMLImageElement }
const empty: GeographicBuildingResult = { buildings: [], truncated: false, skipped: 0 }

function extent(data: GeographicBuildingResult): LocalFocus | undefined {
  if (!data.buildings.length) return
  let left = Infinity, right = -Infinity, north = -Infinity, south = Infinity, min = Infinity, max = -Infinity
  for (const b of data.buildings) {
    for (const [x, y] of b.rings[0]!) {
      left = Math.min(x, left); right = Math.max(x, right)
      north = Math.max(y, north); south = Math.min(y, south)
    }
    min = Math.min(min, b.ground); max = Math.max(max, b.ground + b.height)
  }
  return { x: (left + right) / 2, y: (north + south) / 2, elevation: (min + max) / 2,
    radius: Math.max(90, (right - left) / 2, (north - south) / 2, (max - min) / 2) }
}

export function useGeographicEnvironment(study: GeographicStudy | undefined, active: boolean, software: boolean, preview = false) {
  const [data, setData] = useState(empty), [source, setSource] = useState('')
  const [show, setShow] = useState(true), [osm, setOsm] = useState(false), [opacity, setOpacity] = useState(.9)
  const [focus, setFocus] = useState<LocalFocus>(), [point, setPoint] = useState(0)
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState<LoadedTile[]>([]), [failed, setFailed] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const id = study?.study.id
  const load = async (label: string, task: (signal: AbortSignal) => Promise<GeographicBuildingResult>, focusResult = false) => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setMessage('')
    try {
      const next = await task(controller.signal)
      if (controller.signal.aborted) return
      if (!next.buildings.length) throw Error('No valid footprints found here. Previous buildings retained.')
      setSource(label); setData(next); setShow(true)
      setFocus(old => old || focusResult ? extent(next) : undefined)
    } catch (err) {
      if (!controller.signal.aborted) setMessage(err instanceof Error ? err.message : 'Could not load buildings.')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  function sample() {
    if (!study || !id) return
    void load('OSM sample at start', async signal => {
      const res = await fetch('/geographic-data/' + encodeURIComponent(id) + '-buildings.geojson', { signal })
      if (!res.ok) throw Error('Sample unavailable. Load nearby buildings or import GeoJSON.')
      return geographicBuildings(study, await res.json())
    })
  }
  useEffect(() => {
    setData(empty); setSource(''); setOsm(false); setFocus(undefined); setPoint(0); setMessage('')
    sample()
    return () => abort.current?.abort()
  }, [id])
  const mesh = useMemo(() => buildingMesh(show ? data.buildings : [], software ? 24000 : 90000), [data, show, software])
  const area = useMemo(() => extent(data), [data])
  const layout = useMemo(() => {
    if (!study || !osm || !active) return []
    const r = focus ? focus.radius * 1.45 : 0
    const view = focus ? fitMap(study.p.ll([focus.x - r, focus.y + r]), study.p.ll([focus.x + r, focus.y - r])) : undefined
    return terrainTiles(study, view, preview ? software ? 48 : 125 : software ? 45 : 120, preview ? 'se-nw' : 'sw-ne')
  }, [study, osm, focus, active, software, preview])
  useEffect(() => {
    let live = true
    setLoaded([]); setFailed(false)
    if (!layout.length) return
    void Promise.all(layout.map(tile => new Promise<LoadedTile | null>(resolve => {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.onload = () => resolve({ ...tile, image })
      image.onerror = () => resolve(null)
      image.src = 'https://tile.openstreetmap.org/' + tile.z + '/' + tile.col + '/' + tile.row + '.png'
    }))).then(items => {
      if (!live) return
      setLoaded(items.filter((item): item is LoadedTile => item !== null)); setFailed(items.some(t => !t))
    })
    return () => { live = false }
  }, [layout])
  const nearby = () => {
    if (!study) return
    const xy: [number, number] = [study.a[0] + point * (study.b[0] - study.a[0]), study.a[1] + point * (study.b[1] - study.a[1])]
    void load('OSM within 750 m at ' + Math.round(point * 100) + '%', signal => fetchGeographicBuildings(study, xy, signal))
  }
  const atCentre = (xy: [number, number]) => {
    if (!study) return
    setOsm(true)
    void load('OSM within 750 m of map centre', signal => fetchGeographicBuildings(study, xy, signal), true)
  }
  const imported = (f: File) => {
    if (!study) return
    void load(f.name, async () => {
      if (f.size > 8 * 1024 * 1024) throw Error('Choose a building GeoJSON file under 8 MiB.')
      return geographicBuildings(study, JSON.parse(await f.text()))
    })
  }
  return { data, mesh, source, show, setShow, osm, setOsm, opacity, setOpacity, focus, setFocus, area, point, setPoint, sample,
    nearby, atCentre, imported, busy, message, tiles: loaded, failed, pending: osm && layout.length > 0 && !failed && loaded.length === 0 }
}

export type GeographicEnvironmentState = ReturnType<typeof useGeographicEnvironment>
export function EnvironmentControls({ env }: { env: GeographicEnvironmentState }) {
  const { data, area } = env
  const reported = data.buildings.filter(b => b.heightSource === 'height').length
  const levels = data.buildings.filter(b => b.heightSource === 'levels').length
  const file = useRef<HTMLInputElement>(null)
  return <div className="mt-1 grid min-w-0 gap-1 text-xs" data-testid="geographic-environment">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label><input type="checkbox" checked={env.osm} onChange={e => env.setOsm(e.target.checked)} /> OSM terrain</label>
      <label><input type="checkbox" checked={env.show} onChange={e => env.setShow(e.target.checked)} /> 3D buildings</label>
      <Button size="sm" variant="outline" disabled={!area} onClick={() => env.setFocus(env.focus ? undefined : area)}>{env.focus ? 'Fit corridor' : 'Focus buildings'}</Button>
    </div>
    {env.osm && <label className="flex flex-wrap items-center gap-1">Map opacity <input type="range" min=".2" max="1" step=".05" value={env.opacity} onChange={e => env.setOpacity(+e.target.value)} />
      {env.failed ? 'Some tiles unavailable' : env.pending ? 'Loading map…' : env.tiles.length + ' tiles'}</label>}
    <div><a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      {env.show && data.buildings.length > 0 && <span> · {env.mesh.count} buildings · {data.buildings.length - reported} estimated heights</span>}</div>
    <details>
      <summary className="cursor-pointer">Building sources</summary>
      <p className="mt-1 break-words">{env.source} · {reported} tagged heights · {levels} from levels (3 m each) · {data.buildings.length - reported - levels} assumed at 6 m.</p>
      <p>Heights and ground are approximate. Coverage is local. The proposed IFC excludes these buildings.</p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <label>Study axis <select className="rounded border bg-background" value={env.point} onChange={e => env.setPoint(+e.target.value)}>
          {Array.from({ length: 21 }, (_, i) => <option key={i} value={i / 20}>{i === 0 ? 'Start' : i === 20 ? 'Finish' : i * 5 + '%'}</option>)}
        </select></label>
        <Button size="sm" variant="outline" disabled={env.busy} onClick={env.nearby}>Load nearby buildings</Button>
        <Button size="sm" variant="outline" disabled={env.busy} onClick={() => file.current?.click()}>Import buildings</Button>
        <Button size="sm" variant="ghost" disabled={env.busy} onClick={env.sample}>Restore sample</Button>
        <input type="file" className="hidden" ref={file} aria-label="Building GeoJSON" accept=".json,.geojson" onChange={e => { const f = e.target.files?.[0]; if (f) env.imported(f); e.target.value = '' }} />
      </div>
      <p>Nearby uses OSM Overpass within 750 m of the selected point on the straight line between endpoints. Import WGS84 GeoJSON with building tags for other locations.</p>
    </details>
    {env.busy && <p role="status">Loading footprints…</p>}
    {env.message && <p role="status">{env.message}</p>}
    {(data.truncated || env.mesh.truncated || data.skipped > 0) && <p role="status">Partial coverage · {data.skipped} skipped. {data.truncated || env.mesh.truncated ? 'Display limit reached.' : ''}</p>}
  </div>
}

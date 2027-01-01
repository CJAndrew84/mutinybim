// SPDX-License-Identifier: Apache-2.0
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Button } from '@permitzip/bim-ui'
import { importedBuildings, railSection, regionalBuildings } from './osm-extract'
import { alongPath, mergeBuildings, visibleBuildings, osmImportTypes, type ContextPath, fetchGeographicBuildings, geographicBuildings, type GeographicStudy, type GeographicBuildingResult } from '@permitzip/bim-pack-civil/ui'
import { buildingMesh, terrainTiles, type TerrainTile } from './geographic-context-mesh'
import { fitMap } from './geographic-map'

export type LocalFocus = { x: number; y: number; elevation: number; radius: number }
type LoadedTile = TerrainTile & { image: HTMLImageElement }
const empty: GeographicBuildingResult = { buildings: [], truncated: false, skipped: 0 }

function extent(data: GeographicBuildingResult): LocalFocus | undefined {
  if (!data.buildings.length) return
  let left = Infinity, right = -Infinity, north = -Infinity, south = Infinity, min = Infinity, max = -Infinity
  for (const b of data.buildings) {
    for (const [x, y] of b.rings[0] ?? []) {
      left = Math.min(x, left); right = Math.max(x, right)
      north = Math.max(y, north); south = Math.min(y, south)
    }
    min = Math.min(min, b.ground); max = Math.max(max, b.ground + b.height)
  }
  if (!Number.isFinite(left)) return
  return { x: (left + right) / 2, y: (north + south) / 2, elevation: (min + max) / 2,
    radius: Math.max(90, (right - left) / 2, (north - south) / 2, (max - min) / 2) }
}

export function useGeographicEnvironment(study: GeographicStudy | undefined, active: boolean, software: boolean, preview = false, paths: readonly ContextPath[] = [], heat = true) {
  const [data, setData] = useState(empty), [source, setSource] = useState('')
  const [show, setShow] = useState(true), [osm, setOsm] = useState(false), [opacity, setOpacity] = useState(.9)
  const [focus, setFocus] = useState<LocalFocus>(), [point, setPoint] = useState(0)
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState<LoadedTile[]>([]), [failed, setFailed] = useState(false)
  const [retryPoint,setRetryPoint]=useState<[number,number]>()
  const [pathName, setPathName] = useState(''), [radius, setRadius] = useState(750), [append, setAppend] = useState(true)
  const path=paths.find(p=>p.name===pathName)??paths[0]
  const cursor=useMemo(()=>path?alongPath(path,point):study?alongPath({name:"Study axis",points:[study.a,study.b]},point):undefined,[path,point,study])
  const abort = useRef<AbortController | null>(null)
  const id = study?.study.id
  const load = async (label: string, task: (signal: AbortSignal) => Promise<GeographicBuildingResult>, focusResult = false, add = false, centre?:[number,number]) => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setMessage('');setRetryPoint(undefined)
    try {
      const next = await task(controller.signal)
      if (controller.signal.aborted) return
      if (!next.buildings.length) throw Error('No valid footprints found here. Previous buildings retained.')
      const combined=add?mergeBuildings(data,next):next
      setSource(label); setData(combined); setShow(true)
      if(add)setMessage((combined.buildings.length-data.buildings.length).toLocaleString('en-GB')+' added · duplicates merged by OSM ID.')
      setFocus(old => centre ? localView(centre) : old || focusResult ? extent(next) : undefined)
    } catch (err) {
      if (!controller.signal.aborted) {
        setMessage(err instanceof Error ? err.message : 'Could not load buildings.')
        if(label.startsWith('Live OSM'))setRetryPoint(centre)
      }
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  function localView(xy:[number,number],distance=radius):LocalFocus|undefined {
    if(!study)return
    const index=study.g.index(xy)
    if(index<0)return
    return {x:xy[0],y:xy[1],radius:distance,elevation:study.g.z[index]??0}
  }
  function sample() {
    if (!study || !id) return
    if(study.buildingSource?.features.length){
      void load('Study imports',async()=>geographicBuildings(study,study.buildingSource,true))
    }else void load('OSM sample at start', async signal => {
      const res = await fetch('/geographic-data/' + encodeURIComponent(id) + '-buildings.geojson', { signal })
      if (!res.ok) throw Error('Sample unavailable. Load nearby buildings or import GeoJSON.')
      return geographicBuildings(study, await res.json())
    })
  }
  // A camera or slider change must not reload the study and discard appended imports.
  const resetSample = useEffectEvent(sample)
  useEffect(() => {
    setData(empty); setSource(''); setOsm(false); setFocus(undefined); setPoint(0); setMessage('');setPathName('')
    setBusy(false); setRetryPoint(undefined)
    resetSample()
    return () => abort.current?.abort()
  }, [id,study?.buildingSource])
  const mesh = useMemo(() => buildingMesh(show ? visibleBuildings(data.buildings,focus) : [], software ? 24000 : 90000,
    study, preview ? (software ? 48 : 125) : !heat&&!osm ? 38 : (software ? 45 : 120), preview||(!heat&&!osm) ? 'se-nw' : 'sw-ne'),
    [data, show, software,study,preview,focus,heat,osm])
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
  const inspect = (xy=cursor?.xy) => {
    if(!study||!xy)return
    const view=localView(xy)
    if(!view){setMessage('Select a point within this study.');return}
    setFocus(view);setShow(true);setMessage('');setRetryPoint(undefined)
    if(study.strategic){
      void load('Regional OSM section',async signal=>geographicBuildings(study,await railSection(study,xy,radius,signal),true),true,append,xy)
    }else if(!study.buildingSource){
      void load('Regional OSM buildings',async signal=>geographicBuildings(study,await regionalBuildings(study,signal),true),true,append,xy)
    }
  }
  const nearby = (xy=cursor?.xy) => {
    if (!study||!xy) return
    void load('Live OSM within '+radius+' m',signal=>fetchGeographicBuildings(study, xy, signal,radius),true,append,xy)
  }
  const atCentre = (xy: [number, number]) => {
    setOsm(true)
    nearby(xy)
  }
  const imported = (files:File[]) => {
    if(!study)return
    void load(files.map(f=>f.name).join(', '),async signal=>{
      const features=await importedBuildings(files,signal)
      const result=geographicBuildings(study,features,true)
      result.skipped+=features.skipped
      return result
    },true,append)
  }
  const cancel=()=>{abort.current?.abort();setBusy(false);setMessage('Cancelled. Previous buildings retained.')}
  const frame=()=>{
    if(focus)setFocus(undefined)
    else if(area&&area.radius>1500&&cursor)setFocus(localView(cursor.xy,Math.min(500,radius)))
    else setFocus(area)
  }
  return { data, mesh, source, show, setShow, osm, setOsm, opacity, setOpacity, focus, frame, area, point, setPoint, sample,
    nearby,atCentre,imported,busy,message,retryPoint,tiles:loaded,failed,pending:osm&&layout.length>0&&!failed&&loaded.length===0,
    inspect,paths,path,setPathName,cursor,radius,setRadius,append,setAppend,cancel,strategic:study?.strategic }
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
      <Button size="sm" variant="outline" disabled={!area} onClick={env.frame}>{env.focus ? 'Fit corridor' : 'Focus buildings'}</Button>
    </div>
    {env.osm && <label className="flex flex-wrap items-center gap-1">Map opacity <input type="range" min=".2" max="1" step=".05" value={env.opacity} onChange={e => env.setOpacity(+e.target.value)} />
      {env.failed ? 'Some tiles unavailable' : env.pending ? 'Loading map…' : env.tiles.length + ' tiles'}</label>}
    <div><a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      {env.show && data.buildings.length > 0 && <span> · {data.buildings.length} buildings · {data.buildings.length - reported} estimated heights · {env.mesh.count} drawn</span>}</div>
    <details>
      <summary className="cursor-pointer font-medium">Building sources</summary>
      <p className="mt-1 break-words">{env.source} · {reported} tagged heights · {levels} from levels (3 m each) · {data.buildings.length - reported - levels} assumed at 6 m.</p>
      <div className="my-2 grid gap-2">
        {env.paths.length>0&&<label className="grid gap-1">Follow option
          <select aria-label="Follow option" className="min-w-0 rounded border bg-background p-1" value={env.path?.name??''} onChange={e=>env.setPathName(e.target.value)}>
            {env.paths.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </label>}
        <label className="grid gap-1">Chainage {Math.round(env.cursor?.station??0).toLocaleString('en-GB')} m of {Math.round(env.cursor?.total??0).toLocaleString('en-GB')} m
          <input aria-label="Chainage along option" className="w-full" type="range" min="0" max="1" step=".0005" value={env.point} onChange={e=>env.setPoint(+e.target.value)}/>
        </label>
        <div className="flex flex-wrap gap-2 items-center">
          <label>Radius <select aria-label="Building radius" className="rounded border bg-background p-1" value={env.radius} onChange={e=>env.setRadius(+e.target.value)}>
            {[250,500,750,1000,1500,2000,3000].map(r=><option key={r} value={r}>{r} m</option>)}
          </select></label>
          <label><input type="checkbox" checked={env.append} onChange={e=>env.setAppend(e.target.checked)}/> Keep existing buildings</label>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" disabled={env.busy} onClick={()=>env.inspect()}>View section</Button>
          <Button size="sm" variant="outline" disabled={env.busy} onClick={()=>env.nearby()}>Load nearby buildings</Button>
          <Button size="sm" variant="outline" disabled={env.busy} onClick={()=>file.current?.click()}>Import buildings</Button>
          <Button size="sm" variant="ghost" disabled={env.busy} onClick={env.sample}>Restore study</Button>
        </div>
      </div>
      <input type="file" multiple className="hidden" ref={file} aria-label="Building files" accept={osmImportTypes} onChange={e=>{const files=Array.from(e.target.files??[]);if(files.length)env.imported(files);e.target.value=''}}/>
      <p>View section uses the bundled OSM data. {env.strategic?'Rail detail covers the default options and the central strip. Edited routes may leave coverage. ':''}Load nearby buildings sends the chosen point and radius to Overpass. Try a smaller radius if the service is busy.</p>
      <p className="mt-1">OSM PBF, XML, JSON or WGS84 GeoJSON · 64 MiB per file. This layer is for review only. Use Import OSM / GIS before generation to inform routing. Proposed IFC excludes buildings.</p>
    </details>
    {env.busy && <div role="status">Loading footprints… <Button size="sm" variant="outline" onClick={env.cancel}>Cancel</Button></div>}
    {env.mesh.truncated&&<p>Showing a selection. Use View section for local detail.</p>}
    {env.message && <p role="status">{env.message}</p>}
    {env.retryPoint&&<div className="flex flex-wrap gap-1">
      <Button size="sm" onClick={()=>env.inspect(env.retryPoint)}>Use bundled section</Button>
      <Button size="sm" variant="outline" onClick={()=>env.nearby(env.retryPoint)}>Retry live OSM</Button>
    </div>}
    {(data.truncated || data.skipped > 0) && <p role="status">Partial coverage · {data.skipped} skipped. {data.truncated ? 'Import limit reached.' : ''}</p>}
  </div>
}

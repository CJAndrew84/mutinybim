// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { buildingFeatures, mergeOsm, readMapFile, type GeographicStudy, type OsmCollection } from '@permitzip/bim-pack-civil/ui'

const indexSchema = z.object({tiles:z.array(z.object({
  file:z.string().regex(/^hs2-buildings-\d+\.geojson\.gz$/),
  bbox:z.tuple([z.number(),z.number(),z.number(),z.number()]), count:z.number().int().nonnegative()
})).max(500)})
const gridSchema = z.object({w:z.number(),h:z.number(),step:z.number(),mask:z.array(z.number().int().min(0).max(8191)).max(60000)})
async function extract(file:string,signal?:AbortSignal) {
  const res=await fetch('/geographic-data/'+encodeURIComponent(file),{signal})
  if(!res.ok)throw Error('Could not load '+file+' (HTTP '+res.status+').')
  return res
}
async function geo(file:string,signal?:AbortSignal){
  return readMapFile(await (await extract(file,signal)).blob())
}
export function regionalBuildings(s: GeographicStudy,signal?:AbortSignal) {
  return geo(s.study.id+'-buildings.geojson.gz',signal)
}
export async function regionalMap(s: GeographicStudy, signal?:AbortSignal) {
  const map=await geo(s.study.id+'-context.geojson.gz',signal)
  const buildings=await regionalBuildings(s,signal)
  let grid:number[]|undefined
  if(s.strategic){
    const g=gridSchema.parse(await (await extract('hs2-buildings-grid.json',signal)).json())
    if(g.w!==s.g.w||g.h!==s.g.h||g.step!==s.g.step||g.mask.length!==s.g.n)throw Error('Rail building grid does not match the terrain.')
    grid=g.mask
  }
  const file=mergeOsm([map,buildings])
  file.source=map.source
  return {file,grid}
}
export async function railSection(s:GeographicStudy,xy:[number,number],distance:number,signal:AbortSignal) {
  const index=indexSchema.parse(await (await extract('hs2-buildings-index.json',signal)).json())
  const [south,west]=s.p.ll([xy[0]-distance,xy[1]-distance])
  const [north,east]=s.p.ll([xy[0]+distance,xy[1]+distance])
  const tiles=index.tiles.filter(({bbox:[w,b,e,t]})=>w<=east&&b<=north&&e>=west&&t>=south)
  if(!tiles.length)throw Error('No bundled buildings in this section. Try live OSM or import a local extract.')
  const groups:OsmCollection[]=[]
  for(const tile of tiles){
    signal.throwIfAborted()
    const group=await geo(tile.file,signal)
    group.features=group.features.filter(f=>{
      const g=f.geometry
      const pt=g.type==='Polygon'?g.coordinates[0]?.[0]:g.type==='MultiPolygon'?g.coordinates[0]?.[0]?.[0]:undefined
      if(!pt)return false
      const [x,y]=s.p.xy([pt[1],pt[0]])
      return Math.hypot(x-xy[0],y-xy[1])<=distance
    })
    groups.push(group)
  }
  return mergeOsm(groups)
}
export async function importExtracts(files:readonly File[],signal?:AbortSignal){
  if(files.length>24 || files.reduce((total,f)=>total+f.size,0)>128*1024*1024)
    throw Error('Select up to 24 extracts, 128 MiB in total.')
  let result:OsmCollection={type:'FeatureCollection',features:[],skipped:0}
  for(const f of files){
    signal?.throwIfAborted()
    try{
      const next=await readMapFile(f)
      if(!next.features.length)throw Error('No usable mapped features.')
      result=mergeOsm([result,next])
    }catch(error){throw Error(f.name+' · '+(error instanceof Error?error.message:'Invalid extract'))}
  }
  return result
}
export async function importedBuildings(files:readonly File[],signal?:AbortSignal){
  return buildingFeatures(await importExtracts(files,signal))
}

/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { alongPath, mergeOsm, readMapFile, buildingFeatures, mergeBuildings, visibleBuildings } from '../src/geographic-import'
import { geographicBuildings } from '../src/geographic-buildings'
import { geographicStudy } from '../src/geographic-optioneering'
import { rasterizeGeographicContext } from '../src/geographic-context'
import { applyGeographicPolicy, defaultContextPolicy } from '../src/geographic-policy'
import benchmarks from '../src/alignfinder-shared/benchmarks.js'

const root=path.join(__dirname,'../../bim-editor/demo/civil-static/geographic-data')
const file=(name:string)=>new Blob([Uint8Array.from(readFileSync(path.join(root,name)))])
test('chainage follows a bent and segmented option with a repeated endpoint',()=>{
  const path={name:'route',points:[[0,0],[0,100],[0,100],[100,100]] as const}
  expect(alongPath(path,.25)).toEqual({station:50,total:200,xy:[0,50]})
  expect(alongPath(path,.75).xy).toEqual([50,100])
  expect(alongPath(path,2).xy).toEqual([100,100])
})
test('reads compressed extracts and replaces overlapping OSM IDs without doubling features',async()=>{
  const source={elements:[{id:1,type:'way',tags:{building:'house'},geometry:[{lon:0,lat:1},{lon:0,lat:2},{lon:1,lat:2},{lon:0,lat:1}]}]}
  const compressed=new Blob([Uint8Array.from(gzipSync(JSON.stringify(source)))])
  const part=await readMapFile(compressed)
  expect(mergeOsm([part,part]).features).toHaveLength(1)
  expect(buildingFeatures(part).features).toHaveLength(1)
  await expect(readMapFile(new Blob(['bad json']))).rejects.toThrow()
})
test.each([0,1])('regional OSM for study %i retains footprints above the old limit and supplies classified routing costs',async i=>{
  const b=benchmarks.studies[i]!
  const s=geographicStudy(b,JSON.parse(readFileSync(path.join(root,b.id+'.json'),'utf8')),false)
  const context=await readMapFile(file(b.id+'-context.geojson.gz'))
  const footprints=await readMapFile(file(b.id+'-buildings.geojson.gz'))
  const built=geographicBuildings(s,footprints,true)
  expect(built.buildings.length).toBeGreaterThan(2000)
  expect(built.truncated).toBe(false)
  expect(mergeBuildings(built,built).buildings.length).toBe(built.buildings.length)
  const overlay=rasterizeGeographicContext(s,context,'OpenStreetMap')
  for(const code of [4,7,8,9,10,11,12])expect(overlay.mask.some(m=>!!(m&(1<<code)))).toBe(true)
  const rules=defaultContextPolicy()
  rules[12]={exclude:true,weight:11}
  applyGeographicPolicy(s,rules,overlay)
  const cell=overlay.mask.findIndex(m=>!!(m&(1<<12)))
  expect(s.g.blocked[cell]).toBe(1)
  expect(s.g.screenFactors?.[cell]).toBe(11)
  const [x,y]=built.buildings.at(-1)!.rings[0]![0]!
  expect(visibleBuildings(built.buildings,{x,y,radius:150})).toContain(built.buildings.at(-1))
},60000)

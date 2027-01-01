// SPDX-License-Identifier: Apache-2.0
import { osmFeatureCollection, type OsmCollection } from '@permitzip/bim-pack-civil/ui'

/** Keep uploaded footprints beside the local Civil study and out of the IFC. */
export async function workspaceBuildings(slot:string,write?:OsmCollection|null) {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('mutiny-civil-mapping',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('footprints')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  try{
    const raw=await new Promise<unknown>((resolve,reject)=>{
      const tx=db.transaction('footprints',write===undefined?'readonly':'readwrite')
      const store=tx.objectStore('footprints')
      const req=write===undefined?store.get(slot):write===null?store.delete(slot):store.put(write,slot)
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
      tx.onerror=()=>reject(tx.error)
    })
    if(write===undefined&&raw)return osmFeatureCollection(raw)
    return undefined
  }finally{db.close()}
}

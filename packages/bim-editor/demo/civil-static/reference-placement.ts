// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'

const move = z.number().min(-1e7).max(1e7)
export const position = z.strictObject({
  x: move, y: move, z: move, rotationDeg: z.number().gt(-360).lt(360),
})
export type Position = z.infer<typeof position>
export const origin: Position = { x: 0, y: 0, z: 0, rotationDeg: 0 }

type Link = { readonly id: string, readonly label: string, readonly planLayers?: readonly string[] }
export type PlacedLink = Link & { readonly adjustment: Position, readonly warning?: string }

/** Transform from the linked IFC frame into project coordinates. Row-major, metres, Z up.
 * Plan SVG paths and the viewer use this same rigid placement at their respective scales. */
export function placementMatrix({ x, y, z, rotationDeg }: Position) {
  const angle = rotationDeg * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle)
  return [[c, -s, 0, x], [s, c, 0, y], [0, 0, 1, z], [0, 0, 0, 1]]
}

export function placementStore(slot: string, records: readonly Link[]) {
  const key = (id: string) => 'mutiny-civil:reference:v1:' + slot + ':' + id
  const listeners = new Set<() => void>()
  function read(r: Link): PlacedLink {
    try {
      const value = localStorage.getItem(key(r.id))
      return { ...r, adjustment: value === null ? origin : position.parse(JSON.parse(value)) }
    } catch {
      return { ...r, adjustment: origin, warning: 'The saved position could not be read. The file origin is shown. Save to replace it.' }
    }
  }
  // Isolating the editable model is local to this view. It must not
  // change placement, remove the link, or alter the model's revision.
  let visible = true
  let links = records.map(read)
  function notify() {
    links = records.map(read)
    for (const listener of listeners) listener()
  }
  function storage(event: StorageEvent) {
    if (event.key === null || records.some(r => key(r.id) === event.key)) notify()
  }
  return {
    snapshot: () => links,
    visible3D: () => visible,
    show3D(next: boolean) {
      if (next === visible) return
      visible = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      if (!listeners.size) window.addEventListener('storage', storage)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) window.removeEventListener('storage', storage)
      }
    },
    place(id: string, adjustment: Position) {
      if (!records.some(r => r.id === id)) throw new Error('Choose a linked model.')
      const checked = position.parse(adjustment)
      if (checked.x === 0 && checked.y === 0 && checked.z === 0 && checked.rotationDeg === 0) localStorage.removeItem(key(id))
      else localStorage.setItem(key(id), JSON.stringify(checked))
      notify()
    },
  }
}

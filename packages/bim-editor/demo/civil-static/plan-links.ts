// SPDX-License-Identifier: Apache-2.0
import { useMemo, useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { StaticLinks } from './static-links'
import type { PlacedLink } from './reference-placement'
import type { CivilLayer } from '../../src/editor/civil/civil-dock'

// Local SVG path data only. No markup, file names or URL references in an uploaded model.
const layers = z.array(z.strictObject({
  name: z.string().min(1).max(80),
  paths: z.array(z.string().min(1).max(800000).regex(/^[MLZ0-9, .-]+$/)).max(5000),
})).max(40)

export async function planLinks(id: string): Promise<readonly CivilLayer[]> {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return []
  const response = await fetch('/' + id + '.plan.json', { cache: 'no-store' })
  if (response.status === 404) return []
  if (!response.ok) throw new Error('Plan reference could not be opened.')
  const result = layers.safeParse(await response.json())
  if (!result.success) throw new Error('Check the plan reference layers for ' + id + '.')
  return result.data
}

const empty: readonly PlacedLink[] = []
const noop = () => () => {}
const none = () => empty

export function placedLayers(links: readonly PlacedLink[], base: readonly CivilLayer[]): readonly CivilLayer[] {
  if (!links.length) return base
  return base.map(layer => {
    // civil-plan.py combines the base reference and an optional study file under one Studies layer.
    const link = links.find(r => r.planLayers?.includes(layer.name)) ??
      (layer.name === 'Studies' ? links[1] : undefined) ?? links[0]
    const move = link?.adjustment
    return move && (move.x || move.y || move.z || move.rotationDeg) ? {
      ...layer, placement: { xMm: 1000 * move.x, yMm: 1000 * move.y, rotationDeg: move.rotationDeg, ...(move.z ? { zMm: 1000 * move.z } : {}) },
    } : layer
  })
}

export function usePlacedLayers(linked: StaticLinks | undefined, base: readonly CivilLayer[]) {
  const links = useSyncExternalStore(linked?.subscribe ?? noop, linked?.snapshot ?? none)
  return useMemo(() => placedLayers(links, base), [links, base])
}

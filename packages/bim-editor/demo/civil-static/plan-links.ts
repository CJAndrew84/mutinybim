// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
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

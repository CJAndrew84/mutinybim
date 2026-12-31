// SPDX-License-Identifier: Apache-2.0
import { targetSourceSchema, type TargetSource } from '@permitzip/bim-pack-civil/ui'

export type ImportKind = 'string' | 'terrain'
export const csvLimit = 1024 * 1024
const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

/** Local metres in the file. TIN vertex references count from one. Validate
 * the full source before replacing anything already used by a corridor. */
export function parseTargetCsv(kind: ImportKind, id: string, name: string, csv: string): TargetSource {
  if (!name.trim()) throw new Error('Name the target data.')
  if (csv.length > csvLimit) throw new Error('Use a target CSV up to 1 MB.')
  const points = [], faces = []
  const rows = csv.trim().split(/\r?\n/)
  for (const [index, row] of rows.entries()) {
    const fields = row.split(',').map(s => s.trim())
    if (!index && kind === 'string' && fields.join(',').toLowerCase() === 'x,y,z') continue
    const tag = kind === 'terrain' ? fields.shift()?.toLowerCase() : 'v'
    const [a, b, c] = fields.map(Number)
    if ((tag !== 'v' && tag !== 'f') || fields.length !== 3 || a === undefined || b === undefined || c === undefined ||
      fields.some(v => !decimal.test(v) || !Number.isFinite(Number(v))))
      throw new Error('Check target CSV row ' + (index + 1) + '. ' + (kind === 'string' ? 'Use X,Y,Z.' : 'Use V,X,Y,Z or F,i,j,k.'))
    if (tag === 'f') {
      if ([a, b, c].some(n => !Number.isInteger(n) || n < 1 || n > points.length))
        throw new Error('Row ' + (index + 1) + ' must reference three existing vertices, numbered from 1.')
      faces.push({ a: a - 1, b: b - 1, c: c - 1 })
    } else {
      if (faces.length) throw new Error('List all vertices before the faces.')
      points.push({ x: a * 1000, y: b * 1000, z: c * 1000 })
    }
    if (points.length > 4096 || faces.length > 8000) throw new Error('Use at most 4,096 points and 8,000 faces.')
  }
  if (kind === 'terrain' && !faces.length) throw new Error('Add terrain faces after the vertices.')
  if (kind === 'string' && points.length < 2) throw new Error('Enter at least two points for a string.')
  const data = targetSourceSchema.safeParse({ kind, id, name, points, ...(kind === 'terrain' ? { faces } : {}) })
  if (!data.success) throw new Error('Check target data. ' + data.error.issues[0]?.message)
  return data.data
}

export function targetCsv(source: Exclude<TargetSource, { kind: 'alignment' }>) {
  const rows = source.points.map(p =>
    (source.kind === 'terrain' ? 'V,' : '') + [p.x / 1000, p.y / 1000, p.z / 1000].join(','))
  if (source.kind === 'terrain') for (const f of source.faces) rows.push(['F', f.a + 1, f.b + 1, f.c + 1].join(','))
  return rows.join('\n')
}

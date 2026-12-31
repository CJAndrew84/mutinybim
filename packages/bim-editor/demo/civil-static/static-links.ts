// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { placementMatrix, placementStore } from './reference-placement'
import type { EditorReferenceInfo } from '@permitzip/bim-editor-host'
import { jsonAnswer, type LocalEditorHostOptions } from '@permitzip/bim-editor/host/local'

// A deployment may include converted IFC references. A local model cannot
// supply URLs or load arbitrary paths. All links must be in the site manifest.
const manifest = z.array(z.strictObject({
  models: z.array(z.string().min(1)).min(1),
  id: z.string().regex(/^[a-z0-9-]{1,80}$/),
  label: z.string().min(1).max(180),
  bytes: z.number().int().positive(),
  sourceBytes: z.number().int().positive(),
  issued: z.iso.datetime(),
  planLayers: z.array(z.string().min(1).max(80)).max(40).optional(),
})).max(50)

export type StaticLinks = NonNullable<LocalEditorHostOptions['linked']> & ReturnType<typeof placementStore>

export async function staticLinks(modelId: string, slot: string): Promise<StaticLinks | undefined> {
  const response = await fetch('/references.json', { cache: 'no-store' })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error('Could not read the reference model list.')
  const records = manifest.parse(await response.json()).filter(r => r.models.includes(modelId))
  if (!records.length) return undefined
  const positions = placementStore(slot, records)
  const session: EditorReferenceInfo[] = records.map(({ id, label, bytes }) => ({
    // The viewer has two render groups. Use its full-colour services group
    // for this combined civil and utilities link. The panel labels it Civil.
    id, label, bytes, discipline: 'mep', url: '/' + id + '.frag',
    source: 'linked', ifcPlacement: null, versionIds: [id],
  }))
  const references = records.map(({ id, label, sourceBytes, issued }) => ({
    id, label, discipline: 'civil', disciplines: ['civil'], contributor: null, source: 'ifc_upload',
    isProjectModel: false, currentVersionId: id, adjustment: { x: 0, y: 0, z: 0, rotationDeg: 0 },
    adjustedAt: null, docsItem: null, versions: [{
      id, number: 1, status: 'ready', error: null, source: 'ifc_upload', originalFileName: id + '.ifc',
      suppliedBy: { name: 'Project example', organization: null }, bytes: sourceBytes, createdAt: issued,
      placementBasis: 'file_origin', reviewState: 'accepted', alignment: 'automatic',
      alignmentNote: null, alignmentRemedy: null, readyAt: issued,
    }],
  }))
  const readOnly = async () => jsonAnswer({ error: 'This example reference is read-only.' }, 403)
  return {
    ...positions,
    sessionReferences: async () => !positions.visible3D() ? [] : session.map((file, i) => {
      const adjustment = positions.snapshot()[i]?.adjustment
      return adjustment && (adjustment.x || adjustment.y || adjustment.z || adjustment.rotationDeg)
        ? { ...file, ifcPlacement: placementMatrix(adjustment) } : file
    }),
    linkedModels: {
      list: async () => jsonAnswer({
        canEdit: false, revitModel: null, autodeskExport: null, docsImports: [],
        references: references.map((r, i) => ({ ...r, adjustment: positions.snapshot()[i]?.adjustment ?? r.adjustment })),
      }),
      update: readOnly, unlink: readOnly,
    },
    references: {
      bytes: async ({ url }, options) => {
        if (!session.some(r => r.url === url)) return new Response(null, { status: 404 })
        return fetch(url, { signal: options?.signal })
      },
      read: async () => jsonAnswer({ available: false }),
    },
  }
}

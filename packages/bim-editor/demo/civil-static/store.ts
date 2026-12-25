// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { readModelSnapshot, type ModelState } from '@permitzip/bim-kernel'
import { InMemoryBranchHost, kernelScheduleEvaluator, type InMemoryHostSnapshot } from '@permitzip/bim-sync'
import { bindPinnedPacks } from '@permitzip/bim-editor/contracts/building-model/installed-packs'

const plain = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x)
const history = z.custom<InMemoryHostSnapshot['main']['history']>(Array.isArray)
type Registry = InMemoryHostSnapshot['registry']
const schema: z.ZodType<InMemoryHostSnapshot> = z.looseObject({
  main: z.looseObject({
    head: z.unknown().transform(value => readModelSnapshot(JSON.stringify(value), 'saved model')),
    history,
  }),
  registry: z.looseObject({
    branches: z.custom<Registry['branches']>(Array.isArray),
    meta: z.custom<Registry['meta']>(plain),
    pinnedOn: z.custom<Registry['pinnedOn']>(plain),
    saved: z.custom<Registry['saved']>(plain),
    pins: z.custom<Registry['pins']>(plain),
  }),
  copies: z.record(z.string(), history),
})

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mutiny-civil-v1', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('snapshots')
      request.result.createObjectStore('versions')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function fetchSlot(db: IDBDatabase, slot: string): Promise<{ version: number, snapshot?: InMemoryHostSnapshot }> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['versions', 'snapshots'])
    const data = tx.objectStore('snapshots').get(slot)
    const tag = tx.objectStore('versions').get(slot)
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => {
      try {
        const value: unknown = data.result
        const version: unknown = tag.result
        if (value === undefined && version === undefined) return resolve({ version: 0 })
        if (typeof value !== 'string' || typeof version !== 'number') throw new Error('Unreadable local model. The original was retained.')
        const snapshot = schema.parse(JSON.parse(value))
        resolve({ version, snapshot })
      } catch (error) { reject(error) }
    }
  })
}

/** The version comparison and both writes share one transaction, preventing a second tab overwriting newer edits. */
function put(db: IDBDatabase, slot: string, expected: number, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['versions', 'snapshots'], 'readwrite')
    const versions = tx.objectStore('versions')
    const tag = versions.get(slot)
    tx.onabort = () => reject(tx.error ?? new Error('Another tab changed this model. Reopen to load the latest version.'))
    tx.oncomplete = () => resolve()
    tag.onsuccess = () => {
      if ((tag.result ?? 0) !== expected) return tx.abort()
      tx.objectStore('snapshots').put(content, slot)
      versions.put(expected + 1, slot)
    }
  })
}

async function startupModel() {
  const stage = new URLSearchParams(location.search).get('stage')
  const filename = stage === 'existing' || stage === 'studies' || stage === 'coordination' || stage === 'assemblies' ? stage + '.json' : 'model.json'
  const response = await fetch('/' + filename, { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not open ' + filename + '. Check the site build.')
  return readModelSnapshot(await response.text(), filename)
}

export async function importLocal(file: File): Promise<string> {
  const { readCivilProject } = await import('@permitzip/bim-pack-civil/ui')
  const model = readCivilProject(await file.text(), file.name)
  if (!model.modelId.trim() || model.modelId.includes('~')) throw new Error('Open a main model with a valid model ID.')
  bindPinnedPacks(model)
  const slot = crypto.randomUUID()
  const host = await InMemoryBranchHost.start(model)
  const db = await database()
  try { await put(db, slot, 0, JSON.stringify(await host.snapshot())) }
  finally { db.close() }
  return slot
}

export async function openLocal(onFailure: (error: unknown) => void) {
  const requested = new URLSearchParams(location.search).get('workspace')
  if (requested && !z.uuid().safeParse(requested).success) throw new Error('Invalid local workspace.')
  const first = requested ? undefined : await startupModel()
  // The original R08 snapshots contain four independent approaches. Keep their saved edits available.
  const connected = !!first?.elements['r08-dale'] && !new URLSearchParams(location.search).has('legacy')
  const slot = requested || 'seed:' + first?.modelId + (connected ? ':connected' : '')
  const db = await database()
  const { version, snapshot } = await fetchSlot(db, slot)
  const model: ModelState | undefined = snapshot?.main.head ?? first
  if (!model) throw new Error('This link points to a model stored in another browser. Open the site model or import a local JSON file.')
  bindPinnedPacks(model)
  let current = version
  let host: InMemoryBranchHost
  let writing = Promise.resolve()
  const save = () => {
    writing = writing.then(async () => {
      await put(db, slot, current, JSON.stringify(await host.snapshot()))
      current++
    })
    void writing.catch(onFailure)
    return writing
  }
  host = await InMemoryBranchHost.start(model, { schedules: kernelScheduleEvaluator(), meetingVoice: false }, null, {}, snapshot, { save })
  host.onChange(what => { if (what === 'records') void save() })
  return { model, host, slot, drain: async () => { await host.drain(); await writing } }
}

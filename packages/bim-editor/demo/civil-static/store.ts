// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { modelEnvelopeSchema, readModelSnapshot, type ModelState } from '@permitzip/bim-kernel'
import { InMemoryBranchHost, kernelScheduleEvaluator, type InMemoryHostSnapshot } from '@permitzip/bim-sync'
import { bindPinnedPacks } from '@permitzip/bim-editor/contracts/building-model/installed-packs'

const plain = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x)
const history = z.custom<InMemoryHostSnapshot['main']['history']>(Array.isArray)
type Registry = InMemoryHostSnapshot['registry']
const schema: z.ZodType<InMemoryHostSnapshot> = z.looseObject({
  main: z.looseObject({
    head: modelEnvelopeSchema,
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
  coordination: z.custom<NonNullable<InMemoryHostSnapshot['coordination']>>(plain).optional(),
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

function fetchSlot(db: IDBDatabase, slot: string, seedId?: string): Promise<{ version: number, snapshot?: InMemoryHostSnapshot }> {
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
        if (typeof value !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) ||
          version < 1 || version >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid local snapshot or version.')
        const snapshot = schema.parse(JSON.parse(value))
        const { modelId } = snapshot.main.head
        if (!modelId.trim() || modelId.includes('~') || (seedId !== undefined && seedId !== modelId)) {
          throw new Error('The saved model does not belong to this workspace.')
        }
        resolve({ version, snapshot })
      } catch (cause) {
        reject(new Error('Unreadable local model. The original was retained. Open a JSON backup in a separate workspace.', { cause }))
      }
    }
  })
}

/** The version comparison and both writes share one transaction, preventing a second tab overwriting newer edits. */
function put(db: IDBDatabase, slot: string, expected: number, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (expected >= Number.MAX_SAFE_INTEGER - 1) {
      return reject(new Error('The local version limit was reached. Save a JSON copy and open it in a new workspace.'))
    }
    const tx = db.transaction(['versions', 'snapshots'], 'readwrite')
    const versions = tx.objectStore('versions')
    const tag = versions.get(slot)
    tx.onabort = () => reject(tx.error ?? new Error('Another tab changed this model. Reopen to load the latest version.'))
    tx.oncomplete = () => resolve()
    tag.onsuccess = () => {
      if (tag.result !== (expected === 0 ? undefined : expected)) return tx.abort()
      const snapshots = tx.objectStore('snapshots')
      // A missing version must never allow a retained, orphaned snapshot to be replaced.
      if (expected === 0) snapshots.add(content, slot)
      else snapshots.put(content, slot)
      versions.put(expected + 1, slot)
    }
  })
}

async function startupModel(stage = new URLSearchParams(location.search).get('stage')) {
  const filename = stage === 'existing' || stage === 'studies' || stage === 'coordination' || stage === 'assemblies' || stage === 'native' ? stage + '.json' : 'model.json'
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

/** Persist a completely prepared standalone geographic study, never replacing a
 * model or a branch in the currently open workspace. */
export async function createGeographicWorkspace(host: InMemoryBranchHost, geographicEvidence: readonly string[]): Promise<string> {
  const slot=crypto.randomUUID(),db=await database();
  try { await put(db,slot,0,JSON.stringify({...await host.snapshot(),geographicEvidence})); }
  finally { db.close(); }
  return slot;
}

export async function openLocal(onFailure: (error: unknown) => void) {
  const requested = new URLSearchParams(location.search).get('workspace')
  if (requested && !z.uuid().safeParse(requested).success) throw new Error('Invalid local workspace.')
  const first = requested ? undefined : await startupModel()
  // The original R08 snapshots contain four independent approaches. Keep their saved edits available.
  const connected = !!first?.elements['r08-dale'] && !new URLSearchParams(location.search).has('legacy')
  const slot = requested || 'seed:' + first?.modelId + (connected ? ':connected' : '')
  const db = await database()
  try { return await openSession(db, slot, first, onFailure) }
  catch (error) { db.close(); throw error }
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

async function openSession(db: IDBDatabase, slot: string, first: ModelState | undefined, onFailure: (error: unknown) => void) {
  const { version, snapshot } = await fetchSlot(db, slot, first?.modelId)
  const parsedEvidence=z.array(z.string().max(20_000_000)).max(4).safeParse(snapshot?Reflect.get(snapshot,"geographicEvidence"):undefined)
  const geographicEvidence:readonly string[]=parsedEvidence.success?parsedEvidence.data:[]
  let model: ModelState | undefined = snapshot?.main.head ?? first
  if (!model) throw new Error('This link points to a model stored in another browser. Open the site model or import a local JSON file.')
  // Upgrade only the connected example. The immutable source files, history,
  // original four approaches and older local snapshots are left untouched on open.
  const stage = /^mill-lane-(proposed|existing|studies)$/.exec(model.modelId)?.[1]
  if (snapshot && stage && model.elements['r08-dale'] && model.elements['r08-mill'] &&
      !Object.values(model.elements).some(el => String(el.kind) === 'civil.corridor_ground')) {
    const { attachExampleDetails, attachExampleGround } = await import('@permitzip/bim-pack-civil/ui')
    const seed = first ?? await startupModel(stage)
    model = attachExampleGround(attachExampleDetails(model, seed), seed)
  }
  bindPinnedPacks(model)
  let current = version
  let host: InMemoryBranchHost
  let writing = Promise.resolve()
  let status: SaveStatus = snapshot ? 'saved' : 'idle'
  const subscribers = new Set<() => void>()
  const update = (next: SaveStatus) => {
    if (status === next) return
    status = next
    for (const notify of subscribers) notify()
  }
  const save = () => {
    // Once a write fails the host cannot vouch for its head. Keep the rejected
    // barrier until reopen, including for records submitted during the write.
    if (status === 'failed') return writing
    update('saving')
    const attempt = writing.then(async () => {
      await put(db, slot, current, JSON.stringify({...await host.snapshot(),geographicEvidence}))
      current++
    })
    writing = attempt
    void attempt.then(() => {
      if (writing === attempt) update('saved')
    }, (error: unknown) => {
      if (status === 'failed') return
      update('failed')
      onFailure(error)
    })
    return attempt
  }
  host = await InMemoryBranchHost.start(model, { schedules: kernelScheduleEvaluator(), meetingVoice: false }, null, {},
    snapshot ? { ...snapshot, main: { ...snapshot.main, head: model } } : undefined, { save })
  if(model.modelId.includes("-concept-")){
    const comparison=(await host.registry.list(model.modelId)).find(b=>b.name==="All alternatives · concept comparison");
    if(comparison){const line=await host.open(comparison.modelId);line?.sequencer.setWriteGate(()=>"Live comparison is read-only. Select an individual option branch to edit its corridor.");}
  }
  host.onChange(what => { if (what === 'records') void save() })
  const drain = async () => { await host.drain(); await writing }
  return {
    model, host, slot, drain, geographicEvidence,
    saveStatus: (): SaveStatus => status,
    subscribeSave(notify: () => void) {
      subscribers.add(notify)
      return () => { subscribers.delete(notify) }
    },
    // JSON recovery copies the in-memory head. Never use this barrier before navigation or IFC export.
    async drainForBackup() {
      try { await drain() }
      catch (error) { if (status !== 'failed') throw error }
    },
  }
}

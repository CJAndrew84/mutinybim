/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_SETTINGS } from '@permitzip/bim-kernel'
import { civilProjectJson, readCivilProject } from '@permitzip/bim-pack-civil/ui'
import { openLocal, createGeographicWorkspace } from '../demo/civil-static/store'

const seed = { modelId: 'civil-project', revision: 0, elements: {}, connections: [], settings: DEFAULT_SETTINGS }
const raw = JSON.stringify({
  main: { head: seed, history: [] },
  registry: { branches: [], meta: {}, pinnedOn: {}, saved: {}, pins: {} },
  copies: {},
})
const fetchBefore = global.fetch
const databaseBefore = Object.getOwnPropertyDescriptor(global, 'indexedDB')

/** A single slot with asynchronous IDB callbacks and atomic commit or abort. */
function browser(snapshot?: unknown, version?: unknown) {
  const slot: Record<string, unknown> = { snapshots: snapshot, versions: version }
  const db = {
    close: jest.fn(),
    transaction: (_stores: string[], mode: string) => {
      const pending: Record<string, unknown> = {}
      const tx = {
        oncomplete: () => {}, onabort: () => {}, error: null as Error | null,
        abort() { aborted = true; this.onabort() },
        objectStore: (name: string) => ({
          get() {
            const request = { result: slot[name], onsuccess: () => {} }
            queueMicrotask(() => request.onsuccess())
            return request
          },
          add(value: unknown) {
            if (slot[name] !== undefined) tx.abort()
            else pending[name] = value
          },
          put(value: unknown) { pending[name] = value },
        }),
      }
      let aborted = false
      queueMicrotask(() => queueMicrotask(() => {
        if (aborted) return
        if (mode === 'readwrite' && state.fail) {
          tx.error = state.fail
          return tx.abort()
        }
        Object.assign(slot, pending)
        tx.oncomplete()
      }))
      return tx
    },
  }
  const state = { slot, db, fail: null as Error | null }
  Object.defineProperty(global, 'indexedDB', { configurable: true, value: {
    open() {
      const request = { result: db, onsuccess: () => {} }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  } })
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(seed) })
  return state
}

afterEach(() => {
  global.fetch = fetchBefore
  if (databaseBefore) Object.defineProperty(global, 'indexedDB', databaseBefore)
  else Reflect.deleteProperty(global, 'indexedDB')
})

function addLevel(session: Awaited<ReturnType<typeof openLocal>>, id: string) {
  return session.host.main.sequencer.submit({
    actor: { id: 'local', name: 'Local', kind: 'human' }, baseRevision: session.model.revision,
    idempotencyKey: id, command: { type: 'create_level', levelId: id, name: id, elevationMm: 0 },
  })
}

it('reports saved only after the applied level can be reopened in a new local host', async () => {
  browser()
  const session = await openLocal(jest.fn())
  expect(session.saveStatus()).toBe('idle')
  const statuses: string[] = []
  const unsubscribe = session.subscribeSave(() => statuses.push(session.saveStatus()))
  await expect(addLevel(session, 'L1')).resolves.toMatchObject({ status: 'committed' })
  await session.drain()
  unsubscribe()
  expect(statuses[0]).toBe('saving')
  expect(statuses.at(-1)).toBe('saved')
  const fresh = await openLocal(jest.fn())
  expect(fresh.saveStatus()).toBe('saved')
  expect(fresh.model.revision).toBe(1)
  expect(fresh.model.elements.L1).toBeDefined()
})

it.each([
  [raw, 0], [raw, -1], [raw, 0.5], [raw, Number.MAX_SAFE_INTEGER], [raw, undefined], [undefined, 1],
  ['{', 1], [raw.replace('civil-project', 'wrong-project'), 1], [raw.replace('"connections":[]', '"connections":{}'), 1],
])('retains damaged or mismatched data instead of opening a fresh seed (case %#)', async (value, version) => {
  const { slot, db } = browser(value, version)
  await expect(openLocal(jest.fn())).rejects.toThrow(/original was retained/i)
  expect(slot).toEqual({ snapshots: value, versions: version })
  expect(db.close).toHaveBeenCalled()
})

it.each(['stale', 'quota', 'orphan'] as const)('rejects %s writes and allows only the recovery path to bypass a failed save', async failure => {
  const db = failure === 'orphan' ? browser() : browser(raw, 1)
  const onFailure = jest.fn()
  const session = await openLocal(onFailure)
  if (failure === 'stale') db.slot.versions = 2
  else if (failure === 'orphan') db.slot.snapshots = raw
  else db.fail = new DOMException('Storage is full', 'QuotaExceededError')
  const before = { ...db.slot }
  jest.spyOn(console, 'error').mockImplementation(() => {})
  await expect(addLevel(session, 'L2')).rejects.toThrow()
  await expect(session.drain()).rejects.toThrow()
  expect(session.saveStatus()).toBe('failed')
  expect(onFailure).toHaveBeenCalledTimes(1)
  if (failure !== 'orphan') {
    expect(onFailure.mock.calls[0]?.[0]?.message).toMatch(failure === 'stale' ? /another tab/i : /storage is full/i)
  }
  await expect(session.drainForBackup()).resolves.toBeUndefined()
  const restored = readCivilProject(civilProjectJson(await session.host.main.store.head()), 'backup.json')
  expect(restored.elements.L2).toBeDefined()
  expect(restored.revision).toBe(1)
  expect(session.saveStatus()).toBe('failed')
  expect(db.slot).toEqual(before)
})


it('creates and reopens a separate geographic snapshot with original evidence, preserving it after native edits', async () => {
  const state=browser()
  const initial=await openLocal(jest.fn())
  const evidence=['{"concept_only":true,"source":"geographic test"}']
  const slot=await createGeographicWorkspace(initial.host,evidence)
  const previous=location.href
  try {
    history.replaceState(null,'','/?workspace='+slot)
    const reopened=await openLocal(jest.fn())
    expect(reopened.slot).toBe(slot)
    expect(reopened.geographicEvidence).toEqual(evidence)
    await addLevel(reopened,'L2')
    await reopened.drain()
    expect(JSON.parse(String(state.slot.snapshots)).geographicEvidence).toEqual(evidence)
  } finally { history.replaceState(null,'',previous) }
})

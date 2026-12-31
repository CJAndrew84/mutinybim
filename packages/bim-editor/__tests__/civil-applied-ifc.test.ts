// SPDX-License-Identifier: Apache-2.0
import { asRevision, DEFAULT_SETTINGS, type ModelState } from '@permitzip/bim-kernel'
import type { EditorIfcExportPort } from '@permitzip/bim-editor-host'
import { appliedIfc } from '../demo/civil-static/applied-ifc'

const snapshot = (revision: number, modelId = 'mill-lane'): ModelState => ({
  modelId, revision: asRevision(revision), elements: {}, connections: [], settings: DEFAULT_SETTINGS,
})
const answer = (body: unknown, status = 200) => ({
  status, ok: status === 200, json: async () => body, text: async () => JSON.stringify(body),
})
function done(head: ModelState, id: string) {
  return answer({
    jobId: id, modelId: head.modelId, revision: head.revision, status: 'ready',
    error: null, startedAt: '', finishedAt: '', file: { artifactId: id, name: 'model.ifc', bytes: 400 },
    counts: null, warnings: 0, byName: null, workspace: null,
  })
}
function setup() {
  type Start = NonNullable<EditorIfcExportPort['startFromModel']>
  const startFromModel = jest.fn<ReturnType<Start>, Parameters<Start>>()
  const download = jest.fn(async ({ artifactId }: { artifactId: string }) => answer({ url: 'blob:' + artifactId }))
  const report = jest.fn()
  const active = appliedIfc({ startFromModel, download, list: jest.fn(), start: jest.fn() }, 'mill-lane', report)
  return { startFromModel, download, report, active }
}

it('prepares the saved IFC without downloading and shares a single worker across the click and the ready file', async () => {
  const { startFromModel, download, report, active } = setup()
  const head = snapshot(17)
  expect(startFromModel).not.toHaveBeenCalled()
  startFromModel.mockResolvedValueOnce(done(head, 'file-17'))
  const writing = active.refresh(head)
  expect(active.refresh(head)).toBe(writing)
  expect(download).not.toHaveBeenCalled()
  const clicking = active.download(head)
  expect(await clicking).toMatchObject({ url: 'blob:file-17', name: 'mill-lane-r17.ifc' })
  expect(await active.download(head)).toEqual(await clicking)
  expect(startFromModel).toHaveBeenCalledTimes(1)
  expect(report.mock.calls).toEqual([[{ state: 'updating', revision: 17 }], [{ state: 'ready', revision: 17 }]])
})

it('aborts obsolete work and discards a late reply even when a different branch has the same revision', async () => {
  const { startFromModel, download, report, active } = setup()
  const old = snapshot(2), next = snapshot(2, 'mill-lane~study')
  let complete!: () => void
  startFromModel.mockImplementationOnce(() => new Promise(resolve => { complete = () => resolve(done(old, 'obsolete')) }))
    .mockResolvedValueOnce(done(next, 'branch'))
  const stale = active.download(old)
  const current = active.refresh(next)
  expect(startFromModel.mock.calls[0]?.[0].signal?.aborted).toBe(true)
  complete()
  await expect(stale).rejects.toThrow('changed')
  await current
  expect(download).not.toHaveBeenCalled()
  expect(report.mock.calls.map(call => call[0].state)).toEqual(['updating', 'updating', 'ready'])
  expect(await active.download(next)).toMatchObject({ url: 'blob:branch', name: 'mill-lane-study-r2.ifc' })
})

it('retries a failed export and regenerates an evicted file instead of serving stale history', async () => {
  const { startFromModel, download, report, active } = setup()
  const head = snapshot(3)
  startFromModel.mockResolvedValueOnce(answer({ error: 'Writer busy' }, 409))
    .mockResolvedValueOnce(done(head, 'evicted')).mockResolvedValueOnce(done(head, 'current'))
  await expect(active.refresh(head)).rejects.toThrow('Writer busy')
  expect(report).toHaveBeenLastCalledWith({ state: 'failed', revision: 3 })
  download.mockResolvedValueOnce(answer({ error: 'Released' }, 404))
  expect(await active.download(head)).toMatchObject({ url: 'blob:current' })
  expect(startFromModel).toHaveBeenCalledTimes(3)
})

it('refuses a mismatched worker revision or a download completed after leaving a copy', async () => {
  const { startFromModel, download, active } = setup()
  const head = snapshot(4)
  startFromModel.mockResolvedValueOnce(done(snapshot(3), 'wrong')).mockResolvedValueOnce(done(head, 'right'))
  await expect(active.refresh(head)).rejects.toThrow('changed')
  await active.refresh(head)
  download.mockImplementationOnce(async () => {
    active.clear()
    return answer({ url: 'blob:right' })
  })
  await expect(active.download(head)).rejects.toThrow('changed')
})

it('waits for a cancelled writer to release when switching copies', async () => {
  const { startFromModel, active } = setup()
  const old = snapshot(1), next = snapshot(1, 'mill-lane~study')
  let complete!: () => void
  startFromModel.mockImplementationOnce(() => new Promise(resolve => { complete = () => resolve(done(old, 'obsolete')) }))
    .mockResolvedValueOnce(done(next, 'branch'))
  const stale = active.refresh(old)
  active.clear()
  const current = active.refresh(next)
  expect(startFromModel).toHaveBeenCalledTimes(1)
  complete()
  await expect(stale).rejects.toThrow('changed')
  await current
  expect(startFromModel).toHaveBeenCalledTimes(2)
})

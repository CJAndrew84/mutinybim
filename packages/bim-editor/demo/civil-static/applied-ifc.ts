// SPDX-License-Identifier: Apache-2.0
import type { EditorIfcExportPort } from '@permitzip/bim-editor-host'
import type { ModelState } from '@permitzip/bim-kernel'
import { z } from 'zod'
import { ifcExportViewSchema } from '../../src/contracts/building-model/ifc-export-contract'

const error = z.object({ error: z.string() })
const link = z.object({ url: z.string().startsWith('blob:') })
const outdated = () => new Error('The saved model changed. Export IFC again.')
export type AppliedIfcState = { state: 'updating' | 'ready' | 'failed', revision: number }

/** The local store returns the exact immutable head until the next edit. Use
 * that identity even on a reopened branch with the same revision number.
 * The browser's existing export history owns the bytes and their lifetime. */
export function appliedIfc(port: EditorIfcExportPort, projectId: string, report: (state: AppliedIfcState) => void) {
  let pending: ReturnType<typeof write> | undefined
  let current: { head: ModelState, cancel: AbortController, result: ReturnType<typeof write> } | undefined

  async function write(head: ModelState, signal: AbortSignal) {
    if (!port.startFromModel) throw new Error('The IFC writer is unavailable.')
    const reply = await port.startFromModel({
      projectId, modelId: head.modelId, model: head, project: { name: projectId.replace(/[-_]+/g, ' ') },
      signal, isCurrent: () => !signal.aborted,
    })
    const data: unknown = await reply.json()
    if (signal.aborted) throw outdated()
    if (!reply.ok) throw new Error(error.parse(data).error)
    const job = ifcExportViewSchema.parse(data)
    if (job.status !== 'ready' || !job.file) throw new Error(job.error ?? 'No IFC file was written.')
    if (job.modelId !== head.modelId || job.revision !== head.revision) throw outdated()
    const stem = head.modelId.replace(/[^a-z0-9_-]/gi, '-')
    return { artifactId: job.file.artifactId, name: stem + '-r' + head.revision + '.ifc',
      notes: !!(job.warnings || job.review?.skipped.length) }
  }

  function clear() {
    current?.cancel.abort()
    current = undefined
  }

  function refresh(head: ModelState) {
    if (current?.head === head) return current.result
    const previous = pending
    clear()
    const { revision } = head
    report({ state: 'updating', revision })
    const cancel = new AbortController()
    const result = (async () => {
      // The writer accepts one job at a time. Allow the cancelled job to release it.
      if (previous) await previous.catch(() => undefined)
      if (cancel.signal.aborted) throw outdated()
      return write(head, cancel.signal)
    })()
    pending = result
    current = { head, cancel, result }
    void result.then(() => { if (pending === result) pending = undefined }, () => { if (pending === result) pending = undefined })
    void result.then(() => {
      if (!cancel.signal.aborted) report({ state: 'ready', revision })
    }, () => {
      if (cancel.signal.aborted) return
      current = undefined
      report({ state: 'failed', revision })
    })
    return result
  }

  async function download(head: ModelState) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = refresh(head)
      const job = await result
      if (current?.result !== result) throw outdated()
      const reply = await port.download({ projectId, modelId: head.modelId, artifactId: job.artifactId })
      const data: unknown = await reply.json()
      if (current?.result !== result) throw outdated()
      if (reply.ok) return { ...job, url: link.parse(data).url }
      // An export from Sheets can evict this tab's older file.
      if (reply.status !== 404) throw new Error(error.parse(data).error)
      clear()
    }
    throw new Error('The IFC file is no longer available in this tab. Export again.')
  }
  return { refresh, download, clear }
}

// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import type { InMemoryBranchHost, SyncHub } from '@permitzip/bim-sync'

const hello = z.looseObject({ type: z.literal('hello'), modelId: z.string().min(1) })
let active: InMemoryBranchHost | undefined
export const authorityUrl = 'wss://browser.invalid/civil'
export function useHost(host: InMemoryBranchHost) {
  active = host
}

/**
 * The ordinary SyncClient and SyncHub exchange their real protocol within one tab.
 * There is no listening endpoint and no network connection. Serialise requests
 * (including hello) and deliver responses asynchronously like the socket transport.
 */
export class BrowserSocket extends EventTarget {
  static readonly OPEN = 1
  readyState = 0
  private hub: SyncHub | undefined
  private pending = Promise.resolve()
  private readonly connection = {
    id: crypto.randomUUID(),
    send: (data: string) => queueMicrotask(() => {
      if (this.readyState === BrowserSocket.OPEN) this.dispatchEvent(new MessageEvent('message', { data }))
    }),
  }

  constructor(address: string) {
    super()
    const url = new URL(address)
    url.search = ''
    if (url.href !== authorityUrl) throw new Error('Only local model sessions are supported here.')
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = BrowserSocket.OPEN
      this.dispatchEvent(new Event('open'))
    })
  }

  send(data: string) {
    if (this.readyState !== BrowserSocket.OPEN) throw new Error('Local model session closed.')
    this.pending = this.pending.then(async () => {
      if (!this.hub) {
        const decoded = hello.safeParse(JSON.parse(data))
        if (!decoded.success || !active) throw new Error('A local model must be opened first.')
        const target = await active.open(decoded.data.modelId)
        if (!target) {
          this.connection.send(JSON.stringify({ type: 'denied', reason: 'This copy is unavailable. Switch back to Main.' }))
          return
        }
        this.hub = target.hub
        this.hub.join(this.connection)
      }
      await this.hub.handle(this.connection, data)
    }).catch((error: unknown) => {
      console.error('Local model message failed', error)
      this.dispatchEvent(new Event('error'))
      this.close()
    })
  }

  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.pending = this.pending.then(() => {
      this.hub?.leave(this.connection)
      this.dispatchEvent(new CloseEvent('close', { code: 1000 }))
    })
  }
}

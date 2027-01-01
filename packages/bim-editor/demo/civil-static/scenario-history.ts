// SPDX-License-Identifier: Apache-2.0
import { changesetTouchedIds, forkState, type ModelState, type SavedVersion } from '@permitzip/bim-kernel'
import { bindPinnedPacks } from '@permitzip/bim-editor/contracts/building-model/installed-packs'
import type { InMemoryBranchHost } from '@permitzip/bim-sync'

/** Only the standalone, single-user host uses direct registry access. Hosted
 * callers need authorized history readers and must not use this adapter. */
export async function exactLocalVersion(host: InMemoryBranchHost, pin: SavedVersion, baseId: string) {
  if (pin.modelId !== baseId && !pin.modelId.startsWith(baseId + '~')) throw new Error('Version belongs to another project.')
  const registered = (await host.registry.versions(pin.modelId)).find(v => v.versionId === pin.versionId)
  if (!registered || registered.revision !== pin.revision) throw new Error('Saved version is no longer available.')
  const line = pin.modelId === baseId ? host.main : await host.open(pin.modelId)
  if (!line) throw new Error('This option is unavailable.')
  const head = await line.store.head()
  const snapshot: ModelState = forkState(head, pin.revision, await line.store.changesSince(pin.revision))
  bindPinnedPacks(snapshot)
  return { snapshot, line }
}

export async function localScenarioOption(host: InMemoryBranchHost, baseId: string, group: string, version: SavedVersion) {
  const branch = await host.registry.get(version.modelId)
  if (!branch || branch.baseModelId !== baseId) throw new Error('Unknown option branch.')
  const { snapshot, line } = await exactLocalVersion(host, version, baseId)
  const changes = (await line.store.changesSince(branch.baseRevision))
    .filter(cs => cs.revision <= version.revision).sort((a,b) => a.revision - b.revision)
  if (changes.length !== version.revision - branch.baseRevision || changes.some((c,i) => c.revision !== branch.baseRevision + i + 1))
    throw new Error('Option history is incomplete. Choose a retained version.')
  const touchedIds = [...new Set(changes.flatMap(changesetTouchedIds))]
  return { group, branch, version, snapshot, touchedIds }
}

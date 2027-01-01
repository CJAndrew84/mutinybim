// SPDX-License-Identifier: Apache-2.0
import type { ModelState } from '@permitzip/bim-kernel'
import { listCorridors, previewCorridor, designChecks, readStormDesign } from '@permitzip/bim-pack-civil/ui'

/** Compare quantities only where the model's existing geometry engine measured
 * them. Cost, carbon and regulatory compliance are deliberately not invented. */
export function scenarioMetrics(model: ModelState) {
  const roads = listCorridors(model)
  const reports = roads.map(road => previewCorridor(road.design, model))
  const sum = (fn: (r: typeof reports[number]) => number) => reports.length ? reports.reduce((n, r) => n + fn(r), 0) : null
  const byKind = new Map<string, number>()
  for (const e of Object.values(model.elements)) {
    if ('deleted' in e && e.deleted) continue
    byKind.set(e.kind, (byKind.get(e.kind) ?? 0) + 1)
  }
  const drainage = readStormDesign(model)
  return {
    modelId: model.modelId, revision: model.revision,
    corridorCount: roads.length, alignmentLengthM: sum(r => r.lengthMm / 1000),
    pavementAreaM2: sum(r => r.planAreaM2), pavementVolumeM3: sum(r => r.volumeM3),
    designFindings: roads.flatMap(road => designChecks(road.design)).length,
    drainage: drainage ? drainage.conflict ? 'Conflict' : drainage.stale ? 'Stale — reassess' : 'Current assessment' : 'Not assessed',
    records: [...byKind].sort(([a], [b]) => a.localeCompare(b)),
  }
}

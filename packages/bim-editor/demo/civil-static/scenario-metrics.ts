// SPDX-License-Identifier: Apache-2.0
import { pathLength, type ModelState } from '@permitzip/bim-kernel'
import { alignmentPath, listCorridors, previewCorridor, designChecks, readStormDesign, routeGround, routeGroundOptions, sampleFormation, networkClearances } from '@permitzip/bim-pack-civil/ui'

/** Compare quantities only where the model's existing geometry engine measured
 * them. Cost, carbon and regulatory compliance are deliberately not invented. */
export function scenarioMetrics(model: ModelState) {
  const roads = listCorridors(model)
  const nativePaths=Object.values(model.elements).flatMap(e=>{const a=alignmentPath(model.elements,e.id);return a?[a.path]:[];})
  const reports = roads.map(road => previewCorridor(road.design, model))
  const sum = (fn: (r: typeof reports[number]) => number) => reports.length ? reports.reduce((n, r) => n + fn(r), 0) : null
  const byKind = new Map<string, number>()
  for (const e of Object.values(model.elements)) {
    if ('deleted' in e && e.deleted) continue
    byKind.set(e.kind, (byKind.get(e.kind) ?? 0) + 1)
  }
  const drainage = readStormDesign(model)
  let formation: {cutM3:number,fillM3:number}|null=null
  const grounds = routeGroundOptions(model)
  if (grounds.length && roads.length) {
    try {
      const sample=routeGround(model,grounds.map(g=>g.id))
      formation=roads.reduce((total,road,i)=>{
        const report=reports[i];if(!report)throw Error("Missing corridor report")
        const measured=sampleFormation(report,sample,road.design.depthMm)
        return {cutM3:total.cutM3+measured.cutM3,fillM3:total.fillM3+measured.fillM3}
      },{cutM3:0,fillM3:0})
    } catch { /* Missing or ambiguous ground: no complete estimate. */ }
  }
  const runCount=byKind.get('run_segment')??0
  const clearances=runCount>0?networkClearances(model):null
  return {
    modelId: model.modelId, revision: model.revision,
    corridorCount: roads.length, nativeAlignmentLengthM:nativePaths.length?nativePaths.reduce((total,path)=>total+pathLength(path)/1000,0):null, alignmentLengthM: sum(r => r.lengthMm / 1000),
    pavementAreaM2: sum(r => r.planAreaM2), pavementVolumeM3: sum(r => r.volumeM3),
    formationCutM3: formation?.cutM3??null, formationFillM3: formation?.fillM3??null,
    utilityCrossings: clearances?.length??null, utilityClearanceFindings: clearances?.filter(c=>c.status!=='clear').length??null,
    designFindings: roads.some(road=>road.design.criteria)?roads.flatMap(road => designChecks(road.design)).length:null,
    corridorsWithCriteria:roads.filter(road=>road.design.criteria).length,
    drainage: drainage ? drainage.conflict ? 'Conflict' : drainage.stale ? 'Stale — reassess' : 'Current assessment' : 'Not assessed',
    records: [...byKind].sort(([a], [b]) => a.localeCompare(b)),
  }
}

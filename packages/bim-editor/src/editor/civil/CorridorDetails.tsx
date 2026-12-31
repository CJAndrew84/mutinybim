// SPDX-License-Identifier: Apache-2.0
import { useMemo } from 'react'
import { recordsOfKinds, type ModelState } from '@permitzip/bim-kernel'
import { buildCorridor, corridorDetailPlan } from '@permitzip/bim-pack-civil/ui'
import type { CivilSession } from './civil-session'

/** Include the partner road's new opening during a junction preview. The
 * optional comparison beneath this layer is always the original survey. */
export function CorridorDetails({ model, s }: { model: ModelState, s: CivilSession }) {
  const { design, report, road, others, otherDesigns } = s
  return useMemo(() => {
    if (!recordsOfKinds(model.elements, ['civil.corridor_detail']).length) return null
    const roads = new Map<string, { design: typeof design, geometry: ReturnType<typeof buildCorridor> }>()
    if (report && road) roads.set(road.id, { design, geometry: report })
    others.forEach(({ id }, i) => {
      const d = otherDesigns[i]
      if (d) {
        try { roads.set(id, { design: d, geometry: buildCorridor(d) }) }
        catch { /* An invalid draft is already reported by the designer. */ }
      }
    })
    const parts = corridorDetailPlan(model, roads)
    return <g aria-label="Linked road products" pointerEvents="none">
      {parts.map(({ id, type, paths }) => {
        const paving = type === 'course'
        const colour = paving ? 'var(--mutiny-muted)' : type === 'white' ? 'var(--mutiny-text)' : 'var(--mutiny-warning)'
        const d = paths.map(points => 'M' + points.map(p => Math.round(p.x) + ',' + Math.round(p.y)).join('L') + 'Z').join('')
        return <path key={id} data-road-detail={id} d={d} fill={colour} fillOpacity={paving ? .24 : .84}
          stroke={paving ? colour : 'none'} strokeOpacity={.66} strokeWidth={.8} vectorEffect="non-scaling-stroke" />
      })}
    </g>
  }, [model, road, report, others, otherDesigns, design])
}

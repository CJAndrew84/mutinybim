// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, FieldHint } from '@permitzip/bim-ui'
import { drainageSchedule, type DiversionPlan } from '@permitzip/bim-pack-civil/ui'
import { download } from './CivilTools'
import { group, pair } from './NetworkReport'

export function DrainageDiversions({ plan }: { plan: DiversionPlan }) {
  const { rows, blocked, warnings, pipes } = plan
  const target = rows.filter(r => r.required).length
  const checks = rows.filter(r => r.issues.length)
  function csv() {
    const schedule = rows.map(r => ({
      source: r.id, type: r.kind, scope: r.required ? 'Divert' : 'Reconnect', reason: r.reason,
      replacement: r.replacements.join(' / '), length_m: r.length, shift_m: r.shift,
      combined_Lps: r.flowLps, min_full_bore_Lps: r.capacityLps, min_gap_m: r.minGap, min_cover_m: r.minCover, review: r.issues.join(' '),
    }))
    download('proposed-diversions.csv', 'text/csv', drainageSchedule(schedule))
  }
  return <div className={group}>
    <strong>Proposed diversions</strong>
    {blocked.length > 0 && <Alert variant="destructive" className="text-xs">{blocked.join(' ')}</Alert>}
    <span>{target} affected assets · {rows.length - target} reconnections</span>
    <span>{pipes.length} replacement pipe legs · {rows.reduce((s, r) => s + r.length, 0).toFixed(2)} m</span>
    {rows.length > 0 && <>
      <FieldHint>Short dashes mark diversions. Apply to see them with the highway network in 3D. The original survey is preserved.
        Cost and carbon rankings still use the initial allowances.</FieldHint>
      <details>
        <summary className="cursor-pointer py-1 font-medium">Diversion schedule · {checks.length} to check</summary>
        <div className="grid max-h-64 gap-2 overflow-y-auto break-words tabular-nums">
          {rows.map(r => <div key={r.id}>
            <strong>{r.id} · {r.required ? 'Divert' : 'Reconnect'}</strong>
            <div>{r.replacements.join(' → ')}</div>
            <div>Shift {r.shift.toFixed(2)} m{r.length > 0 && ' · ' + r.length.toFixed(2) + ' m long'}</div>
            {r.flowLps !== undefined && <div>Combined {r.flowLps.toFixed(2)} L/s · capacity {r.capacityLps?.toFixed(2)} L/s</div>}
            {r.minGap !== undefined && <div>Min. gap {r.minGap.toFixed(3)} m</div>}
            {r.minCover !== undefined && <div>Min. cover {r.minCover.toFixed(3)} m</div>}
            <FieldHint>{r.reason}</FieldHint>
            {r.issues.map((s, i) => <div key={i}>{s}</div>)}
          </div>)}
        </div>
      </details>
      {warnings.map((s, i) => <FieldHint key={i}>{s}</FieldHint>)}
      <div className={pair}>
        <Button size="sm" variant="outline" onClick={csv}>Diversions CSV</Button>
        <Button size="sm" variant="outline" disabled={!!blocked.length} onClick={() =>
          download('diverted-survey.json', 'application/json', JSON.stringify(plan.network, null, 2))}>Diverted JSON</Button>
      </div>
    </>}
  </div>
}

// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { Alert, Button, FieldHint } from '@permitzip/bim-ui'
import { edgeTarget } from '@permitzip/bim-pack-civil/ui'
import { Measure } from './CivilMeasure'
import { returnExits } from './kerb-session'
import { metres, type CivilSession } from './civil-session'

/** Generate editable width controls. Keep existing controls beyond the two tie-ins. */
export function TaperDesigner({ s }: { s: CivilSession }) {
  const { design: d, end } = s
  const mouth = d.openings?.[0]
  const start = d.startStationMm
  const reach = returnExits(d.junction, d)
  const tie = d.tie && reach ? start + d.tie.setbackMm + Math.max(reach.left, reach.right) : null
  const widths = d.widths ?? []
  const leftMm = d.template.at(-1)?.offsetMm ?? 0, rightMm = -(d.template[0]?.offsetMm ?? 0)
  const stop = mouth?.toMm ?? tie ?? start
  const index = widths.findIndex(p => p.stationMm >= stop - .0001)
  const beforeStart = widths[index - 2], beforeEnd = widths[index - 1], awayStart = widths[index], awayEnd = widths[index + 1]
  // A plateau with both tie-ins matching the template is one design operation.
  const known = !!(awayStart && awayEnd && awayEnd.leftMm === leftMm && awayEnd.rightMm === rightMm &&
    (mouth ? beforeStart && beforeEnd && beforeEnd.stationMm <= mouth.fromMm + .0001 &&
      beforeEnd.leftMm === awayStart.leftMm && beforeEnd.rightMm === awayStart.rightMm &&
      beforeStart.leftMm === leftMm && beforeStart.rightMm === rightMm : index === 0))
  const [approach, setApproach] = useState(known && beforeEnd && beforeStart ? (beforeEnd.stationMm - beforeStart.stationMm) / 1000 : 15)
  const [exit, setExit] = useState(known && awayEnd && awayStart ? (awayEnd.stationMm - awayStart.stationMm) / 1000 : 15)
  const [hold, setHold] = useState(known && awayStart ? Math.max(0, awayStart.stationMm - stop) / 1000 : 3)
  const [lead, setLead] = useState(known && beforeEnd && mouth ? Math.max(0, mouth.fromMm - beforeEnd.stationMm) / 1000 : 3)
  const [left, setLeft] = useState(known && awayStart ? (awayStart.leftMm - leftMm) / 1000 : .5)
  const [right, setRight] = useState(known && awayStart ? (awayStart.rightMm - rightMm) / 1000 : .5)
  const [issue, warn] = useState('')
  const [open, toggle] = useState(false)
  if ((!mouth && !tie) || (d.openings?.length ?? 0) > 1) return null
  if (edgeTarget(d, 'left') || edgeTarget(d, 'right')) return <FieldHint>Edit the taper in Template targets. Release the horizontal edge targets to generate new widths on both sides.</FieldHint>
  const before = (mouth?.fromMm ?? start) - lead * 1000
  const after = (mouth?.toMm ?? tie ?? start) + hold * 1000
  const a = mouth ? before - approach * 1000 : start, b = after + exit * 1000
  const lower = known && mouth && beforeStart ? Math.min(a, beforeStart.stationMm) : a
  const upper = known && awayEnd ? Math.max(b, awayEnd.stationMm) : b
  function generate() {
    const l = d.template.at(-1)?.offsetMm, first = d.template[0]
    if (!l || !first || first.offsetMm >= 0) return warn('Use a two-sided template.')
    if (a < start || b > end || hold < 0 || lead < 0 || (mouth && approach <= 0) || exit <= 0) return warn('Use positive taper lengths and fit the controls inside the road.')
    const r = -first.offsetMm
    const full = { leftMm: l + left * 1000, rightMm: r + right * 1000 }
    if (Math.min(full.leftMm, full.rightMm) < 1) return warn('Allow positive width on both sides.')
    const controls = [
      ...(mouth ? [{ stationMm: a, leftMm: l, rightMm: r }, { stationMm: before, ...full }] : []),
      { stationMm: after, ...full }, { stationMm: b, leftMm: l, rightMm: r },
    ]
    const extra = (d.widths ?? []).filter(p => p.stationMm < lower - .001 || p.stationMm > upper + .001)
    s.change({ widths: [...extra, ...controls].sort((p, q) => p.stationMm - q.stationMm) })
    s.seek(after)
    toggle(false)
    warn('')
  }
  return <div className="flex flex-col gap-2 border-t border-(--mutiny-border) pt-3">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={() => toggle(!open)}>Generate junction tapers</Button>
    {open && <>
      <FieldHint>Extra width from the template. Hold full width beyond each return, then taper back to the template.</FieldHint>
      <div className="grid grid-cols-2 gap-2">
        <Measure title="Add left (m)" value={left} commit={setLeft} reject={warn} />
        <Measure title="Add right (m)" value={right} commit={setRight} reject={warn} />
        {mouth && <Measure title="Approach (m)" value={approach} commit={setApproach} reject={warn} />}
        <Measure title="Departure (m)" value={exit} commit={setExit} reject={warn} />
        {mouth && <Measure title="Hold before (m)" value={lead} commit={setLead} reject={warn} />}
        <Measure title="Hold after (m)" value={hold} commit={setHold} reject={warn} />
      </div>
      <FieldHint>Replaces {known ? 'the existing taper and ' : ''}controls from Ch. {metres(lower)} to {metres(upper)} m. Use Undo to revert.</FieldHint>
      {issue && <Alert variant="destructive" className="text-xs">{issue}</Alert>}
      <Button size="sm" onClick={generate}>Set taper controls</Button>
    </>}
  </div>
}

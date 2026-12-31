// SPDX-License-Identifier: Apache-2.0
import { Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import type { CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import type { CivilSession } from './civil-session'

type Offset = NonNullable<CorridorDesign['offsets']>[number]
const sides = ['left', 'right'] as const

/** Take the current carriageway widths before the junction flare. Copying
 * generated edge samples here would apply the widening a second time. */
function fromWidths(d: CorridorDesign, side: typeof sides[number], name: string, end: number): Offset {
  const left = side === 'left'
  const controls = d.widths?.map(w => ({
    stationMm: Math.min(w.stationMm, end), offsetMm: left ? w.leftMm : -w.rightMm,
  })) ?? [{
    stationMm: d.startStationMm, offsetMm: (left ? d.template.at(-1) : d.template[0])?.offsetMm ?? 0,
  }]
  return { name, pointControl: side, controls }
}

export function PointControls({ s, current, edit }: { s: CivilSession, current?: Offset, edit: (o: Offset) => void }) {
  const paths = s.design.offsets ?? []
  function control(side: typeof sides[number]) {
    const source = paths.find(o => o.pointControl === side)
    if (source) return s.selectOffset(source.name)
    const label = (side === 'left' ? 'Left' : 'Right') + ' pavement'
    let name = label, count = 1
    while (paths.some(o => o.name.toLowerCase() === name.toLowerCase())) name = label + ' ' + ++count
    const path = fromWidths(s.design, side, name, s.end)
    if (path.controls.some(c => side === 'left' ? c.offsetMm < 1 : c.offsetMm > -1))
      return s.fail('Use a template with a pavement edge on each side.')
    s.change({ offsets: [...paths, path] })
    s.selectOffset(name)
  }
  return <div className="flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-2">
    <strong>Corridor point controls</strong>
    <div className="grid grid-cols-2 gap-2">
      {sides.map(side => {
        const source = paths.find(o => o.pointControl === side)
        return <Button key={side} size="sm" variant="outline" onClick={() => control(side)}
          disabled={!source && paths.length >= 40} title={source?.name}>
          {source ? 'Edit' : 'Control'} {side} edge
        </Button>
      })}
    </div>
    <FieldHint>Start from the current half widths or assign a named offset. Positive is left looking ahead. Negative is right.</FieldHint>
    {!!paths.length && current && <>
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Offset alignment
        <NativeSelect value={current.name} aria-label="Offset alignment" onChange={e => s.selectOffset(e.target.value)}>
          {paths.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
        </NativeSelect>
      </Label>
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Point control
        <NativeSelect value={current.pointControl ?? ''} aria-label="Point control" onChange={e => {
          const side = e.target.value
          const { pointControl: _side, ...path } = current
          if (side !== 'left' && side !== 'right') return edit(path)
          if (path.controls.some(p => side === 'left' ? p.offsetMm < 1 : p.offsetMm > -1))
            return s.fail('Use ' + (side === 'left' ? 'positive' : 'negative') + ' offsets for the ' + side + ' edge.')
          edit({ ...path, pointControl: side })
        }}>
          <option value="">Guide only</option>
          {sides.map(side => <option key={side} value={side}
            disabled={paths.some(p => p !== current && p.pointControl === side)}>
            {side === 'left' ? 'Left' : 'Right'} pavement edge
          </option>)}
        </NativeSelect>
      </Label>
      {current.pointControl && <FieldHint>Controls the {current.pointControl} half width along the alignment. End values continue beyond the first and last stations. The junction widens to meet the returns. Choose Guide only to restore the original widths.</FieldHint>}
    </>}
  </div>
}

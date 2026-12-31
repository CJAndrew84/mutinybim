// SPDX-License-Identifier: Apache-2.0
import { Button, FieldHint, Label, NativeSelect } from '@permitzip/bim-ui'
import { edgeTarget } from '@permitzip/bim-pack-civil/ui'
import type { CivilSession } from './civil-session'
import { bindOffset, createOffset, edgeIndex, pointLabel, targetName, targetOwner, type Offset, type Side } from './target-edit'

export function OffsetLinks({ s, current }: { s: CivilSession, current?: Offset }) {
  const d = s.design
  const paths = d.offsets ?? []
  const owner = current ? targetOwner(d, current) : -1
  function setEdge(side: Side) {
    const source = edgeTarget(d, side)
    if (source) return s.selectOffset(source.name)
    const { patch, name } = createOffset(d, edgeIndex(d, side), s.end)
    s.change(patch)
    s.selectOffset(name)
  }
  return <div className="flex min-w-0 flex-col gap-2 border-t border-(--mutiny-border) pt-2">
    <strong>Horizontal targets</strong>
    <div className="grid grid-cols-2 gap-2">
      {(['left', 'right'] as const).map(side => {
        const source = edgeTarget(d, side)
        return <Button key={side} size="sm" variant="outline" onClick={() => setEdge(side)}
          disabled={!!d.template[edgeIndex(d, side)]?.target?.horizontalSource || (!source && paths.length >= 40)}
          title={d.template[edgeIndex(d, side)]?.target?.horizontalSource ? 'Release the source in Template targets first.' : source?.name}>
          {source ? 'Edit' : 'Target'} {side} edge
        </Button>
      })}
    </div>
    {current && <>
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Offset alignment
        <NativeSelect value={current.name} aria-label="Offset alignment" onChange={e => s.selectOffset(e.target.value)}>
          {paths.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
        </NativeSelect>
      </Label>
      <Label className="flex flex-col items-stretch gap-1 text-xs font-normal">Target point
        <NativeSelect value={owner < 0 ? '' : owner} aria-label="Target point" onChange={e => {
          const index = e.target.value === '' ? -1 : Number(e.target.value)
          const release = owner < 0 ? {} : bindOffset(d, owner)
          s.change(index < 0 ? release : { ...release, ...bindOffset({ ...d, ...release }, index, current.name) })
        }}>
          <option value="">Guide only</option>
          {d.template.map((_, i) => <option key={i} value={i} disabled={owner !== i && (!!targetName(d, i) || !!d.template[i]?.target?.horizontalSource)}>{pointLabel(d, i)}</option>)}
        </NativeSelect>
      </Label>
      {owner >= 0 && <FieldHint>Choose Guide only to release this offset. Vertical targets remain in place.</FieldHint>}
    </>}
    <Button size="sm" variant="outline" onClick={() => {
      if (owner >= 0) s.selectVertex(owner)
      s.modeTo('Targets')
    }}>Edit template targets</Button>
  </div>
}

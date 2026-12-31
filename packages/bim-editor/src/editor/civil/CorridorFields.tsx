// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { MousePointer2, Plus, Trash2 } from 'lucide-react'
import { Button, Field, FieldHint, Input, Label, NativeSelect, ToggleGroup, ToggleGroupItem } from '@permitzip/bim-ui'
import { item, templates, type Draft, type Rows } from './corridor-draft'

const columns = {
  alignment: ['Easting', 'Northing', 'Bulge'],
  profile: ['Chainage', 'Level', 'Curve length'],
  widths: ['Chainage', 'Left width', 'Right width'],
  template: ['Offset (+ left)', 'Height from axis'],
}
const hints = {
  alignment: 'Enter project coordinates in metres. Use 0 for a line or tan(sweep ÷ 4) for the outgoing arc. Positive turns anticlockwise.',
  profile: 'Enter intersection levels above project zero. End chainages follow the alignment. A non-zero length inserts a symmetric vertical curve.',
  widths: 'Set each half width in metres. Widths vary linearly between controls and hold beyond them. Template falls are preserved.',
  template: 'Enter points from right to left looking ahead. Include the axis at (0, 0). A negative height falls away from the axis.',
}
type Tab = keyof typeof columns

/** Insert after a selected row. New interior rows start midway between neighbours. */
function insert(rows: Rows, index: number, tab: Tab): Rows {
  const current = item(rows, index)
  const next = rows[index + 1]
  const values = current.map((value, j) => {
    if (j === 2 && tab !== 'widths') return '0'
    const a = Number(value)
    const b = next ? (a + Number(next[j])) / 2 : a + (j === 0 ? (tab === 'alignment' ? 10 : 1) : 0)
    return Number.isFinite(b) ? String(Number(b.toFixed(6))) : ''
  })
  return [...rows.slice(0, index + 1), values, ...rows.slice(index + 1)]
}

function Grid({ tab, rows, onChange }: { tab: Tab, rows: Rows, onChange: (rows: Rows) => void }) {
  const names = columns[tab]
  const grid = tab === 'template' ? 'grid grid-cols-[1fr_1fr_28px_28px] gap-1' : 'grid grid-cols-[1fr_1fr_1fr_28px_28px] gap-1'
  return (
    <div className="flex max-h-60 flex-col gap-1 overflow-auto pr-1">
      <div className={`${grid} sticky top-0 z-10 bg-(--mutiny-panel) py-1 text-xs font-medium`}>{names.map(name => <span key={name}>{name}</span>)}</div>
      {rows.map((row, i) => {
        const last = i === rows.length - 1
        const end = tab === 'profile' && (i === 0 || last)
        return <div className={grid} key={i}>
          {row.map((v, j) => {
            const fixed = (tab === 'alignment' && last && j === 2) || (end && j !== 1)
            return <Input key={j} className="h-7 px-1.5 text-xs tabular-nums" value={fixed && j === 2 ? '—' : v}
              aria-label={`${names[j]} ${i + 1}`} inputMode="decimal" disabled={fixed}
              onChange={e => onChange(rows.map((r, ri) => i === ri ? r.map((cell, ci) => j === ci ? e.target.value : cell) : r))} />
          })}
          <Button variant="outline" size="icon-sm" disabled={(last && tab === 'profile') || rows.length >= (tab === 'template' ? 64 : 500)}
            onClick={() => onChange(insert(rows, i, tab))} aria-label={`Insert point after ${i + 1}`} title="Insert point after this row"><Plus /></Button>
          <Button variant="ghost" size="icon-sm" disabled={end || rows.length <= (tab === 'template' ? 3 : tab === 'widths' ? 0 : 2)}
            onClick={() => onChange(rows.filter((_, ri) => ri !== i))} aria-label={`Remove point ${i + 1}`} title="Remove point"><Trash2 /></Button>
        </div>
      })}
    </div>
  )
}

export function CorridorFields({ draft, change, onDraw, pickBlocked, endStation }: {
  draft: Draft
  change: (patch: Partial<Draft>) => void
  onDraw: () => void
  pickBlocked: string | null
  endStation: string
}) {
  const [tab, setTab] = useState<Tab>('alignment')
  const profile = draft.profile.map((r, i) => i === 0 ? [draft.start, r[1] ?? '', '0'] : i === draft.profile.length - 1 ? [endStation, r[1] ?? '', '0'] : r)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Field>
        <Label htmlFor="civil-corridor-name">Corridor name</Label>
        <Input id="civil-corridor-name" maxLength={120} value={draft.name} onChange={e => change({ name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        {([['start', 'Start Ch. (m)'], ['interval', 'Interval (m)'], ['depth', 'Depth (m)']] as const).map(([k, label]) => <Field key={k}>
          <Label htmlFor={`corridor-${k}`}>{label}</Label>
          <Input inputMode="decimal" id={`corridor-${k}`} value={draft[k]} onChange={e => change({ [k]: e.target.value })} />
        </Field>)}
      </div>
      <ToggleGroup className="flex" type="single" value={tab} aria-label="Corridor definition"
        onValueChange={v => { if (v === 'alignment' || v === 'profile' || v === 'template' || v === 'widths') setTab(v) }}>
        <ToggleGroupItem className="flex-1 text-sm" value="alignment">Alignment</ToggleGroupItem>
        <ToggleGroupItem className="flex-1 text-sm" value="profile">Profile</ToggleGroupItem>
        <ToggleGroupItem className="flex-1 text-sm" value="template">Template</ToggleGroupItem>
        <ToggleGroupItem className="flex-1 text-sm" value="widths">Widths</ToggleGroupItem>
      </ToggleGroup>
      {tab === 'template' && <NativeSelect aria-label="Apply section template" value="" onChange={e => {
        const template = templates[e.target.value]
        if (template) change({ template })
      }}>
        <option value="" disabled>Apply a typical section…</option>
        {Object.keys(templates).map(name => <option key={name}>{name}</option>)}
      </NativeSelect>}
      {tab === 'widths' && <>
        <Field>
          <Label htmlFor="section-angle">Direction towards left (° anticlockwise from east)</Label>
          <Input id="section-angle" inputMode="decimal" placeholder="Normal to alignment" value={draft.sectionDirection}
            onChange={e => change({ sectionDirection: e.target.value })} />
        </Field>
        {draft.widths.length === 0 ? <Button variant="outline" onClick={() => {
          const left = draft.template.at(-1)?.[0] ?? ''
          const right = String(Math.abs(Number(draft.template[0]?.[0])))
          change({ widths: [[draft.start, left, right], [endStation, left, right]] })
        }}>Add width controls</Button>
          : <Button variant="outline" onClick={() => change({ widths: [] })}>Use template widths</Button>}
      </>}
      {tab === 'template' && draft.widths.length > 0 && <FieldHint>Width controls override the outer offsets. Edit them under Widths.</FieldHint>}
      <Grid tab={tab} rows={tab === 'profile' ? profile : draft[tab]} onChange={rows => change({ [tab]: rows })} />
      <FieldHint>{hints[tab]}</FieldHint>
      {tab === 'alignment' && <Button onClick={onDraw} variant="outline" disabled={!!pickBlocked} title={pickBlocked ?? 'Replace alignment by picking points in plan'}>
        <MousePointer2 /> Draw alignment in plan
      </Button>}
    </div>
  )
}

// SPDX-License-Identifier: Apache-2.0
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Eye, EyeOff, Move3d, RotateCcw } from 'lucide-react'
import { Button, Dialog, DialogContent, DialogTitle, DialogDescription, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import { toast } from 'sonner'
import { origin, position, type PlacedLink, type Position } from './reference-placement'
import type { StaticLinks } from './static-links'

const fields = [
  ['x', 'Move east (m)'], ['y', 'Move north (m)'], ['z', 'Move up (m)'], ['rotationDeg', 'Rotation (°)'],
] as const
const values = (p: Position) => ({ x: String(p.x), y: String(p.y), z: String(p.z), rotationDeg: String(p.rotationDeg) })

function PositionForm({ link, save }: { link: PlacedLink, save: (p: Position) => void }) {
  const [draft, edit] = useState(() => values(link.adjustment))
  const [error, fail] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    const numbers = Object.entries(draft).map(([k, v]) => [k, v.trim() ? Number(v.replace(/^−/, '-')) : NaN])
    const result = position.safeParse(Object.fromEntries(numbers))
    if (!result.success) return fail('Enter all four numbers. Rotation must be between −360° and 360°.')
    try {
      save(result.data)
    } catch {
      fail('Position could not be saved. Check browser storage permissions and free space.')
    }
  }
  return <form onSubmit={submit} className="flex flex-col gap-4">
    {link.warning && <p role="alert" className="text-xs">{link.warning}</p>}
    <div className="grid grid-cols-2 gap-3">
      {fields.map(([key, label]) => <Label key={key} className="flex flex-col items-start gap-2">{label}
        <Input aria-label={label} inputMode="decimal" value={draft[key]} onChange={e => edit({ ...draft, [key]: e.target.value })} />
      </Label>)}
    </div>
    <p className="text-xs leading-5 text-(--mutiny-muted)">Positive angles rotate anticlockwise about the file origin before translation.
      Height applies in 3D. The design coordinates stay fixed. Placement is saved in this browser for the current workspace.</p>
    {error && <p role="alert" className="text-sm text-(--mutiny-danger)">{error}</p>}
    <div className="flex flex-wrap justify-between gap-2">
      <Button type="button" variant="outline" onClick={() => { edit(values(origin)); fail('') }}><RotateCcw /> Reset to origin</Button>
      <Button type="submit">Save position</Button>
    </div>
  </form>
}

export function ReferencePosition({ linked }: { linked: StaticLinks }) {
  const links = useSyncExternalStore(linked.subscribe, linked.snapshot)
  const visible = useSyncExternalStore(linked.subscribe, linked.visible3D)
  const Icon = visible ? Eye : EyeOff
  const [shown, show] = useState(false)
  const [selection, select] = useState('')
  const current = links.find(r => r.id === selection) ?? links[0]
  if (!current) return null
  return <>
    <Button size="sm" variant="ghost" className="justify-start" aria-label="Linked IFC in 3D" aria-pressed={visible}
      title="Show or hide the fixed IFC references for this session" onClick={() => linked.show3D(!visible)}>
      <Icon /> Linked IFC in 3D · {visible ? 'on' : 'off'}
    </Button>
    <Button size="sm" variant="ghost" title="Position references" aria-label="Position references" onClick={() => show(true)}>
      <Move3d /><span>References</span>
    </Button>
    <Dialog open={shown} onOpenChange={show}>
      <DialogContent>
        <DialogTitle>Position references</DialogTitle>
        <DialogDescription>Move a linked IFC model and its plan outlines together.</DialogDescription>
        <Label className="flex flex-col items-start gap-2">Reference model
          <NativeSelect className="w-full" aria-label="Reference model" value={current.id} onChange={e => select(e.target.value)}>
            {links.map(r => <option value={r.id} key={r.id}>{r.label}</option>)}
          </NativeSelect>
        </Label>
        <PositionForm key={current.id + JSON.stringify(current.adjustment)} link={current} save={p => {
          linked.place(current.id, p)
          show(false)
          toast.success('Reference position saved')
        }} />
      </DialogContent>
    </Dialog>
  </>
}

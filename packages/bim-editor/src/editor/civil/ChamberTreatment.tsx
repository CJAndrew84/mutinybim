// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { Alert, Button, FieldHint, Input, NativeSelect } from '@permitzip/bim-ui'
import type { ChamberTreatment, ExistingNetwork } from '@permitzip/bim-pack-civil/ui'
import { cell, group, pair } from './NetworkReport'

type Props = {
  node: ExistingNetwork['nodes'][number]
  treatment?: ChamberTreatment
  change: (value?: ChamberTreatment) => void
}

const names = { Excavate: 'Full excavation', Concrete: 'Concrete fill', Backfill: 'Suitable backfill' }

/** Keep the whole draft local until Set treatment. Blurring a field on a phone
 * must neither reset another field nor invalidate the current drainage option. */
export function ChamberTreatmentEditor({ node, treatment, change }: Props) {
  const [method, setMethod] = useState<ChamberTreatment['method'] | ''>(treatment?.method ?? '')
  const [surface, setSurface] = useState(treatment?.surface ?? 'To confirm')
  const [level, setLevel] = useState(String(treatment?.cutLevel ?? ''))
  const [note, setNote] = useState(treatment?.note ?? '')
  const fill = method === 'Concrete' || method === 'Backfill'
  const cutLevel = fill && level.trim() ? Number(level) : undefined
  const invalidCut = cutLevel !== undefined && (!Number.isFinite(cutLevel) || cutLevel <= node.invert || cutLevel >= node.rim)
  const changed = method !== (treatment?.method ?? '') || surface.trim() !== (treatment?.surface ?? 'To confirm') ||
    cutLevel !== treatment?.cutLevel || note.trim() !== (treatment?.note ?? '')
  function set() {
    if (!method || invalidCut || !surface.trim()) return
    change({ id: node.id, method, surface: surface.trim(), ...(cutLevel !== undefined && { cutLevel }),
      ...(note.trim() && { note: note.trim() }) })
  }
  function clear() {
    setMethod('')
    setLevel('')
    setSurface('To confirm')
    setNote('')
    if (treatment) change()
  }
  return <details className="min-w-0">
    <summary className="cursor-pointer py-2 font-medium">
      Chamber treatment · {treatment ? names[treatment.method] : 'Method to confirm'}
    </summary>
    <div className={group}>
      <FieldHint>Applies only if the original {node.id} is superseded or abandoned. This leaves the hydraulic decision and locks unchanged.</FieldHint>
      <NativeSelect className={cell} aria-label="Chamber treatment method" value={method}
        onChange={e => setMethod(e.target.value as typeof method)}>
        <option value="">Method to confirm</option>
        <option value="Excavate">Excavate and demolish</option>
        <option value="Concrete">Fill in place · concrete</option>
        <option value="Backfill">Fill in place · suitable backfill</option>
      </NativeSelect>
      {method === 'Excavate' && <FieldHint>Excavate and demolish the whole chamber, backfill the excavation and reinstate the surface.</FieldHint>}
      {fill && <>
        <FieldHint>Remove the access {node.kind === 'Gully' ? 'grating' : 'lid'} and risers. Fill the remaining chamber with {method === 'Concrete' ? 'concrete' : 'suitable backfill'}.</FieldHint>
        <label className="grid min-w-0 gap-1">Cut level (m)
          <Input aria-label="Cut level (m)" className={cell} inputMode="decimal" value={level} placeholder="To confirm"
            aria-invalid={invalidCut} onChange={e => setLevel(e.target.value)} />
        </label>
        {invalidCut ? <Alert variant="destructive" className="text-xs">Enter a level above the invert ({node.invert} m) and below the rim ({node.rim} m), or leave blank.</Alert> :
          <FieldHint>Absolute level at the top of the retained chamber, in survey metres. Leave blank if unconfirmed.</FieldHint>}
      </>}
      {method && <>
        <label className="grid min-w-0 gap-1">Surface reinstatement
          <Input className={cell} aria-label="Surface reinstatement" value={surface} maxLength={128}
            aria-invalid={!surface.trim()} onChange={e => setSurface(e.target.value)} />
        </label>
        <div className={pair}>
          {['Tarmac', 'To confirm'].map(s => <Button size="sm" variant="outline" key={s}
            aria-pressed={surface === s} onClick={() => setSurface(s)}>{s}</Button>)}
        </div>
        {!surface.trim() && <Alert variant="destructive" className="text-xs">Enter a surface or choose To confirm.</Alert>}
        <label className="grid min-w-0 gap-1">Treatment note
          <Input className={cell} aria-label="Treatment note" placeholder="Optional" value={note}
            maxLength={256} onChange={e => setNote(e.target.value)} />
        </label>
        <Button size="sm" disabled={!changed || invalidCut || !surface.trim()} onClick={set}>Set treatment</Button>
      </>}
      {(method || treatment) && <Button size="sm" variant="outline" onClick={clear}>Clear treatment</Button>}
      <FieldHint>{!method && treatment ? 'Choose Clear treatment to return to Method to confirm. ' :
        method && changed ? 'Set treatment before changing assets. ' : ''}
        Regenerate highway drainage and apply the network to save changes.</FieldHint>
    </div>
  </details>
}

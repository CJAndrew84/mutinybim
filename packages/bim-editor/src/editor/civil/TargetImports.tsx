// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react'
import { FileUp, RefreshCw, Trash2 } from 'lucide-react'
import { Alert, Button, FieldHint, Input, Label, NativeSelect, Textarea } from '@permitzip/bim-ui'
import { newId } from '../views-sheets/types'
import { reason, type CivilSession } from './civil-session'
import { csvLimit, parseTargetCsv, targetCsv, type ImportKind } from './target-data'

const field = 'flex flex-col items-stretch gap-1 text-xs font-normal'

export function TargetImports({ s }: { s: CivilSession }) {
  const file = useRef<HTMLInputElement>(null)
  const [open, toggle] = useState(false)
  const [kind, setKind] = useState<ImportKind>('string')
  const [name, rename] = useState('')
  const [csv, setCsv] = useState('')
  const [replace, select] = useState('')
  const [busy, reading] = useState(false)
  const [error, warn] = useState('')
  const sources = s.design.targetSources ?? []
  const imports = sources.filter(item => item.id.startsWith('import:'))
  const disabled = busy || !!s.saving || !!s.blocked
  function reset() {
    rename(''); setCsv(''); select(''); warn('')
  }
  async function read(input: File) {
    if (input.size > csvLimit) return warn('Use a target CSV up to 1 MB.')
    reading(true)
    warn('')
    try {
      const text = await input.text()
      setCsv(text)
      if (!name) rename(input.name.replace(/\.csv$/i, '').slice(0, 120))
    } catch { warn('Could not read the target CSV. Choose another file or paste the data.') }
    finally { reading(false) }
  }
  function save() {
    const existing = imports.find(source => source.id === replace)
    if (replace && !existing) return warn('This import was removed. Cancel and choose an existing source.')
    if (!existing && sources.length >= 16) return warn('A corridor can hold up to 16 target sources.')
    if (imports.some(source => source.id !== replace && source.name.toLowerCase() === name.trim().toLowerCase()))
      return warn('Enter a distinct import name or reload the existing source.')
    try {
      const item = parseTargetCsv(kind, replace || newId('import:csv'), name, csv)
      s.change({ targetSources: existing ? sources.map(o => o === existing ? item : o) : [...sources, item] })
      reset()
      toggle(false)
    } catch (e) { warn(reason(e)) }
  }
  return <>
    <Button size="sm" variant="outline" aria-expanded={open} onClick={() => toggle(!open)}>Import target data</Button>
    {open && <div className="flex min-w-0 flex-col gap-2">
      <FieldHint>Imports stay with this alignment. Reload revised data here to update linked points.</FieldHint>
      {imports.map(item => {
        if (item.kind === 'alignment') return null
        const used = s.design.template.some(p => p.target?.horizontalSource?.id === item.id || p.target?.verticalSource?.id === item.id)
        return <div key={item.id} className="flex items-center gap-1">
          <div className="flex-1">
            <strong>{item.name}</strong>
            <div>{item.points.length} points{item.kind === 'terrain' && ' · ' + item.faces.length + ' faces'}{used && ' · linked'}</div>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label={'Reload ' + item.name} title="Reload source" disabled={disabled} onClick={() => {
            select(item.id); rename(item.name); setKind(item.kind); setCsv(targetCsv(item)); warn('')
          }}><RefreshCw /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={'Remove ' + item.name} disabled={disabled || used || !!replace}
            title={used ? 'Release the linked targets first.' : 'Remove source'} onClick={() => {
              const remaining = sources.filter(o => o !== item)
              s.change({ targetSources: remaining.length ? remaining : undefined })
            }}><Trash2 /></Button>
        </div>
      })}
      <Label className={field}>Target data type
        <NativeSelect aria-label="Target data type" value={kind} disabled={disabled || !!replace}
          onChange={e => { setKind(e.target.value === 'terrain' ? 'terrain' : 'string'); warn('') }}>
          <option value="string">3D reference string</option>
          <option value="terrain">Terrain surface (TIN)</option>
        </NativeSelect>
      </Label>
      <Label className={field}>Target data name
        <Input className="h-8 text-xs" aria-label="Target data name" maxLength={120} value={name} disabled={disabled}
          onChange={e => rename(e.target.value)} />
      </Label>
      <FieldHint>Local metres. {kind === 'terrain' ?
        'List V,X,Y,Z vertices, then F,i,j,k triangles. Number vertices from 1.' :
        'One X,Y,Z point per row in string order.'}</FieldHint>
      <Input type="file" ref={file} hidden className="hidden" aria-label="Target CSV file" accept=".csv,text/csv" disabled={disabled}
        onChange={e => {
          const input = e.target.files?.[0]
          e.target.value = ''
          if (input) void read(input)
        }} />
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => file.current?.click()}><FileUp />Load target CSV</Button>
      <Textarea className="min-h-20 w-full whitespace-pre font-mono text-xs" aria-label="Target CSV" spellCheck={false}
        value={csv} disabled={disabled} onChange={e => setCsv(e.target.value)}
        placeholder={kind === 'terrain' ? 'V,0,0,0\nV,10,0,1\nV,10,10,2\nF,1,2,3' : '0,0,0\n0,10,0.15'} />
      {error && <Alert variant="destructive" className="text-xs">{error}</Alert>}
      <Button size="sm" disabled={disabled || !csv.trim()} onClick={save}>{replace ? 'Replace source' : 'Import source'}</Button>
      {!!replace && <Button size="sm" variant="ghost" disabled={busy} onClick={reset}>Cancel replacement</Button>}
    </div>}
  </>
}

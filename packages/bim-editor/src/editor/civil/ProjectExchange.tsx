// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react'
import { Download, FileUp } from 'lucide-react'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import { siteOf, type ModelState } from '@permitzip/bim-kernel'
import {
  alignmentRecords, civilDxf, civilExchange, civilFieldCsv, civilProjectJson, finiteJson, gridFrame, readAlignmentRecords,
} from '@permitzip/bim-pack-civil/ui'
import { download } from './CivilTools'
import { saveCivilArchive } from './civil-archive'
import { ProjectLandXml } from './ProjectLandXml'
import { reason, type CivilServices, type CivilSession } from './civil-session'

type Props = { model: ModelState, s: CivilSession, services: CivilServices }
const formats = [
  ['Project JSON', 'Full editable project and shared survey geometry. Reopen with Open JSON.'],
  ['Alignment JSON', 'Array for compatible civil adapters. Profile X is chainage and Y is level.'],
  ['Assets JSON', 'Versioned records with source IDs, location and dimensional parameters.'],
  ['Field CSV', 'Survey points, kerbs, offsets, asset positions, drainage and utilities.'],
  ['3D DXF', 'R12 reference geometry in metres. Sampled centreline and offsets with triangulated surfaces.'],
] as const

function CadImport({ model, s }: Omit<Props, 'services'>) {
  const file = useRef<HTMLInputElement>(null)
  const [choices, choose] = useState<ReturnType<typeof readAlignmentRecords>>([])
  const [index, select] = useState(0)
  const current = choices[index]
  async function read(input: File) {
    choose([])
    select(0)
    try {
      if (input.size > 32000000) throw new Error('Choose an alignment JSON under 32 MB.')
      choose(readAlignmentRecords(await input.text(), s.design, siteOf(model)))
      s.reset()
    } catch (e) { s.fail(reason(e)) }
  }
  return <>
    <Input ref={file} type="file" hidden className="hidden" aria-label="Alignment JSON file" accept=".json,application/json"
      onChange={e => {
        const picked = e.currentTarget.files?.[0]
        if (picked) void read(picked)
        e.currentTarget.value = ''
      }} />
    <Button variant="outline" size="sm" onClick={() => file.current?.click()}><FileUp /> Browse alignment JSON</Button>
    {current && <>
      <Label>Alignment and profile</Label>
      <NativeSelect aria-label="Alignment JSON profile" className="h-8 text-xs" value={index} onChange={e => select(Number(e.target.value))}>
        {choices.map((c, i) => <option key={i} value={i}>{c.design.name} · {c.profileName}</option>)}
      </NativeSelect>
      <FieldHint>{!current.declaredGrid && 'Grid unspecified. Check the source grid and metre units. '}Creates a separate draft with this road’s template. Junctions, widening and assets stay on the original.</FieldHint>
      <Button size="sm" disabled={s.dirty || !!s.saving || !!s.networkDraft} onClick={() => {
        const d = current.design
        let name = d.name
        for (let i = 1; s.roads.some(r => r.design.name.toLowerCase() === name.toLowerCase()); i++) name = d.name.slice(0, 102) + ' copy ' + i
        s.choose(undefined, { ...d, name })
      }}>Review as new road</Button>
    </>}
  </>
}

export function ProjectExchange({ model, s, services }: Props) {
  const site = siteOf(model), frame = gridFrame(site)
  const base = frame.toGrid({ x: 0, y: 0, z: 0 })
  const [index, select] = useState(0)
  const [label, hint] = formats[index] ?? formats[0]
  const dirty = s.dirty || !!s.saving || !!s.networkDraft
  function archive() {
    try {
      saveCivilArchive(model)
      s.notify('Exchange package · revision ' + model.revision)
    } catch (e) { s.fail(reason(e)) }
  }
  function write() {
    try {
      const name = model.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-r' + model.revision
      const json = (suffix: string, text: string) => download(name + suffix + '.json', 'application/json', text)
      if (index === 0) json('', civilProjectJson(model))
      else if (index === 1) {
        const records = alignmentRecords(model)
        if (!records.length) throw new Error('Create a road before exporting alignments.')
        json('-alignments', finiteJson(records))
      } else {
        const view = civilExchange(model)
        if (index === 2) {
          const assets = view.corridors.flatMap(r => r.assets)
          if (!assets.length) throw new Error('Place an asset before exporting records.')
          json('-assets', finiteJson(assets))
        } else if (index === 3) download(name + '-survey.csv', 'text/csv', civilFieldCsv(view))
        else download(name + '-model.dxf', 'application/dxf', civilDxf(view))
      }
      s.reset()
      s.notify(label + ' · revision ' + model.revision)
    } catch (e) { s.fail(reason(e)) }
  }
  return <>
    <section className="grid gap-1 rounded border border-(--mutiny-border) bg-(--mutiny-surface) p-3 tabular-nums">
      <strong>{site.crs?.crsCode || 'Project grid'} · {site.crs?.verticalDatum || 'Local datum'}</strong>
      <span>E {base.x.toFixed(3)} · N {base.y.toFixed(3)}</span>
      <span>Level {base.z.toFixed(3)} m · {frame.rotationDeg}° · scale {frame.scale}</span>
      <FieldHint>Shared origin · metres · offsets positive left</FieldHint>
    </section>
    <Button size="sm" disabled={dirty} onClick={archive}><Download /> Exchange package</Button>
    <FieldHint>ZIP includes the full project, individual asset records, alignment JSON, LandXML, DXF and CSV.</FieldHint>
    <strong>Single file · revision {model.revision}</strong>
    <NativeSelect aria-label="Exchange format" className="h-8 text-xs" value={index} onChange={e => select(Number(e.target.value))}>
      {formats.map(([name], i) => <option key={name} value={i}>{name}</option>)}
    </NativeSelect>
    <FieldHint>{hint} Linked references are excluded.</FieldHint>
    <Button size="sm" disabled={dirty} onClick={write}><Download /> Export {label}</Button>
    {dirty && <FieldHint>Apply changes before exchanging the project.</FieldHint>}
    <CadImport key={model.elements.site?.version ?? 0} model={model} s={s} />
    <ProjectLandXml s={s} model={model} services={services} />
  </>
}

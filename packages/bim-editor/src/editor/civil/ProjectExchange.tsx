// SPDX-License-Identifier: Apache-2.0
import { CivilConfirmation } from './CivilConfirmation'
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
import { metres, reason, type CivilServices, type CivilSession } from './civil-session'

type Props = { model: ModelState, s: CivilSession, services: CivilServices }
const formats = [
  ['Project JSON', 'Full editable project and shared survey geometry. Reopen with Open JSON.'],
  ['Alignment JSON', 'Civil 3D and OpenRoads Designer · shared grid in metres. Profile X is chainage and Y is level.'],
  ['Assets JSON', 'Versioned records with source IDs, location and dimensional parameters.'],
  ['Field CSV', 'Survey points, kerbs, offsets, asset positions, drainage and utilities.'],
  ['3D DXF', 'R12 reference geometry in metres. Sampled centreline and offsets with triangulated surfaces.'],
] as const

function EndLevels({ retry, blocked }: { retry: (startLevelMm: number, endLevelMm: number) => void, blocked: boolean }) {
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const valid = [start, end].every(x => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x.trim()) && Number.isFinite(Number(x) * 1000))
  return <>
    <FieldHint>Missing design profile. Enter local model levels in metres for each alignment without a profile. These levels define a straight grade.</FieldHint>
    <div className="grid grid-cols-2 gap-2">
      <Label className="grid">Start level (m)<Input aria-label="Start level (m)" value={start} onChange={e => setStart(e.target.value)} /></Label>
      <Label className="grid">End level (m)<Input aria-label="End level (m)" value={end} onChange={e => setEnd(e.target.value)} /></Label>
    </div>
    <Button variant="outline" size="sm" disabled={!valid || blocked} onClick={() => retry(Number(start) * 1000, Number(end) * 1000)}>Use end levels</Button>
  </>
}

function CadImport({ model, s }: Omit<Props, 'services'>) {
  const file = useRef<HTMLInputElement>(null)
  const [choices, choose] = useState<ReturnType<typeof readAlignmentRecords>>([])
  const [index, select] = useState(0)
  const [pending, hold] = useState('')
  const [loading, wait] = useState(false)
  const current = choices[index]
  const blocked = loading || !!s.blocked || s.dirty || !!s.saving || !!s.networkDraft
  const target = s.current
  const [revision, setRevision] = useState<{ id: string, version: number } | null>(null)
  const different = current && target && current.design.name.toLowerCase() !== target.design.name.toLowerCase()
  function parse(text: string, levels?: { startLevelMm: number, endLevelMm: number }) {
    try {
      choose(readAlignmentRecords(text, s.design, siteOf(model), levels))
      hold('')
      s.reset()
    } catch (e) {
      if (!levels && reason(e).startsWith('Missing design profile')) {
        hold(text)
        s.reset()
      } else s.fail(reason(e))
    }
  }
  async function read(input: File) {
    if (blocked) return
    wait(true)
    choose([])
    hold('')
    select(0)
    try {
      if (input.size > 32000000) throw new Error('Choose an alignment JSON under 32 MB.')
      parse(await input.text())
    } catch (e) { s.fail(reason(e)) }
    finally { wait(false) }
  }
  function revise() {
    if (!current || !target || blocked) return
    const { alignment, profile, startStationMm } = current.design
    s.change({ alignment, profile, startStationMm })
  }
  return <>
    <strong>Civil 3D and OpenRoads Designer</strong>
    <FieldHint>Exchange alignment JSON in shared grid metres. Check the grid and vertical datum before review.</FieldHint>
    <Input ref={file} type="file" hidden className="hidden" aria-label="Alignment JSON file" accept=".json,application/json"
      disabled={blocked} onChange={e => {
        const picked = e.currentTarget.files?.[0]
        if (picked) void read(picked)
        e.currentTarget.value = ''
      }} />
    <Button variant="outline" size="sm" disabled={blocked} onClick={() => file.current?.click()}><FileUp /> Browse alignment JSON</Button>
    {pending && <EndLevels blocked={blocked} retry={(startLevelMm, endLevelMm) => parse(pending, { startLevelMm, endLevelMm })} />}
    {current && <>
      <Label>Alignment and profile</Label>
      <NativeSelect aria-label="Alignment JSON profile" className="h-8 text-xs" disabled={blocked} value={index} onChange={e => select(Number(e.target.value))}>
        {choices.map((c, i) => <option key={i} value={i}>{c.design.name} · {c.profileName}</option>)}
      </NativeSelect>
      {!current.declaredGrid && <FieldHint>Grid unspecified. Confirm the source grid and metre units.</FieldHint>}
      {target && <>
        <strong>Revision preview · {target.design.name}</strong>
        <FieldHint>Start Ch. {metres(target.design.startStationMm)} → {metres(current.design.startStationMm)} m. Replaces the alignment and profile in a draft. Keeps the template, offsets and assets. Check the result before Apply.</FieldHint>
        {different && <FieldHint>Names differ. Confirm the destination when reviewing.</FieldHint>}
        {target.design.junction && <FieldHint>The mainline controls the tie position, direction and level. Check the adjusted side road and kerb returns.</FieldHint>}
        {!!target.design.openings?.length && <FieldHint>Connected roads and kerb openings will follow the mainline. Check the junction chainages before Apply.</FieldHint>}
        <Button size="sm" disabled={blocked} onClick={() => {
          if (different) setRevision({ id: target.id, version: target.version })
          else revise()
        }}>Review as revision</Button>
        {revision && <CivilConfirmation title="Review a different alignment?"
          description={'Preview “' + current.design.name + '” as a revision of “' + target.design.name + '”? The saved project stays unchanged until you apply the draft.'}
          confirmLabel="Review revision" disabled={blocked || target.id !== revision.id || target.version !== revision.version}
          onCancel={() => setRevision(null)} onConfirm={() => { setRevision(null); revise() }} />}
      </>}
      <FieldHint>A new road uses this template without the existing junctions, widening or assets.</FieldHint>
      <Button size="sm" variant="outline" disabled={blocked} onClick={() => {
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
    <section className="grid gap-1 rounded-(--mutiny-radius) border border-(--mutiny-border) bg-(--mutiny-surface) p-3 tabular-nums">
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
    <CadImport key={JSON.stringify([model.modelId, model.elements.site?.version, s.current?.id, s.current?.version])} model={model} s={s} />
    <ProjectLandXml s={s} model={model} services={services} />
  </>
}

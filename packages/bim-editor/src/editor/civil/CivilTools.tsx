// SPDX-License-Identifier: Apache-2.0
import { CivilConfirmation } from './CivilConfirmation'
import { useMemo, useRef, useState } from 'react'
import type { ModelState } from '@permitzip/bim-kernel'
import {
  buildCorridor, kerbStrips, corridorFromLandXml, corridorLandXml, decodeGradingRecord, importLandXml,
  importLandXmlCommandSchema, surfacePointsMm,
} from '@permitzip/bim-pack-civil/ui'
import { Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import { ArrowUpRight, Download, FileUp } from 'lucide-react'
import { metres, reason, type CivilServices, type CivilSession } from './civil-session'
import type { CivilAction, CivilRibbon } from './civil-tab'
import { sectionCsv } from './corridor-draft'

export function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Exchange({ s }: {s: CivilSession}) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  async function load(input: File) {
    if (s.saving || s.dirty || s.networkDraft) return
    setBusy(true)
    try {
      if (input.size > 8 * 1024 * 1024) throw new Error('Choose a LandXML file under 8 MiB.')

      const defaults = { ...s.design, assets: undefined, assemblies: undefined, widths: undefined, sectionDirectionDeg: undefined }
      const next = corridorFromLandXml(await input.text(), defaults)
      s.choose(undefined, next)
      s.notify('New alignment from LandXML. Review the template before applying.')
    } catch (e) { s.fail(reason(e)) }
    finally { setBusy(false) }
  }
  function save(xml: boolean) {
    if (!s.report) return
    const file = s.design.name.replace(/[^a-z0-9_-]+/gi, '-')
    try {
      if (xml) download(file + '.xml', 'application/xml', corridorLandXml(s.design, new Date()))
      else download(file + '-sections.csv', 'text/csv', sectionCsv(s.design, s.report))
    } catch (e) { s.fail(reason(e)) }
  }
  return <div className="grid min-w-0 gap-2">
    <Input hidden className="hidden" type="file" accept=".landxml,.xml" aria-label="Alignment XML" ref={file} onChange={e => {
      const selected = e.target.files?.[0]
      if (selected) void load(selected)
      e.target.value = ''
    }} />
    <Button variant="outline" size="sm" onClick={() => file.current?.click()} disabled={busy || !!s.saving || s.dirty || !!s.networkDraft}>
      <FileUp /> Import alignment
    </Button>
    <div className="grid grid-cols-1 gap-2 @[245px]/civil:grid-cols-2">
      <Button variant="outline" size="sm" disabled={!s.report} onClick={() => save(true)}><Download /> LandXML</Button>
      <Button variant="outline" size="sm" disabled={!s.report} onClick={() => save(false)}><Download /> Sections CSV</Button>
    </div>
    <FieldHint>Export uses the current design. A MutinyBIM section restores its template targets and widths. A bare alignment uses the nominal template.</FieldHint>
  </div>
}

export function SurfacePlan({ model, id }: { model: ModelState, id: string }) {
  const ground = model.elements[id]
  const d = useMemo(() => {
    if (!ground) return null
    const decoded = decodeGradingRecord(ground)
    if (!decoded.ok) return null
    const points = surfacePointsMm(decoded.surface).map(p => p.x + ',' + p.y)
    return decoded.surface.faces.map(f => 'M' + points[f.a] + 'L' + points[f.b] + ' ' + points[f.c] + 'Z').join('')
  }, [ground])
  return d ? <path d={d} stroke="var(--mutiny-warning)" strokeWidth=".6" strokeOpacity=".6"
    vectorEffect="non-scaling-stroke" fill="var(--mutiny-warning)" fillOpacity=".05" /> : null
}

export function Terrain({ s, services }: { s: CivilSession, services: CivilServices }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{
    command: ReturnType<typeof importLandXmlCommandSchema.parse>, names: string, first: string
  } | null>(null)
  const earth = s.report?.earthwork
  async function load(f: File) {
    setBusy(true)
    try {
      if (f.size > 2_000_000) throw new Error('Choose a LandXML TIN file up to 2 MB.')
      const command = importLandXmlCommandSchema.parse({ type: 'civil.import_landxml_surfaces', levelId: s.levelId, landXml: await f.text() })
      const result = importLandXml(command.landXml)
      if (result.placement?.coordinates === 'shared' || result.placement?.epsgCode) throw new Error('Use Browse XML in Exchange to import terrain in shared coordinates.')
      const surface = result.surfaces[0]
      if (result.problems.length || !surface) throw new Error(result.problems.join(' ') || 'No triangulated surface found.')
      const names = result.surfaces.map(t => t.name).join(', ')
      setPending({ command, names, first: surface.id })
    } catch (e) { s.fail(reason(e)) }
    finally { setBusy(false) }
  }
  return <>
    {pending && <CivilConfirmation title="Add terrain to the model?"
      description={'The following surfaces will use the local project grid. ' + pending.names}
      confirmLabel="Add surfaces" disabled={!!s.saving || !!s.blocked || pending.command.levelId !== s.levelId}
      onCancel={() => setPending(null)} onConfirm={() => {
        setPending(null)
        try {
          const refusal = services.submit(pending.command, 'Import terrain')
          if (refusal) throw new Error(refusal)
          s.setGround(pending.first)
          s.reset()
        } catch (e) { s.fail(reason(e)) }
      }} />}
    <Label className="grid gap-1 text-xs">Compare to surface
      <NativeSelect className="h-8 text-xs" value={s.ground} onChange={e => s.setGround(e.target.value)}>
        <option value="">No surface selected</option>
        {s.grounds.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </NativeSelect>
    </Label>
    <Input hidden className="hidden" ref={file} type="file" aria-label="Surface XML" accept=".xml,.landxml" onChange={e => {
      const selected = e.target.files?.[0]
      if (selected) void load(selected)
      e.target.value = ''
    }} />
    <Button size="sm" variant="outline" disabled={busy || !!s.blocked || !!s.saving} onClick={() => file.current?.click()}><FileUp /> Import LandXML terrain</Button>
    <FieldHint>Use a triangulated surface in the local project grid. The profile samples ground on the centreline. Earthworks compare the TIN with formation over their common area.</FieldHint>
    {earth && <>
      <strong>Cut {earth.cutM3.toFixed(2)} m³ · Fill {earth.fillM3.toFixed(2)} m³</strong>
      <span>Overlap {earth.overlapM2.toFixed(2)} m²</span>
      {earth.issues.map((issue, i) => <FieldHint key={i}>{issue}</FieldHint>)}
    </>}
  </>
}

export function SiteTools({ actions, exit }: { actions: CivilRibbon, exit: () => boolean }) {
  const links: [string, CivilAction][] = [
    ['Route utility pipe', actions.routePipe], ['Civil parts catalogue', actions.browseCatalog],
    ['Storm structures schedule', actions.openSchedule('civil_storm_structures')],
    ['Storm pipes schedule', actions.openSchedule('civil_storm_pipes')],
    ['Utility pipes schedule', actions.openSchedule('civil_utility_pipes')],
    ['Site statistics', actions.openSchedule('form:civil_site_statistics')],
    ['Erosion control take-off', actions.openSchedule('form:civil_esc_takeoff')],
    ['Landscape check', actions.openSchedule('form:civil_landscape_compliance')],
  ]
  return <>
    <FieldHint>Choose a tool to work in the model. Use the Civil tab to return to your design.</FieldHint>
    {links.map(([name, a]) => <Button key={name} size="sm" className="justify-between" variant="outline"
      disabled={!!a.blocked} title={a.blocked ?? name} onClick={() => { if (exit()) a.run() }}>{name}<ArrowUpRight /></Button>)}
  </>
}

export function Quantities({ s }: { s: CivilSession }) {
  const rows = useMemo(() => s.otherDesigns.map(d => ({ name: d.name, volume: buildCorridor(d).volumeM3 })), [s.otherDesigns])
  const r = s.report
  if (!r) return null
  const kerbs = kerbStrips(s.design, r)
  const total = rows.reduce((sum, row) => sum + row.volume, r.volumeM3)
  return <>
    <dl className="grid grid-cols-[1fr_auto] gap-y-2 tabular-nums">
      <dt>Length</dt><dd>{metres(r.lengthMm)} m</dd>
      <dt>Projected area</dt><dd>{r.planAreaM2.toFixed(2)} m²</dd>
      <dt>Finished surface</dt><dd>{r.surfaceAreaM2.toFixed(2)} m²</dd>
      <dt>Depth</dt><dd>{s.design.depthMm} mm</dd>
      {!!kerbs.length && <>
        <dt>Kerb face length</dt><dd>{metres(kerbs.reduce((v, k) => v + k.lengthMm, 0))} m</dd>
        <dt>Kerb volume</dt><dd>{kerbs.reduce((v, k) => v + k.volumeM3, 0).toFixed(3)} m³</dd>
      </>}
      <dt>Gross pavement</dt><dd>{r.volumeM3.toFixed(2)} m³</dd>
    </dl>
    <strong className="border-t border-(--mutiny-border) pt-3">Project pavement</strong>
    {[{ name: s.design.name, volume: r.volumeM3 }, ...rows].map((row, i) => <div key={i} className="flex justify-between gap-2">
      <span>{row.name}</span><span className="shrink-0">{row.volume.toFixed(2)} m³</span>
    </div>)}
    <strong className="flex justify-between"><span>Total</span>{total.toFixed(2)} m³</strong>
    <FieldHint>Gross sum including this draft. Connected side roads start at the mainline edge. Other overlaps and service openings are included. Linked references are excluded.</FieldHint>
    <Button variant="outline" size="sm" onClick={() => s.modeTo('Terrain')}>Cut and fill</Button>
  </>
}

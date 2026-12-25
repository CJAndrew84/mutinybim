// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react'
import { Download, FileUp } from 'lucide-react'
import { Button, FieldHint, Input, NativeSelect } from '@permitzip/bim-ui'
import { siteOf, type ModelState } from '@permitzip/bim-kernel'
import {
  designsFromLandXml, importLandXml, importLandXmlCommandSchema, listCivilNetworks, networkCommand, networksFromLandXml,
  projectLandXml, surfacesFromLandXml, type CorridorDesign, type NetworkDesign,
} from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import { download } from './CivilTools'
import { ProjectGrid } from './ProjectGrid'
import { reason, type CivilServices, type CivilSession } from './civil-session'

type Choice = { label: string } & ({ design: CorridorDesign } | { network: NetworkDesign } | { landXml: string, name: string })
type Props = { model: ModelState, s: CivilSession, services: CivilServices }

export function ProjectLandXml({ model, s, services }: Props) {
  return <>
    <ProjectGrid model={model} services={services} blocked={!!s.blocked || s.dirty || !!s.saving || !!s.networkDraft}
      onSubmitted={() => { s.reset(); s.notify('Project grid submitted. Check the shared origin before exchange.') }} />
    <ProjectFiles key={model.elements.site?.version ?? 0} model={model} s={s} services={services} />
  </>
}

function ProjectFiles({ model, s, services }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [shared, setShared] = useState(true)
  const [roadsOnly, setRoadsOnly] = useState(false)
  const [choices, update] = useState<Choice[]>([])
  const [index, select] = useState(0)
  const [notes, warn] = useState<string[]>([])
  const [busy, wait] = useState(false)
  const dirty = s.dirty || !!s.saving || !!s.networkDraft || busy
  const current = choices[index]

  function write() {
    try {
      const coordinates = shared ? 'shared' : 'local'
      const xml = projectLandXml(model, { coordinates, includeNetworks: !roadsOnly, generatedAt: new Date() })
      download(model.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-' + coordinates + '.xml', 'application/xml', xml)
      s.reset()
      s.notify('LandXML · ' + coordinates + ' coordinates · revision ' + model.revision)
    } catch (e) { s.fail(reason(e)) }
  }

  async function read(input: File) {
    wait(true)
    update([])
    warn([])
    select(0)
    try {
      if (input.size > 12000000) throw new Error('Choose LandXML under 12 MB.')
      const xml = await input.text()
      const site = shared ? siteOf(model) : undefined
      const items: Choice[] = []
      const issues: string[] = []
      if (/<(?:\w+:)?Alignments\b/.test(xml)) {
        try {
          const routes = designsFromLandXml(xml, s.design, { site })
          issues.push(...routes.notes)
          for (const c of routes.choices) items.push({ label: c.alignmentName + ' · ' + c.profileName, design: c.design })
        } catch (e) { issues.push(reason(e)) }
      }
      if (/<(?:\w+:)?PipeNetworks\b/.test(xml)) {
        try {
          const utilities = networksFromLandXml(xml, site)
          issues.push(...utilities.notes)
          for (const network of utilities.networks) items.push({ label: 'Network · ' + network.name, network })
        } catch (e) { issues.push(reason(e)) }
      }
      if (/<(?:\w+:)?Surfaces\b/.test(xml)) {
        try {
          const terrain = surfacesFromLandXml(xml, site)
          issues.push(...terrain.notes)
          for (const t of terrain.surfaces) items.push({ label: 'TIN · ' + t.name + ' · ' + t.faceCount + ' faces', name: t.name, landXml: t.landXml })
        } catch (e) { issues.push(reason(e)) }
      }
      const messages = [...new Set(issues)]
      if (!items.length) throw new Error(messages.join(' ') || 'No usable alignment, surface or network in this file.')
      s.reset()
      update(items)
      warn(messages)
    } catch (e) { s.fail(reason(e)) }
    finally { wait(false) }
  }

  function useSelected() {
    if (!current || dirty || !s.levelId) return
    try {
      if ('design' in current) {
        const d = current.design
        let name = d.name
        for (let i = 1; s.roads.some(r => r.design.name.toLowerCase() === name.toLowerCase()); i++) name = d.name.slice(0, 102) + ' copy ' + i
        s.choose(undefined, { ...d, name })
      } else if ('network' in current) {
        const n = current.network
        if (listCivilNetworks(model).some(r => r.name.toLowerCase() === n.name.toLowerCase())) throw new Error('Rename the duplicate network before importing.')
        const id = newId('network')
        const refusal = services.submit(networkCommand(id, s.levelId, n), 'Import utility network')
        if (refusal) throw new Error(refusal)
        services.select([id])
        s.reset()
        s.notify('Network submitted · ' + n.name)
      } else {
        const imported = importLandXml(current.landXml)
        const surface = imported.surfaces[0]
        if (!surface || imported.problems.length) throw new Error(imported.problems.join(' ') || 'Missing surface.')
        if (model.elements[surface.id]) throw new Error('Rename the duplicate surface before importing.')
        const cmd = importLandXmlCommandSchema.parse({ type: 'civil.import_landxml_surfaces', levelId: s.levelId, landXml: current.landXml })
        const refusal = services.submit(cmd, 'Import project terrain')
        if (refusal) throw new Error(refusal)
        s.setGround(surface.id)
        s.reset()
        s.notify('Terrain submitted · ' + current.name)
      }
    } catch (e) { s.fail(reason(e)) }
  }

  return <section className="grid gap-2 border-t border-(--mutiny-border) pt-3">
    <strong>Project LandXML 1.2</strong>
    <NativeSelect aria-label="LandXML coordinate space" className="h-8 text-xs" disabled={busy} value={shared ? 'shared' : 'local'}
      onChange={e => { setShared(e.target.value === 'shared'); update([]); warn([]) }}>
      <option value="shared">Shared grid · metres</option><option value="local">Local model · metres</option>
    </NativeSelect>
    <NativeSelect aria-label="LandXML export contents" className="h-8 text-xs" value={roadsOnly ? 'roads' : 'all'}
      onChange={e => setRoadsOnly(e.target.value === 'roads')}>
      <option value="all">Roads, terrain and networks</option><option value="roads">Roads and terrain only</option>
    </NativeSelect>
    <div className="grid grid-cols-2 gap-2">
      <Button size="sm" variant="outline" disabled={dirty} onClick={write}><Download /> Project XML</Button>
      <Button size="sm" variant="outline" disabled={dirty} onClick={() => file.current?.click()}><FileUp /> Browse XML</Button>
    </div>
    <FieldHint>Confirm the source grid and vertical datum before import. No reprojection. Keep JSON for junction links, assets and editable offsets.</FieldHint>
    <Input hidden className="hidden" type="file" ref={file} accept=".xml,.landxml" aria-label="Project LandXML file" onChange={e => {
      const picked = e.currentTarget.files?.[0]
      if (picked) void read(picked)
      e.currentTarget.value = ''
    }} />
    {current && <>
      <NativeSelect aria-label="LandXML alignment and profile" className="h-8 text-xs" value={index} onChange={e => select(Number(e.target.value))}>
        {choices.map((c, i) => <option key={i} value={i}>{c.label}</option>)}
      </NativeSelect>
      <FieldHint>{'design' in current ? 'New independent draft. Check the section and widening before creating it.' :
        'network' in current ? current.network.service + ' · ' + current.network.nodes.length + ' nodes · ' + current.network.diameterMm + ' mm. Uses project structures and new IDs.' :
          'Imports the triangulation. Breaklines remain represented by the TIN facets.'}</FieldHint>
      {notes.map(note => <FieldHint key={note}>{note}</FieldHint>)}
      <Button size="sm" disabled={dirty || !!s.blocked} onClick={useSelected}>
        {'design' in current ? 'Use alignment' : 'network' in current ? 'Create network' : 'Import surface'}
      </Button>
    </>}
  </section>
}

// SPDX-License-Identifier: Apache-2.0
import { ExistingPreview } from "./ExistingDrainage"
import { HighwayDrainage, StormPreview } from './HighwayDrainage'
import { CivilConfirmation } from './CivilConfirmation'
import { useEffect, useRef, useState } from 'react'
import { Check, Download, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { Alert, Button, FieldHint, Input, Label, NativeSelect } from '@permitzip/bim-ui'
import type { ModelState } from '@permitzip/bim-kernel'
import {
  corridorSectionAt, designsLandXml, networkCommand, networkDesignSchema, networkServices,
  networksFromLandXml, projectRoadSection, type NetworkDesign, type NetworkNode, type NetworkSummary,
} from '@permitzip/bim-pack-civil/ui'
import { newId } from '../views-sheets/types'
import { Measure } from './CivilMeasure'
import { ClearanceMarkers, ClearanceReview } from './NetworkClearances'
import { download } from './CivilTools'
import { cell, group, materials, NetworkResults, pair, serviceLabel, services as kinds } from './NetworkReport'
import { metres, reason, type CivilServices, type CivilSession } from './civil-session'

type Props = { s: CivilSession, model: ModelState, services: CivilServices }
export interface NetworkDraft {
  id: string
  revision: number
  levelId: string
  editing: boolean
  design: NetworkDesign
  index: number
  offset: number
}

function colour(service: string) {
  return service === networkServices.storm ? 'viewer-axis-z' : service === networkServices.sanitary ? 'warning' :
    service === networkServices.water || service === networkServices.fire_water ? 'viewer-axis-y' : 'danger'
}

export function NetworkOverlay({ s, model }: Omit<Props, 'services'>) {
  const { networks } = s
  const draft = s.networkDraft
  return <g aria-label="Drainage and utility networks" fill="none" opacity={s.mode === 'Networks' ? 1 : .58}>
    {networks.map(n => n.id === draft?.id ? null : <g key={n.id}
      data-feature={draft ? undefined : 'network'} data-object-id={n.id} pointerEvents={draft ? 'none' : 'painted'}
      className={draft ? undefined : 'cursor-pointer'} stroke={s.mode === 'Networks' && !draft && n.id === s.network?.id
      ? 'var(--mutiny-selection)' : 'var(--mutiny-' + colour(n.serviceKind) + ')'}>
      {n.pipes.map(p => <line key={p.id} x1={p.start.x} y1={p.start.y} x2={p.end.x} y2={p.end.y}
        strokeWidth="2" vectorEffect="non-scaling-stroke"><title>{n.name} · {p.name} · {p.diameterMm} mm</title></line>)}
      {n.nodes.map(p => <circle key={p.id} cx={p.xMm} cy={p.yMm} r={560} fill="var(--mutiny-panel)" strokeWidth="1.6" vectorEffect="non-scaling-stroke">
        <title>{n.name} · {p.name}</title></circle>)}
    </g>)}
    {s.mode === "Networks" && !draft && s.existingPreview && <ExistingPreview preview={s.existingPreview} />}
    {s.mode === 'Networks' && !draft && s.stormPreview && <StormPreview job={s.stormPreview} />}
    <ClearanceMarkers s={s} model={model} />
    {draft && <g stroke="var(--mutiny-selection)">
      <polyline points={draft.design.nodes.map(n => n.xMm + ',' + n.yMm).join(' ')} vectorEffect="non-scaling-stroke" strokeDasharray="6 3" strokeWidth="2.5" />
      {draft.design.nodes.map((p, i) => <circle key={i} cx={p.xMm} cy={p.yMm} r={draft.index === i ? 900 : 610}
        fill={draft.index === i ? 'var(--mutiny-selection)' : 'var(--mutiny-panel)'} strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
    </g>}
  </g>
}

function at(s: CivilSession, stationMm: number, offset: number) {
  const row = corridorSectionAt(s.design, stationMm)
  const p = projectRoadSection(row, offset * 1000)
  return { xMm: p.x, yMm: p.y, rimMm: p.z }
}

function create(s: CivilSession, model: ModelState, current?: NetworkSummary): NetworkDraft {
  const levelId = current?.levelId ?? s.levelId
  if (!levelId) throw new Error('Choose a level first.')
  if (current?.design) return { id: current.id, levelId, revision: model.revision, editing: true, design: current.design, offset: 3, index: 0 }
  const low = s.design.startStationMm + (s.design.tie?.setbackMm ?? 0)
  const length = Math.min(25000, s.end - low)
  const station = Math.max(low, Math.min(s.stationMm, s.end - length))
  const start = at(s, station, 3), end = at(s, station + length, 3)
  const invert = Math.min(start.rimMm, end.rimMm) - 1400
  const baseName = s.design.name.slice(0, 60) + ' drainage'
  const names = new Set(s.networks.map(n => n.name.toLowerCase()))
  let name = baseName
  for (let i = 2; names.has(name.toLowerCase()); i++) name = baseName + ' ' + i
  return { id: newId('network'), levelId, revision: model.revision, editing: false, offset: 3, index: 0,
    design: { name, service: 'storm', material: 'concrete', diameterMm: 300, minCoverMm: 900, flowLps: 10,
      nodes: [{ ...start, name: 'G1', invertMm: invert }, { ...end, name: 'OUT1', invertMm: invert - length * .01 }] } }
}

function Draft({ s, draft, save, disabled }: {
  s: CivilSession, draft: NetworkDraft, save: () => void, disabled: boolean
}) {
  const { design: d, index } = draft
  const n = d.nodes[index]
  if (!n) return null
  function patch(c: Partial<NetworkDesign>, props: Partial<NetworkDraft> = {}) {
    s.reset()
    s.setNetworkDraft({ ...draft, design: { ...d, ...c }, ...props })
  }
  function update(change: Partial<NetworkNode>) {
    patch({ nodes: d.nodes.map((p, i) => i === index ? { ...p, ...change } : p) })
  }
  function place(append: boolean) {
    if (!n) return
    try {
      const point = at(s, s.stationMm, draft.offset)
      const invertMm = point.rimMm - (n.rimMm - n.invertMm)
      if (!append) return update({ ...point, invertMm })
      let count = d.nodes.length + 1
      while (d.nodes.some(p => p.name === 'N' + count)) count++
      const points = [...d.nodes]
      const last = points.at(-1)
      if (last && d.service === 'storm' && last.name === 'OUT1' && !points.some(p => p.name === 'MH' + count)) {
        points.splice(-1, 1, { ...last, name: 'MH' + count })
        patch({ nodes: [...points, { ...point, invertMm, name: 'OUT1' }] }, { index: d.nodes.length })
      } else patch({ nodes: [...points, { ...point, invertMm, name: 'N' + count }] }, { index: d.nodes.length })
    } catch (e) { s.fail(reason(e)) }
  }
  const liquid = d.service !== 'electric' && d.service !== 'telecom' && d.service !== 'gas'
  const valid = networkDesignSchema.safeParse(d).success
  return <>
    <div className={pair}>
      <Button size="sm" disabled={disabled || !valid} onClick={save}><Check /> Save network</Button>
      <Button size="sm" variant="outline" onClick={() => { s.setNetworkDraft(null); s.reset() }}>Cancel draft</Button>
    </div>
    <Label className="grid gap-1 text-xs">Network name<Input className={cell} maxLength={80} value={d.name} onChange={e => patch({ name: e.target.value })} /></Label>
    <div className={pair}>
      <Label className="grid gap-1 text-xs">Service
        <NativeSelect className={cell} value={d.service} onChange={e => {
          const service = e.target.value as NetworkDesign['service']
          const dry = service === 'electric' || service === 'telecom' || service === 'gas'
          patch({ service, material: service === 'storm' ? 'concrete' : service === 'sanitary' ? 'pvc' : 'hdpe', flowLps: dry ? 0 : d.flowLps })
        }}>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</NativeSelect>
      </Label>
      <Label className="grid gap-1 text-xs">Pipe material
        <NativeSelect className={cell} value={d.material} onChange={e => patch({ material: e.target.value as NetworkDesign['material'] })}>
          {Object.entries(materials).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </NativeSelect>
      </Label>
      <Measure title="Bore (mm)" value={d.diameterMm} commit={diameterMm => patch({ diameterMm })} reject={s.fail} />
      <Measure title="Min cover (m)" value={(d.minCoverMm ?? 0) / 1000} commit={v => patch({ minCoverMm: v * 1000 })} reject={s.fail} />
      {liquid && <Measure title="Flow (L/s)" value={d.flowLps ?? 0} commit={flowLps => patch({ flowLps })} reject={s.fail} />}
    </div>
    <div className={group}>
      <strong>Structure positions · local grid</strong>
      <NativeSelect className={cell} aria-label="Network structure" value={index} onChange={e => patch({}, { index: Number(e.target.value) })}>
        {d.nodes.map((p, i) => <option key={i} value={i}>{i + 1} · {p.name}{d.service !== 'storm' ? '' : i === 0 ? ' · Inlet' : i === d.nodes.length - 1 ? ' · Outfall' : ' · Manhole'}</option>)}
      </NativeSelect>
      <Input aria-label="Structure name" className={cell} maxLength={80} value={n.name} onChange={e => update({ name: e.target.value })} />
      <div className={pair}>
        <Measure title="Easting (m)" value={n.xMm / 1000} commit={v => update({ xMm: v * 1000 })} reject={s.fail} />
        <Measure title="Northing (m)" value={n.yMm / 1000} commit={v => update({ yMm: v * 1000 })} reject={s.fail} />
        <Measure title="Rim (m)" value={n.rimMm / 1000} commit={v => update({ rimMm: v * 1000 })} reject={s.fail} />
        <Measure title="Invert (m)" value={n.invertMm / 1000} commit={v => update({ invertMm: v * 1000 })} reject={s.fail} />
        <Measure title="Crown cover (m)" value={(n.rimMm - n.invertMm - d.diameterMm) / 1000} commit={v => update({ invertMm: n.rimMm - d.diameterMm - v * 1000 })} reject={s.fail} />
        <Measure title="Node offset (m)" value={draft.offset} commit={offset => patch({}, { offset })} reject={s.fail} />
      </div>
      <FieldHint>Ch. {metres(s.stationMm)} m · left positive. Position uses the current section and preserves cover. Crossfall continues beyond the road. Nodes stay fixed after placement.</FieldHint>
      <div className={pair}>
        <Button size="sm" variant="outline" onClick={() => place(false)}>Move to Ch.</Button>
        <Button size="sm" variant="outline" disabled={d.nodes.length >= 100} onClick={() => place(true)}>Append at Ch.</Button>
      </div>
      {draft.editing && <FieldHint>Trim only the final node to preserve object IDs.</FieldHint>}
      <Button size="sm" variant="ghost" disabled={d.nodes.length < 3 || (draft.editing && index !== d.nodes.length - 1)} onClick={() =>
        patch({ nodes: d.nodes.filter((_, i) => i !== index) }, { index: Math.min(index, d.nodes.length - 2) })}><Trash2 /> Remove node</Button>
    </div>
    <NetworkResults draft={d} />
  </>
}

export function NetworkDesigner({ s, services, model }: Props) {
  const { networks, network, selectNetwork, networkIssue } = s
  const [removal, setRemoval] = useState<{ id: string, name: string, revision: number } | null>(null)
  const [waiting, setWaiting] = useState<{ id: string, version: number, remove: boolean } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const draft = s.networkDraft
  const saveBlock = networkIssue || s.blocked || (s.saving || waiting ? 'Wait for the model to finish saving.' :
    s.dirty ? 'Apply or discard the road edits before saving a network.' : '')
  const locked = !!saveBlock
  const { notify, fail, setNetworkDraft } = s
  useEffect(() => {
    if (!waiting || networkIssue) return
    const saved = networks.find(n => n.id === waiting.id)
    if (waiting.remove ? !saved : saved && saved.version > waiting.version) {
      selectNetwork(saved?.id ?? '')
      setNetworkDraft(null)
      notify(saved ? 'Network saved' : 'Network removed')
      setWaiting(null)
      return
    }
    const timer = window.setTimeout(() => { setWaiting(null); fail('Network change unconfirmed. Check the saved model before retrying.') }, 12000)
    return () => window.clearTimeout(timer)
  }, [waiting, networks, fail, notify, setNetworkDraft, selectNetwork, networkIssue])
  function open(saved?: NetworkSummary) {
    try { s.reset(); s.setNetworkDraft(create(s, model, saved)) }
    catch (e) { s.fail(reason(e)) }
  }
  function commit(remove = false) {
    const current = draft ?? (network?.design ? create(s, model, network) : null)
    if (!current || locked) return
    if (!remove && networks.some(n => n.id !== current.id && n.name.toLowerCase() === current.design.name.trim().toLowerCase())) {
      s.fail('Use a unique network name for exchange.')
      return
    }
    if (remove && (removal?.id !== current.id || removal.revision !== current.revision)) return
    try {
      const command = networkCommand(current.id, current.levelId, remove ? null : current.design, current.editing ? current.revision : undefined)
      const refusal = services.submit(command, remove ? 'Remove network' : 'Save network')
      if (refusal) throw new Error(refusal)
      s.reset()
      setWaiting({ id: current.id, version: model.elements[current.id]?.version ?? -1, remove })
    } catch (e) { s.fail(reason(e)) }
  }
  async function load(input: File) {
    try {
      if (input.size > 5000000) throw new Error('Choose a pipe network LandXML file under 5 MB.')
      const landXml = await input.text()
      const parsed = networksFromLandXml(landXml)
      const design = parsed.networks[0]
      if (!design || parsed.networks.length !== 1) throw new Error('Select one network per file, or use Browse XML in Exchange.')
      if (!s.levelId) throw new Error('Choose a level first.')
      s.reset()
      s.setNetworkDraft({ id: newId('network'), levelId: s.levelId, revision: model.revision, editing: false, design, offset: 3, index: 0 })
      s.notify('Imported a local draft. Check levels before saving.')
    } catch (e) { s.fail(reason(e)) }
  }
  function exportNetwork() {
    if (!network) return
    try {
      const xml = designsLandXml([], { networks: [network], projectName: model.modelId })
      download('network-local.xml', 'application/xml', xml)
    } catch (e) { s.fail(reason(e)) }
  }
  const stale = !!draft?.editing && draft.revision !== model.revision
  return <>
    {networkIssue && <Alert variant="destructive" className="text-xs">{networkIssue}</Alert>}
    {removal && <CivilConfirmation title={'Remove ' + removal.name + '?'}
      description={removal.revision === model.revision ? 'This also removes all pipe runs and structures in this network.' :
        'The model changed. Cancel and review the current network before removing it.'}
      confirmLabel="Remove network" destructive disabled={locked || removal.revision !== model.revision || removal.id !== network?.id || !!draft}
      onCancel={() => setRemoval(null)} onConfirm={() => { setRemoval(null); commit(true) }} />}
    {s.dirty && <FieldHint>Apply or discard the road edits before saving a network.</FieldHint>}
    {stale && <FieldHint>The model changed. Cancel the draft and reopen the saved network.</FieldHint>}
    {waiting && <strong>Waiting for the model…</strong>}
    {draft ? <Draft s={s} draft={draft} disabled={locked || stale} save={() => commit()} /> : <>
      <HighwayDrainage key={model.modelId + '/' + model.revision} s={s} model={model} services={services} saveBlock={saveBlock} />
      <div className={pair}>
        <Button size="sm" onClick={() => open()} disabled={locked || !s.report}><Plus /> New network</Button>
        <Button size="sm" variant="outline" onClick={() => file.current?.click()} disabled={locked}><FileUp /> Pipe XML</Button>
      </div>
      <Input hidden className="hidden" ref={file} aria-label="Pipe network XML" type="file" accept=".xml,.landxml" onChange={e => {
        const f = e.target.files?.[0]
        if (f) void load(f)
        e.target.value = ''
      }} />
      <FieldHint>Design a connected pipe or duct run at the selected road chainage. Pipe XML uses the local grid. For shared coordinates use Browse XML in Exchange.</FieldHint>
      {network && <>
        <NativeSelect className={cell} aria-label="Saved networks" value={network.id} onChange={e => selectNetwork(e.target.value)}>
          {networks.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
        </NativeSelect>
        <strong>{serviceLabel(network.serviceKind)} · {network.nodes.length} nodes</strong>
        {network.design && <span>{network.design.diameterMm} mm · {materials[network.design.material]} · min. cover {metres(network.design.minCoverMm ?? 0)} m</span>}
        {network.design ? <div className={pair}>
          <Button size="sm" variant="outline" disabled={locked} onClick={() => open(network)}><Pencil /> Edit network</Button>
          <Button size="sm" variant="ghost" disabled={locked} onClick={() => setRemoval({ id: network.id, name: network.name, revision: model.revision })}><Trash2 /> Remove network</Button>
        </div> : <FieldHint>Edit imported or branched systems in the BIM model.</FieldHint>}
        <ClearanceReview s={s} model={model} networks={networks} selected={network} />
        <NetworkResults network={network} />
        <Button size="sm" variant="outline" onClick={exportNetwork}><Download /> Network LandXML · local</Button>
      </>}
    </>}
  </>
}

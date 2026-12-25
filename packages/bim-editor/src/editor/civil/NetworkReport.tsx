// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, FieldHint } from '@permitzip/bim-ui'
import type { NetworkDesign, NetworkSummary } from '@permitzip/bim-pack-civil/ui'
import { networkServices, previewNetwork } from '@permitzip/bim-pack-civil/ui'
import { Download } from 'lucide-react'
import { download } from './CivilTools'
import { metres, reason } from './civil-session'

export const services = {
  storm: 'Storm drainage', sanitary: 'Foul sewer', water: 'Potable water', fire_water: 'Fire water',
  gas: 'Gas', electric: 'Electric duct', telecom: 'Telecom duct',
}
export const materials = { concrete: 'Concrete', hdpe: 'HDPE', pvc: 'PVC', ductile: 'Ductile iron' }
export function serviceLabel(kind: string) {
  const key = Object.keys(services).find(k => networkServices[k as keyof typeof networkServices] === kind)
  return key ? services[key as keyof typeof services] : kind
}
export const pair = 'grid min-w-0 grid-cols-2 gap-2'
export const group = 'grid min-w-0 gap-2 border-t border-(--mutiny-border) pt-3'
export const cell = 'h-8 min-w-0 text-xs'
const show = (v?: number) => v === undefined ? '—' : metres(v)
const fmt = (v?: number) => v === undefined ? '—' : v.toFixed(2)
const csv = (text: string) => '"' + text.replace(/^[=+@-]/u, s => "'" + s).replaceAll('"', '""') + '"'

function schedule(n: NetworkSummary) {
  const header = 'Network ID,Service,Pipe ID,Name,From ID,To ID,From E (m),From N (m),From invert (m),To E (m),To N (m),To invert (m),Diameter (mm),Material,Length 3D (m),Fall (%),Capacity (L/s),Velocity (m/s),Friction loss (m)'
  const rows = n.pipes.map(p => [csv(n.id), csv(n.serviceKind), csv(p.id), csv(p.name), csv(p.startId ?? ''), csv(p.endId ?? ''),
    metres(p.start.x), metres(p.start.y), p.startInvertMm === undefined ? '' : metres(p.startInvertMm),
    metres(p.end.x), metres(p.end.y), p.endInvertMm === undefined ? '' : metres(p.endInvertMm),
    p.diameterMm, csv(p.material), metres(p.lengthMm), p.gradientPct, p.capacityLps, p.velocityMps, p.frictionLossM].join(','))
  download('network.csv', 'text/csv;charset=utf-8', [header, ...rows].join('\r\n'))
}

function preview(design: NetworkDesign) {
  try { return { result: previewNetwork(design), error: '' } }
  catch (e) { return { error: reason(e), result: undefined } }
}

export function NetworkResults({ network, draft }: {network?: NetworkSummary, draft?: NetworkDesign}) {
  const design = draft ?? network?.design
  const check = design ? preview(design) : undefined
  const pipes = check?.result?.pipes ?? network?.pipes
  const water = design?.service === 'water' || design?.service === 'fire_water'
  const gravity = design?.service === 'sanitary' || design?.service === 'storm' || pipes?.some(p => p.capacityLps !== undefined)
  if (check?.error) return <Alert variant="destructive" className="text-xs">{check.error}</Alert>
  if (!pipes) return null
  return <div className={group}>
    <div className="flex items-center justify-between"><strong>{pipes.length} runs · {metres(pipes.reduce((sum, p) => sum + p.lengthMm, 0))} m</strong>
      {network && <Button size="sm" variant="outline" onClick={() => schedule(network)}><Download /> Pipe CSV</Button>}</div>
    <table className="w-full text-right text-[11px] tabular-nums">
      <thead><tr><th className="text-left">Run</th><th>3D m</th><th>Fall %</th>
        {gravity && <th>L/s</th>}{water && <th>Loss m</th>}{(gravity || water) && <th>m/s</th>}</tr></thead>
      <tbody>{pipes.map((p, i) => <tr key={i} className="border-t border-(--mutiny-border)">
        <td title={p.name} className="max-w-20 truncate py-1.5 text-left">{p.name}</td>
        <td>{metres(p.lengthMm)}</td><td>{fmt(p.gradientPct)}</td>
        {gravity && <td>{fmt(p.capacityLps)}</td>}{water && <td>{fmt(p.frictionLossM)}</td>}{(gravity || water) && <td>{fmt(p.velocityMps)}</td>}
      </tr>)}</tbody>
    </table>
    {gravity && <FieldHint>Manning full-bore capacity and velocity at nominal diameter. Positive fall runs from first to last.</FieldHint>}
    {water && <FieldHint>Hazen–Williams friction loss at design flow, excluding local losses and static head.</FieldHint>}
    {check?.result?.findings.map((v, i) => <span key={i} className="text-(--mutiny-danger)">{v}</span>)}
    {network && <>
      <strong>Node levels · metres</strong>
      <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">ID</th><th>Rim</th><th>Invert</th><th>Cover</th></tr></thead>
        <tbody>{network.nodes.map(n => <tr key={n.id} className="border-t border-(--mutiny-border)">
          <td className="max-w-24 truncate py-1.5 text-left" title={n.id}>{n.name}</td><td>{show(n.rimMm)}</td><td>{show(n.invertMm)}</td>
          <td>{show(n.rimMm !== undefined && n.invertMm !== undefined && design ? n.rimMm - n.invertMm - design.diameterMm : undefined)}</td>
        </tr>)}</tbody>
      </table>
    </>}
    {design && <FieldHint>Cover uses the nominal crown at each node. Check wall thickness and intermediate ground separately.</FieldHint>}
  </div>
}

// SPDX-License-Identifier: Apache-2.0
import type { AssemblyDefinition, CivilComponent } from '@permitzip/bim-pack-civil/ui'

const tokens = { kerb: 'warning', slab: 'viewer-axis-y', post: 'danger', panel: 'viewer-axis-z', marking: 'selection' }
export const partColour = (kind: CivilComponent['kind']) => 'var(--mutiny-' + tokens[kind] + ')'
export const partBorder = {
  kerb: 'border-l-(--mutiny-warning)', slab: 'border-l-(--mutiny-viewer-axis-y)',
  post: 'border-l-(--mutiny-danger)', panel: 'border-l-(--mutiny-viewer-axis-z)', marking: 'border-l-(--mutiny-selection)',
} satisfies Record<CivilComponent['kind'], string>
export const assemblyRange = (d: AssemblyDefinition) => ({
  start: Math.min(0, ...d.components.map(c => c.fromMm)),
  end: Math.max(0, ...d.components.map(c => c.toMm)),
})

/** Schematic plan before a design has been picked. The placed representation
 * comes from the actual corridor, including widening and variable crossfall. */
export function AssemblyPreview({ definition, className, selected }: {
  definition: AssemblyDefinition, className?: string, selected?: string
}) {
  const half = 3500
  const bounds = assemblyRange(definition)
  const rectangles = definition.components.map(c => {
    const span = c.anchor === 'span'
    const inner = span ? -half : c.kind === 'kerb' ? half : c.offsetMm +
      (c.anchor === 'back' ? half + 150 : c.anchor === 'edge' ? half : 0)
    const outer = span ? half : inner + (c.kind === 'kerb' ? 150 : c.widthMm)
    return { c, y1: c.side === 'near' ? outer : -inner, y2: c.side === 'near' ? inner : -outer }
  })
  const north = Math.max(half + 700, ...rectangles.map(r => r.y1))
  const south = Math.min(-half - 700, ...rectangles.map(r => r.y2))
  const scale = Math.min(272 / Math.max(1, bounds.end - bounds.start), 80 / (north - south))
  const x = (n: number) => 150 + (n - (bounds.start + bounds.end) / 2) * scale
  const y = (n: number) => 50 - (n - (north + south) / 2) * scale
  return <svg className={className} role="img" aria-label={definition.name + ' · schematic plan, 7 m carriageway'} viewBox="0 0 300 100">
    <rect width="300" y={y(half)} height={2 * half * scale} fill="var(--mutiny-muted)" fillOpacity=".12" />
    <path d={'M0,' + y(half) + 'H300M0,' + y(-half) + 'H300'} stroke="var(--mutiny-muted)" strokeWidth="1.2" />
    <path d={'M0,' + y(0) + 'H300'} stroke="var(--mutiny-muted)" strokeDasharray="10 7" />
    {rectangles.map(({ c, y1, y2 }) => <rect key={c.id} x={x(c.fromMm)} y={y(y1)}
      width={Math.max(1.4, (c.toMm - c.fromMm) * scale)} height={Math.max(1.4, (y1 - y2) * scale)}
      stroke={selected === c.id ? 'currentColor' : partColour(c.kind)}
      strokeWidth={selected === c.id ? 2 : .8} fill={partColour(c.kind)}
      fillOpacity={selected && selected !== c.id ? .2 : c.kind === 'slab' ? .45 : .9}>
      <title>{c.name} · {c.material}</title>
    </rect>)}
    <path d={'M' + x(0) + ',6V94'} stroke="currentColor" strokeDasharray="3 3" opacity=".7" />
    <path d={'M' + x(0) + ',10l-4,-7h8Z'} fill="currentColor" />
  </svg>
}

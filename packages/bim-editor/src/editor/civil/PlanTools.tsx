// SPDX-License-Identifier: Apache-2.0
import { Focus, Hand, Magnet, Maximize, Minus, MousePointer2, PencilLine, Plus, SquareSplitHorizontal, StretchHorizontal } from 'lucide-react'
import { Button, NativeSelect } from '@permitzip/bim-ui'
import type { PlanTool } from './plan-view'

const tools = [
  ['Select', MousePointer2, 'Pick a chainage or drag a point'],
  ['Draw', PencilLine, 'Redraw the active alignment from a new starting point'],
  ['Extend', StretchHorizontal, 'Continue the active alignment with straight elements'],
  ['Split', SquareSplitHorizontal, 'Insert a point on an existing line or arc'],
  ['Pan', Hand, 'Drag the plan without changing the design'],
] as const

export function PlanTools({ tool, pick, width, snap, setSnap, fitAll, fitOne, zoom }: {
  tool: PlanTool; pick: (value: PlanTool) => void; width: number; snap: string; setSnap: (s: string) => void
  fitAll: () => void; fitOne: () => void; zoom: (factor: number) => void
}) {
  return <div aria-label="Plan tools" role="toolbar" className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-(--mutiny-border) bg-(--mutiny-panel) px-1 py-0.5">
    {tools.map(([name, Icon, hint]) => {
      const caption = width >= 675 || (width >= 517 && name !== 'Pan' && name !== 'Select')
      return <Button key={name} size={caption ? 'sm' : 'icon-sm'} title={name + ' · ' + hint} aria-label={name + ' in plan'}
        variant={tool === name ? 'default' : 'ghost'} aria-pressed={tool === name} onClick={() => pick(tool === name ? 'Select' : name)}
        className={caption ? 'gap-1 px-1.5 text-xs' : ''}>
        <Icon />{caption && name}
      </Button>
    })}
    <div className="mx-1 h-5 w-px shrink-0 bg-(--mutiny-border)" />
    {width > 548 && <Magnet className="size-3.5 shrink-0 text-(--mutiny-muted)" />}
    <NativeSelect className="ml-0.5 h-6 w-auto shrink-0 border-none bg-(--mutiny-field) px-1 text-xs"
      title="Snap when drawing or moving points" aria-label="Plan snap" value={snap} onChange={e => setSnap(e.target.value)}>
      <option value="nodes">Vertices</option>
      <option value="1">Free</option>
      <option value="100">0.1 m</option>
      <option value="1000">1 m</option>
      <option value="5000">5 m</option>
    </NativeSelect>
    <div className="ml-auto flex items-center">
      <Button size="icon-sm" title="Zoom out" aria-label="Zoom out in plan" variant="ghost" onClick={() => zoom(1 / 1.5)}><Minus /></Button>
      <Button size="icon-sm" title="Zoom in" aria-label="Zoom in to plan" variant="ghost" onClick={() => zoom(1.5)}><Plus /></Button>
      <Button size="icon-sm" title="Fit alignment" aria-label="Fit alignment" variant="ghost" onClick={fitOne}><Focus /></Button>
      <Button size="icon-sm" title="Fit project" aria-label="Fit project" variant="ghost" onClick={fitAll}><Maximize /></Button>
    </div>
  </div>
}

export function planHint(tool: PlanTool, anchor: boolean) {
  switch (tool) {
    case 'Draw': return anchor ? 'Set second point · resets intermediate PVIs, widths and section direction' : 'Pick start to redraw this alignment · Esc cancels'
    case 'Extend': return 'Pick next point · Esc finishes'
    case 'Split': return 'Pick a line or arc to insert a point'
    case 'Pan': return 'Drag to pan · scroll to zoom'
    case 'Select': return 'Drag a point or pick a chainage'
  }
}

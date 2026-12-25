// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { Button, Card, FieldHint } from '@permitzip/bim-ui'
import type { Vec2 } from '@permitzip/bim-kernel'
import type { WorkflowServices } from '../contributions/types'
import type { Rows } from './corridor-draft'

export function CorridorPick({ services, finish }: {
  services: Pick<WorkflowServices, 'pickPlanPointAt' | 'planPointOnScreen'>
  finish: (rows?: Rows) => void
}) {
  const [points, setPoints] = useState<Vec2[]>([])
  const [aim, setAim] = useState<Vec2 | null>(null)
  const [warning, setWarning] = useState('')
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        finish()
      }
    }
    window.addEventListener('keydown', cancel, true)
    return () => window.removeEventListener('keydown', cancel, true)
  }, [finish])

  const project = services.planPointOnScreen
  const screen = project ? points.flatMap(p => project(p) ?? []) : []
  const line = (aim ? [...screen, aim] : screen).map(p => `${p.x},${p.y}`).join(' ')
  return <>
    <div className="absolute inset-0 z-10 cursor-crosshair touch-none" data-testid="civil-corridor-pick"
      onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect()
        setAim({ x: e.clientX - box.left, y: e.clientY - box.top })
      }}
      onPointerLeave={() => setAim(null)}
      onPointerDown={e => {
        if (e.button !== 0) return
        const at = services.pickPlanPointAt(e.clientX, e.clientY)
        if (!at) return setWarning('Pick a point inside the live plan.')
        if (points.length >= 500) return setWarning('A maximum of 500 points can be drawn.')
        const p = { x: Math.round(at.x), y: Math.round(at.y) }
        const last = points.at(-1)
        if (last?.x === p.x && last.y === p.y) return
        setPoints([...points, p])
        setWarning('')
      }}>
      <svg width="100%" height="100%" aria-hidden>
        <polyline points={line} fill="none" stroke="var(--mutiny-selection)" strokeWidth={2} />
        {screen.map((p, index) => <circle key={index} cx={p.x} cy={p.y} r={4} fill="var(--mutiny-selection)" stroke="var(--mutiny-panel)" />)}
      </svg>
    </div>
    <Card className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 flex-row flex-wrap items-center gap-2 p-2 shadow-lg">
      <FieldHint>{warning || `Pick the centreline · ${points.length} points`}</FieldHint>
      <Button variant="outline" disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}>Undo point</Button>
      <Button variant="ghost" onClick={() => finish()}>Cancel</Button>
      <Button disabled={points.length < 2} onClick={() => finish(points.map(p => [String(p.x / 1000), String(p.y / 1000), '0']))}>Use alignment</Button>
    </Card>
  </>
}

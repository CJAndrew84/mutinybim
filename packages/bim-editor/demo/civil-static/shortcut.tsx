// SPDX-License-Identifier: Apache-2.0
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { Construction } from 'lucide-react'
import { Button } from '@permitzip/bim-ui'
import type { CivilAction, CivilRibbon } from '../../src/editor/civil/civil-tab'
import type { WorkflowHostProps, WorkflowView } from '../../src/editor/contributions/types'
import { usePublishWorkflow as publish } from '../../src/editor/contributions/host-slots'

/** Share the Civil workflow's own command and current edit restrictions with the static page toolbar. */
let current: CivilAction | null = null
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify(value: CivilAction | null) {
  current = value
  for (const listener of listeners) listener()
}

export function usePublishWorkflow(outlet: WorkflowHostProps['outlet'], value: WorkflowView & { data: { ribbon: CivilRibbon } }) {
  publish(outlet, value)
  const action = value.data.ribbon.corridor
  useLayoutEffect(() => {
    notify(action)
    return () => notify(null)
  }, [action])
}

export function CorridorShortcut() {
  const action = useSyncExternalStore(subscribe, () => current)
  return <Button size="sm" disabled={!action || !!action.blocked} title={action?.blocked ?? 'Open the Civil corridor editor'} onClick={action?.run}>
    <Construction /> Corridor
  </Button>
}

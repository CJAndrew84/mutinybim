// SPDX-License-Identifier: Apache-2.0
import type { WorkflowDocument } from './types'

/** The focused document owns draft shortcuts. Leave field undo, popovers,
 * command search, rail toggles and focus mode to the shared controls. */
export function documentKey(event: KeyboardEvent, doc: WorkflowDocument, editing: boolean): 'model-history' | undefined {
  if (event.defaultPrevented || event.altKey) return
  const target = event.target
  if (target instanceof Element && target.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')) return
  const key = event.key.toLowerCase()
  const mod = event.metaKey || event.ctrlKey
  if (mod && key === 's') {
    event.preventDefault()
    if (editing && target instanceof HTMLElement) {
      target.blur()
      // Blur commits the final field value. Read the outlet's current action after that render.
      window.requestAnimationFrame(() => doc.apply())
    } else doc.apply()
    return
  }
  if (editing) return
  if (mod && (key === 'z' || key === 'y')) {
    if (!doc.history) return 'model-history'
    event.preventDefault()
    if (key === 'y' || event.shiftKey) doc.history.redo()
    else doc.history.undo()
  }
  if (!mod && !event.shiftKey && (key === 'escape' || key === 'f')) {
    event.preventDefault()
    if (key === 'f') doc.fit()
    else doc.select()
  }
  return undefined
}

/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { documentKey } from '../src/editor/contributions/document-keys'
import type { WorkflowDocument } from '../src/editor/contributions/types'

function workflow() {
  return {
    id: 'design', label: 'Design', title: 'Road', tab: 'civil', active: true, dirty: true, inspectorRequest: 0,
    activate: jest.fn(), suspend: jest.fn(), close: jest.fn(), apply: jest.fn(), fit: jest.fn(), select: jest.fn(),
    history: { undoLabel: 'point', redoLabel: 'point', undo: jest.fn(), redo: jest.fn() },
  }
}

function press(doc: WorkflowDocument, key: string, options: KeyboardEventInit = {}, target: HTMLElement = document.body) {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...options })
  target.addEventListener('keydown', e => documentKey(e, doc, target instanceof HTMLInputElement), { once: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

it('uses draft undo and redo until model history is available again', () => {
  const doc = workflow()
  expect(press(doc, 'z', { ctrlKey: true })).toBe(true)
  expect(press(doc, 'Z', { metaKey: true, shiftKey: true })).toBe(true)
  expect(press(doc, 'y', { ctrlKey: true })).toBe(true)
  expect(doc.history.undo).toHaveBeenCalledTimes(1)
  expect(doc.history.redo).toHaveBeenCalledTimes(2)
  const { history, ...clean } = doc
  expect(press(clean, 'z', { ctrlKey: true })).toBe(false)
  expect(history.undo).toHaveBeenCalledTimes(1)
})

it('fits and selects within the active view, leaving native shortcuts, inputs and dialogs alone', () => {
  const doc = workflow()
  expect(press(doc, 'f')).toBe(true)
  expect(press(doc, 'Escape')).toBe(true)
  for (const key of ['/', '[', ']', 'F9']) expect(press(doc, key)).toBe(false)
  const input = document.createElement('input')
  expect(press(doc, 'f', {}, input)).toBe(false)
  expect(press(doc, 'z', { ctrlKey: true }, input)).toBe(false)
  const modal = document.createElement('div')
  modal.setAttribute('role', 'alertdialog')
  expect(press(doc, 'Escape', {}, modal)).toBe(false)
  expect(press(doc, 's', { ctrlKey: true }, modal)).toBe(false)
  expect(doc.select).toHaveBeenCalledTimes(1)
  expect(doc.fit).toHaveBeenCalledTimes(1)
  expect(doc.apply).not.toHaveBeenCalled()
})

it('applies the value committed by blur when saving from a field', () => {
  const doc = workflow()
  const input = document.body.appendChild(document.createElement('input'))
  const committed = jest.fn()
  input.onblur = () => { doc.apply = committed }
  input.focus()
  const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 1 })
  try {
    expect(press(doc, 's', { ctrlKey: true }, input)).toBe(true)
    expect(committed).toHaveBeenCalledTimes(1)
  } finally {
    frame.mockRestore()
    input.remove()
  }
})

/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import { existingStudy } from '@permitzip/bim-pack-civil/ui'
import { ChamberTreatmentEditor } from '../src/editor/civil/ChamberTreatment'
import { millLaneDrainage } from '../src/editor/civil/mill-lane-drainage'
import { inPlace, removalRows, removalSchedule } from '../src/editor/civil/drainage-removals'

test('separates partial and complete removals, keeps a retained chamber out of the works schedule', () => {
  const rows = removalRows({ ...existingStudy(millLaneDrainage), chamberTreatments: [
    { id: 'SW-M-MH03', method: 'Concrete', cutLevel: 100.6, surface: 'Tarmac', note: '=test' },
    { id: 'SW-R-GY01', method: 'Backfill', surface: 'Footway' },
    { id: 'SW-R-GY02', method: 'Excavate', surface: 'Verge' },
    { id: 'SW-N-MH01', method: 'Concrete', surface: 'Unused' },
  ] }, ['SW-M-MH03', 'SW-M-P01', 'SW-R-GY02', 'SW-R-GY01', 'SW-M-P01'], ['SW-S-P02'])
  expect(rows).toHaveLength(5)
  expect(rows.filter(inPlace).map(r => r.id).sort()).toEqual(['SW-M-MH03', 'SW-R-GY01', 'SW-S-P02'])
  const csv = removalSchedule(rows)
  expect(csv).toContain('0.406846')
  expect(csv).toContain('Tarmac')
  expect(csv).toContain("'=test")
  expect(csv).toContain('Abandon in place')
  expect(csv).not.toContain('Unused')
})

test('cut levels must be inside the chamber and cannot leak into full excavation', () => {
  const node = millLaneDrainage.nodes.find(n => n.id === 'SW-M-MH03')
  if (!node) throw Error('Expected an existing chamber')
  const change = jest.fn()
  render(<ChamberTreatmentEditor node={node} change={change} />)
  fireEvent.click(screen.getByText(/Chamber treatment ·/))
  const method = screen.getByLabelText('Chamber treatment method')
  fireEvent.change(method, { target: { value: 'Concrete' } })
  const cut = screen.getByLabelText('Cut level (m)')
  fireEvent.change(cut, { target: { value: String(node.rim) } })
  const set = screen.getByText('Set treatment')
  expect(set).toBeDisabled()
  fireEvent.change(cut, { target: { value: '100.6' } })
  fireEvent.blur(cut)
  expect(change).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Tarmac'))
  fireEvent.click(set)
  expect(change).toHaveBeenLastCalledWith({ id: node.id, method: 'Concrete', cutLevel: 100.6, surface: 'Tarmac' })
  fireEvent.change(method, { target: { value: 'Excavate' } })
  fireEvent.click(set)
  expect(change).toHaveBeenLastCalledWith({ id: node.id, method: 'Excavate', surface: 'Tarmac' })
})

/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { buildCorridor, corridorWidthsAt, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { TemplateDesigner } from '../src/editor/civil/TemplateDesigner'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

function inspector() {
  const seek = jest.fn()
  const initial = toDesign(toDraft())
  let result = initial
  function Host() {
    const [design, update] = useState(initial)
    function change(patch: Partial<CorridorDesign>) {
      result = { ...design, ...patch }
      update(result)
    }
    return <TemplateDesigner design={design} change={change} stationMm={20000} seek={seek} />
  }
  render(<MutinyThemeProvider colorScheme="dark"><Host /></MutinyThemeProvider>)
  function edit(name: string, value: string) {
    const input = screen.getByLabelText(name)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  return { seek, edit, design: () => result }
}

it('propagates signed crossfall edits outboard and preserves the opposite side', () => {
  const { edit, design } = inspector()
  fireEvent.change(screen.getByLabelText('Apply typical section'), { target: { value: 'Road · 6 m with verges' } })
  edit('Crossfall (%) 4', '-2')
  expect(design().template.map(p => p.deltaMm)).toEqual([-135, -75, 0, -60, -120])
  edit('Crossfall (%) 1', '3')
  expect(design().template[0]?.deltaMm).toBeCloseTo(-30, 8)
  fireEvent.click(screen.getByLabelText('Insert point inside 4'))
  expect(design().template[3]).toEqual({ offsetMm: 1500, deltaMm: -30 })
  fireEvent.click(screen.getByLabelText('Remove template point 4'))
  expect(design().template).toHaveLength(5)
  edit('Offset (m) 2', '0')
  expect(screen.getByRole('alert')).toHaveTextContent('distinct offsets')
  expect(design().template[1]?.offsetMm).toBe(-3000)
})

it('uses local chainage, linear width interpolation and the actual depth to rebuild pavement', () => {
  const { edit, design, seek } = inspector()
  fireEvent.click(screen.getByText('Create taper'))
  expect(design().widths?.map(w => w.stationMm)).toEqual([0, 20000, 60000])
  edit('Left width control (m) 2', '4.15')
  expect(seek).toHaveBeenCalledWith(20000)
  expect(corridorWidthsAt(design(), 30000)).toEqual({ stationMm: 30000, leftMm: 4025, rightMm: 3650 })
  edit('Depth (m)', '0.475')
  edit('Interval (m)', '10')
  expect(buildCorridor(design()).volumeM3).toBeCloseTo((60 * 7.3 + 60 * 0.5 / 2) * 0.475, 8)
  expect(buildCorridor(design()).sections).toHaveLength(7)
  fireEvent.click(screen.getByText('Use template'))
  expect(design().widths).toBeUndefined()
  fireEvent.change(screen.getByLabelText('Section cuts'), { target: { value: 'fixed' } })
  expect(design().sectionDirectionDeg).toBe(90)
  fireEvent.change(screen.getByLabelText('Section cuts'), { target: { value: 'normal' } })
  expect(design().sectionDirectionDeg).toBeUndefined()
})

it('queries nominal half widths before any mitre extension', () => {
  const simple = toDesign(toDraft())
  const corner = { ...simple, alignment: [...simple.alignment, { xMm: 60000, yMm: 12000 }] }
  expect(corridorWidthsAt(corner, 60000).leftMm).toBe(3650)
  expect(() => corridorWidthsAt(corner, 90000)).toThrow(/outside/)
})

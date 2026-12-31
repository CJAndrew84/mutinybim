/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { horizontalElements, updateAlignment, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { HorizontalDesigner } from '../src/editor/civil/HorizontalDesigner'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

function harness(mode: 'dark' | 'light') {
  const initial = toDesign(toDraft())
  const seek = jest.fn()
  let current = initial
  const commit = jest.fn((next: CorridorDesign) => { current = next })
  function Host() {
    const [design, setDesign] = useState(initial)
    const [index, select] = useState(0)
    function change(patch: Partial<CorridorDesign>) {
      const next = updateAlignment(design, patch)
      setDesign(next)
      commit(next)
    }
    return <HorizontalDesigner {...{ design, index, select, seek, change }} stationMm={12000} />
  }
  render(<MutinyThemeProvider colorScheme={mode}><Host /></MutinyThemeProvider>)
  function edit(name: string, value: string) {
    const input = screen.getByLabelText(name)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  return { seek, commit, edit, result: () => current }
}

it.each(['light', 'dark'] as const)('creates a tangent pair, fits a curve and rejects an impossible radius in %s', mode => {
  const { edit, result, commit, seek } = harness(mode)
  edit('Extension bearing (°)', '0')
  edit('Extension length (m)', '40')
  fireEvent.click(screen.getByText('Add line'))
  expect(seek).toHaveBeenLastCalledWith(60000)
  expect(result().alignment[2]).toMatchObject({ xMm: 60000, yMm: 32000 })
  edit('PI radius (m)', '20')
  fireEvent.click(screen.getByText('Fit curve'))
  const elements = horizontalElements(result().alignment)
  expect(elements[1]?.radiusMm).toBeCloseTo(20000, 7)
  expect(screen.getByLabelText('Element geometry')).toHaveValue('left')
  expect(result().profile.at(-1)?.stationMm).toBeCloseTo(60000 + Math.PI * 10000, 6)
  expect(screen.getByLabelText('Hold tangents on radius edits')).toBeChecked()
  edit('Radius (m)', '25')
  expect(result().alignment[1]?.xMm).toBeCloseTo(35000, 6)
  expect(result().alignment[2]?.yMm).toBeCloseTo(17000, 6)
  fireEvent.click(screen.getByLabelText('Hold tangents on radius edits'))
  const radius = screen.getByLabelText('Radius (m)')
  fireEvent.focus(radius)
  fireEvent.blur(radius)
  edit('Radius (m)', '2')
  expect(commit).toHaveBeenCalledTimes(3)
  expect(radius).toHaveValue('25')
  expect(screen.getByRole('alert')).toHaveTextContent('diameter')
  edit('Radius (m)', '30')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(horizontalElements(result().alignment)[1]?.radiusMm).toBeCloseTo(30000, 6)
  expect(result().alignment[1]?.xMm).toBeCloseTo(35000, 6)
  expect(result().alignment[2]?.yMm).toBeCloseTo(17000, 6)
})

it('uses the active chainage for a split, deletes a point and shifts the start datum', () => {
  const { result, edit } = harness('light')
  fireEvent.click(screen.getByText('Split'))
  expect(result().alignment[1]?.xMm).toBeCloseTo(12000, 6)
  fireEvent.click(screen.getByLabelText('Delete control point'))
  expect(result().alignment).toHaveLength(2)
  edit('Start Ch. (m)', '1080')
  expect(result().profile.map(p => p.stationMm)).toEqual([1080000, 1140000])
})

it('fits, adjusts and removes a paired spiral from its central arc', () => {
  const { edit, result } = harness('dark')
  edit('Extension bearing (°)', '0')
  edit('Extension length (m)', '60')
  fireEvent.click(screen.getByText('Add line'))
  edit('PI radius (m)', '20')
  edit('Spiral length each (m)', '10')
  fireEvent.click(screen.getByText('Fit spiral – arc – spiral'))
  expect(result().alignment[1]?.transition?.lengthMm).toBe(10000)
  expect(result().alignment[3]?.transition?.lengthMm).toBe(10000)
  edit('Radius (m)', '25')
  expect(result().alignment[1]?.transition?.endCurvaturePerM).toBeCloseTo(.04)
  fireEvent.click(screen.getByLabelText('Previous control point'))
  expect(screen.getByLabelText('Element geometry')).toHaveValue('left-spiral')
  expect(screen.getByLabelText('Exit radius (m)')).toHaveValue('25')
  fireEvent.click(screen.getByLabelText('Next control point'))
  edit('Spiral length each (m)', '0')
  fireEvent.click(screen.getByText('Fit curve'))
  expect(result().alignment).toHaveLength(4)
})

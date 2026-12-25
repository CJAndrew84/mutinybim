/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { verticalAt, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { VerticalDesigner } from '../src/editor/civil/VerticalDesigner'
import { ProfileDrawing } from '../src/editor/civil/ProfileDrawing'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

function harness(mode: 'light' | 'dark') {
  const commit = jest.fn()
  const seek = jest.fn()
  let latest = toDesign(toDraft())
  function Host() {
    const [design, setDesign] = useState(latest)
    const [index, select] = useState(0)
    const [stationMm, setStation] = useState(30000)
    const props = {
      design, index, select, stationMm,
      seek: (s: number) => { seek(s); setStation(s) },
      change: (patch: Partial<CorridorDesign>) => {
        latest = { ...design, ...patch }
        commit(latest)
        setDesign(latest)
      },
    }
    return <>
      <VerticalDesigner {...props} />
      <ProfileDrawing {...props} report={null} expanded={false} />
    </>
  }
  render(<MutinyThemeProvider colorScheme={mode}><Host /></MutinyThemeProvider>)
  function edit(label: string, input: string) {
    const field = screen.getByLabelText(label)
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: input } })
    fireEvent.blur(field)
  }
  return { edit, commit, seek, result: () => latest.profile }
}

it.each(['light', 'dark'] as const)('changes grades, sets K, locates a crest, rejects overlap and removes the PVI in %s', scheme => {
  const { edit, commit, result, seek } = harness(scheme)
  fireEvent.click(screen.getByText('Insert PVI at 30.000'))
  expect(result()[1]).toMatchObject({ stationMm: 30000, elevationMm: 50 })
  expect(screen.getByLabelText('K (m/%)')).toBeDisabled()
  edit('PVI level (m)', '1')
  edit('Grade in (%)', '2')
  edit('Grade out (%)', '-1')
  edit('K (m/%)', '10')
  expect(result()[1]).toMatchObject({ elevationMm: 1000, curveLengthMm: 30000 })
  expect(screen.getByText('crest')).toBeInTheDocument()
  expect(screen.getByTestId('vertical-design-line').getAttribute('d')).toContain('Q')
  fireEvent.click(screen.getByText('High'))
  expect(seek).toHaveBeenLastCalledWith(35000)
  expect(verticalAt(result(), 35000).elevationMm).toBeCloseTo(900)
  edit('Length (m)', '70')
  expect(screen.getByRole('alert')).toHaveTextContent(/overlap/)
  expect(commit).toHaveBeenCalledTimes(5)
  edit('PVI chainage (m)', '24')
  expect(result()[1]?.stationMm).toBe(24000)
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByLabelText('Remove PVI'))
  expect(result()).toHaveLength(2)
  expect(screen.getByLabelText('PVI chainage (m)')).toBeDisabled()
})

it('inserts by graphical pick, previews a constrained drag and commits only once on release', () => {
  const { commit, result } = harness('dark')
  const svg = screen.getByRole('img', { name: 'Long section in metres' })
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 620, 160)
  svg.setPointerCapture = jest.fn()
  function pointer(type: string, clientX: number, clientY: number) {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY, shiftKey: true })
    Object.defineProperty(event, 'isPrimary', { value: true })
    fireEvent(svg, event)
  }
  fireEvent.click(screen.getByRole('button', { name: 'PVI' }))
  // Ch. 30 m lies halfway between the two tangent control points, regardless of the plot gutters.
  const points = svg.querySelector('polyline')?.getAttribute('points')?.split(' ') ?? []
  const x = (Number(points[0]?.split(',')[0]) + Number(points[1]?.split(',')[0])) / 2
  pointer('pointerdown', x, 65)
  expect(result()[1]?.stationMm).toBeCloseTo(30000)
  const initial = result()[1]?.elevationMm ?? NaN
  pointer('pointerdown', x, 65)
  pointer('pointermove', x + 15, 50)
  expect(commit).toHaveBeenCalledTimes(1)
  pointer('pointerup', x + 15, 50)
  expect(commit).toHaveBeenCalledTimes(2)
  expect(result()[1]?.stationMm).toBeCloseTo(30000)
  expect(result()[1]?.elevationMm).toBeGreaterThan(initial)
  fireEvent.change(screen.getByLabelText('Vertical exaggeration'), { target: { value: '10' } })
  fireEvent.click(screen.getByLabelText('Zoom in profile'))
  fireEvent.click(screen.getByLabelText('Fit profile'))
  expect(screen.getByLabelText('Vertical exaggeration')).toHaveValue('0')
  expect(commit).toHaveBeenCalledTimes(2)
})

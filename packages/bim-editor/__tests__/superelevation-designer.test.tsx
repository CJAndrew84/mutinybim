/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { corridorSectionAt, updateAlignment, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { TemplateDesigner } from '../src/editor/civil/TemplateDesigner'
import { CriteriaDesigner } from '../src/editor/civil/CriteriaDesigner'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

function host(mode: 'light' | 'dark', initial: CorridorDesign) {
  const seek = jest.fn()
  let result = initial
  function Host() {
    const [design, update] = useState(initial)
    function change(patch: Partial<CorridorDesign>) {
      result = { ...design, ...patch }
      update(result)
    }
    return <>
      <TemplateDesigner design={design} change={change} stationMm={20000} seek={seek} />
      <CriteriaDesigner design={design} change={change} seek={seek} />
    </>
  }
  render(<MutinyThemeProvider colorScheme={mode}><Host /></MutinyThemeProvider>)
  function edit(name: string, value: string) {
    const input = screen.getByLabelText(name)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  return { seek, edit, design: () => result }
}

it.each(['light', 'dark'] as const)('edits the crossfall diagram, screens limits and navigates to a finding in %s', scheme => {
  const { seek, edit, design } = host(scheme, toDesign(toDraft()))
  fireEvent.click(screen.getByText('Create transitions'))
  expect(design().superelevation?.map(r => r.stationMm)).toEqual([0, 20000, 60000])
  edit('Left (%) crossfall control 2', '8')
  expect(corridorSectionAt(design(), 20000).points.at(-1)?.z).toBeCloseTo(-50 + 3650 * .08, 8)
  expect(screen.getByLabelText('Left and right crossfall through chainage')).toBeInTheDocument()
  edit('Chainage (m) crossfall control 2', '65')
  expect(screen.getByRole('alert')).toHaveTextContent(/chainage/)
  expect(design().superelevation?.[1]?.stationMm).toBe(20000)
  fireEvent.click(screen.getByText('Start with example limits'))
  expect(screen.getByText('Left edge crossfall')).toBeInTheDocument()
  seek.mockClear()
  fireEvent.click(screen.getAllByText('20.000')[0]!)
  expect(seek).toHaveBeenCalledWith(20000)
  edit('Max edge fall (%)', '8')
  edit('Max runoff (%)', '2')
  expect(screen.getByText('Within these limits')).toBeInTheDocument()
  fireEvent.click(screen.getByText('Reset crossfalls'))
  fireEvent.click(screen.getByText('Remove limits'))
  expect(design().criteria).toBeUndefined()
  expect(design().superelevation).toBeUndefined()
})

it('applies inward bank with editable run lengths to an arc', () => {
  const road = updateAlignment(toDesign(toDraft()), { alignment: [
    { xMm: 0, yMm: 0 }, { xMm: 25000, yMm: 0, bulge: -Math.tan(Math.PI / 8) },
    { xMm: 60000, yMm: -35000 }, { xMm: 60000, yMm: -55000 },
  ] })
  const { edit, design } = host('light', road)
  edit('Bank (%)', '4')
  edit('Run in (m)', '12')
  edit('Run out (m)', '21')
  fireEvent.click(screen.getByText('Bank curve'))
  expect(screen.getByRole('alert')).toHaveTextContent(/beyond/)
  expect(design().superelevation).toBeUndefined()
  edit('Run out (m)', '14')
  fireEvent.click(screen.getByText('Bank curve'))
  expect(design().superelevation?.[0]?.stationMm).toBe(13000)
  expect(design().superelevation?.[1]).toEqual({ stationMm: 25000, leftPct: 4, rightPct: -4 })
})

it('edits the return and taper limits and can turn the optional checks off', () => {
  const { edit, design } = host('light', toDesign(toDraft()))
  fireEvent.click(screen.getByText('Create taper'))
  edit('Left width control (m) 2', '4.85')
  fireEvent.click(screen.getByText('Start with example limits'))
  expect(screen.getByText('Maximum left taper')).toBeInTheDocument()
  edit('Max left taper (%)', '6')
  edit('Max right taper (%)', '3.5')
  edit('Min return R (m)', '8')
  expect(screen.queryByText('Maximum left taper')).toBeNull()
  expect(design().criteria).toMatchObject({ minReturnRadiusMm: 8000, maxLeftTaperPct: 6, maxRightTaperPct: 3.5 })
  fireEvent.click(screen.getByLabelText('Disable Max left taper (%)'))
  expect(design().criteria?.maxLeftTaperPct).toBeUndefined()
  fireEvent.click(screen.getByText('Max left taper (%)'))
  expect(screen.getByText('Maximum left taper')).toBeInTheDocument()
})

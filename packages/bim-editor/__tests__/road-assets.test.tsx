/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from '@testing-library/react'
import type { Command } from '@permitzip/bim-kernel'
import { Button, MutinyThemeProvider } from '@permitzip/bim-ui'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { useCivilSession } from '../src/editor/civil/civil-session'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { assetPosition } from '../src/editor/civil/RoadAssetsDrag'
import { RoadAssets, RoadAssetsOverlay } from '../src/editor/civil/RoadAssets'

beforeAll(() => { installFirstPartyAddOns() })

function setup() {
  const model = twoLevels('asset-test')
  model.submit(corridorCommand('sample', 'L1', toDesign(toDraft())))
  function submit(command: Command) {
    const result = model.submit(command)
    return result.ok ? null : result.message
  }
  function Fixture() {
    const s = useCivilSession(model.head, { submit, selectedIds: ['sample'], select: jest.fn(), levelId: 'L1', modelToolsOff: false, editBlocked: null })
    return <>
      <RoadAssets s={s} />
      <svg><RoadAssetsOverlay s={s} /></svg>
      <output>{s.issue || s.problem}</output>
      <Button disabled={!s.report} onClick={s.apply}>Apply</Button>
    </>
  }
  render(<MutinyThemeProvider><Fixture /></MutinyThemeProvider>)
  return model
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
function input(label: string, value: string) {
  const field = screen.getByLabelText(label)
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

test('spacing revises lamp quantity, a signal changes on plan, and both survive applying to the model', () => {
  const model = setup()
  click('Add street lighting')
  expect(screen.getByText(/3 columns · 210 W/)).toBeInTheDocument()
  input('Spacing (m)', '20')
  expect(screen.getByText(/4 columns · 280 W/)).toBeInTheDocument()
  click('Add foundation')
  input('Foundation depth (m)', '1')
  expect(screen.getByText(/2.560 m³ foundations/)).toBeInTheDocument()
  input('Asset stage', 'remove')
  expect(screen.getByText(/0 columns · 0 W/)).toBeInTheDocument()
  input('Asset stage', 'proposed')
  input('Asset type', 'signal')
  click('Add traffic signal')
  expect(screen.getByLabelText('SG01 green')).toBeInTheDocument()
  input('Elapsed (s)', '25')
  expect(screen.getByLabelText('SG01 amber')).toBeInTheDocument()
  input('Elapsed (s)', '28')
  expect(screen.getByLabelText('SG01 red')).toBeInTheDocument()
  input('Stop line Ch. (m)', '70')
  expect(screen.getByText(/ordered stations/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  input('Stop line Ch. (m)', '10')
  click('Apply')
  expect(listCorridors(model.head)[0]?.design.assets).toMatchObject([
    { id: 'LP01', kind: 'lighting', spacingMm: 20000 }, { id: 'SG01', kind: 'signal', stopStationMm: 10000 },
  ])
})

test('the inspector prevents invalid spacing and supports sign, marking and barrier schedules', () => {
  setup()
  click('Add street lighting')
  input('Spacing (m)', '0')
  expect(screen.getByText(/Check spacingMm/)).toBeInTheDocument()
  click('Delete asset')
  for (const [kind, button] of [['marking', 'Add road marking'], ['sign', 'Add traffic sign'], ['barrier', 'Add road barrier']] as const) {
    input('Asset type', kind)
    click(button)
  }
  expect(screen.getByText(/60.003 m barrier/)).toBeInTheDocument()
  input('Active road asset', 'TS01')
  input('Sign legend', 'South road')
  expect(screen.getByLabelText('Sign legend')).toHaveValue('South road')
})

test('plan handles recover the authored offset along fixed section rays and do not jump to the nearest normal', () => {
  const d = toDesign(toDraft())
  const offset = 5000
  const position = assetPosition({ ...d, sectionDirectionDeg: 60 }, {
    x: 20000 + offset * Math.cos(Math.PI / 3), y: -8000 + offset * Math.sin(Math.PI / 3),
  }, 60000)
  expect(position.stationMm).toBeCloseTo(20000, 3)
  expect(position.offsetMm).toBeCloseTo(offset, 3)
  const right = assetPosition(d, { x: 33000, y: -12600 }, 60000)
  expect(right.offsetMm).toBeCloseTo(-4600, 6)
  expect(right.stationMm).toBeCloseTo(33000, 6)
})

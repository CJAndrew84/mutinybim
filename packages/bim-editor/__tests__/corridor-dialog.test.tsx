/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { listCorridors, previewCorridor } from '@permitzip/bim-pack-civil/ui'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import type { Command } from '@permitzip/bim-kernel'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { CorridorDialog } from '../src/editor/civil/CorridorDialog'
import { sectionCsv, toDraft, toDesign } from '../src/editor/civil/corridor-draft'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

function harness() {
  const log = twoLevels('corridor-ui')
  const submit = jest.fn((command: Command) => {
    if (command.type !== 'civil.save_corridor') throw new Error('Unexpected command')
    const result = log.submit(command)
    return result.ok ? null : result.message
  })
  const close = jest.fn()
  const services = { submit, framePlan: jest.fn(), select: jest.fn(), selectedIds: [], levelId: 'L1', modelToolsOff: false, editBlocked: null, pickPlanPointAt: jest.fn() }
  return { log, services, close }
}

it.each(['light', 'dark'] as const)('creates, reopens and edits one model corridor in %s', colorScheme => {
  const { log, services, close } = harness()
  const view = render(<MutinyThemeProvider colorScheme={colorScheme}>
    <CorridorDialog services={services} model={log.head} onClose={close} />
  </MutinyThemeProvider>)
  expect(screen.getByRole('dialog').closest('[data-mutiny-scheme]')).toHaveAttribute('data-mutiny-scheme', colorScheme)
  expect(screen.getByText('438.00 m²')).toBeInTheDocument()
  expect(screen.getByText('153.30 m³')).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Next section'))
  expect(screen.getByText('Ch. 5.000 m')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Easting 2'), { target: { value: '' } })
  expect(screen.getByTestId('civil-corridor-save')).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('easting at point 2')
  fireEvent.change(screen.getByLabelText('Easting 2'), { target: { value: '40' } })
  fireEvent.click(screen.getByText('Profile'))
  expect(screen.getByLabelText('Chainage 2')).toHaveValue('40')
  fireEvent.click(screen.getByLabelText('Insert point after 1'))
  fireEvent.change(screen.getByLabelText('Curve length 2'), { target: { value: '10' } })
  expect(services.submit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByTestId('civil-corridor-save'))
  expect(close).toHaveBeenCalledTimes(1)
  const first = listCorridors(log.head)[0]
  expect(first?.design.profile[1]).toMatchObject({ stationMm: 20000, curveLengthMm: 10000 })
  if (!first) throw new Error('Missing corridor')
  view.unmount()
  render(<CorridorDialog services={{ ...services, selectedIds: [first.id] }} model={log.head} onClose={close} />)
  fireEvent.change(screen.getByLabelText('Depth (m)'), { target: { value: '0.25' } })
  fireEvent.click(screen.getByText('Update corridor'))
  expect(close).toHaveBeenCalledTimes(2)
  expect(listCorridors(log.head)).toEqual([expect.objectContaining({ id: first.id, design: { ...first.design, depthMm: 250 } })])
})

it('exports one numeric CSV row per offset and station, leaving absent ground empty', () => {
  const design = toDesign(toDraft())
  const report = previewCorridor(design, twoLevels().head)
  const rows = sectionCsv(design, report).trim().split('\r\n')
  expect(rows.length).toBe(1 + report.sections.length * design.template.length)
  expect(rows[2]).toBe('0.000000,0.000000,0.000000,-8.000000,-0.250000,-0.600000,,1.00000')
})

it('returns from drawing to an unchanged draft and cancels without submitting', () => {
  const { log, services, close } = harness()
  render(<CorridorDialog services={services} model={log.head} onClose={close} />)
  fireEvent.click(screen.getByText('Draw alignment in plan'))
  expect(screen.getByTestId('civil-corridor-pick')).toBeInTheDocument()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.getByLabelText('Easting 2')).toHaveValue('60')
  fireEvent.click(screen.getByText('Cancel'))
  expect(close).toHaveBeenCalledTimes(1)
  expect(services.submit).not.toHaveBeenCalled()
})

it('shows the higher left edge of a single-fall path on the left looking ahead', () => {
  const { log, services, close } = harness()
  render(<CorridorDialog services={services} model={log.head} onClose={close} />)
  fireEvent.click(screen.getByText('Template'))
  fireEvent.change(screen.getByLabelText('Apply section template'), { target: { value: 'Path · 3 m single fall' } })
  const left = screen.getByText('-0.220 m')
  const right = screen.getByText('-0.280 m')
  expect(Number(left.getAttribute('x'))).toBeLessThan(Number(right.getAttribute('x')))
  expect(Number(left.getAttribute('y'))).toBeLessThan(Number(right.getAttribute('y')))
})

it('keeps a variable width and section direction through reopening and exports actual offsets', () => {
  const { log, services } = harness()
  const design = {
    ...toDesign(toDraft()), sectionDirectionDeg: 90,
    widths: [{ stationMm: 0, leftMm: 3400, rightMm: 3400 }, { stationMm: 60000, leftMm: 3000, rightMm: 3100 }],
  }
  const restored = toDesign(toDraft(design))
  expect(restored).toEqual(design)
  const csv = sectionCsv(restored, previewCorridor(restored, log.head))
  expect(csv).toContain('60.000000,-3.100000,')
  expect(csv).toContain('60.000000,3.000000,')
  render(<CorridorDialog services={services} model={log.head} onClose={jest.fn()} />)
  fireEvent.click(screen.getByText('Widths'))
  fireEvent.click(screen.getByText('Add width controls'))
  fireEvent.change(screen.getByLabelText('Left width 2'), { target: { value: '3' } })
  fireEvent.change(screen.getByLabelText('Right width 2'), { target: { value: '3' } })
  fireEvent.change(screen.getByLabelText(/Direction towards left/), { target: { value: '90' } })
  expect(screen.getByText('399.00 m²')).toBeInTheDocument()
  fireEvent.click(screen.getByText('Create corridor'))
  expect(listCorridors(log.head)[0]?.design).toMatchObject({
    sectionDirectionDeg: 90, widths: [{ leftMm: 3650 }, { leftMm: 3000 }],
  })
})

it('keeps advanced corridor controls intact when opening the compact dialog', () => {
  const { log, services, close } = harness()
  const design = { ...toDesign(toDraft()), superelevation: [{ stationMm: 10000, leftPct: 5, rightPct: -5 }] }
  expect(services.submit({ type: 'civil.save_corridor', id: 'banked', levelId: 'L1', design })).toBeNull()
  render(<CorridorDialog services={{ ...services, selectedIds: ['banked'] }} model={log.head} onClose={close} />)
  expect(screen.getByText(/Open Civil workspace/)).toBeInTheDocument()
  expect(screen.getByTestId('civil-corridor-save')).toBeDisabled()
  expect(screen.getByText('Sections CSV')).not.toBeDisabled()
  expect(listCorridors(log.head)[0]?.design.superelevation).toEqual(design.superelevation)
})

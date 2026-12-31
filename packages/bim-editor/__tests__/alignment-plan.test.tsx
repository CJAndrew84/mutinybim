// SPDX-License-Identifier: Apache-2.0
/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { buildCorridor, corridorLengthMm, editHorizontal, updateAlignment, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'
import { PlanDrawing } from '../src/editor/civil/PlanDrawing'
import { fitRoads, gridPitch, planFrame, planHit, planRoad, snapPoint } from '../src/editor/civil/plan-view'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'

const base = toDesign(toDraft())
const design = updateAlignment(base, { startStationMm: 100000 })
const size = { width: 780, height: 320 }
const frame = planFrame(fitRoads([planRoad(design)], size), size)

it('projects true arc chainage, preserves geometry on splitting, and draws the correct sweep in north-up space', () => {
  const curve = updateAlignment(base, { alignment: [{ xMm: 0, yMm: 0, bulge: 1 }, { xMm: 50000, yMm: 0 }], startStationMm: 5000 })
  const road = planRoad(curve)
  expect(road.d).toContain('A25000 25000 0 0 1')
  const hit = planHit(road, { x: 25000, y: -28000 })
  expect(hit.offsetMm).toBeCloseTo(-3000, 6)
  expect(hit.stationMm).toBeCloseTo(5000 + Math.PI * 12500, 6)
  const split = editHorizontal(curve.alignment, { kind: 'split', index: hit.index, distanceMm: hit.distanceMm })
  expect(corridorLengthMm(split)).toBeCloseTo(Math.PI * 25000, 6)
  expect(split[1]?.yMm).toBeCloseTo(-25000, 6)
})

it('zooms about the cursor, snaps to a grid or exact coordinates and keeps north up', () => {
  const screenPoint = { x: 276, y: 89 }
  const world = frame.world(screenPoint)
  const next = planFrame(frame.zoom(1.5, screenPoint), size)
  expect(next.screen(world).x).toBeCloseTo(screenPoint.x)
  expect(next.screen(world).y).toBeCloseTo(screenPoint.y)
  expect(next.screen({ x: world.x, y: world.y + 50 }).y).toBeLessThan(screenPoint.y)
  const q = { x: 125.8, y: -600.125 }
  expect(snapPoint(q, '1000', [], 20)).toEqual({ x: 0, y: -1000 })
  expect(snapPoint({ x: 129, y: -594 }, 'nodes', [q], 10)).toBe(q)
  expect(gridPitch(0.008)).toBeCloseTo(0.01)
  expect(gridPitch(47000)).toBe(50000)
})

function harness(scheme: 'light' | 'dark' = 'light', others: readonly CorridorDesign[] = []) {
  const actions = { select: jest.fn(), change: jest.fn<void, [Partial<CorridorDesign>]>(), seek: jest.fn(), onChoose: jest.fn() }
  render(<MutinyThemeProvider colorScheme={scheme}>
    <PlanDrawing design={design} index={0} stationMm={112345} report={buildCorridor(design)} others={others} {...actions} expanded />
  </MutinyThemeProvider>)
  const svg = screen.getByLabelText('Alignment plan')
  function pointer(type: string, x: number, y: number) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y })
    fireEvent(svg, Object.assign(event, { pointerId: 42, pointerType: 'mouse' }))
  }
  function click(x: number, y: number) {
    pointer('pointerdown', x, y)
    pointer('pointerup', x, y)
  }
  return { ...actions, svg, pointer, click }
}

it.each(['light', 'dark'] as const)('inspects exact chainage and drags one vertex with a single undoable edit in %s', scheme => {
  const { pointer, click, change, seek, svg } = harness(scheme)
  expect(svg.closest('[data-mutiny-scheme]')).toHaveAttribute('data-mutiny-scheme', scheme)
  expect(screen.getByText('Ch 112.345')).toBeInTheDocument()
  click(390, 160)
  expect(seek).toHaveBeenCalledWith(130000)
  const p = frame.screen({ x: 0, y: -8000 })
  fireEvent.change(screen.getByLabelText('Plan snap'), { target: { value: '1000' } })
  pointer('pointerdown', p.x, p.y)
  pointer('pointermove', p.x + 23, p.y - 11)
  expect(change).not.toHaveBeenCalled()
  pointer('pointerup', p.x + 23, p.y - 11)
  expect(change).toHaveBeenCalledTimes(1)
  expect(change.mock.calls[0]?.[0].alignment?.[0]).toMatchObject({ xMm: 2000, yMm: -7000 })
})

it('inserts on the centreline and rejects splitting an endpoint', () => {
  const { change, click, select } = harness()
  fireEvent.click(screen.getByLabelText('Split in plan'))
  click(57, 160)
  expect(change).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toBeInTheDocument()
  click(390, 160)
  expect(change.mock.calls[0]?.[0].alignment?.[1]?.xMm).toBeCloseTo(30000, 6)
  expect(change.mock.calls[0]?.[0].alignment?.[1]?.yMm).toBeCloseTo(-8000, 6)
  expect(select).toHaveBeenCalledWith(1)
})

it('draws a new alignment only after two clicks and allows cancellation without an edit', () => {
  const { svg, click, change } = harness()
  fireEvent.click(screen.getByLabelText('Draw in plan'))
  click(150, 50)
  fireEvent.keyDown(svg, { key: 'Escape' })
  expect(change).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('Draw in plan'))
  click(150, 50)
  click(540, 170)
  expect(change).toHaveBeenCalledTimes(1)
  expect(change.mock.calls[0]?.[0].alignment).toHaveLength(2)
  expect(screen.getByLabelText('Extend in plan')).toHaveAttribute('aria-pressed', 'true')
})

it('chooses another model corridor without changing the active design', () => {
  const other = updateAlignment(design, { alignment: [{ xMm: 0, yMm: 20000 }, { xMm: 60000, yMm: 20000 }] })
  const { click, onChoose, change } = harness('light', [other])
  const view = planFrame(fitRoads([planRoad(design), planRoad(other)], size), size)
  const p = view.screen({ x: 20000, y: 20000 })
  click(p.x, p.y)
  expect(onChoose).toHaveBeenCalledWith(0)
  expect(change).not.toHaveBeenCalled()
})

it('honours the projected context on fit and leaves the design untouched by panning', () => {
  const view = fitRoads([planRoad(design)], size, { x: -20000, y: -70000, width: 120000, height: 150000 })
  const fit = planFrame(view, size)
  expect(fit.screen({ x: -20000, y: 80000 }).y).toBeGreaterThan(0)
  expect(fit.screen({ x: 100000, y: -70000 }).y).toBeLessThan(size.height)
  const { pointer, change, seek } = harness()
  fireEvent.click(screen.getByLabelText('Pan in plan'))
  pointer('pointerdown', 57, 160)
  pointer('pointermove', 180, 139)
  pointer('pointerup', 180, 139)
  expect(change).not.toHaveBeenCalled()
  expect(seek).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('Fit project'))
  fireEvent.click(screen.getByLabelText('Select in plan'))
  pointer('pointerdown', 390, 160)
  pointer('pointerup', 390, 160)
  expect(seek).toHaveBeenCalledWith(130000)
})

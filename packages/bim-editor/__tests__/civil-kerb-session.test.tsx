/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, renderHook, screen, within } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { DEFAULT_SITE } from '@permitzip/bim-kernel'
import { corridorCommand, readAlignmentRecords } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { useCivilSession } from '../src/editor/civil/civil-session'
import { parseString } from '../src/editor/civil/ConstructionStrings'
import { returnExits } from '../src/editor/civil/kerb-session'
import { renderCivil } from './fixtures/civil-workflow'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

function open(model: ReturnType<typeof twoLevels>) {
  const submit = jest.fn()
  const services = { selectedIds: [], editBlocked: null, modelToolsOff: false, submit, select: jest.fn(), levelId: 'L1' }
  const { result, rerender } = renderHook((blocked: string | null) =>
    useCivilSession(model.head, { ...services, editBlocked: blocked }, undefined, undefined, undefined, 'Kerb'),
  { initialProps: null as string | null })
  return { state: result, submit, refresh: rerender }
}

function roads(id = 'native-return-creation') {
  const model = twoLevels(id)
  for (const [roadId, name, points] of [
    ['dale', 'Dale Road', [{ x: -120000, y: 0 }, { x: 120000, y: 0 }]],
    ['mill', 'Mill Lane', [{ x: 0, y: 0 }, { x: 0, y: 60000 }]],
  ] as const) {
    const alignmentId = roadId + '-axis'
    model.ok({ type: 'civil.create_alignment', levelId: 'L1', id: alignmentId, name, points })
    const strips = [
      { use: 'lane', widthMm: roadId === 'mill' ? 3400 : 5000, fallPct: 2.5, depthMm: 475, materialId: 'civil.asphalt_paving' },
      { use: 'curb', widthMm: 150, stepMm: 125, depthMm: 285, materialId: 'civil.concrete_sidewalk' },
    ]
    model.ok({ type: 'civil.layout_road', roadId, alignmentId, name, left: strips, right: strips })
  }
  return model
}

const leftReturn = { exitRadiusMm: 8200, splitPct: 50, liftMm: 45, depthMm: 340 }

it('creates native returns and reopens them in both editors with a single draft history and command', () => {
  const model = roads()
  const { state, submit, refresh } = open(model)
  expect(state.current.kerb.mode).toBe('create')
  act(() => state.current.kerb.begin('dale', 'mill', 'start'))
  expect(state.current.kerb.issue).toBe('')
  expect(state.current.kerb.dirty).toBe(true)
  act(() => state.current.kerb.change({ leftRadiusMm: 6200, leftReturn }))
  expect(state.current.kerb.issue).toBe('')
  act(state.current.kerb.undo)
  expect(state.current.kerb.values?.leftReturn).toBeUndefined()
  expect(state.current.kerb.values?.leftRadiusMm).toBe(6000)
  act(state.current.kerb.redo)
  expect(state.current.kerb.values?.leftReturn).toEqual(leftReturn)
  act(state.current.kerb.create)
  expect(state.current.pending).toBeTruthy()
  act(state.current.cancelDiscard)
  expect(submit).not.toHaveBeenCalled()
  act(state.current.kerb.apply)
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    type: 'civil.layout_junction', throughRoadId: 'dale', sideRoadId: 'mill', sideEnd: 'start',
    replace: false, leftRadiusMm: 6200, leftReturn, rightRadiusMm: 6000, expectedRevision: model.head.revision,
  }), 'Create native junction')
  model.ok(submit.mock.calls[0]?.[0])
  refresh(null)
  expect(state.current.kerb.dirty).toBe(false)
  expect(state.current.kerb.notice).toBe('Applied to model')
  const undo = model.ok({ type: 'undo', revision: model.head.revision })
  refresh(null)
  expect(state.current.kerb.mode).toBe('create')
  expect(state.current.kerb.values).toBeUndefined()
  model.ok({ type: 'undo', revision: undo.revision })
  refresh(null)
  expect(state.current.kerb.mode).toBe('native')
  expect(state.current.kerb.values?.leftReturn).toEqual(leftReturn)
  act(state.current.kerb.leave)
  act(() => state.current.strips.change('rightRadius', '5.5', '6'))
  act(state.current.kerb.enter)
  expect(state.current.kerb.values).toMatchObject({ leftRadiusMm: 6200, leftReturn, rightRadiusMm: 5500 })
  act(() => state.current.kerb.change({ leftReturn: undefined }))
  expect(state.current.kerb.values?.leftReturn).toBeUndefined()
  act(state.current.kerb.undo)
  expect(state.current.kerb.values?.leftReturn).toEqual(leftReturn)
  act(state.current.kerb.apply)
  expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({
    replace: true, leftReturn, rightRadiusMm: 5500, expectedRevision: model.head.revision,
  }), 'Edit native junction')
})

it('refuses conflicting, read-only and out-of-range native drafts', () => {
  const model = roads()
  const { state, submit, refresh } = open(model)
  refresh('Read only')
  act(() => state.current.kerb.begin('dale', 'mill', 'start'))
  expect(state.current.kerb.mode).toBe('create')
  refresh(null)
  act(() => state.current.kerb.begin('dale', 'mill', 'start'))
  act(() => state.current.kerb.change({ leftRadiusMm: 90000 }))
  expect(state.current.kerb.blocked).toBeTruthy()
  act(state.current.kerb.apply)
  act(state.current.kerb.undo)
  expect(state.current.kerb.blocked).toBeNull()
  model.ok({ type: 'create_level', levelId: 'L3', name: 'New level', elevationMm: 8000 })
  refresh(null)
  expect(state.current.kerb.blocked).toMatch(/changed/i)
  act(state.current.kerb.apply)
  expect(submit).not.toHaveBeenCalled()
  act(state.current.kerb.discard)
  act(state.current.confirmDiscard)
  expect(state.current.kerb.mode).toBe('create')
  expect(state.current.kerb.dirty).toBe(false)
})

it('connects the R08 corridors, uses the compound exit setback and keeps the through opening linked', () => {
  const model = twoLevels('mill-lane-returns')
  const source = readFileSync(join(__dirname, '../../../tools/civil-json/Check/MillLane.json'), 'utf8')
  const [dale, mill] = readAlignmentRecords(source, toDesign(toDraft()), {
    ...DEFAULT_SITE, crs: { crsCode: 'EPSG:27700', verticalDatum: 'Newlyn', gridScaleFactor: 1 },
    basePointShared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
  })
  if (!dale || !mill) throw new Error('Missing Mill Lane example')
  const kerb = { widthMm: 150, upstandMm: 125 }
  // The exchange file supplies the axes. Use the R08 lane widths at the tie.
  model.ok(corridorCommand('dale', 'L1', { ...dale.design, kerb, widths: [
    { stationMm: 1178000, leftMm: 5000, rightMm: 5000 }, { stationMm: 1247000, leftMm: 5000, rightMm: 5000 },
  ] }))
  model.ok(corridorCommand('mill', 'L1', { ...mill.design, kerb, widths: [
    { stationMm: 25000, leftMm: 3400, rightMm: 3400 }, { stationMm: 45009, leftMm: 3000, rightMm: 3000 },
  ] }))
  const { state, submit, refresh } = open(model)
  act(() => state.current.kerb.connect('mill', 'mill', 1200000, 'left', 6200))
  expect(state.current.kerb.issue).toMatch(/different roads/)
  act(() => state.current.kerb.connect('mill', 'dale', 1200000, 'left', 6200))
  expect(state.current.kerb.issue).toBe('')
  expect(state.current.kerb.mode).toBe('corridor')
  act(() => state.current.kerb.change({ leftReturn }))
  expect(state.current.kerb.issue).toBe('')
  expect(returnExits(state.current.design.junction)?.left).toBeCloseTo(6200 + 2000 / Math.SQRT2, 6)
  expect(state.current.strings.find(s => s.name === 'Left kerb return')?.points).toHaveLength(3)
  act(state.current.kerb.undo)
  expect(state.current.kerb.values?.leftReturn).toBeUndefined()
  act(state.current.kerb.undo)
  expect(state.current.kerb.mode).toBe('create')
  act(state.current.kerb.redo)
  act(state.current.kerb.redo)
  act(state.current.kerb.apply)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ type: 'civil.save_corridor', id: 'mill' }), 'Edit alignment')
  model.ok(submit.mock.calls[0]?.[0])
  refresh(null)
  expect(state.current.kerb.dirty).toBe(false)
  expect(state.current.kerb.values?.leftReturn).toEqual(leftReturn)
  expect(state.current.current?.design.junction?.rightRadiusMm).toBe(6200)
  const gap = state.current.others.find(r => r.id === 'dale')?.design.openings?.[0]
  expect(gap?.fromMm).toBeCloseTo(1200000 - 3400 - (8200 - 2000 / Math.SQRT2), 6)
  expect(gap?.toMm).toBeCloseTo(1209600, 6)
})

function edit(label: string, value: string) {
  const field = screen.getByLabelText(label)
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

it('launches directly, picks two real native lane edges in plan and applies a compound return from Properties', () => {
  const model = roads('kerb-editor-workflow')
  const host = renderCivil(model.head)
  host.command('kerb')
  const plan = within(screen.getByLabelText('Kerb return plan'))
  fireEvent.click(plan.getByLabelText('Pick Dale Road · left edge'))
  // Mill Lane points away from Dale Road, so its right edge is the approach's left.
  fireEvent.click(plan.getByLabelText('Pick Mill Lane · right edge'))
  edit('Initial radius (m)', '6.2')
  fireEvent.click(screen.getByRole('button', { name: 'Preview returns' }))
  expect(screen.getByLabelText('Select Left return')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('Return radius (m)')).toHaveValue('6.2')
  fireEvent.change(screen.getByLabelText('Return geometry'), { target: { value: 'compound' } })
  edit('Exit radius (m)', '8.2')
  fireEvent.change(screen.getByLabelText('Return profile'), { target: { value: 'parabola' } })
  edit('Midpoint lift (mm)', '45')
  fireEvent.change(screen.getByLabelText('Kerb assembly'), { target: { value: 'local' } })
  edit('Total kerb depth (mm)', '340')
  expect(screen.getByLabelText('Kerb return long section').querySelector('polyline')).toBeTruthy()
  expect(screen.getByLabelText('Return tie levels')).toHaveTextContent('12.614')
  fireEvent.click(screen.getByLabelText('Select Right return'))
  expect(screen.getByLabelText('Return geometry')).toHaveValue('single')
  fireEvent.click(screen.getByLabelText('Select Left return'))
  expect(screen.getByLabelText('Kerb assembly')).toHaveValue('local')
  expect(screen.getByLabelText('View applied returns in 3D')).toBeDisabled()
  expect(host.services.submit).not.toHaveBeenCalled()
  host.command('apply')
  expect(host.services.submit).toHaveBeenCalledWith(expect.objectContaining({
    leftReturn, leftRadiusMm: 6200, rightRadiusMm: 6200, sideEnd: 'start',
  }), 'Create native junction')
  const [command] = (host.services.submit as jest.Mock).mock.calls[0] ?? []
  model.ok(command)
  host.update({ model: model.head })
  expect(host.document().dirty).toBe(false)
  fireEvent.click(screen.getByLabelText('Leave kerb designer'))
  expect(screen.getByLabelText('Left radius (m)')).toHaveValue('6.2')
  expect(screen.getByLabelText('Native kerb return tangencies')).toHaveTextContent('6.200 / 8.200')
  expect(screen.getByRole('heading', { name: /Tangency stations/ })).toHaveTextContent('90°')
  fireEvent.click(screen.getByRole('button', { name: 'Design kerb returns' }))
  expect(screen.getByLabelText('Exit radius (m)')).toHaveValue('8.2')
  fireEvent.click(screen.getByLabelText('View applied returns in 3D'))
  expect(host.services.openModel).toHaveBeenCalledWith('3d')
})

it('keeps a new junction off a model server that does not advertise the Civil features', () => {
  const model = roads('kerb-legacy-peer')
  const host = renderCivil(model.head, { serverFeatures: [] })
  host.command('workspace')
  fireEvent.click(screen.getByRole('button', { name: 'Kerb returns' }))
  fireEvent.click(screen.getByLabelText('Pick Dale Road · left edge'))
  fireEvent.click(screen.getByLabelText('Pick Mill Lane · right edge'))
  fireEvent.click(screen.getByRole('button', { name: 'Preview returns' }))
  expect(screen.getByRole('alert')).toHaveTextContent(/older version/)
  expect(host.services.submit).not.toHaveBeenCalled()
})

it('owns a separate construction draft, checks directions and holds the revision across an edit', () => {
  const model = roads('construction-draft')
  const { state, submit, refresh } = open(model)
  act(() => state.current.kerb.construction())
  expect(state.current.kerb.mode).toBe('strings')
  expect(state.current.kerb.blocked).toMatch(/two points/)
  act(() => state.current.construction.change('entry', { points: parseString('-40,10,0,.05\n-18,10,0.15'), offsetMm: 250 }))
  act(() => state.current.construction.change('exit', { points: parseString('-18 10 .15\n-18 32 .30') }))
  act(() => state.current.kerb.change({ leftRadiusMm: 6000, leftReturn: {
    exitRadiusMm: 9000, splitPct: 40, liftMm: 60, assembly: { inPct: 20, outPct: 30, depthMm: 335 },
  } }))
  expect(state.current.construction.proposed?.geometry.lengthMm).toBeCloseTo(11965.989, 2)
  act(() => state.current.construction.change('exit', { reverse: true }))
  expect(state.current.kerb.blocked).toMatch(/tangent/)
  act(state.current.kerb.undo)
  expect(state.current.kerb.issue).toBe('')
  act(state.current.kerb.create)
  expect(state.current.pending).toBeTruthy()
  act(state.current.cancelDiscard)
  refresh('View only')
  act(state.current.kerb.apply)
  expect(submit).not.toHaveBeenCalled()
  refresh(null)
  act(state.current.kerb.apply)
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ type: 'civil.save_string_return', expectedRevision: model.head.revision }), 'Create string return')
  model.ok(submit.mock.calls[0]?.[0])
  refresh(null)
  expect(state.current.kerb.dirty).toBe(false)
  expect(state.current.construction.rows).toHaveLength(1)
  act(() => state.current.construction.patch({ radiusMm: 6500 }))
  const undo = model.ok({ type: 'undo', revision: model.head.revision })
  refresh(null)
  expect(state.current.kerb.issue).toMatch(/Model changed/)
  act(state.current.kerb.apply)
  expect(submit).toHaveBeenCalledTimes(1)
  model.ok({ type: 'undo', revision: undo.revision })
  refresh(null)
  act(state.current.kerb.discard)
  expect(state.current.kerb.values?.leftRadiusMm).toBe(6000)
  expect(state.current.kerb.dirty).toBe(false)
})

it('rejects missing ordinates, non-finite levels and excessive bulges', () => {
  for (const text of ['1,,2', '1,2,Infinity', '1,2,3,-2', 'NaN 3']) expect(() => parseString(text)).toThrow(/row 1/)
})

it.each([false, true])('accepts late corridor confirmation only for the submitted draft (edited again %s)', changed => {
  jest.useFakeTimers()
  try {
    const model = twoLevels('late-corridor')
    model.ok(corridorCommand('road', 'L1', toDesign(toDraft())))
    const { state, submit, refresh } = open(model)
    act(() => state.current.change({ depthMm: 410 }))
    act(state.current.apply)
    act(() => { jest.advanceTimersByTime(13000) })
    expect(state.current.problem).toMatch(/waiting/)
    expect(state.current.dirty).toBe(true)
    if (changed) act(() => state.current.change({ depthMm: 480 }))
    model.ok(submit.mock.calls[0]?.[0])
    refresh(null)
    expect(state.current.dirty).toBe(changed)
    expect(state.current.problem).toBe('')
    expect(state.current.design.depthMm).toBe(changed ? 480 : 410)
    if (changed) expect(state.current.blocked).toMatch(/changed/)
    else expect(state.current.notice).toBe('Applied to model')
  } finally { jest.useRealTimers() }
})

/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, screen, within } from '@testing-library/react'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { corridorCommand, listCorridors } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { renderCivil } from './fixtures/civil-workflow'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { parseTargetCsv, targetCsv } from '../src/editor/civil/target-data'

beforeAll(() => {
  installFirstPartyAddOns()
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

const terrain = 'V,-1,-16,-0.6\nV,61,-16,-0.6\nV,61,0,1\nV,-1,0,1\nF,1,2,3\nF,1,3,4'
const field = (name: string) => screen.getByLabelText(name)
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function edit(label: string, value: string) {
  const box = field(label)
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value } })
  fireEvent.blur(box)
}
function choose(label: string, name: string) {
  const option = within(field(label)).getByRole('option', { name })
  const value = option.getAttribute('value')
  if (!value) throw new Error('No value for ' + name)
  edit(label, value)
  return value
}
function add(kind: 'string' | 'terrain', name: string, data: string) {
  click('Import target data')
  edit('Target data type', kind)
  edit('Target data name', name)
  edit('Target CSV', data)
  click('Import source')
  expect(button('Import target data')).toHaveAttribute('aria-expanded', 'false')
}
function project() {
  const model = twoLevels('linked')
  model.ok(corridorCommand('road', 'L1', toDesign(toDraft())))
  model.ok(corridorCommand('other', 'L1', toDesign({
    ...toDraft(), name: 'Survey axis', alignment: [['-1', '-7.7', '0'], ['61', '-7.7', '0']],
    profile: [['0', '0.65', '0'], ['62', '0.65', '0']],
  })))
  const host = renderCivil(model.head, { selectedIds: ['road'], submit(command) {
    const result = model.submit(command)
    return result.ok ? null : result.message
  } })
  host.command('workspace')
  host.command('targets')
  edit('Template point', '1')
  edit('Chainage (m)', '25')
  const apply = () => {
    expect(button('Apply changes')).toBeEnabled()
    click('Apply changes')
    host.update({ model: model.head })
    return listCorridors(model.head).find(r => r.id === 'road')?.design
  }
  return { apply, host }
}

it('binds a second alignment and a TIN, and resamples Z when only the offset changes', () => {
  const { apply } = project()
  add('terrain', 'Survey ground', terrain)
  expect(field('Horizontal target')).not.toHaveTextContent('Terrain')
  choose('Horizontal target', 'Alignment · Survey axis')
  choose('Vertical target', 'Terrain · Survey ground')
  edit('Horizontal adjustment (m)', '0.2')
  edit('Vertical adjustment (m)', '0.03')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.500 m · Z 0.280 m')
  const saved = apply()
  expect(saved?.template[1]?.target).toMatchObject({
    horizontalSource: { kind: 'alignment', adjustMm: 200 },
    verticalSource: { kind: 'terrain', adjustMm: 30 },
  })
  edit('Horizontal target', '')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.000 m · Z 0.230 m')
  choose('Vertical target', 'Alignment · Survey axis')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.000 m · Z 0.650 m')
  click('Create offset target')
  edit('Target offset (m) 1', '0.25')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.250 m · Z 0.650 m')
  click('Release both targets')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.000 m · Z 0.000 m')
})

it('preserves the string ID on reload, refuses invalid data, and can undo loss of coverage', () => {
  const { apply, host } = project()
  add('string', 'Survey string', 'X,Y,Z\n-1,-7.55,0.075\n61,-7.55,0.075')
  const horizontal = choose('Horizontal target', 'String · Survey string')
  choose('Vertical target', 'String · Survey string')
  edit('Vertical adjustment (m)', '0.1')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.450 m · Z 0.175 m')
  const before = apply()
  click('Import target data')
  expect(button('Remove Survey string')).toBeDisabled()
  click('Reload Survey string')
  edit('Target CSV', 'X,Y,Z\n-1,,0.075\n61,-7.55,0.075')
  click('Replace source')
  expect(screen.getByText(/Check target CSV row 2/)).toBeInTheDocument()
  expect(field('Solved template point')).toHaveTextContent('Offset 0.450 m · Z 0.175 m')
  edit('Target CSV', '-1,-7.25,0.08\n32,-7.25,0.08')
  click('Replace source')
  expect(button('Apply changes')).toBeDisabled()
  expect(field('Horizontal target')).toHaveValue(horizontal)
  act(() => host.document().history?.undo())
  expect(field('Solved template point')).toHaveTextContent('Offset 0.450 m · Z 0.175 m')
  click('Import target data')
  click('Reload Survey string')
  edit('Target CSV', '-1,-7.25,0.08\n61,-7.25,0.08')
  edit('Target data name', 'Revised string')
  click('Replace source')
  expect(field('Horizontal target')).toHaveValue(horizontal)
  expect(field('Solved template point')).toHaveTextContent('Offset 0.750 m · Z 0.180 m')
  const after = apply()
  expect(after?.targetSources?.[0]?.name).toBe('Revised string')
  expect(after?.template[1]?.target).toEqual(before?.template[1]?.target)
  edit('Vertical target', 'relative')
  edit('Target height (m) 1', '-0.08')
  expect(field('Solved template point')).toHaveTextContent('Offset 0.750 m · Z -0.080 m')
  click('Release both targets')
  click('Import target data')
  click('Remove Revised string')
  expect(field('Horizontal target')).not.toHaveTextContent('Revised string')
})

it('round trips one-based terrain faces and rejects collapsed faces, blanks and bad indices', () => {
  const parse = (csv: string) => parseTargetCsv('terrain', 'import:tin', 'Test', csv)
  const data = parse(terrain)
  if (data.kind !== 'terrain') throw new Error('Expected TIN')
  expect(targetCsv(data)).toBe(terrain)
  expect(data.faces[1]).toEqual({ a: 0, b: 2, c: 3 })
  expect(() => parse(terrain.replace('F,1,3,4', 'F,1,1,4'))).toThrow(/triang/i)
  expect(() => parse(terrain.replace('F,1,3,4', 'F,0,3,4'))).toThrow(/vertices/i)
  expect(() => parse(terrain.replace('V,-1,-16', 'V,,0'))).toThrow(/row 1/i)
  expect(() => parseTargetCsv('string', 'import:c', 'Bad', '0,0,7\n0,0,8')).toThrow(/consecutive/i)
})

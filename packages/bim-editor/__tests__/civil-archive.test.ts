/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { strFromU8, unzipSync } from 'fflate'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { civilExchange, corridorCommand, defaultRoadAsset, readCivilProject } from '@permitzip/bim-pack-civil/ui'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { toDesign, toDraft } from '../src/editor/civil/corridor-draft'
import { civilArchive } from '../src/editor/civil/civil-archive'

beforeAll(() => installFirstPartyAddOns())

test('exchange package inventory, timestamps and individual records refer to one reopenable model', () => {
  const model = twoLevels('archive')
  const d = toDesign(toDraft())
  const lights = defaultRoadAsset('lighting', 'L1', d.startStationMm, -4100, d.startStationMm + 31000)
  expect(model.submit(corridorCommand('road', 'L1', { ...d, assets: [lights] })).ok).toBe(true)
  const generatedAt = new Date('2026-05-20T14:35:07.450Z')
  const files = unzipSync(civilArchive(model.head, generatedAt))
  function read(name: string) {
    const bytes = files[name]
    if (!bytes) throw new Error('Missing entry ' + name)
    return strFromU8(bytes)
  }
  const view = civilExchange(model.head)
  const assets = view.corridors.flatMap(r => r.assets)
  expect(assets).toHaveLength(2)
  const expected = Object.entries(files).filter(([name]) => name !== 'manifest.json')
    .map(([name, bytes]) => ({ name, bytes: bytes.length }))
  expect(JSON.parse(read('manifest.json'))).toMatchObject({
    projectId: model.head.modelId, revision: model.head.revision, assets: 2, entries: expected, generatedAt: generatedAt.toISOString(),
  })
  expect(read('project.xml')).toContain('date="2026-05-20" time="14:35:07Z"')
  expect(readCivilProject(read('project.json'), 'test').elements).toEqual(model.head.elements)
  expect(JSON.parse(read('alignments.json'))).toEqual(view.corridors.map(r => r.alignment))
  expect(JSON.parse(read('assets.json'))).toEqual(assets)
  for (const asset of assets) expect(JSON.parse(read('assets/' + asset.AssetId + '.json'))).toEqual(asset)
})

// SPDX-License-Identifier: Apache-2.0
/**
 * node --import tsx scripts/build-mill-lane-native.ts /path/to/proposed/model.json /path/to/native.json
 *
 * Synthetic R08 practice model for editing native road strips. The two fixed
 * lane widths on each axis use the junction cross-section throughout, omitting
 * the corridor tapers. Both roads have additional 1.85 m example footways.
 * The native path takes grade breaks, so sample each vertical curve at 24
 * intervals. All positions are local millimetres on the Proposed site grid.
 */
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { commandSchema, pathPieces, planCommit, readModelSnapshot, withUpgradePolicy, type ModelState } from '@permitzip/bim-kernel'
import { withModelStatePacks } from '@permitzip/bim-kernel/packs'
import { bindModelPacks, PackSet } from '@permitzip/bim-pack'
import {
  alignmentPath, CIVIL_PACK, readCorridor, roadJunctionReport, roadNetwork, roadReport, verticalAt, type CorridorDesign,
} from '@permitzip/bim-pack-civil'

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error('Supply the Mill Lane Proposed model.json and a new output path.')
const source = readModelSnapshot(readFileSync(input, 'utf8'), input)
assert.equal(source.modelId, 'mill-lane-proposed')
const site = source.elements.site, datum = source.elements['site-datum']
assert(site?.kind === 'site' && datum?.kind === 'level' && datum.elevationMm === 0)
const dale = readCorridor(source.elements['r08-dale']), mill = readCorridor(source.elements['r08-mill'])
assert.equal(dale.levelId, datum.id)
assert.equal(mill.levelId, datum.id)
assert.equal(mill.design.junction?.mainId, dale.id)
assert.equal(mill.design.junction?.stationMm, 1200000)

const modelId = 'mill-lane-native'
bindModelPacks(modelId, PackSet.create([CIVIL_PACK]))
let model: ModelState = {
  modelId, revision: source.revision, settings: source.settings,
  elements: { site, [datum.id]: datum }, connections: [],
}

function apply(input: unknown) {
  const command = withModelStatePacks(model, () => commandSchema.parse(input))
  const result = withUpgradePolicy(() => true, () => planCommit(model, [], {
    command, idempotencyKey: 'native-practice-' + model.revision, baseRevision: model.revision,
    actor: { id: 'agent:mill-lane', name: 'Mill Lane synthetic fixture', kind: 'agent' },
  }, () => '2026-12-31T00:00:00.000Z'))
  if (!result.ok) throw new Error(command.type + ' — ' + result.error.message)
  model = result.model
}

function profile(design: CorridorDesign) {
  return design.profile.flatMap(({ stationMm, elevationMm, curveLengthMm }) => {
    if (!curveLengthMm) return [{ stationMm, elevationMm }]
    return Array.from({ length: 25 }, (_, i) => {
      const station = stationMm + (i - 12) * curveLengthMm / 24
      return { stationMm: station, elevationMm: verticalAt(design.profile, station).elevationMm }
    })
  })
}

function lay({ id, design }: typeof dale, points: { x: number, y: number, radiusMm?: number }[], widthMm: number) {
  const alignmentId = id + '-axis'
  apply({ type: 'civil.create_alignment', id: alignmentId, levelId: dale.levelId, name: design.name, points,
    startStationMm: design.startStationMm, profile: profile(design) })
  const concrete = 'civil.concrete_sidewalk'
  const edge = [
    { use: 'lane', widthMm, fallPct: 2.5, depthMm: design.depthMm, materialId: 'civil.asphalt_paving' },
    { use: 'curb', widthMm: 150, stepMm: 125, depthMm: 285, materialId: concrete },
    { use: 'sidewalk', widthMm: 1850, fallPct: -2, depthMm: 100, materialId: concrete },
  ]
  apply({ type: 'civil.layout_road', roadId: id, name: design.name, alignmentId, left: edge, right: edge })
}

lay(dale, [{ x: -120000, y: 0 }, { x: 120000, y: 0 }], 5000)
// The two tangent extensions intersect at (0, 52 m). The radius is at
// this virtual intersection in the native command.
lay(mill, [{ x: 0, y: 0 }, { x: 0, y: 52000, radiusMm: 170000 }, { x: 5280, y: 76000 }], 3400)
const junctionId = 'r08-junction'
apply({ type: 'civil.layout_junction', junctionId, name: 'Dale Road / Mill Lane',
  throughRoadId: dale.id, sideRoadId: mill.id, sideEnd: 'start', leftRadiusMm: 6200, rightRadiusMm: 6200 })

// Read back the serialized fixture through the same entry point as the browser.
const json = JSON.stringify(model, null, 2) + '\n'
const restored = readModelSnapshot(json, output)
withModelStatePacks(restored, () => {
  const network = roadNetwork(restored)
  assert.deepEqual(network.notRead, [])
  assert.deepEqual(network.unjoined, [])
  assert.equal(network.edges.length, 3)
  for (const { id, design } of [dale, mill]) {
    const road = roadReport(restored, { roadId: id })
    if ('refused' in road) throw new Error(road.refused)
    assert.deepEqual(road.problems, [])
    assert.equal(road.strips.length, 6)
    assert.equal(road.fromStationMm, design.startStationMm)
    const end = design.profile.at(-1)
    assert(road.toStationMm !== null && end && Math.abs(road.toStationMm - end.stationMm) < .001)
    const axis = alignmentPath(restored.elements, road.alignmentId)
    assert(axis)
    const pieces = pathPieces(axis.path)
    assert.equal(pieces.length + 1, design.alignment.length)
    for (const [i, piece] of pieces.entries()) {
      const p = design.alignment[i + 1]
      assert(p && Math.hypot(p.xMm - piece.to.x, p.yMm - piece.to.y) < .001)
      if (i === 1) assert(piece.kind === 'arc' && Math.abs(piece.radiusMm - 170000) < .001 && piece.sweep < 0)
    }
    const area = road.strips.reduce((sum, s) => sum + (s.areaM2 ?? 0), 0)
    // The two arc offsets cancel. Only the through road's left kerb and footway
    // are clipped. The side road's strips all stop at the 11.2 m mouth.
    const expected = id === dale.id ? 240 * 14 - 19.2 * 2 : (76.429398242 - 11.2) * 10.8
    assert(Math.abs(area - expected) < .000001)
    console.log(road.name, road.lengthM, 'm', area, 'm²')
  }
  const junction = roadJunctionReport(restored, junctionId)
  if ('refused' in junction) throw new Error(junction.refused)
  assert.deepEqual(junction.problems, [])
  assert.equal(junction.throughStationMm, 1200000)
  assert(junction.mouthStationMm !== null && Math.abs(junction.mouthStationMm - 11200) < .001)
  const [lo, hi] = junction.corners.map(c => c.throughStationMm).sort((a, b) => a - b)
  assert(lo !== undefined && hi !== undefined && Math.abs(lo - 1190400) < .001 && Math.abs(hi - 1209600) < .001)
  console.log(junction.name, junction.parts.reduce((area, p) => area + (p.areaM2 ?? 0), 0), 'm²')
})
writeFileSync(output, json, { flag: 'wx' })

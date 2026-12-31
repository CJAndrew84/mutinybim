// SPDX-License-Identifier: Apache-2.0
/** @jest-environment node */
import { returnGrip, type KerbView } from '../src/editor/civil/kerb-geometry'

it.each([1, -1])('constrains a mirrored kerb grip to its tangent and holds the opposite radius (%i)', sign => {
  // Entry travels east. 6 m / 30° into 9 m / 60°. ARC2 starts at the shared 30° tangent.
  const end = 6000 + 1500 * Math.sqrt(3)
  const curve: KerbView = { lengthMm: 4000 * Math.PI, side: sign > 0 ? 'left' : 'right', throughStationMm: 0, sideStationMm: end, turnDeg: 90, strips: [],
    points: [
      { x: 0, y: 0, z: 0, stationMm: 0 },
      { x: 3000, y: sign * (6000 - 3000 * Math.sqrt(3)), z: 0, stationMm: 1000 * Math.PI },
      { x: 7500, y: sign * end, z: 0, stationMm: 4000 * Math.PI },
    ] }
  const d = { exitRadiusMm: 9000, splitPct: 100 / 3 }
  const entry = returnGrip(curve, 6000, d, false)
  const exit = returnGrip(curve, 6000, d, true)
  expect(entry?.moved({ x: -500, y: 500 }).mm).toEqual(7000)
  expect(exit?.moved({ x: 200, y: sign * 500 * Math.sqrt(3) }).mm).toEqual(10000)
  expect(exit?.moved({ x: 500, y: 0 }).mm).toEqual(9000)
  expect(exit?.separate).toBe(true)
})

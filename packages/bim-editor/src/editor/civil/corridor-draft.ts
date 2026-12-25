// SPDX-License-Identifier: Apache-2.0
import { corridorLengthMm, type CorridorDesign, type CorridorReport } from '@permitzip/bim-pack-civil/ui'

/** Keep incomplete edits as text. An empty cell must never become a zero coordinate. */
export type Rows = readonly (readonly string[])[]
export interface Draft {
  readonly name: string
  readonly start: string
  readonly interval: string
  readonly depth: string
  readonly alignment: Rows
  readonly profile: Rows
  readonly template: Rows
  readonly widths: Rows
  readonly sectionDirection: string
}

export function item<T>(items: readonly T[], index: number): T {
  const value = items.at(index)
  if (value === undefined) throw new Error('Incomplete corridor data.')
  return value
}

const crown: Rows = [['-3.65', '-0.09125'], ['0', '0'], ['3.65', '-0.09125']]
export const templates: Record<string, Rows> = {
  'Road · 7.3 m crown': crown,
  'Road · 6 m with verges': [['-4.5', '-0.135'], ['-3', '-0.075'], ['0', '0'], ['3', '-0.075'], ['4.5', '-0.135']],
  'Path · 3 m single fall': [['-1.5', '-0.03'], ['0', '0'], ['1.5', '0.03']],
}

const metres = (mm: number) => String(mm / 1000)
export function toDraft(design?: CorridorDesign): Draft {
  if (!design) return {
    name: 'Access road', start: '0', interval: '5', depth: '0.35',
    alignment: [['0', '-8', '0'], ['60', '-8', '0']],
    profile: [['0', '-0.25', '0'], ['60', '0.35', '0']],
    template: crown, widths: [], sectionDirection: '',
  }
  return {
    name: design.name, start: metres(design.startStationMm), interval: metres(design.intervalMm), depth: metres(design.depthMm),
    alignment: design.alignment.map(p => [metres(p.xMm), metres(p.yMm), String(p.bulge ?? 0)]),
    profile: design.profile.map(p => [metres(p.stationMm), metres(p.elevationMm), metres(p.curveLengthMm ?? 0)]),
    widths: (design.widths ?? []).map(p => [metres(p.stationMm), metres(p.leftMm), metres(p.rightMm)]),
    sectionDirection: design.sectionDirectionDeg === undefined ? '' : String(design.sectionDirectionDeg),
    template: design.template.map(p => [metres(p.offsetMm), metres(p.deltaMm)]),
  }
}

function number(text: string | undefined, label: string): number {
  if (!text?.trim() || !Number.isFinite(Number(text))) throw new Error(`Enter a number for ${label}.`)
  return Number(text)
}

/** End stations follow the plan length. Intermediate stations are authored absolute chainages. */
export function toDesign(draft: Draft): CorridorDesign {
  const startStationMm = number(draft.start, 'start chainage') * 1000
  const alignment = draft.alignment.map(([x, y, b], i) => ({
    xMm: number(x, `easting at point ${i + 1}`) * 1000,
    yMm: number(y, `northing at point ${i + 1}`) * 1000,
    ...(i < draft.alignment.length - 1 && number(b, `bulge at point ${i + 1}`) !== 0 ? { bulge: Number(b) } : {}),
  }))
  const end = startStationMm + corridorLengthMm(alignment)
  return {
    name: draft.name.trim(), startStationMm, alignment,
    intervalMm: number(draft.interval, 'section interval') * 1000,
    depthMm: number(draft.depth, 'depth') * 1000,
    ...(draft.sectionDirection.trim() ? { sectionDirectionDeg: number(draft.sectionDirection, 'section direction') } : {}),
    ...(draft.widths.length ? { widths: draft.widths.map(([station, left, right], i) => ({
      stationMm: number(station, `width chainage ${i + 1}`) * 1000,
      leftMm: number(left, `left width ${i + 1}`) * 1000, rightMm: number(right, `right width ${i + 1}`) * 1000,
    })) } : {}),
    template: draft.template.map(([offset, delta], i) => ({
      offsetMm: number(offset, `offset at vertex ${i + 1}`) * 1000,
      deltaMm: number(delta, `height at vertex ${i + 1}`) * 1000,
    })),
    profile: draft.profile.map(([station, z, curve], i) => ({
      stationMm: i === 0 ? startStationMm : i === draft.profile.length - 1 ? end : number(station, `chainage at point ${i + 1}`) * 1000,
      elevationMm: number(z, `level at point ${i + 1}`) * 1000,
      ...(i > 0 && i < draft.profile.length - 1 && number(curve, `curve length at point ${i + 1}`) !== 0 ? { curveLengthMm: Number(curve) * 1000 } : {}),
    })),
  }
}

export function sectionCsv(design: CorridorDesign, report: CorridorReport): string {
  const rows = ['chainage_m,offset_left_m,easting_m,northing_m,design_level_m,formation_level_m,ground_level_m,grade_pct']
  report.sections.forEach((s, i) => s.points.forEach((p, j) => {
    const ground = report.groundMm?.[i]?.[j]
    rows.push([s.stationMm, p.offsetMm ?? item(design.template, j).offsetMm, p.x, p.y, p.z, p.z - design.depthMm]
      .map(v => (v / 1000).toFixed(6)).concat(ground == null ? '' : (ground / 1000).toFixed(6), s.gradePct.toFixed(5)).join(','))
  }))
  return rows.join('\r\n') + '\r\n'
}

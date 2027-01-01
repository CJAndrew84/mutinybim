// SPDX-License-Identifier: Apache-2.0
import { strToU8, zipSync } from 'fflate'
import { drainageSchedule, type DrainageJob, type DynamicSettings } from '@permitzip/bim-pack-civil/ui'
import type { StormResult } from './swmm-engine'

export function stormArchive(job: DrainageJob, settings: DynamicSettings, results: StormResult[]) {
  const files: Record<string, Uint8Array> = {}
  const write = (name: string, contents: string) => { files[name] = strToU8(contents) }
  const scenarios = results.map(({ scenario, input, summary, report, interval, series, count }) => {
    const folder = scenario + '/'
    write(folder + 'network.inp', input.inp)
    write(folder + 'network.rpt', report)
    write(folder + 'nodes.csv', drainageSchedule(summary.nodes))
    write(folder + 'links.csv', drainageSchedule(summary.links))
    write(folder + 'series.csv', drainageSchedule(series.map(({ id, unit }, i) => ({ column: 'v' + i, id, unit }))))
    const lines = ['seconds,' + series.map((_, i) => 'v' + i).join(',')]
    for (let i = 0; i < count; i++) {
      lines.push((i + 1) * interval + ',' + series.map(s => s.values[i]?.toPrecision(8)).join(','))
    }
    write(folder + 'hydrographs.csv', lines.join('\r\n') + '\r\n')
    return { scenario, ids: input.ids, notes: input.notes, areaM2: input.areaM2, offsiteLps: input.offsiteLps,
      summary, intervalSeconds: interval, periods: count }
  })
  write('study.json', JSON.stringify({
    status: 'Engineering review only', solver: 'EPA SWMM 5.2.2 DYNWAVE', revision: job.Revision,
    roads: job.SourceFingerprint, design: job.Settings, option: job.Search, settings, scenarios,
    connection: job.Assessment?.connection, reused: job.Assessment?.reused, diversions: job.Diversions,
    basis: 'System volumes rounded to whole cubic metres. Read network.rpt for solver diagnostics. Series use reporting intervals.',
  }, null, 2))
  const bytes = zipSync(files, { level: 3 })
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.download = 'drainage-dynamic-r' + job.Revision + '.zip'
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

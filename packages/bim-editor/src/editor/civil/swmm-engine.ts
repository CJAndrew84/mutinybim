// SPDX-License-Identifier: Apache-2.0
import { buildDynamicInput, type DrainageJob, type DynamicScenario, type DynamicSettings } from '@permitzip/bim-pack-civil/ui'
import { readSwmmOutput, routingSummary } from './swmm-results'

/** A fresh in-memory filesystem and solver for every run. Only the Civil
 * builder can supply the INP. There is no network or user file access. */
export async function routeStorm(job: DrainageJob, scenario: DynamicScenario, settings: DynamicSettings, signal: AbortSignal) {
  signal.throwIfAborted()
  const input = buildDynamicInput(job, scenario, settings)
  const { default: createModule } = await import('@fileops/swmm-wasm-web')
  const quiet = () => undefined
  const solver = await createModule({ print: quiet, printErr: quiet })
  signal.throwIfAborted()
  solver.FS.writeFile('run.inp', input.inp)
  const ptr = solver._malloc(8)
  if (!ptr) throw Error('Insufficient memory to run SWMM.')
  let running = false
  let status = 0
  try {
    status = solver.ccall('swmm_open', 'number', ['string', 'string', 'string'], ['run.inp', 'run.rpt', 'run.out'])
    if (!status) status = solver._swmm_start(1)
    if (!status) {
      running = true
      let since = performance.now()
      let steps = 0
      do {
        if (++steps > 5_000_000) throw Error('Routing limit reached. Check levels, short links and event duration.')
        status = solver._swmm_step(ptr)
        if (steps % 32 === 0 && performance.now() - since > 30) {
          await new Promise(resolve => setTimeout(resolve, 0))
          signal.throwIfAborted()
          since = performance.now()
        }
      } while (!status && (solver.HEAPF64[ptr / 8] ?? 0) > 0)
      const end = solver._swmm_end()
      running = false
      status ||= end
      if (!status) status = solver._swmm_report()
    }
  } finally {
    if (running) solver._swmm_end()
    solver._swmm_close()
    solver._free(ptr)
  }
  const report = new TextDecoder().decode(solver.FS.readFile('run.rpt'))
  const error = report.match(/ERROR \d+[^\r\n]*/)?.[0]
  if (status || error) throw Error(error || 'SWMM error ' + status)
  return { scenario, input, report, summary: routingSummary(report, input.ids),
    ...readSwmmOutput(solver.FS.readFile('run.out'), input.ids) }
}

export type StormResult = Awaited<ReturnType<typeof routeStorm>>

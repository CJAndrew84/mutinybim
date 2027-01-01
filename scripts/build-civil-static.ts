// SPDX-License-Identifier: Apache-2.0
/** node --import tsx scripts/build-civil-static.ts [path/to/model.json | folder-with-staged-models] */
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Plugin } from 'esbuild'
import { buildEditorDemo, DEMO_DIR, REPO_ROOT } from '../packages/bim-editor/demo/build'
import { DEFAULT_SETTINGS, asRevision, executeCommand, readModelSnapshot, type ModelState } from '@permitzip/bim-kernel'

const entryDir = path.join(DEMO_DIR, 'civil-static')
const output = path.join(REPO_ROOT, 'dist/civil-static')
const site = output + '.building'
const dist = path.join(site, 'dist')

/** Only this bundle's model-session constructor uses the local transport. Nothing mutates global WebSocket. */
const local: Plugin = {
  name: 'civil-static-host',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]editor[\\/]model-session\.ts$/ }, async args => {
      const source = await readFile(args.path, 'utf8')
      if (!source.includes('new WebSocket(authority.url)')) throw new Error('ModelSession transport changed. Check the local adapter.')
      const socket = JSON.stringify(path.join(entryDir, 'transport.ts'))
      return { loader: 'ts', contents: `import { BrowserSocket as WebSocket } from ${socket}\n` +
        source.replace('viewer.workBox()', 'viewer.workBox(3)').replaceAll('/api/building-model/fragments-worker', '/dist/fragments-worker.mjs') }
    })
  },
}

const source = process.argv[2] ?? process.env.CIVIL_MODEL_PATH
let directory: string | undefined

async function seed() {
  const file = directory ? path.join(directory, 'model.json') : source
  if (file) {
    const text = await readFile(file, 'utf8')
    readModelSnapshot(text, file)
    return text
  }
  const empty: ModelState = { modelId: 'civil-project', revision: asRevision(0), elements: {}, connections: [], settings: { ...DEFAULT_SETTINGS, unitSystem: 'metric' } }
  const result = executeCommand(empty, { type: 'create_level', levelId: 'L1', name: 'Site', elevationMm: 0 })
  if (!result.ok) throw new Error(result.error.message)
  return JSON.stringify(result.model)
}

async function run() {
  if (source && (await stat(source)).isDirectory()) directory = source
  const model = await seed()
  const native = directory && (await readdir(directory, { withFileTypes: true })).some(f => f.isFile() && f.name === 'native.json')
  await rm(site, { recursive: true, force: true })
  await mkdir(site, { recursive: true })
  await buildEditorDemo({ entry: path.join(entryDir, 'entry.tsx'), outDir: dist, plugins: [local], fileWorker: true, cssSources: [entryDir] })
  // Strip build diagnostics, absolute paths and source maps from the public output.
  for (const file of await readdir(dist, { recursive: true })) {
    if (file.endsWith('.map') || file === 'report.json') await rm(path.join(dist, file))
  }
  const copy = (from: string, target: string) => cp(path.resolve(REPO_ROOT, from), path.join(site, target), { recursive: true })
  await Promise.all([
    copy('public/mutinybim/fonts', 'mutinybim/fonts'), copy('public/mutinybim/firm', 'mutinybim/firm'),
    copy('packages/bim-ui/assets', 'assets/bim-ui'),
    copy('node_modules/@thatopen/fragments/dist/Worker/worker.mjs', 'dist/fragments-worker.mjs'),
    ...['images', 'cmaps', 'standard_fonts', 'wasm', 'iccs'].map(name =>
      copy('node_modules/pdfjs-dist/' + (name === 'images' ? 'web/' : '') + name, 'pdfjs/' + name)),
    ...['dist/chunks', 'dist'].flatMap(prefix => [
      copy('node_modules/manifold-3d/manifold.wasm', prefix + '/manifold.wasm'),
      copy('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', prefix + '/pdfjs-dist/build/pdf.worker.min.mjs'),
    ]),
    ...['dist/chunks', 'dist', '.'].flatMap(prefix => ['web-ifc.wasm', 'web-ifc-mt.wasm'].map(name => copy('node_modules/web-ifc/' + name, prefix + '/' + name))),
    copy('LICENSE', 'LICENSE.txt'), copy('NOTICE', 'NOTICE.txt'), copy('THIRD_PARTY_LICENSES.md', 'THIRD_PARTY_LICENSES.txt'),
    writeFile(path.join(site, 'model.json'), model),
    writeFile(path.join(site, 'references.json'), '[]'),
    writeFile(path.join(site, 'index.html'), `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><title>Civil infrastructure · MutinyBIM</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
${native ? '<meta name="civil-native-stage" content="available">' : ''}
<link rel="icon" type="image/svg+xml" href="/assets/bim-ui/mutiny-icon.svg">
<link rel="stylesheet" href="/dist/styles.css"></head>
<body><div id="app"><p role="status">Opening your local civil model…</p></div><script type="module" src="/dist/app.js"></script></body></html>`),
  ])
  // Both Civil's native search and the original workbench/worker use the same engine source.
  await copy('packages/bim-editor/demo/civil-static/alignfinder-workbench', 'alignfinder')
  await copy('packages/bim-editor/demo/civil-static/geographic-data', 'geographic-data')
  for (const name of await readdir(path.resolve(REPO_ROOT, 'packages/bim-pack-civil/src/alignfinder-shared'))) {
    if (name.endsWith('.js')) await copy('packages/bim-pack-civil/src/alignfinder-shared/' + name, 'alignfinder/' + name)
  }
  // A supplied directory is a public seed bundle. Only copy plain JSON and reference fragments.
  if (directory) {
    for (const file of await readdir(directory, { withFileTypes: true })) {
      if (!file.isFile() || file.name === 'model.json' || !/^[a-z0-9_.-]+\.(json|frag)$/i.test(file.name)) continue
      const src = path.resolve(directory, file.name)
      if (['existing.json', 'studies.json', 'coordination.json', 'assemblies.json', 'native.json'].includes(file.name)) readModelSnapshot(await readFile(src, 'utf8'), src)
      await copy(src, file.name)
    }
  }
  if (directory) {
    const { convertExampleRoads } = await import('./mill-lane-details')
    await convertExampleRoads(site)
  }
  await rm(output, { recursive: true, force: true })
  await rename(site, output)
  console.log('Serve ' + output + ' at the site root.')
}
run().catch((error: unknown) => { console.error(error); process.exitCode = 1 })

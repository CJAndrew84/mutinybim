// SPDX-License-Identifier: Apache-2.0
import { strToU8, zipSync } from 'fflate'
import type { ModelState } from '@permitzip/bim-kernel'
import { assemblyCsv, assemblyLibraryJson, buildCorridor, listCorridors, civilDxf, civilExchange, civilFieldCsv, finiteJson, projectLandXml } from '@permitzip/bim-pack-civil/ui'

/** All files derive from a single immutable revision. Paths never contain user-entered values. */
export function civilArchive(model: ModelState, generatedAt = new Date()) {
  const view = civilExchange(model)
  const assets = view.corridors.flatMap(r => r.assets)
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(finiteJson({ ...model, civilExchange: view })),
    'alignments.json': strToU8(finiteJson(view.corridors.map(r => r.alignment))),
    'assets.json': strToU8(finiteJson(assets)),
    'project.xml': strToU8(projectLandXml(model, { generatedAt })),
    'survey.csv': strToU8(civilFieldCsv(view)),
    'reference.dxf': strToU8(civilDxf(view)),
    'README.txt': strToU8([
      'MutinyBIM Civil · ' + view.projectId + ' · revision ' + view.revision,
      'Open project.json in MutinyBIM for editable geometry. The model includes native elements and excludes linked files.',
      'Import project.xml as LandXML 1.2 in a matching metric grid. Confirm CRS, scale, origin, vertical datum and stationing first.',
      'Importing in another host can drop relationships, templates, controls, properties and part definitions. Review its import report.',
      'alignments.json is an array for a compatible adapter. Profile XY means chainage and elevation, in metres.',
      'assets.json is a schedule. Each assets/ file contains one version 1 record. Keep its source ID when updating.',
      'Where present, assemblies/ has component quantities by road in ground units and libraries/ has reusable definitions in mm.',
      'survey.csv lists shared grid points. Return curves have an outgoing bulge. Other offsets are sampled.',
      'reference.dxf contains sampled 3D lines, asset points and TINs in metres. It has no native road objects.',
      'The desktop products were not run during export. Check the receiving model before use.',
    ].join('\r\n')),
  }
  for (const [i, road] of listCorridors(model).entries()) {
    const d = road.design
    if (d.assemblies?.length) files['assemblies/road-' + (i + 1) + '.csv'] = strToU8(assemblyCsv(d, buildCorridor(d)))
    if (d.assemblyLibrary?.length) files['libraries/road-' + (i + 1) + '.json'] = strToU8(assemblyLibraryJson(d.assemblyLibrary))
  }
  for (const a of assets) {
    const path = 'assets/' + a.AssetId + '.json'
    if (files[path]) throw new Error('Duplicate asset key for ' + a.instance + '.')
    files[path] = strToU8(finiteJson(a))
  }
  files['manifest.json'] = strToU8(finiteJson({
    format: view.format, version: view.version, generatedAt: generatedAt.toISOString(), projectId: model.modelId, revision: model.revision, coordinates: view.coordinates,
    alignments: view.corridors.map(r => ({ id: r.id, name: r.name, stableId: r.alignment.Id,
      start: r.alignment.StartStation, end: r.alignment.EndStation, length: r.alignment.Length, junction: r.junction })),
    assets: assets.length, networks: view.networks.length, terrain: view.surfaces.length,
    entries: Object.entries(files).map(([name, bytes]) => ({ name, bytes: bytes.length })),
  }))
  return zipSync(files, { level: 4 })
}

export function saveCivilArchive(model: ModelState) {
  const bytes = civilArchive(model)
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.download = model.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-r' + model.revision + '-exchange.zip'
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

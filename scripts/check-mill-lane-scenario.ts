// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {readModelSnapshot, previewDesignScenario, canonicalJson} from '../packages/bim-kernel/src/index'
import {InMemoryBranchHost} from '../packages/bim-sync/src/index'
import {bindPinnedPacks} from '../packages/bim-editor/src/contracts/building-model/installed-packs'
import {corridorCommand,listCorridors} from '../packages/bim-pack-civil/src/ui'
import {localScenarioOption} from '../packages/bim-editor/demo/civil-static/scenario-history'
import {scenarioMetrics} from '../packages/bim-editor/demo/civil-static/scenario-metrics'
import {exportIfc, readStep, danglingReferences} from '../packages/bim-ifc/src/index'
async function run() {
const source = process.argv[2]; if (!source) throw Error('Supply the synthetic Proposed R08 model.json')
const seed = readModelSnapshot(await readFile(source,'utf8'),'R08')
bindPinnedPacks(seed)
const host=await InMemoryBranchHost.start(seed)
const actor={id:'test-local',name:'Local test',kind:'human' as const}
const pin=await host.registry.saveVersion({modelId:seed.modelId,revision:seed.revision,name:'R08 baseline',savedBy:actor.id})
const create=async(name:string)=>{const b=await host.registry.create({baseModelId:seed.modelId,baseRevision:seed.revision,name,createdBy:actor.id});const line=await host.open(b.modelId);if(!line)throw Error('No branch');return {b,line}}
const a=await create('Junction widening'), b=await create('Drainage catchment study'), untouched=await create('Unchanged control')
const mainBefore=canonicalJson(await host.main.store.head())
const original=listCorridors(seed).find(r=>r.id==='r08-mill')
if (!original?.design.junction) throw Error('Missing Mill Lane junction')
const junction=original.design.junction
const change=await a.line.sequencer.submit({actor,baseRevision:seed.revision,idempotencyKey:'road-edit',command:corridorCommand(original.id,original.levelId,{...original.design,junction:{...junction,leftRadiusMm:7200}},original.version)})
assert.equal(change.status,'committed',JSON.stringify(change))
const drainage=await b.line.sequencer.submit({actor,baseRevision:seed.revision,idempotencyKey:'drainage-edit',command:{type:'create_zone',zoneId:'scenario-catchment',name:'Concept catchment study',purpose:'drainage_catchment',outline:{levelId:'site-datum',outline:[{x:30000,y:15000},{x:40000,y:15000},{x:40000,y:25000},{x:30000,y:25000}]}}})
assert.equal(drainage.status,'committed',JSON.stringify(drainage))
const save=async (x:typeof a)=>host.registry.saveVersion({modelId:x.b.modelId,revision:(await x.line.store.head()).revision,name:x.b.name,savedBy:actor.id})
const ap=await save(a),bp=await save(b)
const opts=await Promise.all([localScenarioOption(host,seed.modelId,'Highways',ap),localScenarioOption(host,seed.modelId,'Drainage',bp)])
assert.equal(canonicalJson(await host.main.store.head()),mainBefore)
assert.ok(!((await untouched.line.store.head()).elements['scenario-catchment']))
assert.equal(listCorridors(await untouched.line.store.head()).find(r=>r.id==='r08-mill')!.design.junction!.leftRadiusMm,6200)
assert.equal(listCorridors(opts[0]!.snapshot).find(r=>r.id==='r08-mill')!.design.junction!.leftRadiusMm,7200)
console.log('Pinned branches:',opts.map(o=>({group:o.group,revision:o.version.revision,touched:o.touchedIds})))
const preview=previewDesignScenario(seed,pin,opts)
console.log('Scenario preview',preview.ok,preview.ok?preview.changedIds:preview.reason)
if(!preview.ok)throw Error(preview.reason)
assert.ok(preview.model.elements['scenario-catchment'])
console.log('Metrics', [seed,...opts.map(o=>o.snapshot),preview.model].map(scenarioMetrics))
const output = process.argv[3]; if (!output) throw Error('Supply a disposable output directory')
const stamp='2027-01-01T00:00:00'
const geometryHashes = new Map<string,string>()
for(const [label,m] of [['base',seed],['changed',opts[0]!.snapshot],['control',await untouched.line.store.head()],['combined',preview.model]] as const){
 const out=exportIfc({model:m, project:{name:'Mill Lane R08'},timeStamp:stamp})
 const dang=danglingReferences(readStep(out.text))
 assert.equal(dang.length,0)
 await writeFile(join(output,'r08-'+label+'.ifc'),out.text)
 const geometry = out.text.match(/=IFC(?:CARTESIANPOINTLIST3D|TRIANGULATEDFACESET)\([^;]+;/g) ?? []
 assert.ok(geometry.length > 0)
 geometryHashes.set(label,createHash('sha256').update(geometry.join('\n')).digest('hex'))
 console.log(label,out.text.length,createHash('sha256').update(out.text).digest('hex'),out.report.warnings.length)
}
assert.equal(canonicalJson(await host.main.store.head()),mainBefore)
assert.equal(geometryHashes.get('base'),geometryHashes.get('control'))
assert.notEqual(geometryHashes.get('base'),geometryHashes.get('changed'))
assert.equal(geometryHashes.get('changed'),geometryHashes.get('combined'))
console.log('Geometry hashes',Object.fromEntries(geometryHashes))
console.log('PASS R08 scenario and independent IFC serialization')
}
run().catch(e=>{console.error(e);process.exitCode=1})

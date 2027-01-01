// SPDX-License-Identifier: Apache-2.0
import { elementCount, elementKeys, branchModelId, previewDesignScenario, withUpgradePolicy, type SavedVersion } from "@permitzip/bim-kernel";
import { thisServerReads } from "../upgrade-policy";
import type { SyncClient } from "../client";

/** Detached preview is evaluated against the installed reader's known schema;
 * no sequencer write or authorization is implied by this calculation. */
export function previewRegisteredScenario(...args:Parameters<typeof previewDesignScenario>){
  return withUpgradePolicy(thisServerReads,()=>previewDesignScenario(...args));
}
type Reader=Pick<SyncClient,"confirmedModel"|"request">;
type Pin=Pick<SavedVersion,"versionId"|"revision">;
export interface SavedScenarioHeads {
  readonly baseModelId:string;
  readonly base:Pin;
  readonly options:readonly {readonly branchId:string;readonly group:string;readonly version:Pin}[];
}
const refused=(reason:string)=>({ok:false as const,reason});
/** Generic authenticated-reader adapter for a scenario whose exact saved
 * versions remain their respective committed heads. No historical model is
 * reconstructed from partial element reads. The caller must supply separate
 * authorized readers; this never opens a branch or grants access. */
export async function readSavedScenarioHeads(base:Reader,readers:ReadonlyMap<string,Reader>,spec:SavedScenarioHeads) {
  if(!spec.options.length||spec.options.length>12||new Set(spec.options.map(o=>o.branchId)).size!==spec.options.length)
    return refused("Choose one to twelve distinct option branches.");
  async function exact(reader:Reader,id:string,pin:Pin){
    const snapshot=reader.confirmedModel();
    if(!snapshot||snapshot.modelId!==id||snapshot.revision!==pin.revision)throw Error("An exact saved head is not open.");
    const list=await reader.request({type:"version_list"});
    if(list.type!=="versions"||list.head!==pin.revision||reader.confirmedModel()!==snapshot)throw Error("Saved head changed or access was refused.");
    const version=list.versions.find(v=>v.modelId===id&&v.versionId===pin.versionId&&v.revision===pin.revision);
    if(!version)throw Error("Named version is unavailable.");
    if(elementCount(snapshot.elements)>100000)throw Error("Scenario head exceeds the 100,000 record review limit.");
    return {snapshot,version};
  }
  try {
    const main=await exact(base,spec.baseModelId,spec.base);
    const registry=await base.request({type:"branch_list"});
    if(registry.type!=="branches")return refused("Authorized branch list unavailable.");
    const options=[];
    for(const select of spec.options){
      const id=branchModelId(spec.baseModelId,select.branchId);
      const branch=registry.branches.find(b=>b.modelId===id&&b.branchId===select.branchId);
      const reader=readers.get(id);
      if(!branch||!reader||branch.parentBranchId||branch.baseRevision!==main.version.revision)return refused("Option not available at this frozen baseline.");
      const row=await exact(reader,id,select.version);
      options.push({group:select.group,branch,version:row.version,snapshot:row.snapshot,
        touchedIds:[...new Set([...elementKeys(main.snapshot.elements),...elementKeys(row.snapshot.elements)])]});
    }
    const rechecked=await base.request({type:"branch_list"});
    if(rechecked.type!=="branches"||options.some(o=>!rechecked.branches.some(b=>b.modelId===o.branch.modelId&&b.baseRevision===main.version.revision)))return refused("Branch registration or access changed.");
    if(base.confirmedModel()!==main.snapshot||options.some(o=>readers.get(o.branch.modelId)?.confirmedModel()!==o.snapshot))
      return refused("Saved head changed during the review.");
    return previewRegisteredScenario(main.snapshot,main.version,options);
  } catch {return refused("Exact authorized scenario heads could not be read.");}
}

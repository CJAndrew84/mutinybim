// SPDX-License-Identifier: Apache-2.0
import type { InMemoryBranchHost } from "@permitzip/bim-sync";
import { bindPinnedPacks } from "@permitzip/bim-editor/contracts/building-model/installed-packs";
import { GEOGRAPHIC_COMPARISON } from "./geographic-project";

export async function geographicLiveHeads(host:InMemoryBranchHost,baseId:string){
  const refs=await host.registry.list(baseId);
  const comparison=refs.find(b=>b.name===GEOGRAPHIC_COMPARISON&&b.state!=="closed");
  const sources=await Promise.all(refs.filter(b=>!b.parentBranchId&&b.state!=="closed"&&b.modelId!==comparison?.modelId).map(async ref=>{
    const line=await host.open(ref.modelId);
    if(!line)throw Error("Unavailable geographic option: "+ref.name);
    const model=await line.store.head();bindPinnedPacks(model);
    return Object.values(model.elements).some(el=>el.id.startsWith("geographic-corridor-")||el.id.startsWith("geographic-route-"))?{name:ref.name.split(" · ")[0]!,model}:null;
  }));
  return {comparisonId:comparison?.modelId,sources:sources.filter((s):s is NonNullable<typeof s>=>s!==null)};
}

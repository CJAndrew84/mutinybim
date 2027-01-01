// SPDX-License-Identifier: Apache-2.0
import { elementValues, pathPieces, profileElevationAt, spiralAt, kindRowOf, withModelInForce, type ModelState, type ElementId } from "@permitzip/bim-kernel";
import { kernelToScene, type Vec3Tuple } from "./coords";

export interface NativeAlignmentPath {
  readonly id: ElementId;
  readonly name: string;
  readonly option: string;
  readonly color: string;
  readonly points: readonly Vec3Tuple[];
}

/** View-only centreline from the authored plan and profile. No solid, volume,
 * collision or IFC geometry is invented. Applies to geographic concept paths. */
export function nativeAlignmentPaths(model: ModelState): NativeAlignmentPath[] {
  const result: NativeAlignmentPath[] = [];
  for (const el of elementValues(model.elements)) {
    if (el.id.startsWith("geographic-corridor-")) {
      const geometry=withModelInForce(model.modelId,()=>kindRowOf(el.kind)?.shape?.polyline3d?.(el,model.elements));
      if(geometry?.length){
        const name=String(Reflect.get(el,"name")??el.id),option=name.split(" · ")[0]??name;
        result.push({id:el.id,name,option,color:conceptColor(option),points:geometry.map(p=>kernelToScene(p.x,p.y,p.z))});
      }
      continue;
    }
    if (el.kind !== "component" || el.classId !== "civil.alignment" || !el.id.startsWith("geographic-route-") || el.placement?.kind !== "path") continue;
    const path = el.placement;
    const level = model.elements[path.levelId];
    const elevation = level?.kind === "level" ? level.elevationMm : 0;
    let station = path.startStationMm ?? 0;
    const points: Vec3Tuple[] = [kernelToScene(path.start.x, path.start.y, elevation + profileElevationAt(path, station))];
    for (const piece of pathPieces(path)) {
      const samples = piece.kind === "line" ? 1 : Math.max(2, Math.min(128, Math.ceil(piece.lengthMm / 10000)));
      for(let i=1;i<=samples;i++){
        const d=piece.lengthMm*i/samples;
        const a=piece.kind === "arc" ? piece.startAngle+piece.sweep*i/samples : 0;
        const p=i===samples ? piece.to : piece.kind === "spiral" ? spiralAt(piece,d).point : piece.kind === "arc" ? {x:piece.center.x+piece.radiusMm*Math.cos(a),y:piece.center.y+piece.radiusMm*Math.sin(a)} : piece.to;
        points.push(kernelToScene(p.x,p.y,elevation+profileElevationAt(path,station+d)));
      }
      station += piece.lengthMm;
    }
    const option=el.typeName.split(" · ")[0] ?? el.typeName;
    const color=conceptColor(option);
    result.push({id:el.id,name:el.typeName,option,color,points});
  }
  return result;
}

export const conceptColor=(name:string)=>name==="Balanced"?"#38bdf8":name==="Environment-led"?"#a3e635":name==="Geometry-led"?"#fb923c":"#e879f9";

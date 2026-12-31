// SPDX-License-Identifier: Apache-2.0
import { assemblyGeometry, type AssemblyPart } from "./assembly-geometry";
import { civilKey } from "./alignment-exchange";
import type { gridFrame } from "./landxml-frame";
import type { CorridorDesign, CorridorGeometry } from "./corridor-types";
import { quote } from "./field-export";

function item({ placement: p, component: c, geometry: g, side }: AssemblyPart) {
  return {
    placementId: p.id, definitionId: p.definition.id, revision: p.definition.revision, assembly: p.definition.name,
    componentId: c.id, name: c.name, kind: c.kind, material: c.material, side,
    fromM: (p.stationMm + c.fromMm) / 1000, toM: (p.stationMm + c.toMm) / 1000,
    lengthM: g.lengthMm / 1000, planAreaM2: g.planAreaM2, surfaceAreaM2: g.surfaceAreaM2, volumeM3: g.volumeM3,
  };
}
export function assemblySchedule(d: CorridorDesign, g: CorridorGeometry) {
  return assemblyGeometry(d, g).map(item);
}
export function assemblyCsv(d: CorridorDesign, g: CorridorGeometry) {
  const rows = ["Road,Placement,Definition,Revision,Assembly,Component,Name,Kind,Material,Side,From_m,To_m,Length_m,Plan_m2,Surface_m2,Volume_m3"];
  for (const row of assemblySchedule(d, g)) rows.push([d.name, ...Object.values(row)].map(quote).join(","));
  return rows.join("\r\n") + "\r\n";
}

/** Grid locations and offsets, ground quantities. Face indices refer to the flattened top section points. */
export function assemblyRecords(d: CorridorDesign, g: CorridorGeometry, road: string, project: string, f: ReturnType<typeof gridFrame>) {
  const parts = assemblyGeometry(d, g);
  const scale = f.scale;
  return (d.assemblies ?? []).map(p => {
    const id = civilKey(project, road, "assembly", p.id);
    return { id, sourceId: p.id, definitionId: p.definition.id, revision: p.definition.revision,
      name: p.definition.name, category: p.definition.category, stationM: p.stationMm * scale / 1000, side: p.side,
      components: parts.filter(a => a.placement.id === p.id).map(a => {
        const row = item(a);
        let n = 0;
        return { ...row, id: civilKey(id, row.componentId), fromM: row.fromM * scale, toM: row.toM * scale,
          sections: a.geometry.sections.map(s => ({ stationM: s.stationMm * scale / 1000,
            points: s.points.map(q => {
              const z = a.bottomMm[n++];
              if (z === undefined) throw new Error("Missing component base level.");
              return { ...f.toGrid(q), offsetM: q.offsetMm * scale / 1000, baseM: f.toGrid({ ...q, z }).z };
            }) })),
          faces: a.geometry.faces };
      }) };
  });
}

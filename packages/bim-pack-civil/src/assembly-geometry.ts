// SPDX-License-Identifier: Apache-2.0
import type { Vec2 } from "@permitzip/bim-kernel";
import { civilLoft, rampLevel, STATION_EPS_MM } from "./assembly-loft";
import { componentSide, type AssemblyPlacement, type CivilComponent } from "./assembly-types";
import type { CorridorDesign, CorridorGeometry, CorridorSection } from "./corridor-types";
import { KERB_EMBED_MM, kerbFrames } from "./kerb-solids";
import { project } from "./road-assets-projection";

interface ComponentInstance {
  readonly placement: AssemblyPlacement;
  readonly component: CivilComponent;
  readonly side: "left" | "right";
}

export interface AssemblyPart extends ComponentInstance {
  readonly geometry: CorridorGeometry;
  /** Base elevations, indexed in the same order as the flattened top section points. */
  readonly bottomMm: readonly number[];
  readonly outline: readonly Vec2[];
}

function instances(d: CorridorDesign): ComponentInstance[] {
  return (d.assemblies ?? []).flatMap(placement => placement.definition.components.map(component =>
    ({ placement, component, side: componentSide(placement, component) })));
}

function intersects({ placement: p, component: c }: ComponentInstance, stationMm: number) {
  return stationMm >= p.stationMm + c.fromMm - STATION_EPS_MM && stationMm <= p.stationMm + c.toMm + STATION_EPS_MM;
}

/** Evaluate nominal section offsets and actual edge elevations together. In plan the
 * outward vector is the same mitred normal used to build the native kerb strip. */
function sectionAt(d: CorridorDesign, row: CorridorSection, item: ComponentInstance, outward?: Vec2) {
  const { placement: p, component: c, side } = item;
  const sign = side === "left" ? 1 : -1;
  const edge = side === "left" ? row.points.at(-1) : row.points[0];
  if (!edge) throw new Error("Missing pavement edge.");
  const kerb = c.kind === "kerb" ? d.kerb : undefined;
  if (c.kind === "kerb" && !kerb) throw new Error(c.name + " requires a corridor kerb.");
  // If a ramp's inner edge is coincident with its kerb transition, keep it
  // coincident even where the host's normal upstand differs from the preset.
  const followsKerb = c.kind === "slab" && c.taperMm && c.anchor === "back" && !c.offsetMm &&
    p.definition.components.some(other => other.kind === "kerb" && other.side === c.side &&
      other.fromMm === c.fromMm && other.toMm === c.toMm && other.taperMm === c.taperMm && other.levelMm === c.levelMm);
  const endUpstand = followsKerb ? d.kerb?.upstandMm : kerb?.upstandMm;
  const startLevel = rampLevel(p, c, row.stationMm, endUpstand ?? c.outerLevelMm ?? c.levelMm);
  const endLevel = kerb ? startLevel : c.outerLevelMm ?? startLevel;
  const axis = !kerb && c.anchor === "axis";
  const start = kerb ? 0 : c.offsetMm + (c.anchor === "back" ? d.kerb?.widthMm ?? 0 : 0);
  const width = kerb?.widthMm ?? c.widthMm;
  const point = (distance: number) => {
    const offsetMm = (axis ? 0 : edge.offsetMm) + sign * distance;
    const level = startLevel + (endLevel - startLevel) * ((distance - start) / width);
    if (axis || distance < 0) {
      const v = project(row, offsetMm);
      return { x: v.x, y: v.y, z: v.z + level, offsetMm };
    }
    const v = outward ? { x: edge.x + outward.x * distance, y: edge.y + outward.y * distance } : project(row, offsetMm);
    return { x: v.x, y: v.y, z: edge.z + level, offsetMm };
  };
  // A crossing stripe has exactly the pavement vertices, including all crossfall breaks.
  const span = !kerb && c.anchor === "span";
  const across = start < 0 && start + width > 0 ? [start, 0, start + width] : [start, start + width];
  const opposite = side === "left" ? row.points[0] : row.points.at(-1);
  const points = span && opposite ? row.points.map(q => {
    const f = (q.offsetMm - edge.offsetMm) / (opposite.offsetMm - edge.offsetMm);
    return { ...q, z: q.z + startLevel + f * (endLevel - startLevel) };
  }) : (sign > 0 ? across : across.reverse()).map(point);
  const bottomMm = points.map(q => kerb ? edge.z - KERB_EMBED_MM : q.z - c.heightMm);
  return { ...item, points, bottomMm };
}

/** Query at an arbitrary design chainage without adding a mesh station. */
export function assemblySection(design: CorridorDesign, section: CorridorSection) {
  return instances(design).filter(item => intersects(item, section.stationMm)).map(item => sectionAt(design, section, item));
}

/** Build each part once at the exact authored break stations, including kerb runs
 * for takeoff. Only non-kerb parts add solids to the native corridor. */
export function assemblyGeometry(design: CorridorDesign, g: CorridorGeometry): AssemblyPart[] {
  if (!design.assemblies?.length) return [];
  const frames = new Map<string, Map<number, Vec2>>();
  function frame(side: ComponentInstance["side"]) {
    let table = frames.get(side);
    if (!table) {
      table = new Map<number, Vec2>();
      for (const run of kerbFrames(design, g, side)) for (const v of run) table.set(v.stationMm, v.outward);
      frames.set(side, table);
    }
    return table;
  }
  let faces = 0;
  return instances(design).map(item => {
    const { placement: p, component: c, side } = item;
    const label = p.id + " / " + c.name;
    const rows = g.sections.filter(row => intersects(item, row.stationMm));
    const first = rows[0], last = rows.at(-1);
    if (!first || !last || Math.abs(first.stationMm - (p.stationMm + c.fromMm)) > STATION_EPS_MM ||
        Math.abs(last.stationMm - (p.stationMm + c.toMm)) > STATION_EPS_MM) {
      throw new Error(label + " must start and end on corridor sections.");
    }
    const bottomMm: number[] = [];
    const span = c.kind !== "kerb" && c.anchor === "span";
    const normals = span || (c.kind !== "kerb" && c.anchor === "axis") ? undefined : frame(side);
    const sections = rows.map(row => {
      const { points, bottomMm: base } = sectionAt(design, row, item, normals?.get(row.stationMm));
      bottomMm.push(...base);
      if (row !== first) faces += 2 * (points.length - 1);
      if (faces > 16000) throw new Error("Assemblies exceed 16,000 triangles. Simplify components or split this corridor.");
      return { ...row, points };
    });
    const reference = span ? design.template.findIndex(v => v.offsetMm === 0) :
      side === "left" ? 0 : (sections[0]?.points.length ?? 2) - 1;
    return { ...item, ...civilLoft(sections, bottomMm, label, reference) };
  });
}

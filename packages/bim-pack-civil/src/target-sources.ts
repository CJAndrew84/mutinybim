// SPDX-License-Identifier: Apache-2.0
import { asElementId, isLiveElement, profileElevationAt, recordsOfKinds, type ModelState, type TrackedReader } from "@permitzip/bim-kernel";
import { pathLength } from "@permitzip/bim-pack/runtime";
import { to } from "@permitzip/bim-units";
import { type CorridorDesign, type TargetLink, type TargetSource, targetSourceSchema } from "./corridor-types";
import { FEATURE_LINE_KIND, featureLineExchangePath } from "./feature-lines";
import { alignmentPath } from "./road-strips";
import { GRADING_SURFACE_KIND, decodeGradingRecord } from "./surfaces";

type Option = Pick<TargetSource, "kind" | "id" | "name">;
type Road = { readonly id: string; readonly design: CorridorDesign };
export function sourceLinks(d: CorridorDesign): TargetLink[] {
  return d.template.flatMap(({ target }) => [target?.horizontalSource, target?.verticalSource])
    .filter((link): link is TargetLink => !!link);
}

// Include the owning corridor ID. Copying a corridor must never silently rebind an existing reference.
function sharedId(owner: string, id: string) { return "shared:" + owner.length + ":" + owner + id; }
export function importedSources(d: CorridorDesign) {
  return d.targetSources?.filter(s => s.id.startsWith("import:")) ?? [];
}
export function sharedSources(all: ReadonlyMap<string, CorridorDesign>) {
  const shared = new Map<string, { owner: string; source: TargetSource }>();
  for (const [owner, design] of all) for (const source of importedSources(design))
    shared.set(sharedId(owner, source.id), { owner, source });
  return shared;
}

export function corridorTargetOptions(model: ModelState, roads: readonly Road[], active: string, design: CorridorDesign) {
  const options: Option[] = [...importedSources(design)];
  for (const r of roads) if (r.id !== active) {
    options.push({ kind: "alignment", name: r.design.name, id: r.id });
    for (const s of importedSources(r.design))
      options.push({ kind: s.kind, name: s.name + " — " + r.design.name, id: sharedId(r.id, s.id) });
  }
  for (const e of recordsOfKinds(model.elements, [GRADING_SURFACE_KIND, FEATURE_LINE_KIND, "component"])) {
    if (!isLiveElement(e)) continue;
    if (e.kind === "component") {
      if (alignmentPath(model.elements, e.id)) options.push({ kind: "alignment", name: e.typeName, id: e.id });
    } else options.push({ kind: String(e.kind) === GRADING_SURFACE_KIND ? "terrain" : "string",
      id: e.id, name: String(Reflect.get(e, "name") ?? e.id) });
  }
  return options;
}

/** Use the exact native path and PVI elevations. A native profile holds its
 * end heights outside the PVI range. Corridor profiles cover the whole axis. */
function nativeSource(model: ModelState, id: string, reader?: TrackedReader): TargetSource | undefined {
  const record = model.elements[id];
  if (!record || !isLiveElement(record)) return;
  if (String(record.kind) === GRADING_SURFACE_KIND) {
    const decoded = decodeGradingRecord(record);
    if (!decoded.ok) throw new Error(decoded.reason);
    const { name, points, faces } = decoded.surface;
    return { id, name, kind: "terrain", faces,
      points: points.map(p => ({ x: to(p.easting, "mm"), y: to(p.northing, "mm"), z: to(p.elevation, "mm") })) };
  }
  if (String(record.kind) === FEATURE_LINE_KIND) {
    const line = featureLineExchangePath(record, model.elements);
    if (!line.ok) throw new Error(line.reason);
    for (const v of line.line.vertices) if (v.relativeToSurfaceId) reader?.find(asElementId(v.relativeToSurfaceId));
    return { id, name: line.line.name, kind: "string", points: line.pointsMm };
  }
  const native = alignmentPath(model.elements, id);
  if (!native) return;
  const { path, levelMm, element } = native;
  reader?.find(path.levelId);
  const startStationMm = path.startStationMm ?? 0, end = startStationMm + pathLength(path);
  const terminal = (stationMm: number) => ({ stationMm, elevationMm: levelMm + profileElevationAt(path, stationMm) });
  const profile = [terminal(startStationMm), ...(path.profile ?? [])
    .filter(p => p.stationMm > startStationMm + 1e-5 && p.stationMm < end - 1e-5)
    .map(p => ({ ...p, elevationMm: levelMm + p.elevationMm })), terminal(end)];
  const alignment = path.segments.map((seg, i) => {
    const p = path.segments[i - 1]?.to ?? path.start;
    return { xMm: p.x, yMm: p.y, ...(seg.kind === "arc" ? { bulge: seg.bulge } :
      seg.kind === "spiral" ? { transition: seg.transition } : {}) };
  });
  const last = path.segments.at(-1)?.to;
  if (last) alignment.push({ xMm: last.x, yMm: last.y });
  return { id, name: element.typeName, kind: "alignment", startStationMm, alignment, profile };
}

/** Replace detached copies on each preview and command. Never trust a caller's
 * cached coordinates for another model record. Keep unused local survey files. */
export function bindSources(design: CorridorDesign, all: ReadonlyMap<string, CorridorDesign>,
  shared: ReturnType<typeof sharedSources>, model?: ModelState, reader?: TrackedReader): CorridorDesign {
  const links = sourceLinks(design);
  if (!links.length && !design.targetSources) return design;
  const sources = new Map(importedSources(design).map(s => [s.id, s]));
  for (const { id, kind } of links) {
    let found = sources.get(id);
    if (!found && !id.startsWith("import:")) {
      const other = all.get(id), file = shared.get(id);
      reader?.find(asElementId(file?.owner ?? id));
      if (other && kind === "alignment") {
        const { name, alignment, profile, startStationMm } = other;
        found = { kind, id, name, alignment, profile, startStationMm };
      } else if (file) {
        found = { ...file.source, id };
      } else if (model) found = nativeSource(model, id, reader);
      else if (!id.startsWith("shared:")) found = design.targetSources?.find(s => s.id === id);
    }
    if (!found || found.kind !== kind)
      throw new Error("Missing " + kind + " target " + id + " for " + design.name + ". Reconnect or release the target.");
    sources.set(id, found);
  }
  if (sources.size > 16) throw new Error("Use up to 16 distinct target sources on one corridor.");
  const { targetSources: _previous, ...base } = design;
  const targetSources = [...sources.values()].map(s => {
    const parsed = targetSourceSchema.safeParse(s);
    if (!parsed.success) throw new Error(s.name + ": " + parsed.error.issues[0]?.message);
    return parsed.data;
  });
  return targetSources.length ? { ...base, targetSources } : base;
}

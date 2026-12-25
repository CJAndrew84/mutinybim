// SPDX-License-Identifier: Apache-2.0
import type { CorridorDesign, CorridorSection } from "./corridor-types";

/** Return stations are spaced in angle. Include the exact four points of tangency. */
export function addJunctionEvents(d: CorridorDesign, events: number[], length: number) {
  const { junction, tie, startStationMm } = d;
  for (const o of d.openings ?? []) {
    if (o.fromMm < startStationMm || o.toMm > startStationMm + length || !(o.toMm > o.fromMm)) throw new Error("Invalid kerb opening.");
    events.push(o.fromMm - startStationMm, o.toMm - startStationMm);
    if (o.stationMm !== undefined) {
      if (!(o.stationMm > o.fromMm && o.stationMm < o.toMm)) throw new Error("Invalid opening centre station.");
      events.push(o.stationMm - startStationMm);
    }
  }
  for (const row of d.offsets ?? []) {
    let last = -Infinity;
    for (const c of row.controls) {
      if (c.stationMm <= last + 1e-5 || c.stationMm < startStationMm || c.stationMm > startStationMm + length + .00001)
        throw new Error("Use increasing offset stations within this alignment.");
      events.push(c.stationMm - startStationMm);
      last = c.stationMm;
    }
  }
  if (!junction && !tie) return;
  if (!junction || !tie) throw new Error("Resolve the side road against its mainline before building the corridor.");
  events.push(tie.setbackMm);
  for (const r of [junction.leftRadiusMm, junction.rightRadiusMm]) {
    if (tie.setbackMm + r >= length) throw new Error("The side road must extend beyond both kerb returns.");
    const count = Math.max(32, Math.ceil(Math.PI / 2 * Math.sqrt(r / 8)));
    for (let i = 1; i <= count; i++) events.push(tie.setbackMm + r * (1 - Math.cos(Math.PI * i / (2 * count))));
  }
}

/** A side alignment starts on the main axis. Only its pavement starts on the main edge. */
export function flareSection(d: CorridorDesign, s: number, row: CorridorSection): CorridorSection {
  const { tie, junction } = d;
  if (!tie || !junction || s < tie.setbackMm - .00001) return row;
  const run = Math.max(0, s - tie.setbackMm);
  const axis = row.points.find(p => p.offsetMm === 0);
  if (!axis || run > Math.max(junction.leftRadiusMm, junction.rightRadiusMm)) return row;
  const sign = junction.side === "left" ? -1 : 1;
  return { ...row, points: row.points.map(p => {
    if (p === axis) return p;
    const left = p.offsetMm > 0;
    const r = left ? junction.leftRadiusMm : junction.rightRadiusMm;
    const edge = left ? row.points.at(-1) : row.points[0];
    if (!edge || !edge.offsetMm || run >= r) return p;
    const t = run / r;
    const factor = 1 + (r - Math.sqrt(Math.max(0, run * (2 * r - run)))) / Math.abs(edge.offsetMm);
    const offsetMm = p.offsetMm * factor;
    const q = sign * offsetMm;
    const slope = q < 0 ? tie.backGrade ?? tie.grade : tie.aheadGrade ?? tie.grade;
    // Fade from the parent edge gradient to the ordinary crowned side section.
    const z = axis.z + (1 - t) * (1 - t) * slope * q + t * (2 - t) * (p.z - axis.z);
    return { x: axis.x + factor * (p.x - axis.x), y: axis.y + factor * (p.y - axis.y), z, offsetMm };
  }) };
}

/** Include the three tie levels even for an individual station query. */
export function openingSamples(d: CorridorDesign, query: number) {
  const samples = new Set([query]);
  const station = query + d.startStationMm;
  for (const o of d.openings ?? []) {
    if (o.stationMm === undefined || station <= o.fromMm || station >= o.toMm) continue;
    for (const s of [o.fromMm, o.stationMm, o.toMm]) samples.add(s - d.startStationMm);
  }
  return [...samples].sort((a, b) => a - b);
}

/** Match the mainline edge to both halves of the side road's first section.
 * Keep the centreline and both kerb tangencies at their designed elevations. */
export function closeOpeningSeams(d: CorridorDesign, rows: CorridorSection[]) {
  const tolerance = 1e-5;
  for (const o of d.openings ?? []) {
    if (o.stationMm === undefined) continue;
    const index = o.side === "left" ? d.template.length - 1 : 0;
    const sample = (s: number) => rows.find(r => Math.abs(r.stationMm - s) <= tolerance)?.points[index];
    const back = sample(o.fromMm), mid = sample(o.stationMm), ahead = sample(o.toMm);
    if (!back || !mid || !ahead) continue;
    for (const [i, row] of rows.entries()) {
      const s = row.stationMm;
      if (s <= o.fromMm + tolerance || s >= o.toMm - tolerance || Math.abs(s - o.stationMm) <= tolerance) continue;
      const z = mid.z + (s - o.stationMm) * (s < o.stationMm
        ? (mid.z - back.z) / (o.stationMm - o.fromMm)
        : (ahead.z - mid.z) / (o.toMm - o.stationMm));
      const points = row.points.map((p, j) => j === index ? { ...p, z } : p);
      rows[i] = { ...row, points };
    }
  }
}

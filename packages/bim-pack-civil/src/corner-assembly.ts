// SPDX-License-Identifier: Apache-2.0
import { assemblyFractions, kerbAssemblyAt, type KerbReturnDesign } from "./kerb-return";
import { offsetPoint, roadStationAt, roadStations, taperedStripBody, type RoadStation } from "./road-geometry";
import type { OuterStrip, RoadCornerStrip, SolvedCorner } from "./road-junction-solve";

type Strip = Pick<RoadCornerStrip, "use" | "innerMm" | "widthMm" | "innerRiseMm" | "riseMm" | "depthMm">;
export interface NativeAssembly {
  readonly controls: readonly { fraction: number; strips: readonly Strip[] }[];
  readonly maxWidthMm: number;
}

function dimensions(edge: readonly OuterStrip[]) {
  const kerb = edge[0];
  // Strip origins are rounded to 0.001 mm. Subtracting two origins and an
  // unrounded lane width can leave up to one unit of that precision.
  if (!kerb || kerb.strip.use !== "curb" || Math.abs(kerb.innerMm) > 0.001 + 1e-9 || kerb.strip.depthMm === undefined) return;
  const footway = edge.find(p => p.strip.use === "sidewalk")?.strip;
  return { kerbWidthMm: kerb.strip.widthMm, upstandMm: kerb.innerRiseMm, depthMm: kerb.strip.depthMm, footwayWidthMm: footway?.widthMm };
}

/** The return owns its middle section. The two end sections still come from
 * the parent roads, including any differing crossfalls and thicknesses. */
export function nativeAssembly(design: KerbReturnDesign, through: readonly OuterStrip[], side: readonly OuterStrip[]): NativeAssembly | { refused: string } {
  const entry = dimensions(through), exit = dimensions(side);
  if (!entry || !exit) return { refused: "needs a kerb of known depth against each carriageway" };
  if (through.length !== side.length || through.some(({ strip }, i) => strip.use !== side[i]?.strip.use ||
    (strip.depthMm === undefined) !== (side[i]?.strip.depthMm === undefined)) ||
    through.filter(p => p.strip.use === "curb").length > 1 || through.filter(p => p.strip.use === "sidewalk").length > 1)
    return { refused: "needs matching strip types and a consistent depth specification at both ends" };
  if (design.assembly?.footwayWidthMm !== undefined && entry.footwayWidthMm === undefined)
    return { refused: "needs a footway at both ends before its width can be changed" };
  const controls = [];
  let maxWidthMm = 0;
  for (const fraction of new Set(assemblyFractions(design))) {
    const at = kerbAssemblyAt(design, fraction, entry, exit);
    const interpolate = (a: number, b: number) => a + fraction * (b - a);
    let innerMm = 0;
    const strips = through.map((p, i): Strip => {
      const q = side[i];
      if (!q) throw new Error("Missing end strip.");
      const a = p.strip, b = q.strip;
      const width = interpolate(a.widthMm, b.widthMm);
      const widthMm = a.use === "curb" ? at.kerbWidthMm : a.use === "sidewalk" ? at.footwayWidthMm ?? width : width;
      const innerRiseMm = at.upstandMm + interpolate(p.innerRiseMm - entry.upstandMm, q.innerRiseMm - exit.upstandMm);
      const riseMm = fraction === 0 ? a.riseMm : fraction === 1 ? b.riseMm : widthMm * interpolate(a.riseMm / a.widthMm, b.riseMm / b.widthMm);
      const depthMm = a.use === "curb" ? at.depthMm :
        a.depthMm !== undefined && b.depthMm !== undefined ? interpolate(a.depthMm, b.depthMm) : undefined;
      const strip = { use: a.use, innerMm, widthMm, innerRiseMm, riseMm, depthMm };
      innerMm += widthMm;
      return strip;
    });
    if (at.depthMm <= at.upstandMm + Math.max(0, strips[0]?.riseMm ?? 0))
      return { refused: "needs a kerb deeper than its upstand throughout both transitions" };
    controls.push({ fraction, strips });
    maxWidthMm = Math.max(maxWidthMm, innerMm);
  }
  return { controls, maxWidthMm };
}

/** Both mouth and strip tessellations include the same exact transition points. */
export function cornerStations(c: SolvedCorner): readonly RoadStation[] | null {
  const stations = roadStations(c.path);
  if (!c.assembly || !stations) return stations;
  const out = [...stations];
  for (const { fraction } of c.assembly.controls) {
    const s = fraction * c.path.toMm;
    if (out.some(p => Math.abs(p.stationMm - s) < 1e-6)) continue;
    const row = roadStationAt(c.path, s);
    if (row) out.push(row);
  }
  return out.sort((a, b) => a.stationMm - b.stationMm);
}

export function assemblyStripAt(assembly: NativeAssembly, index: number, t: number): Strip {
  const i = assembly.controls.findIndex(c => c.fraction >= t);
  const before = assembly.controls[Math.max(0, i - 1)], after = i < 0 ? assembly.controls.at(-1) : assembly.controls[i];
  const a = before?.strips[index], b = after?.strips[index];
  if (!before || !after || !a || !b) throw new Error("Missing return section.");
  if (i <= 0 || t === after.fraction) return b;
  const f = (t - before.fraction) / (after.fraction - before.fraction);
  const mix = (start: number, end: number) => start + (end - start) * f;
  return {
    use: a.use, innerMm: mix(a.innerMm, b.innerMm), widthMm: mix(a.widthMm, b.widthMm),
    innerRiseMm: mix(a.innerRiseMm, b.innerRiseMm), riseMm: mix(a.riseMm, b.riseMm),
    depthMm: a.depthMm !== undefined && b.depthMm !== undefined ? mix(a.depthMm, b.depthMm) : undefined,
  };
}

/** Resolve by use and offset, including when more than one verge follows a footway. */
export function taperedCorner(c: SolvedCorner, strip: Strip) {
  const a = c.assembly;
  if (!a) return;
  const index = a.controls[0]?.strips.findIndex(s => s.use === strip.use && Math.abs(s.innerMm - strip.innerMm) <= 1);
  if (index === undefined || index < 0) return;
  const at = (s: number) => {
    const q = assemblyStripAt(a, index, s / c.path.toMm);
    return {
      innerOffsetMm: c.out * q.innerMm, outerOffsetMm: c.out * (q.innerMm + q.widthMm),
      innerRiseMm: q.innerRiseMm, outerRiseMm: q.innerRiseMm + q.riseMm, depthMm: q.depthMm,
    };
  };
  return {
    body(skinMm: number) {
      const stations = cornerStations(c);
      return stations && taperedStripBody(stations, s => {
        const row = at(s);
        return { ...row, depthMm: row.depthMm ?? skinMm };
      });
    },
    outline() {
      const rows = cornerStations(c)?.map(p => ({ p, section: at(p.stationMm) }));
      return rows && [...rows.map(r => offsetPoint(r.p, r.section.innerOffsetMm)), ...rows.reverse().map(r => offsetPoint(r.p, r.section.outerOffsetMm))];
    },
    quantities() {
      // Between section controls and arc joints, width, middle offset and depth
      // are linear. Simpson's rule integrates the resulting cubic exactly.
      let areaMm2 = 0, volumeMm3 = 0;
      const breaks = a.controls.map(p => p.fraction * c.path.toMm);
      for (const piece of c.path.pieces) {
        const lo = piece.startMm, hi = lo + piece.lengthMm;
        const stations = [lo, ...breaks.filter(s => s > lo && s < hi), hi];
        for (let i = 1; i < stations.length; i++) {
          const from = stations[i - 1] ?? lo, to = stations[i] ?? hi;
          for (const [s, weight] of [[from, 1], [(from + to) / 2, 4], [to, 1]] as const) {
            const q = at(s), middle = (q.innerOffsetMm + q.outerOffsetMm) / 2;
            const width = Math.abs(q.outerOffsetMm - q.innerOffsetMm);
            const area = weight * (to - from) / 6 * width * (1 - middle * piece.curvature);
            areaMm2 += area;
            volumeMm3 += area * (q.depthMm ?? 0);
          }
        }
      }
      return { areaMm2, volumeMm3: strip.depthMm === undefined ? undefined : volumeMm3 };
    },
  };
}

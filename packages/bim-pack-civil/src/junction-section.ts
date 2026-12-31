// SPDX-License-Identifier: Apache-2.0
import { boundSide } from "./target-links";
import { corridorKerbAt, corridorReturnPlan } from "./corridor-return";
import { assemblyFractions, kerbLiftAt, kerbReturnDesignSchema } from "./kerb-return";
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
    if (boundSide(d, row)) continue; // widthProfile owns driven edge events.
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
  const plans = { left: corridorReturnPlan(junction, "left", d), right: corridorReturnPlan(junction, "right", d) };
  const edited = [plans.left, plans.right].some(p => p.curved || p.arcs.length > 1 || p.design?.liftMm !== undefined || p.design?.assembly);
  const endpoints: number[] = [];
  const samples: number[] = [];
  for (const side of ["left", "right"] as const) {
    const plan = plans[side];
    const depth = plan.design?.depthMm;
    if (plan.design?.assembly) {
      const parsed = kerbReturnDesignSchema.safeParse(plan.design);
      if (!parsed.success) throw new Error("Check the " + side + " return. " + parsed.error.issues[0]?.message);
      if (plan.design.assembly.footwayWidthMm !== undefined)
        throw new Error("A connected corridor has no continuous footway to taper. Use a native road with a footway.");
      for (const f of assemblyFractions(plan.design)) {
        const kerb = corridorKerbAt(d, side, f);
        if (!kerb || kerb.depthMm <= kerb.upstandMm)
          throw new Error("The " + side + " return needs a kerb deeper than its upstand throughout both transitions.");
        if (plan.arcs.some(a => a.radiusMm <= kerb.kerbWidthMm))
          throw new Error("Every " + side + " return radius must exceed the widest kerb section.");
        if (f > 0 && f < 1) events.push(tie.setbackMm + plan.runAt(f * plan.lengthMm));
      }
    }
    if (depth !== undefined && (!d.kerb || depth <= d.kerb.upstandMm))
      throw new Error("Enable kerbs and choose a " + side + " return depth greater than the upstand.");
    if (tie.setbackMm + plan.exitMm >= length) throw new Error("The side road must extend beyond both kerb returns.");
    for (const arc of plan.arcs) {
      if (arc.radiusMm <= (d.kerb?.widthMm ?? 0))
        throw new Error("Every " + side + " return radius must exceed the kerb width.");
      if (!edited) {
        // Keep existing section stations exactly reproducible on JSON reopen.
        const n = Math.max(32, Math.ceil(Math.PI / 2 * Math.sqrt(arc.radiusMm / 8)));
        for (let i = 1; i <= n; i++) events.push(tie.setbackMm + arc.radiusMm * (1 - Math.cos(Math.PI * i / (2 * n))));
        continue;
      }
      // Limit plan chord error to 1 mm and keep each change of radius exact.
      const count = Math.ceil(arc.turn * Math.max(64 / Math.PI, Math.sqrt(arc.radiusMm / 8)));
      for (let i = 1; i < count; i++) {
        const at = arc.fromMm + (arc.toMm - arc.fromMm) * i / count;
        samples.push(tie.setbackMm + plan.runAt(at));
      }
      events.push(tie.setbackMm + plan.runAt(arc.toMm));
    }
    if (plan.design?.liftMm !== undefined) {
      // Include the true mid-station and bound vertical chord error to 1 mm.
      const n = Math.max(2, 2 * Math.ceil(Math.sqrt(Math.abs(plan.design.liftMm)) / 2));
      for (let i = 1; i < n; i++) {
        const y = tie.setbackMm + plan.runAt(plan.lengthMm * i / n);
        if (i * 2 === n) events.push(y);
        else samples.push(y);
      }
      endpoints.push(tie.setbackMm + plan.exitMm);
    }
  }
  return { plans, endpoints, samples };
}

type Returns = ReturnType<typeof addJunctionEvents>;

/** Sampling both arcs on the same sections can produce sub-micron slivers.
 * Keep all design controls, dropping only redundant tessellation samples. */
export function addReturnSamples(events: number[], returns: Returns) {
  if (!returns?.samples.length) return;
  const controls = [...events].sort((a, b) => a - b);
  let i = 0, previous = -Infinity;
  for (const s of returns.samples.sort((a, b) => a - b)) {
    while (i < controls.length && (controls[i] ?? Infinity) < s) i++;
    if (s - Math.max(previous, controls[i - 1] ?? -Infinity) < .05 || (controls[i] ?? Infinity) - s < .05) continue;
    events.push(s);
    previous = s;
  }
}

/** A side alignment starts on the main axis. Only its pavement starts on the main edge.
 * Use unflared side-road sections at the two exit tangencies to tie custom profiles.
 * Preserve the original surface blend wherever no return profile has been specified. */
export function flareSections(d: CorridorDesign, rows: CorridorSection[], returns: Returns) {
  const { tie, junction } = d;
  if (!tie || !junction || !returns) return;
  const start = d.startStationMm + tie.setbackMm;
  const sign = junction.side === "left" ? -1 : 1;
  const { left, right } = returns.plans;
  const endLevel = (plan: typeof left, index: number) => {
    if (plan.design?.liftMm === undefined) return undefined;
    const row = rows.find(r => Math.abs(r.stationMm - start - plan.exitMm) <= .0001);
    const p = row?.points.at(index);
    if (!p) throw new Error("Missing kerb return tie level.");
    return p.z;
  };
  const endLeft = endLevel(left, -1), endRight = endLevel(right, 0);
  for (const [i, row] of rows.entries()) {
    if (row.stationMm < start - .00001) continue;
    const run = Math.max(0, row.stationMm - start);
    if (run >= Math.max(left.exitMm, right.exitMm)) break;
    const axis = row.points.find(p => p.offsetMm === 0);
    if (!axis) continue;
    const side = (plan: typeof left, index: number, end: number | undefined) => {
      const edge = row.points.at(index);
      if (!edge?.offsetMm || run >= plan.exitMm) return undefined;
      const at = plan.atRun(run);
      const t = run / plan.exitMm;
      const widening = plan.arcs.length === 1
        ? plan.entryMm - Math.sqrt(Math.max(0, run * (2 * plan.entryMm - run))) : plan.entryMm - at.x;
      const factor = at.widthMm === undefined ? 1 + widening / Math.abs(edge.offsetMm) : at.widthMm / Math.abs(edge.offsetMm);
      const q = sign * Math.sign(edge.offsetMm);
      const slope = q < 0 ? tie.backGrade ?? tie.grade : tie.aheadGrade ?? tie.grade;
      const a = tie.levelMm + slope * q * (plan.atRun(0).widthMm ?? (Math.abs(edge.offsetMm) + plan.entryMm));
      const f = at.stationMm / plan.lengthMm;
      const target = end === undefined ? undefined : a + (end - a) * f + kerbLiftAt(plan.design, f);
      return (p: typeof edge) => {
        const offsetMm = p.offsetMm * factor;
        const w = p.offsetMm / edge.offsetMm;
        const z = target === undefined
          ? axis.z + (1 - t) * (1 - t) * slope * sign * offsetMm + t * (2 - t) * (p.z - axis.z)
          : axis.z + w * (target - axis.z) + t * (2 - t) * (p.z - axis.z - w * (edge.z - axis.z));
        return { x: axis.x + factor * (p.x - axis.x), y: axis.y + factor * (p.y - axis.y), z, offsetMm };
      };
    };
    const expandLeft = side(left, -1, endLeft), expandRight = side(right, 0, endRight);
    rows[i] = { ...row, points: row.points.map(p => p.offsetMm > 0 ? expandLeft?.(p) ?? p :
      p.offsetMm < 0 ? expandRight?.(p) ?? p : p) };
  }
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

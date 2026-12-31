/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { closedTriangleMeshVolumeM3, measureRuleFor } from "@permitzip/bim-kernel";
import { withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import {
  buildStringReturn, listStringReturns, previewStringReturn, stringPoints, stringReturnCommand,
  STRING_RETURN_KIND_ROW, STRING_RETURN_MEASURES, type ConstructionString, type StringReturnDesign,
} from "../src/string-return";

const entry: ConstructionString = {
  name: "Set out line", segment: 0, offsetMm: 250, reverse: false,
  points: [{ x: -40000, y: 10000, z: 0 }, { x: -18000, y: 10000, z: 150 }],
};
const exit: ConstructionString = {
  name: "Site track", segment: 0, offsetMm: 0, reverse: false,
  points: [{ x: -18000, y: 10000, z: 150 }, { x: -18000, y: 32000, z: 300 }],
};
const base: StringReturnDesign = {
  name: "West entrance", entry, exit, radiusMm: 6000, kerbWidthMm: 150, upstandMm: 125, depthMm: 300, footwayWidthMm: 1800,
};
const curved = {
  ...base, entry: { ...entry, points: entry.points.map((p, i) => i === 0 ? { ...p, bulge: .05 } : p) },
  design: { exitRadiusMm: 9000, splitPct: 40, liftMm: 60,
    assembly: { inPct: 20, outPct: 30, kerbWidthMm: 200, upstandMm: 80, depthMm: 335, footwayWidthMm: 1200 } },
};

it("measures ties on the signed offset and keeps the original string chainage", () => {
  const r = buildStringReturn(base);
  expect(r.lengthMm).toBeCloseTo(3000 * Math.PI, 7);
  expect(r.entryMm).toBeCloseTo(16000, 7);
  expect(r.exitMm).toBeCloseTo(6250, 7);
  expect(r.points[0]?.x).toBeCloseTo(-24000, 7);
  expect(r.points[0]?.y).toBeCloseTo(10250, 7);
  expect(r.points.at(-1)?.z).toBeCloseTo(150 + 6250 * 150 / 22000, 7);
  expect(r.volumeMm3).toBeCloseTo(300 * r.areaMm2, 4);
  const backwards = { ...entry, points: [{ x: -18000, y: 5000, z: 0 }, ...entry.points.slice().reverse()],
    segment: 1, offsetMm: -250, reverse: true };
  const reverse = buildStringReturn({ ...base, entry: backwards });
  expect(reverse.entryMm).toBeCloseTo(11000, 7);
  expect(stringPoints(backwards)[0]?.stationMm).toBeCloseTo(27000, 7);
  expect(reverse.points.at(-1)?.x).toBeCloseTo(-18000, 7);
  expect(reverse.points[0]?.z).toBeCloseTo(r.points[0]?.z ?? 0, 7);
});

it("tangentially solves a curved string and honours every lift and transition event", () => {
  const r = buildStringReturn(curved);
  const p = r.points[0], q = r.points.at(-1), mid = r.points.find(t => Math.abs(t.stationMm - r.lengthMm / 2) < .001);
  if (!p || !q || !mid) throw new Error("Missing profile event.");
  // A bulge of .05 on a 22 m chord has a 110.275 m radius and a 109.725 m centre offset.
  expect(Math.hypot(p.x + 29000, p.y - 119725)).toBeCloseTo(110025, 5);
  expect(q.x).toBeCloseTo(-18000, 6);
  // Independent solution by bisection on entry heading h. The centres
  // differ by 3 m along the common normal at b = h + .4(π/2 - h).
  // Solve −29 + 104.025 sin(h) − 3 sin(b) + 9 = −18 in metres.
  expect(r.entryMm).toBeCloseTo(15064.886460, 4);
  expect(r.exitMm).toBeCloseTo(8157.670779, 4);
  expect(r.turnDeg).toBeCloseTo(87.89752038, 6);
  expect(r.lengthMm).toBeCloseTo(11965.988852, 4);
  expect(mid.z).toBeCloseTo(214.082398, 4);
  expect(mid.z).toBeCloseTo((p.z + q.z) / 2 + 60, 6);
  const { sections } = r.loft.geometry;
  for (const fraction of [0, .2, .7, 1]) {
    const i = sections.findIndex(s => Math.abs(s.stationMm - r.lengthMm * fraction) < .001);
    const row = sections[i], tie = r.points[i];
    if (!row || !tie) throw new Error("Missing transition section.");
    const end = fraction === 0 || fraction === 1;
    expect(row.points[1]?.offsetMm).toBeCloseTo(end ? 150 : 200, 6);
    expect(row.points[2]?.offsetMm).toBeCloseTo(end ? 1950 : 1400, 6);
    expect(row.points[0]?.z).toBeCloseTo(tie.z + (end ? 125 : 80), 6);
    expect(r.loft.bottomMm[3 * i]).toBeCloseTo(tie.z + (end ? 125 - 300 : 80 - 335), 6);
  }
  const mirror = (s: ConstructionString) => ({ ...s, offsetMm: -s.offsetMm,
    points: s.points.map(p => ({ ...p, y: -p.y, bulge: -(p.bulge ?? 0) })) });
  const right = buildStringReturn({ ...curved, entry: mirror(curved.entry), exit: mirror(exit) });
  expect(right.direction).toBe(-1);
  expect(right.lengthMm).toBeCloseTo(r.lengthMm, 6);
  expect(right.areaMm2).toBeCloseTo(r.areaMm2, 5);
});

it("creates a single editable element, reads the mesh, measures the sweep and refuses stale writes", () => {
  const model = syntheticSiteModel("string-return");
  const draft = { id: "construction-1", levelId: "lvl-site", design: curved, expectedRevision: Number(model.revision) };
  const preview = previewStringReturn(model, draft);
  const next = commit(model, preview.command);
  const [edit] = listStringReturns(next);
  expect(edit?.design).toEqual(curved);
  expect(model.elements[draft.id]).toBeUndefined();
  expect(() => commit(next, preview.command)).toThrow(/changed/);
  if (!edit) throw new Error("Missing return.");
  expect(() => commit(next, stringReturnCommand({ ...edit, replace: false }))).toThrow(/existing|new ID/);
  expect(() => commit(next, stringReturnCommand({ ...edit, id: "lvl-site" }))).toThrow(/existing/);
  expect(() => commit(next, stringReturnCommand({ ...edit, design: { ...base, radiusMm: 40000 } }))).toThrow(/tangent/);
  const changed = commit(next, stringReturnCommand({ ...edit, design: base }));
  expect(listStringReturns(changed)).toHaveLength(1);
  expect(listStringReturns(changed)[0]?.design).toEqual(base);
  expect(listStringReturns(next)[0]?.design).toEqual(curved);
  const element = next.elements[draft.id];
  if (!element) throw new Error("Missing applied element.");
  const ctx = { elements: next.elements, floorMm: 0 };
  const mesh = STRING_RETURN_KIND_ROW.solid?.(element, ctx);
  const whole = STRING_RETURN_KIND_ROW.solid?.(element, { ...ctx, whole: true });
  if (mesh?.form !== "mesh" || whole?.form !== "prisms") throw new Error("Missing closed body.");
  expect(whole.blocks.length).toBe(preview.geometry.loft.geometry.faces.length);
  expect(closedTriangleMeshVolumeM3(mesh.positionsMm, mesh.indices)).toBeCloseTo(preview.geometry.volumeMm3 / 1e9, 7);
  expect(withModelStatePacks(next, () => measureRuleFor(next.elements, element)?.id)).toBe(STRING_RETURN_MEASURES.id);
  expect(STRING_RETURN_MEASURES.measure(element, next.elements)["qto.length"]).toBeCloseTo(preview.geometry.lengthMm / 1000, 6);
  const edges = new Map<string, number>();
  for (let i = 0; i < mesh.indices.length; i++) {
    const a = mesh.indices[i] ?? -1, b = mesh.indices[i % 3 === 2 ? i - 2 : i + 1] ?? -1;
    const key = [Math.min(a, b), Math.max(a, b)].join("/");
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  expect(new Set(edges.values())).toEqual(new Set([2]));
});

it("rejects invalid selections, parallel or short spans, folded offsets and inverted bodies", () => {
  expect(() => buildStringReturn({ ...base, exit: entry })).toThrow(/tangent/);
  expect(() => buildStringReturn({ ...base, radiusMm: 50000 })).toThrow(/tangent/);
  expect(() => buildStringReturn({ ...base, entry: { ...entry, segment: 1 } })).toThrow(/segment/);
  expect(() => buildStringReturn({ ...curved, entry: { ...curved.entry, offsetMm: 120000 } })).toThrow(/centre/);
  expect(() => buildStringReturn({ ...base, depthMm: 40 })).toThrow(/depth/);
  expect(() => buildStringReturn({ ...curved, footwayWidthMm: 0 })).toThrow(/footway/);
  expect(() => buildStringReturn({ ...base, footwayWidthMm: 6000 })).toThrow(/radius/);
  expect(() => buildStringReturn({ ...base, design: { assembly: { inPct: 60, outPct: 50 } } })).toThrow(/100%/);
});

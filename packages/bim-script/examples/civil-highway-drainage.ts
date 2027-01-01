// SPDX-License-Identifier: Apache-2.0
// Run after civil-junction or on a copy of Mill Lane R08 Proposed.
import { civil, defineScript } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["site", "civil.corridor", "civil.grading_surface", "mep_system", "part", "part_type", "run_segment", "run_fitting", "zone"] },
  parameters: { assessExisting: { type: "boolean", label: "Assess a short existing SW01 branch", default: false } },
  run(ctx, { assessExisting }) {
    ctx.label("Mill Lane highway drainage");
    const basis = civil.highwayDrainageBasis(ctx);
    const roads = civil.corridors(ctx);
    if (basis.unsupported || !roads.some(r => r.id === "r08-dale") ||
        !roads.some(r => r.id === "r08-mill" && r.design.junction?.mainId === "r08-dale")) {
      ctx.report("No edits", basis.unsupported ?? "Run civil-junction on a fresh training model first.");
      return;
    }
    if (basis.systemId || basis.conflict) {
      ctx.report("Existing drainage retained", { stale: basis.stale, conflict: basis.conflict ?? null });
      return;
    }
    ctx.note({ publicNote: "Synthetic runoff and outfall for review. This example adds no external utility routes." });
    civil.designHighwayDrainage(ctx, {
      action: "apply", sourceFingerprint: basis.sourceFingerprint, systemVersion: 0, rank: 1, utilities: [],
      settings: {
        // A partial R08 branch with an illustrative road catchment. No upstream allowance or verified onward capacity.
        ...(assessExisting ? { existing: {
          network: {
            name: "SW01 north sample", source: "Mill Lane R08 Existing subset, synthetic 200 m² catchment",
            crs: "EPSG:27700", verticalDatum: "Newlyn",
            nodes: [
              { id: "SW-N-GY07", kind: "Gully", x: 425082, y: 370003.218, rim: 99.52405, invert: 98.61405, areaM2: 200 },
              { id: "SW-N-MH07", kind: "Manhole", x: 425075, y: 370002.5, rim: 99.57, invert: 97.62, diameter: 1.05 },
              { id: "SW-N-MH08", kind: "Manhole", x: 425105, y: 370002.5, rim: 99.45, invert: 97.5, diameter: 1.05, boundary: true },
            ],
            pipes: [
              { id: "SW-N-GL07", from: "SW-N-GY07", to: "SW-N-MH07", diameter: 0.15, us: 98.61405, ds: 98.43, outer: 0.178 },
              { id: "SW-N-P07", from: "SW-N-MH07", to: "SW-N-MH08", diameter: 0.3, us: 97.62, ds: 97.5, outer: 0.372 },
            ],
          },
          strategy: "separate", objective: "balanced", replaceRoad: false, reuseGullies: false,
          decisions: [{ id: "SW-N-MH08", action: "Retain", note: "Study boundary. Confirm downstream route." }],
          rates: { pipeCostM: 110, pipeCarbonM: 26, trenchCostM3: 45, trenchCarbonM3: 8, nodeCost: 1200, nodeCarbon: 210 },
        } } : {}),
        rain: 60, runoff: 0.9, duration: 30, discharge: 10, spacing: 28, cover: 0.95, slope: 0.5,
        n: 0.013, maxDepth: 4.5, clearance: 0.3, utilisation: 0.85, bed: 0.15, workingSpace: 0.3,
        objective: "balanced", material: "Generic", overrides: [],
        outlet: { x: 425118, y: 369992, z: 96.65, rim: 99.35 },
      },
    });
    const saved = civil.highwayDrainageBasis(ctx);
    const system = civil.networks(ctx).networks.find(r => r.id === saved.systemId);
    ctx.report("Review drainage", { systemId: saved.systemId, nodes: system?.nodes.length, pipes: system?.pipes.length });
  },
});

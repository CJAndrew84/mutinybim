// SPDX-License-Identifier: Apache-2.0
// Run after civil-junction or on a copy of Mill Lane R08 Proposed.
import { civil, defineScript } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["site", "civil.corridor", "civil.grading_surface", "mep_system", "part", "part_type", "run_segment", "run_fitting", "zone"] },
  parameters: {},
  run(ctx) {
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

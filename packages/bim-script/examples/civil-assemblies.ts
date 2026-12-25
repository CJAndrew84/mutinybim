// SPDX-License-Identifier: Apache-2.0
// An illustrative study on a blank project or after civil-junction. Dimensions are in mm.
import { building, civil, defineScript, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["site", "civil.corridor"] },
  parameters: {},
  run(ctx) {
    ctx.label("Civil component library study");
    ctx.note({ publicNote: "Independent trial of corridor assemblies. Check dimensions, levels and clearances before reuse." });
    const main = civil.corridors(ctx).find(r => r.id === "r08-dale");
    const level = main?.levelId ?? building.level(ctx, { id: "assembly-level", name: "Highway", elevation: units.mm(0) });
    const library = civil.assemblyLibrary(ctx);
    function starter(id: string) {
      const def = library.find(d => d.id === id);
      if (!def) throw new Error("Missing civil assembly " + id);
      return def;
    }
    const guard = starter("bollards");
    const custom = { ...guard, id: "study-posts", name: "Mill Lane timber posts", category: "Street furniture",
      components: guard.components.map(c => ({ ...c, material: "Timber", offsetMm: 600 })) };
    let design = main?.design ?? {
      name: "Assembly trial", startStationMm: 1080000, intervalMm: 1000, depthMm: 475,
      alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
      profile: [{ stationMm: 1080000, elevationMm: 600 }, { stationMm: 1320000, elevationMm: -600 }],
      template: [{ offsetMm: -3500, deltaMm: -87.5 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3500, deltaMm: -87.5 }],
    };
    if (design.assemblies?.length || design.assemblyLibrary?.length) throw new Error("Run on a clean study road.");
    design = { ...design, assemblyLibrary: [custom] };
    const places = [
      ["stop-1", 1100, "left", "bus-stop"], ["path-1", 1114, "left", "footway"],
      ["cross-1", 1140, "left", "marked-crossing"], ["drive-1", 1170, "right", "vehicle-access"],
      ["drop-1", 1235, "left", "dropped-kerb"], ["posts-1", 1242, "left", "study-posts"],
      ["stop-2", 1260, "right", "bus-boarder"], ["drive-2", 1290, "left", "double-access"],
    ] as const;
    for (const [id, ch, side, ref] of places) design = civil.placeAssembly(ctx, design, {
      id, stationMm: ch * 1000, side, definition: ref === custom.id ? custom : starter(ref),
    });
    const road = civil.saveCorridor(ctx, { id: main?.id ?? "assembly-road", level, design,
      ...(main ? { expectedVersion: main.version } : {}) });
    const rows = civil.assemblySchedule(ctx, road);
    ctx.report("Component quantities", { placements: places.length, components: rows.length,
      volumeM3: rows.reduce((sum, r) => sum + r.volumeM3, 0) });
  },
});

// SPDX-License-Identifier: Apache-2.0
// Independent study. Run after civil-junction to use the training road or start with a blank model.
import { building, civil, defineScript, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["site", "civil.corridor", "mep_system", "part", "part_type", "run_segment", "run_fitting"] },
  parameters: {},
  run(ctx) {
    ctx.label("Civil coordination study");
    ctx.note({ publicNote: "Check an illustrative road asset schedule, drainage and duct crossing before exchanging the model." });
    const main = civil.corridors(ctx).find(r => r.id === "r08-dale");
    const level = main?.levelId ?? building.level(ctx, { id: "coord-level", name: "Infrastructure", elevation: units.mm(0) });
    const base = main?.design ?? {
      name: "Access road", startStationMm: 1080000, intervalMm: 1000, depthMm: 475,
      alignment: [{ xMm: -120000, yMm: 0 }, { xMm: 120000, yMm: 0 }],
      profile: [{ stationMm: 1080000, elevationMm: 600 }, { stationMm: 1320000, elevationMm: -600 }],
      template: [{ offsetMm: -3500, deltaMm: -87.5 }, { offsetMm: 0, deltaMm: 0 }, { offsetMm: 3500, deltaMm: -87.5 }],
    };
    if (base.assets?.length) throw new Error("Keep existing assets and run this study in a clean copy.");
    const foundation = { widthMm: 600, lengthMm: 600, depthMm: 900 };
    const id = civil.saveCorridor(ctx, {
      id: main?.id ?? "coord-road", level, ...(main ? { expectedVersion: main.version } : {}),
      design: { ...base, assets: [
        { id: "L1", kind: "lighting", stage: "proposed", stationMm: 1090000, endStationMm: 1310000, offsetMm: -6100,
          heightMm: 8000, spacingMm: 30000, armMm: 1500, powerW: 70, foundation },
        { id: "S1", kind: "signal", stage: "proposed", controller: "J1", phase: "A", stationMm: 1186000, offsetMm: 5700,
          cycleSeconds: 60, greenStartSeconds: 0, greenSeconds: 25, amberSeconds: 3, stopStationMm: 1184000, heightMm: 2600, foundation },
        { id: "S2", kind: "signal", stage: "proposed", controller: "J1", phase: "A", stationMm: 1214000, offsetMm: -5700,
          cycleSeconds: 60, greenStartSeconds: 0, greenSeconds: 25, amberSeconds: 3, stopStationMm: 1216000, heightMm: 2600, foundation },
        { id: "M1", kind: "marking", stage: "proposed", stationMm: 1080000, endStationMm: 1183000, offsetMm: 0, widthMm: 100, dashMm: 2000, gapMm: 4000 },
        { id: "B1", kind: "barrier", stage: "proposed", stationMm: 1085000, endStationMm: 1135000, offsetMm: 5100, widthMm: 300, heightMm: 750 },
        { id: "T1", kind: "sign", stage: "proposed", stationMm: 1155000, offsetMm: 6500, widthMm: 1800, heightMm: 750,
          clearanceMm: 2100, legend: "Mill Lane", foundation },
      ] },
    });
    const side = civil.corridors(ctx).find(r => r.design.junction?.mainId === id);
    if (side && !side.design.assets?.length) civil.saveCorridor(ctx, {
      id: side.id, level, expectedVersion: side.version, design: { ...side.design, assets: [
        { id: "S3", kind: "signal", stage: "proposed", controller: "J1", phase: "B", stationMm: 14000, offsetMm: -4300,
          cycleSeconds: 60, greenStartSeconds: 30, greenSeconds: 25, amberSeconds: 3, stopStationMm: 16000, heightMm: 2600, foundation },
      ] },
    });
    civil.saveNetwork(ctx, { id: "coord-drain", level, design: {
      name: "West carrier", service: "storm", material: "concrete", diameterMm: 300, flowLps: 38, minCoverMm: 900,
      nodes: [
        { name: "G01", xMm: -90000, yMm: 3200, rimMm: 740, invertMm: -900 },
        { name: "MH01", xMm: -65000, yMm: 3200, rimMm: 490, invertMm: -1100 },
        { name: "O01", xMm: -40000, yMm: 3200, rimMm: 240, invertMm: -1300 },
      ],
    } });
    civil.saveNetwork(ctx, { id: "coord-duct", level, design: {
      name: "Lighting duct", service: "electric", material: "hdpe", diameterMm: 110, minCoverMm: 600,
      nodes: [
        { name: "JB01", xMm: -53000, yMm: -8000, rimMm: 310, invertMm: -610 },
        { name: "JB02", xMm: -53000, yMm: 9000, rimMm: 310, invertMm: -610 },
      ],
    } });
    const systems = civil.networks(ctx);
    const track = civil.roadTracking(ctx, id, {
      vehicle: "car", offsetMm: 1500, clearanceMm: 300, reverseRoute: false, turnRadiusMm: 8000,
    }, side?.id);
    const transfer = civil.exchange(ctx, "alignments");
    const returned = civil.readAlignments(ctx, transfer, base);
    ctx.report("Coordination", { profiles: returned.length, networks: systems.networks.length, crossings: systems.crossings.length,
      steeringLimited: track.steerSaturated, pathConflicts: track.conflicts.length });
  },
});

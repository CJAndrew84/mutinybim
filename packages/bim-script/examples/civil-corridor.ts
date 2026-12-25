// SPDX-License-Identifier: Apache-2.0
/**
 * Create a road with a 20 m tangent followed by a 30 m radius quarter circle and 5 m exit.
 * Compare two pavement depths and check the formation against synthetic ground.
 * Run with npm run example -- civil-corridor.
 */
import { building, civil, defineScript, units } from "@permitzip/bim-script";

// LandXML lists northing before easting. The design below uses x east, y north.
const ground = `<LandXML version="1.2"><Units><Metric linearUnit="meter"/></Units>
  <Surfaces><Surface name="Corridor survey"><Definition surfType="TIN"><Pnts>
    <P id="1">-10 90 0</P><P id="2">-10 160 0</P><P id="3">40 160 0</P><P id="4">40 90 0</P>
  </Pnts><Faces><F>1 2 3</F><F>1 3 4</F></Faces></Definition></Surface></Surfaces></LandXML>`;

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["civil.corridor", "civil.grading_surface"] },
  parameters: {},
  run(ctx) {
    ctx.label("Create a curved access road and compare pavement quantities");
    ctx.note({ publicNote: "Use a flat synthetic survey and a crowned carriageway to compare two pavement depths." });
    const level = building.level(ctx, { id: "corridor-datum", name: "Access road datum", elevation: units.mm(0) });
    civil.importLandXml(ctx, { landXml: ground, level, roles: { "Corridor survey": "existing" } });
    const startStationMm = 100000;
    const endStationMm = startStationMm + 20000 + 30000 * Math.PI / 2 + 5000;
    const layout = civil.designAlignment(ctx, {
        name: "Access road", startStationMm, intervalMm: 5000, depthMm: 250,
        alignment: [
          { xMm: 100000, yMm: 0 },
          { xMm: 150000, yMm: 0 },
          { xMm: 150000, yMm: 35000 },
        ],
        profile: [
          { stationMm: startStationMm, elevationMm: 100 },
          { stationMm: 130000, elevationMm: 700, curveLengthMm: 0 },
          { stationMm: endStationMm, elevationMm: 200 },
        ],
        template: [
          { offsetMm: -3500, deltaMm: -87.5 },
          { offsetMm: 0, deltaMm: 0 },
          { offsetMm: 3500, deltaMm: -87.5 },
        ],
    }, {
      horizontal: [{ kind: "fillet", index: 1, radiusMm: 30000 }],
      vertical: [{ kind: "edit", index: 1, patch: { curveLengthMm: 12000 } }],
      stationMm: 130000,
    });
    // Inspect a transition design with illustrative project limits before committing the original road.
    const trial = civil.designAlignment(ctx, {
      ...layout.design,
      criteria: { minRadiusMm: 30000, maxGradePct: 4, minCrestK: 5, minSagK: 5, maxCrossfallPct: 6,
        maxRunoffPct: 1, maxKinkDeg: 0.01, minReturnRadiusMm: 6000, maxLeftTaperPct: 5, maxRightTaperPct: 5 },
    }, {
      horizontal: [{ kind: "spiral", index: 1, radiusMm: 30000, lengthMm: 5000 }],
      bank: { index: 2, ratePct: 4, runInMm: 5000, runOutMm: 5000 },
    });
    ctx.report("Trial with transitions", { entry: trial.horizontal[1]?.transition, slopes: trial.design.superelevation, checks: trial.checks });
    const id = civil.saveCorridor(ctx, { id: "sample-access-road", level, design: layout.design });
    const original = civil.corridor(ctx, id);
    civil.saveCorridor(ctx, { id, level, expectedVersion: original.version, design: { ...original.design, depthMm: 300 } });
    const revised = civil.corridor(ctx, id, "gs-corridor-survey");
    const xml = civil.corridorLandXml(ctx, id);
    const imported = civil.corridorFromLandXml(ctx, xml, revised.design);
    ctx.report("Access road", {
      id, curveK: layout.vertical[1]?.k, profileGrade: layout.section?.gradePct, lengthM: revised.lengthMm / 1000, sections: revised.sections.length,
      planAreaM2: revised.planAreaM2, surfaceAreaM2: revised.surfaceAreaM2,
      pavementM3: revised.volumeM3, extraM3: revised.volumeM3 - original.volumeM3,
      earthwork: revised.earthwork, landXmlAlignment: imported.name,
    });
  },
});

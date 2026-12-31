// SPDX-License-Identifier: Apache-2.0
// Mill Lane R08. Independent metric training project. Local datum +100 m.
import { building, civil, defineScript, units } from "@permitzip/bim-script";

export default defineScript({
  kind: "layout",
  reads: { levels: true, kinds: ["site", "civil.corridor"] },
  parameters: {},
  run(ctx) {
    ctx.label("Mill Lane R08 · Proposed");
    ctx.note({ publicNote: "Model the R08 junction with one continuous Dale Road alignment and tie Mill Lane to it for coordinated design and quantities." });
    building.setUnitSystem(ctx, "metric");
    const level = building.level(ctx, { id: "site-datum", name: "Mill Lane · Site", elevation: units.mm(0) });
    building.setSiteCrs(ctx, { crsCode: "EPSG:27700", crsLabel: "British National Grid (synthetic)", horizontalDatum: "OSGB36", verticalDatum: "Newlyn", linearUnit: "m", gridScaleFactor: 1 });
    ctx.edit({ type: "set_project_origin", mode: "relocate_project", shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 } });
    civil.saveCorridor(ctx, { id: "r08-dale", level, design: {
      "name": "Dale Road",
      "startStationMm": 1080000.0,
      "alignment": [
        {
          "xMm": -120000.0,
          "yMm": 0.0
        },
        {
          "xMm": 120000.0,
          "yMm": 0.0
        }
      ],
      "intervalMm": 1000,
      "profile": [
        {
          "stationMm": 1080000.0,
          "elevationMm": 1132.5
        },
        {
          "stationMm": 1200000.0,
          "elevationMm": -67.5,
          "curveLengthMm": 90000.0
        },
        {
          "stationMm": 1320000.0,
          "elevationMm": -547.5
        }
      ],
      "depthMm": 475,
      // Synthetic survey string south of Dale Road. Keep the import ID when revising its XYZ.
      "targetSources": [{
        "kind": "string", "id": "import:dale-survey", "name": "Dale Road south survey",
        "points": [
          { "x": -120000, "y": -2050, "z": 1067.5 },
          { "x": -45000, "y": -2050, "z": 317.5 },
          { "x": -22500, "y": -2050, "z": 109.375 },
          { "x": 0, "y": -2050, "z": -65 },
          { "x": 22500, "y": -2050, "z": -205.625 },
          { "x": 45000, "y": -2050, "z": -312.5 },
          { "x": 120000, "y": -2050, "z": -612.5 }
        ]
      }],
      "template": [
        {
          "offsetMm": -3500,
          "deltaMm": -87.5
        },
        // Set the lane break 50 mm left of the string and 15 mm above it.
        {
          "offsetMm": -2000,
          "deltaMm": -50,
          "target": {
            "horizontalSource": { "kind": "string", "id": "import:dale-survey", "adjustMm": 50 },
            "verticalSource": { "kind": "string", "id": "import:dale-survey", "adjustMm": 15 }
          }
        },
        {
          "offsetMm": 0,
          "deltaMm": 0.0
        },
        {
          "offsetMm": 3500,
          "deltaMm": -87.5
        }
      ],
      "kerb": {
        "widthMm": 150,
        "upstandMm": 125
      },
      "widths": [
        {
          "stationMm": 1140000.0,
          "leftMm": 3500,
          "rightMm": 3500
        },
        {
          "stationMm": 1178000.0,
          "leftMm": 5000,
          "rightMm": 5000
        },
        {
          "stationMm": 1247000.0,
          "leftMm": 5000,
          "rightMm": 5000
        },
        {
          "stationMm": 1270000.0,
          "leftMm": 3500,
          "rightMm": 3500
        }
      ]
    } });
    civil.saveCorridor(ctx, { id: "r08-mill", level, design: {
      "name": "Mill Lane",
      "startStationMm": 0.0,
      "alignment": [
        {
          "xMm": 0.0,
          "yMm": 0.0
        },
        {
          "xMm": -0.0,
          "yMm": 33520.9544913,
          "bulge": -0.05419052851879955
        },
        {
          "xMm": 3970.4406601,
          "yMm": 70047.4575461
        },
        {
          "xMm": 5280.0,
          "yMm": 76000.0
        }
      ],
      "intervalMm": 500,
      "profile": [
        {
          "stationMm": 0.0,
          "elevationMm": 0.0
        },
        {
          "stationMm": 8000.0,
          "elevationMm": -200.0,
          "curveLengthMm": 6000.0
        },
        {
          "stationMm": 76429.398242,
          "elevationMm": 1647.5937525
        }
      ],
      "depthMm": 475,
      "template": [
        {
          "offsetMm": -3000,
          "deltaMm": -75.0
        },
        {
          "offsetMm": 0,
          "deltaMm": 0.0
        },
        // A separate string sets the lane break in plan. Its level follows
        // a second schedule relative to the Mill Lane design profile.
        {
          "offsetMm": 1500,
          "deltaMm": -37.5,
          "target": {
            "horizontal": "Lane break",
            "vertical": { "mode": "relative", "controls": [
              { "stationMm": 25000, "levelMm": -42.5 },
              { "stationMm": 36000, "levelMm": -35 },
              { "stationMm": 45008.7409939, "levelMm": -37.5 }
            ] }
          }
        },
        {
          "offsetMm": 3000,
          "deltaMm": -75.0,
          "target": { "horizontal": "Mill Lane west" }
        }
      ],
      "kerb": {
        "widthMm": 150,
        "upstandMm": 125
      },
      "widths": [
        {
          "stationMm": 25000.0,
          "leftMm": 3400,
          "rightMm": 3400
        },
        {
          "stationMm": 45008.7409939,
          "leftMm": 3000,
          "rightMm": 3000
        }
      ],
      "offsets": [
        { "name": "Mill Lane west", "controls": [
          { "stationMm": 25000, "offsetMm": 3400 },
          { "stationMm": 45008.7409939, "offsetMm": 3000 }
        ] },
        { "name": "Lane break", "controls": [
          { "stationMm": 25000, "offsetMm": 1700 },
          { "stationMm": 45008.7409939, "offsetMm": 1500 }
        ] }
      ],
      "junction": {
        "mainId": "r08-dale",
        "stationMm": 1200000,
        "side": "left",
        "leftRadiusMm": 6200,
        "rightRadiusMm": 6200
      },
      "sectionDirectionDeg": 180
    } });
    for (const road of civil.corridors(ctx)) {
      const report = civil.corridor(ctx, road.id);
      ctx.report(road.design.name, { lengthMm: report.lengthMm, planAreaM2: report.planAreaM2,
        volumeM3: report.volumeM3, alignments: report.offsetAlignments.map(o => o.name) });
    }
  },
});

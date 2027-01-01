/** @jest-environment node */
// SPDX-License-Identifier: Apache-2.0
import { commit, syntheticSiteModel } from "./fixtures/synthetic-site";
import { civilProjectJson } from "../src/civil-exchange";
import { corridorCommand } from "../src/corridor-model";
import { exampleSettings, generate } from "../src/drainage-planner";
import { readCivil, readJob, isImportedJob, reviewDiff, schedule, utilitySchedule } from "../src/drainage-exchange";
import { writeIfc } from "../src/drainage-ifc";
import { controlledStudy, writeControlled, writeSwmm } from "../src/drainage-swmm";

function road() {
  const base = commit(syntheticSiteModel("drainage-review"), {
    type: "set_project_origin", mode: "relocate_project",
    shared: { eastWest: 425000000, northSouth: 370000000, elevation: 100000 },
  });
  const site = commit(base, { type: "set_site_crs", crs: { crsCode: "EPSG:27700", verticalDatum: "Newlyn", gridScaleFactor: 1 } });
  const model = commit(site, corridorCommand("axis", "lvl-site", {
    name: "Study road", startStationMm: 0, depthMm: 350, intervalMm: 3000,
    alignment: [{ xMm: 0, yMm: 0 }, { xMm: 120000, yMm: 0 }],
    profile: [{ stationMm: 0, elevationMm: 0 }, { stationMm: 120000, elevationMm: -600 }],
    template: [-3500, 0, 3500].map(offsetMm => ({ offsetMm, deltaMm: -Math.abs(offsetMm) / 50 })),
  }));
  return readCivil(civilProjectJson(model));
}

const grid = { Easting: 425000, Northing: 370000, CoverLevel: 100 };
const inlet = { ...grid, Id: "G", Type: "Gully", Width: .5, InvertLevel: 98.5 };
const outlet = { ...grid, Id: "O", Type: "Outfall", Diameter: .6, InvertLevel: 97, Easting: 425010 };
const pipe = { Id: "P", USNode: "G", DSNode: "O", Diameter: .225, USInvert: 98.6, DSInvert: 97.5 };
const data = { Nodes: [inlet, outlet], Pipes: [pipe], OutputDgnPath: "ignored/path" };
const service = { Id: "U", Kind: "Water", Diameter: .12,
  Points: [{ x: 425000, y: 370000, z: 98 }, { x: 425003, y: 370004, z: 98 }] };

test("geometry-only import preserves individual pipe inverts and connects trimmed pipe solids", () => {
  const ex = road();
  const job = readJob(data, ex, [service]);
  expect(isImportedJob(job)).toBe(true);
  expect(job.Pipes[0]).toMatchObject({ ...pipe, Length: 10, NominalWall: true });
  expect(JSON.stringify(job)).not.toContain("ignored/path");
  const ifc = writeIfc(job);
  expect(ifc).toContain("IFCMAPCONVERSION");
  expect(ifc).toContain("IFCRECTANGLEHOLLOWPROFILEDEF");
  expect(ifc).toContain("IFCCIRCLEHOLLOWPROFILEDEF");
  expect(ifc).toContain("IFCBUILDINGELEMENTPROXY");
  expect(ifc).toContain("'DSInvertM',$,IFCLENGTHMEASURE(97.5)");
  expect(ifc).not.toContain("CapacityLps");
  expect(ifc.match(/=IFCDISTRIBUTIONPORT\(/g)).toHaveLength(4);
  expect(ifc.match(/=IFCRELCONNECTSPORTS\(/g)).toHaveLength(2);
  expect(() => readJob({...data, SourceFingerprint: "obsolete"}, ex)).toThrow(/Mismatched/);
  expect(() => readJob({...data, Nodes:[inlet, {...outlet, Id:"g"}]}, ex)).toThrow(/Duplicate/);
  expect(() => readJob({...data, Pipes:[{...pipe, USInvert:97}]}, ex)).toThrow(/invert/);
  expect(() => readJob({...data, Pipes:[{...pipe, Pumped:true}]}, ex)).toThrow(/gravity/);
});

test("one generated layout supplies consistent IFC identities and both hydraulic studies", () => {
  const [job] = generate(road(),exampleSettings);
  if (!job) throw Error("Expected a solution");
  const next = {...job, Revision:job.Revision+1, Pipes:[...job.Pipes].reverse()};
  const ids = (s:string) => [...s.matchAll(/=IFC\w+\('([0-3][\w$]{21})',/g)].map(m => m[1]).sort();
  const file = writeIfc(job);
  expect(ids(file)).toEqual(ids(writeIfc(next)));
  expect(new Set(ids(file)).size).toEqual(ids(file).length);
  expect(file.match(/=IFCELEMENTQUANTITY\(/g)).toHaveLength(job.Pipes.length);
  expect(file).toContain("BeddingVolume");
  expect(reviewDiff(job,next)).toEqual([]);
  expect(writeSwmm(job)).toContain("LINK_OFFSETS ELEVATION");
  expect(writeSwmm(job)).not.toContain("[STORAGE]");
  expect(writeControlled(job)).toContain("CONTROL ATTEN");
  expect(controlledStudy(job).targetLps).toBe(exampleSettings.discharge);
  expect(() => writeControlled({...job, Settings:{...job.Settings,discharge:0}})).toThrow(/positive/);
});

test("utility schedules use 3D spans and quote spreadsheet formula triggers", () => {
  expect(utilitySchedule([service])[0]).toMatchObject({ Length_m:5, Segment:1, OD_m:.12 });
  expect(schedule([{ Name:"=2+2", Level:-1 }])).toContain('"\'=2+2","-1"');
});

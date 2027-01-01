/**
 * What a host's screens show for the Civil add-on, as plain data: the
 * Civil ribbon tab (Site & Grading, Utilities, E&SC & Landscape, Schedules),
 * its always-mounted workflow host, and the schedule templates it brings.
 * No code and no UI library; a host pairs each id with its own screen behind `import()`.
 */
export const ADDON_UI = {
  addon: "civil",
  name: "Civil",
  tabs: [{ id: "civil", label: "Civil", placement: "ribbon", plan: "civil", scheduleStart: "generic", discipline: "civil" }],
  commands: [],
  slots: [{ slot: "workflow-host", id: "civil-workflow", label: "Civil tools", subject: "civil" }],
  scheduleTemplates: [
    { key: "civil_storm_structures", name: "Storm drainage structures" },
    { key: "civil_storm_pipes", name: "Storm drainage pipes" },
    { key: "civil_catchments", name: "Drainage catchments" },
    { key: "civil_grading_surfaces", name: "Grading surfaces" },
    { key: "civil_utility_pipes", name: "Site utility pipes" },
    { key: "civil_utility_structures", name: "Site utility structures" },
    { key: "civil_parking_summary", name: "Parking summary" },
    { key: "civil_easement_schedule", name: "Easement schedule" },
    { key: "civil_plant_schedule", name: "Plant schedule" },
  ],
} as const;

export { edgeTarget, boundSide, surfaceCentre } from "./target-links";
export type { CorridorDesign, CorridorReport, CorridorSection, TemplateTarget, TargetLink, TargetSource } from "./corridor-types";
export { corridorLengthMm, corridorPath, buildCorridor } from "./corridor-geometry";
export { listCorridors, corridorCommand, type CorridorSummary } from "./corridor-model";
export { corridorGrounds, previewCorridor } from "./corridor-report";
export { corridorLandXml, corridorFromLandXml } from "./corridor-landxml";
export * from "./horizontal-design";
export * from "./vertical-design";
export { bankCurve } from "./bank-curve";
export { templateFalls, superelevationAt } from "./superelevation";
export { designChecks, type DesignFinding } from "./design-checks";
export { updateAlignment } from "./alignment-design";
export { corridorSectionAt, corridorWidthsAt } from "./corridor-geometry";
export { corridorDesignSchema, targetSourceSchema } from "./corridor-types";
export { decodeGradingRecord } from "./surfaces";
export { surfacePointsMm } from "./contours";
export { importLandXml } from "./landxml";
export { importLandXmlCommandSchema } from "./grading-command";
export { corridorPieces, pointAlong, corridorHit } from "./corridor-geometry";
export { resolveJunctions } from "./junction";
export { corridorTargetOptions } from "./target-sources";
export { roadNetwork, type RoadNetwork } from "./road-network";
export { roadReport, type RoadReport } from "./road-report";
export { readNativeAlignmentEdit, previewNativeAlignmentEdit, type NativeAlignmentEdit, type NativeAlignmentReport, type EditAlignmentCommand } from "./native-alignment-edit";
export { readNativeRoadEdit, previewNativeRoadEdit, type NativeRoadEdit, type NativeStripEdit } from "./native-road-edit";
export * from "./offset-alignments";
export { kerbStrips } from "./kerb-solids";
export * from "./network-design";
export * from "./network-design-command";
export type { StormLayout } from "./storm-layout";
export { readStormDesign, type StormDesignCommand } from "./storm-design";
export * from "./project-landxml";
export * from "./road-assets";
export * from "./civil-exchange";
export * from "./alignment-exchange";
export * from "./alignment-reader";
export * from "./road-review";
export * from "./field-export";
export * from "./network-clearances";
export * from "./assembly-types";
export * from "./assembly-catalog";
export * from "./assembly-library";
export * from "./assembly-geometry";
export * from "./assembly-exchange";
export { newNativeJunctionEdit, nativeReturnEdges, type NativeReturnEdge, type NativeReturnPath, readNativeJunctionEdit, previewNativeJunctionEdit, type NativeJunctionEdit } from "./native-junction-edit";
export type { RoadJunctionReport } from "./road-junction-report";
export { roadStrips, alignmentPath } from "./road-strips";
export { kerbAssemblyAt, kerbReturnPlan, kerbLiftAt, type KerbReturnDesign } from "./kerb-return";
export { corridorKerbAt, corridorReturnPlan } from "./corridor-return";
export { roadJunctions } from "./road-junction-solve";
export * from "./string-return";

export { attachExampleDetails, corridorDetailPlan } from "./corridor-details";

export { attachExampleGround } from "./corridor-ground";

export * from "./existing-types";
export * from "./existing-drainage";
export { sourceFingerprint as drainageFingerprint,
  exampleSettings as drainageExampleSettings, checkUtilities as checkDrainageUtilities,
  checkLibrary as checkDrainageLibrary, nativeRoutes as civilUtilityRoutes,
  type DrainageRoad, type DrainageJob, type DrainageSettings, type DrainageLock,
  type DrainageBore, type UtilityRoute } from "./drainage-planner";
export { writeIfc as drainageIfc } from "./drainage-ifc";
export { writeSwmm, writeControlled, controlledStudy } from "./drainage-swmm";
export { readJob as readDrainageJob, schedule as drainageSchedule, utilitySchedule,
  isImportedJob, type ImportedDrainageJob } from "./drainage-exchange";
export * from "./dynamic-swmm";
export * from "./diversion-types";
export { proposeDiversions } from "./drainage-diversions";
export { diversionGeometry } from "./storm-diversion-records";
export * from "./alignfinder-evidence";
export * from "./route-optioneering";

export * from "./alignfinder-native";
export { default as alignFinderBenchmarks, type AlignFinderBenchmark } from "./alignfinder-shared/benchmarks.js";
export * from "./geographic-optioneering";
export { geographicCorridors } from "./geographic-corridors";

export * from "./geographic-context";

export * from "./geographic-policy";
export * from "./geographic-buildings";
export * from "./geographic-osm";
export * from "./geographic-import";

// SPDX-License-Identifier: Apache-2.0
/**
 * Run with npm run example -- road-junction
 * Lays two streets, finds that they meet with no junction, joins them, and puts the plan and live quantities on a sheet.
 * The widths, falls and radii are made up: use your own road standard's.
 */
import { building, civil, defineScript, documents, units, type RoadStripSpec } from "@permitzip/bim-script";

const { m, mm } = units;

export default defineScript({
  kind: "layout",
  reads: { all: true },
  parameters: { sheet: { type: "text", default: "C-130", label: "New sheet number" } },
  run(ctx, params) {
    ctx.note({ publicNote: "Lay two streets, join them with a T-junction, and list the junction's paving and corners on a new sheet." });
    const level = building.level(ctx, { name: "Junction study", elevation: m(160) });
    const high = civil.alignment(ctx, { name: "High Street", level, points: [{ x: m(0), y: m(0) }, { x: m(90), y: m(0) }], profile: [{ station: m(0), elevation: m(0) }, { station: m(90), elevation: m(0.9) }] });
    // The side street's centreline runs to the through street's.
    const well = civil.alignment(ctx, { name: "Well Lane", level, points: [{ x: m(45), y: m(-45) }, { x: m(45), y: m(0) }], profile: [{ station: m(0), elevation: m(0.9) }, { station: m(45), elevation: m(0.45) }] });

    const asphalt = "civil.asphalt_paving", concrete = "civil.concrete_sidewalk";
    const lane = (width: number): RoadStripSpec => ({ use: "lane", width: m(width), fall: 2, depth: mm(200), material: asphalt });
    // The strips outside the lanes are the same on both streets, so they can turn the corner.
    const edge: RoadStripSpec[] = [
      { use: "curb", width: mm(150), step: mm(125), depth: mm(400), material: concrete },
      { use: "sidewalk", width: m(2), fall: -2, depth: mm(100), material: concrete },
    ];
    const through = civil.road(ctx, { alignment: high, name: "High Street", both: [lane(3.5), ...edge] });
    const side = civil.road(ctx, { alignment: well, name: "Well Lane", both: [lane(3), ...edge] });
    ctx.report("Before", { unjoined: civil.roadNetwork(ctx).unjoined.map((u) => u.message) });

    // Looking into High Street, the left kerb uses two tangent arcs. The
    // vertical curve rises 40 mm above the chord and ties to both road edges.
    const junction = civil.junction(ctx, {
      name: "High Street at Well Lane", through, side, radius: { left: m(6), right: m(8) },
      leftReturn: { exitRadius: m(7), splitPct: 50, lift: mm(40), depth: mm(500) },
      rightReturn: { assembly: { inPct: 20, outPct: 30, kerbWidth: mm(200), upstand: mm(80), depth: mm(335), footwayWidth: m(1.8) } },
    });
    const read = civil.junctionReport(ctx, junction), network = civil.roadNetwork(ctx);
    ctx.report("After", {
      returns: read.corners,
      stationM: (read.throughStationMm ?? NaN) / 1000, lanesStopAtM: (read.mouthStationMm ?? NaN) / 1000, gradePct: read.mouthGradePct?.toFixed(2),
      parts: read.parts.map((p) => `${p.name}: ${p.areaM2?.toFixed(2)} m²`),
      stretches: network.edges.map((e) => `${e.name}, ${e.lengthM.toFixed(1)} m`), unjoined: network.unjoined.length, problems: read.problems,
    });

    const plan = documents.planView(ctx, { level, name: "High Street at Well Lane plan", scale: 300, discipline: "civil", crop: { from: { x: m(25), y: m(-24) }, to: { x: m(67), y: m(9) } } });
    const sheet = documents.sheet(ctx, { number: params.sheet, name: "HIGH STREET AT WELL LANE", discipline: "civil", titleBlock: "ansi_b_mutinybim" });
    documents.place(ctx, sheet, plan, { x: mm(97), y: mm(80) });
    // Live: moving either street, or changing a strip, redraws the table.
    documents.placeCalcBlock(ctx, sheet, "civil.road_junction", { x: mm(182), y: mm(20) }, { subjectId: junction, title: "HIGH STREET AT WELL LANE" });
  },
});

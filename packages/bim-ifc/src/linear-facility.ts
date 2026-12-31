// SPDX-License-Identifier: Apache-2.0
import type { IfcAxisLayout, IfcLinearFacility } from "@permitzip/bim-kernel";
import { $, bool, en, list, realExact as real, str, typed, type StepGraph, type StepRef, type StepValue } from "./step";

interface Writer {
  readonly g: StepGraph;
  readonly sitePlacement: StepRef;
  readonly world: StepRef;
  readonly axisContext: StepRef;
  readonly footprintContext: StepRef;
  readonly label: (name: string) => StepValue;
  readonly tally: (entity: string) => void;
  readonly guid: (suffix: string) => string;
}

type Horizontal = IfcAxisLayout["horizontal"][number];
type Vertical = IfcAxisLayout["vertical"][number];

const length = (n: number) => typed("IFCLENGTHMEASURE", real(n));
const curvature = (r: number) => r === 0 ? 0 : 1 / r;

// Integral of sqrt(1 + g^2) over a run whose gradient g varies linearly.
// Use the midpoint limit for nearly equal grades to avoid cancellation.
function slopeLength(v: Vertical) {
  const change = v.endGrade - v.startGrade;
  if (Math.abs(change) < 1e-7) return v.run * Math.hypot(1, (v.endGrade + v.startGrade) / 2);
  const integral = (g: number) => (g * Math.hypot(1, g) + Math.asinh(g)) / 2;
  return v.run * (integral(v.endGrade) - integral(v.startGrade)) / change;
}

function transition(delta: number, sameCurvature: boolean) {
  return Math.abs(delta) > 1e-9 ? "CONTINUOUS" : sameCurvature ? "CONTSAMEGRADIENTSAMECURVATURE" : "CONTSAMEGRADIENT";
}

/** Project-coordinate IFC4X3 layouts. Each business segment and its parent curve
 * share a single IfcCurveSegment, including the terminal zero-length segment. */
export function writeLinearFacility(w: Writer, facility: IfcLinearFacility, owner: StepRef) {
  const { g, guid, tally, label } = w;
  const id = (key: string) => str(guid(key));
  const point = (x: number, y: number) => g.add("IFCCARTESIANPOINT", [list([real(x), real(y)])]);
  const dir = (angle: number) => g.add("IFCDIRECTION", [list([real(Math.cos(angle)), real(Math.sin(angle))])]);
  const place = (p: StepRef, a: number) => g.add("IFCAXIS2PLACEMENT2D", [p, dir(a)]);
  const origin = point(0, 0);
  const canonical = place(origin, 0);
  const line = g.add("IFCLINE", [origin, g.add("IFCVECTOR", [dir(0), real(1)])]);
  const placement = g.add("IFCLOCALPLACEMENT", [$, w.world]);
  const rep = (kind: "Curve2D" | "Curve3D" | "Segment", item: StepRef) => {
    const plan = kind === "Curve2D";
    return g.add("IFCSHAPEREPRESENTATION", [
      plan ? w.footprintContext : w.axisContext, str(plan ? "FootPrint" : "Axis"), str(kind), list([item]),
    ]);
  };
  const shape = (...representations: StepRef[]) => g.add("IFCPRODUCTDEFINITIONSHAPE", [$, $, list(representations)]);
  const nest = (key: string, parent: StepRef, children: StepRef[]) =>
    g.add("IFCRELNESTS", [id("nest:" + key), $, $, $, parent, list(children)]);

  const horizontal = (p: Horizontal, next?: Horizontal) => {
    const start = point(p.x, p.y);
    const k0 = curvature(p.startRadius), k1 = curvature(p.endRadius);
    const kind = k0 !== k1 ? "CLOTHOID" : k0 === 0 ? "LINE" : "CIRCULARARC";
    const params = g.add("IFCALIGNMENTHORIZONTALSEGMENT", [
      $, $, start, real(p.direction), real(p.startRadius), real(p.endRadius), real(p.length), $, en(kind),
    ]);
    let parent = line, offset = 0, span = p.length;
    if (kind === "CIRCULARARC") {
      parent = g.add("IFCCIRCLE", [canonical, real(Math.abs(p.startRadius))]);
      span *= Math.sign(p.startRadius);
    } else if (kind === "CLOTHOID") {
      // Signed A with k(s) = s / (A |A|). Exit spirals can start at a negative distance.
      const rate = (k1 - k0) / p.length;
      parent = g.add("IFCCLOTHOID", [canonical, real(Math.sign(rate) / Math.sqrt(Math.abs(rate)))]);
      offset = k0 / rate;
    }
    const endDirection = p.direction + p.length * (k0 + k1) / 2;
    const code = next ? transition(Math.sin((next.direction - endDirection) / 2), next.startRadius === p.endRadius) : "DISCONTINUOUS";
    const curve = g.add("IFCCURVESEGMENT", [en(code), place(start, p.direction), length(offset), length(span), parent]);
    return { params, curve };
  };

  const vertical = (s: Vertical, next?: Vertical) => {
    const parabola = s.endGrade !== s.startGrade;
    const params = g.add("IFCALIGNMENTVERTICALSEGMENT", [
      $, $, real(s.distance), real(s.run), real(s.z), real(s.startGrade), real(s.endGrade), $, en(parabola ? "PARABOLICARC" : "CONSTANTGRADIENT"),
    ]);
    const parent = parabola ? g.add("IFCPOLYNOMIALCURVE", [
      canonical, list([real(0), real(1)]), list([real(0), real(s.startGrade), real((s.endGrade - s.startGrade) / (2 * s.run))]), $,
    ]) : line;
    const code = next ? transition(next.startGrade - s.endGrade, !parabola && next.startGrade === next.endGrade) : "DISCONTINUOUS";
    const curve = g.add("IFCCURVESEGMENT", [en(code), place(point(s.distance, s.z), Math.atan(s.startGrade)), length(0), length(slopeLength(s)), parent]);
    return { params, curve };
  };

  function layout(key: string, type: "Horizontal" | "Vertical", parts: readonly { curve: StepRef; params: StepRef }[]) {
    if (parts.length < 2) throw new Error("An IFC alignment layout needs a segment and a terminator.");
    const root = g.add("IFCALIGNMENT" + type.toUpperCase(), [id(key), $, str(type), $, $, $, $]);
    tally("IfcAlignment" + type);
    nest(key, root, parts.map(({ curve, params }, i) => {
      tally("IfcAlignmentSegment");
      return g.add("IFCALIGNMENTSEGMENT", [id(key + ":" + i), $, str(type + " " + (i + 1)), $, $, placement, shape(rep("Segment", curve)), params]);
    }));
    return root;
  }

  function station(key: string, axis: StepRef, basis: StepRef, value: number) {
    const start = g.add("IFCPOINTBYDISTANCEEXPRESSION", [length(0), $, $, $, basis]);
    const local = g.add("IFCLINEARPLACEMENT", [$, g.add("IFCAXIS2PLACEMENTLINEAR", [start, $, $]), $]);
    const marker = g.add("IFCREFERENT", [id(key + ":start"), $, str("Start"), $, $, local, $, en("STATION")]);
    const property = g.add("IFCPROPERTYSINGLEVALUE", [str("Station"), $, length(value), $]);
    const set = g.add("IFCPROPERTYSET", [id(key + ":stationing"), $, str("Pset_Stationing"), $, list([property])]);
    g.add("IFCRELDEFINESBYPROPERTIES", [id(key + ":pset"), $, $, $, list([marker]), set]);
    nest(key + ":station", axis, [marker]);
    tally("IfcReferent");
  }

  const facilityPlacement = g.add("IFCLOCALPLACEMENT", [w.sitePlacement, w.world]);
  const facilityRef = g.add(facility.entity.toUpperCase(), [id("facility"), $, label(facility.name), $, $, facilityPlacement, $, $, en("ELEMENT"), en("NOTDEFINED")]);
  tally(facility.entity);
  const axes = facility.axes.map((a, i) => {
    const key = "axis:" + i;
    const h = a.horizontal.map((p, j) => horizontal(p, a.horizontal[j + 1]));
    const v = a.vertical.map((p, j) => vertical(p, a.vertical[j + 1]));
    const basis = g.add("IFCCOMPOSITECURVE", [list(h.map(s => s.curve)), bool(false)]);
    const gradient = g.add("IFCGRADIENTCURVE", [list(v.map(s => s.curve)), bool(false), basis, $]);
    const body = shape(rep("Curve2D", basis), rep("Curve3D", gradient));
    const axis = g.add("IFCALIGNMENT", [id(key), $, label(a.name), $, $, placement, body, en("NOTDEFINED")]);
    tally("IfcAlignment");
    nest(key, axis, [layout(key + ":h", "Horizontal", h), layout(key + ":v", "Vertical", v)]);
    station(key, axis, gradient, a.startStationMm);
    return axis;
  });
  const primary = axes[0];
  if (!primary) throw new Error("A linear facility needs a positioning axis.");
  for (const [i, path] of (facility.strings ?? []).entries()) {
    if (path.points.length < 2) throw new Error("A sampled alignment needs two points.");
    const coords = g.add("IFCCARTESIANPOINTLIST3D", [list(path.points.map(p => list([real(p.x), real(p.y), real(p.z)]))), $]);
    const curve = g.add("IFCINDEXEDPOLYCURVE", [coords, $, $]);
    axes.push(g.add("IFCALIGNMENT", [id("string:" + i), $, label(path.name), $, str("Sampled offset"), placement, shape(rep("Curve3D", curve)), en("USERDEFINED")]));
    tally("IfcAlignment");
  }
  g.add("IFCRELPOSITIONS", [id("position"), $, $, $, primary, list([owner])]);
  g.add("IFCRELREFERENCEDINSPATIALSTRUCTURE", [id("axes"), $, $, $, list(axes), facilityRef]);
  g.add("IFCRELCONTAINEDINSPATIALSTRUCTURE", [id("containment"), $, $, $, list([owner]), facilityRef]);
  return { facilityRef, axes };
}

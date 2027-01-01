// SPDX-License-Identifier: Apache-2.0
import type { DrainageJob } from "./drainage-planner";

export type DynamicScenario = "existing" | "proposed" | "combined";
export interface DynamicSettings {
  profile: "block" | "triangular";
  /** Fixed stage above each terminal invert in metres. Zero selects a free outfall. */
  tailwaterM: number;
  /** Trial storage at the proposed outlet only. Zero omits the store and control. */
  storageM3: number;
}
export const defaultDynamicSettings: DynamicSettings = { profile: "block", tailwaterM: 0, storageM3: 0 };
export interface DynamicInput {
  inp: string;
  /** SWMM node/link identifier to Civil asset ID or explicit virtual asset label. */
  ids: Record<string, string>;
  notes: string[];
  areaM2: number;
  offsiteLps: number;
}

interface Point {
  id: string;
  x: number;
  y: number;
  rim: number;
  invert: number;
  area: number;
  external: number;
  terminal?: "boundary" | "outfall";
}
interface Node extends Point {
  key: string;
  incoming: number;
  largest: number;
}
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error("SWMM study: " + reason);
}
function num(value: number) {
  check(Number.isFinite(value), "a model value is not finite.");
  return String(Number(value.toFixed(9)));
}
function stamp(seconds: number) {
  const iso = new Date(Date.UTC(2025, 0, 1) + seconds * 1000).toISOString();
  return iso.slice(5, 7) + "/" + iso.slice(8, 10) + "/" + iso.slice(0, 4) + " " + iso.slice(11, 19);
}

// Bound binary output and the detailed text report in browser memory. This
// interval only controls saved samples. The solver still routes at <= 1 s.
function reportStep(end: number, assets: number) {
  const intervals = [30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200];
  const step = intervals.find(s => (Math.ceil(end / s) + 1) * assets <= 100000);
  check(step && step < end, "split the study into smaller connected networks.");
  return step;
}

// One shared dimensionless hydrograph. The triangular peak doubles so that
// both profiles supply the same volume. Centre the block cutoff on the end.
function hydrograph(profile: DynamicSettings["profile"], seconds: number, end: number) {
  const pairs: [number, number][] = profile === "triangular" ? [[0, 0], [Math.round(seconds / 2), 2], [seconds, 0]]
    : [[0, 1], [seconds - 1, 1], [seconds + 1, 0]];
  pairs.push([end, 0]);
  return pairs.map(([t, factor]) => "STORM " + stamp(t) + " " + factor);
}

/** Build a single physically connected EPA SWMM 5.2 dynamic-wave input.
 * Local areas drive direct runoff once. Accumulated design flows on pipes
 * and downstream nodes must never be injected as lateral inflow.
 */
export function buildDynamicInput(job: DrainageJob, scenario: DynamicScenario,
  settings: DynamicSettings = defaultDynamicSettings): DynamicInput {
  const { profile, storageM3, tailwaterM } = settings;
  const { Settings: p, Assessment: assessment } = job;
  const study = p.existing;
  const combined = scenario === "combined";
  const storage = scenario !== "existing" && storageM3 > 0;
  check(job.Units === "m" && ["existing", "proposed", "combined"].includes(scenario), "check metric job and scenario.");
  check(profile === "block" || profile === "triangular", "check storm profile.");
  check([p.rain, p.runoff, p.duration, p.n, tailwaterM, storageM3].every(Number.isFinite) &&
    p.rain > 0 && p.runoff > 0 && p.runoff <= 1 && p.duration >= 1 && p.duration <= 1440 &&
    p.n > 0 && tailwaterM >= 0 && storageM3 >= 0, "check rainfall, roughness, tailwater and storage.");
  check(!storage || (Number.isFinite(p.discharge) && p.discharge > 0), "storage requires a positive discharge target.");
  check(!combined || assessment, "generate an existing drainage assessment before combining networks.");
  const ids: Record<string, string> = {};
  const notes = [
    profile === "block" ? "Block rainfall with a two-second linear cutoff." : "Equal-volume triangle with peak at twice mean intensity.",
    "Direct runoff assumes full capture without catchment lag. Off-site inflows remain constant through recession.",
    "Junctions omit dead sumps and explicit chamber storage. Flooding leaves the system.",
    tailwaterM ? "Fixed stage " + num(tailwaterM) + " m above each terminal invert. Submerged junctions start at tailwater, capped at cover."
      : "Initially dry with free outfalls.",
  ];
  const nodes: Node[] = [];
  const downstream = new Map<Node, Node>();
  const sill = new Map<Node, number>(), initialStage = new Map<Node, number>();
  const conduits: string[] = [], sections: string[] = [], controls: string[] = [];
  const junctions: string[] = [], outfalls: string[] = [], inflows: string[] = [];
  let store: Node | undefined;
  const surveyed = new Map<string, Node>(), generated = new Map<string, Node>();

  function add(point: Point) {
    check([point.x, point.y, point.invert, point.rim, point.area, point.external].every(Number.isFinite) &&
      point.rim > point.invert && point.area >= 0 && point.external >= 0, "check levels and loads at " + point.id);
    const node: Node = { ...point, key: "N" + (nodes.length + 1), incoming: 0, largest: 0 };
    ids[node.key] = point.id;
    nodes.push(node);
    return node;
  }
  function connect(a: Node, b: Node, diameter: number) {
    check(a !== b && !downstream.has(a), "check downstream connection at " + a.id);
    downstream.set(a, b);
    b.incoming++;
    b.largest = Math.max(b.largest, diameter);
  }
  function pipe(id: string, a: Node | undefined, b: Node | undefined, diameter: number, n: number, us: number, ds: number) {
    check(a && b, "missing connection for " + id);
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    check(length > 0 && diameter > 0 && n > 0 && us >= a.invert - 1e-6 && ds >= b.invert - 1e-6,
      "check plan length, bore and pipe end inverts at " + id);
    connect(a, b, diameter);
    sill.set(a, Math.max(us, ds));
    const key = "P" + (conduits.length + 1);
    ids[key] = id;
    conduits.push([key, a.key, b.key, num(length), num(n), num(us), num(ds), 0, 0].join(" "));
    sections.push([key, "CIRCULAR", num(diameter), 0, 0, 0, 1].join(" "));
  }

  if (scenario !== "proposed") {
    check(study, "load an existing network.");
    const network = combined && job.Diversions ? job.Diversions.network : study.network;
    const replace = combined && study.replaceRoad;
    if (combined && job.Diversions) notes.push("Combined topology includes the proposed diversions in place of superseded assets.");
    if (replace) notes.push("Existing road runoff removed. External contributions retained.");
    if (network.nodes.some(q => q.limitLps !== undefined)) notes.push("Compare boundary peaks against discharge limits. No physical controls inferred from limits.");
    if (network.nodes.some(q => q.offsiteLps === undefined)) notes.push("Unspecified off-site contributions assumed zero.");
    if (!replace && network.nodes.some(q => q.kind === "Gully" && q.areaM2 === undefined)) {
      notes.push("Gullies without assigned areas have no local storm inflow.");
    }
    for (const q of network.nodes) {
      check(!surveyed.has(q.id), "duplicate survey node " + q.id);
      const terminal = q.kind === "Outfall" ? "outfall" : q.boundary ? "boundary" : undefined;
      surveyed.set(q.id, add({ ...q, terminal, area: replace ? 0 : q.areaM2 ?? 0, external: q.offsiteLps ?? 0 }));
    }
    if (combined && assessment) {
      const reused = new Set<string>();
      for (const q of assessment.reused) {
        const gully = surveyed.get(q.id);
        check(gully && !reused.has(q.id) && q.areaM2 >= 0, "check reused gully " + q.id);
        reused.add(q.id);
        gully.area += q.areaM2;
      }
    }
    for (const q of network.pipes) {
      pipe(q.id, surveyed.get(q.from), surveyed.get(q.to), q.diameter, q.n ?? p.n, q.us, q.ds);
    }
  }
  if (scenario !== "existing") {
    const outlets = job.Nodes.filter(q => q.Type === "Outfall");
    const outlet = outlets[0];
    check(outlet && outlets.length === 1, "one generated discharge interface required.");
    const tie = combined ? assessment?.connection : undefined;
    if (scenario === "proposed" && assessment?.reused.length) {
      notes.push("Generated network only. Reused gullies discharge through existing pipes in the combined case.");
    }
    for (const q of job.Nodes) {
      check(!generated.has(q.Id), "duplicate generated node " + q.Id);
      const point: Point = { id: q.Id, x: q.Easting, y: q.Northing, invert: q.InvertLevel, rim: q.CoverLevel,
        area: q.AreaM2, external: 0, terminal: q === outlet ? "outfall" : undefined };
      let target: Node;
      if (q === outlet && tie !== undefined) {
        const receiver = surveyed.get(tie);
        check(receiver, "missing receiving structure " + tie);
        target = receiver;
        notes.push(q.Id + " discharges to " + tie + ". The interface has no separate outfall.");
      } else target = add(point);
      if (q === outlet && storage) {
        store = add({ id: "Trial storage", x: target.x, y: target.y, invert: q.InvertLevel, rim: q.InvertLevel + 1.3,
          area: 0, external: 0 });
        connect(store, target, q.Diameter);
        ids.CTRL = "Trial outlet control";
        controls.push("[STORAGE]", [store.key, num(store.invert), "1.3 0 FUNCTIONAL 0 1", num(storageM3), "0 0"].join(" "),
          "", "[OUTLETS]", ["CTRL", store.key, target.key, num(store.invert), "TABULAR/HEAD RELEASE YES"].join(" "),
          "", "[CURVES]", "RELEASE RATING 0 0", "RELEASE 0.1 " + num(p.discharge), "RELEASE 1.3 " + num(p.discharge), "");
        notes.push("Trial storage upstream of the interface: " + num(storageM3) + " m3 at 1 m active depth plus 0.3 m freeboard.",
          "Ideal gated outlet reaches " + num(p.discharge) + " L/s at 0.1 m differential head. Check drawdown and exceedance.");
        target = store;
      }
      generated.set(q.Id, target);
    }
    for (const q of job.Pipes) {
      pipe(q.Id, generated.get(q.USNode), generated.get(q.DSNode), q.Diameter, p.n, q.USInvert, q.DSInvert);
    }
  }

  // SWMM outfalls take a single link. Preserve terminal manholes (including
  // their flooding levels), multiple arrivals and any local inflow at a
  // junction, then continue to a virtual open boundary through one stub.
  let stubs = 0;
  for (const q of [...nodes]) {
    if (!q.terminal) continue;
    check(!downstream.has(q) && q.incoming > 0, "check receiving links at " + q.id);
    let end = q;
    if (q.terminal === "boundary" || q.incoming > 1 || q.area || q.external) {
      stubs++;
      end = add({ id: "Boundary after " + q.id, x: q.x + 5, y: q.y, invert: q.invert - 0.005,
        rim: q.rim, area: 0, external: 0, terminal: "outfall" });
      q.terminal = undefined;
      pipe("Boundary stub after " + q.id, q, end, q.largest, p.n, q.invert, end.invert);
    }
    if (tailwaterM) initialStage.set(end, q.invert + tailwaterM);
    outfalls.push([end.key, num(end.invert), tailwaterM ? "FIXED " + num(q.invert + tailwaterM) : "FREE", "NO"].join(" "));
  }
  if (stubs) notes.push(stubs + " virtual outlet extensions: 5 m east at 1:1000 with the largest arriving bore and project roughness. Verify the receiving system.");
  check(conduits.length && outfalls.length, "no connected outlet.");
  const attached = new Set(nodes.filter(q => q.terminal));
  let areaM2 = 0, offsiteLps = 0;
  for (const q of nodes) {
    const path = new Set<Node>();
    let current = q;
    while (!attached.has(current)) {
      const next = downstream.get(current);
      check(next && !path.has(current), "cycle or disconnected node at " + q.id);
      path.add(current);
      current = next;
    }
    // A fixed stage can already submerge an empty terminal reach. Propagate
    // the water level only through flooded pipe ends, never past the gate.
    let stage = initialStage.get(current);
    for (const n of [...path].reverse()) {
      attached.add(n);
      if (stage !== undefined && stage > (sill.get(n) ?? Infinity)) {
        stage = Math.min(n.rim, stage);
        initialStage.set(n, stage);
      } else stage = undefined;
    }
    if (q.terminal || q === store) continue;
    const initial = (initialStage.get(q) ?? q.invert) - q.invert;
    junctions.push([q.key, num(q.invert), num(q.rim - q.invert), num(initial), 0, 0].join(" "));
    areaM2 += q.area;
    offsiteLps += q.external;
    if (q.area || q.external) {
      const local = q.area * p.rain * p.runoff / 3600;
      inflows.push([q.key, "FLOW STORM FLOW 1", num(local), num(q.external)].join(" "));
    }
  }

  const duration = Math.round(p.duration * 60);
  const drainHours = storage ? Math.min(24, Math.max(2, Math.ceil(2 * storageM3 / (3.6 * p.discharge)))) : 2;
  if (storage) notes.push("Check residual storage after " + drainHours + " h of recession. Extend the simulation if needed.");
  const end = duration + drainHours * 3600;
  const step = reportStep(end, nodes.length + downstream.size);
  const routing = tailwaterM || storage || profile === "triangular" ? 0.5 : 1;
  notes.push("Save results every " + step + " s to limit browser memory. Routing uses steps up to " + routing + " s. Check summary peaks between saved samples.",
    "Preissmann slot surcharge method. Check node continuity and sensitivity to time step and surcharge method before relying on flood volumes.");
  const [date, time] = stamp(end).split(" ");
  const xs = nodes.map(q => q.x), ys = nodes.map(q => q.y);
  const bounds = [Math.min(...xs) - 5, Math.min(...ys) - 5, Math.max(...xs) + 5, Math.max(...ys) + 5];
  const description = (s: string) => s.replace(/[^a-zA-Z0-9 .,()_+:-]/g, "_");
  const inp = [
    "[TITLE]", "Civil highway drainage - " + scenario + " - screening only",
    "; EPA SWMM 5.2. Grid metres. Rain " + num(p.rain) + " mm/h for " + duration + " s, C = " + num(p.runoff) + ".",
    "; Synthetic calendar. Allow " + drainHours + " h for recession. Check residual storage and routing continuity.",
    ...notes.map(s => "; " + description(s)), "",
    "[OPTIONS]", "FLOW_UNITS LPS", "FLOW_ROUTING DYNWAVE", "LINK_OFFSETS ELEVATION", "ALLOW_PONDING NO",
    "START_DATE 01/01/2025", "START_TIME 00:00:00", "REPORT_START_DATE 01/01/2025", "REPORT_START_TIME 00:00:00",
    "END_DATE " + date, "END_TIME " + time, "REPORT_STEP " + stamp(step).slice(-8), "ROUTING_STEP " + routing,
    "VARIABLE_STEP 0.75", "MINIMUM_STEP 0.05", "SURCHARGE_METHOD SLOT", "MAX_TRIALS 25", "",
    "[JUNCTIONS]", ...junctions, "", "[OUTFALLS]", ...outfalls, "", ...controls,
    "[CONDUITS]", ...conduits, "", "[XSECTIONS]", ...sections, "",
    "[INFLOWS]", ...inflows, "", "[TIMESERIES]", ...hydrograph(profile, duration, end), "",
    "[REPORT]", "INPUT NO", "CONTINUITY YES", "FLOWSTATS YES", "SUBCATCHMENTS NONE", "NODES ALL", "LINKS ALL", "",
    "[MAP]", "DIMENSIONS " + bounds.map(num).join(" "), "UNITS METERS", "",
    "[COORDINATES]", ...nodes.map(q => [q.key, num(q.x), num(q.y)].join(" ")), "",
    "; Civil identifiers", ...Object.entries(ids).map(([id, label]) => "; " + id + " " + description(label)), "",
  ].join("\n");
  return { inp, ids, notes, areaM2, offsiteLps };
}

// SPDX-License-Identifier: Apache-2.0
import type { DrainageJob, DrainageNode, DrainageSettings } from './drainage-planner';

// Browser/Node writer for EPA SWMM 5.2. No engine runs during export.
function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error('SWMM export: ' + message);
}
function number(x: number, field = 'value') {
  requireValue(Number.isFinite(x), 'invalid ' + field);
  return x.toFixed(9).replace(/\.?0+$/, '');
}
function ids(records: readonly {Id:string}[]) {
  const keys = new Set<string>();
  for (const {Id} of records) {
    requireValue(typeof Id === 'string' && /^[A-Za-z0-9_.-]{1,31}$/.test(Id), 'invalid asset ID');
    const key = Id.toUpperCase();
    requireValue(!keys.has(key), 'duplicate ID ' + Id);
    keys.add(key);
  }
}
function stamp(seconds: number) {
  const iso = new Date(Date.UTC(2025, 0, 1) + seconds * 1000).toISOString();
  return [iso.slice(5, 7) + '/' + iso.slice(8, 10) + '/' + iso.slice(0, 4), iso.slice(11, 19)];
}

function localRunoff(n: DrainageNode, p: DrainageSettings) {
  const rate = n.AreaM2 !== undefined && Number.isFinite(n.AreaM2) ? n.AreaM2 * p.rain * p.runoff / 3600 : n.FlowLps;
  requireValue(rate !== undefined && Number.isFinite(rate) && rate >= 0, 'invalid runoff at ' + n.Id);
  return rate;
}

/** Illustrative sensitivity test, not a storage design. The active volume adds
 * 25% to the block excess, rounded up to a whole cubic metre. At 1 m depth
 * the constant plan area has the same numeric value. Drain hours specify the
 * post-storm simulation window, not a prediction of emptying time.
 */
export function controlledStudy(job: DrainageJob) {
  const p = job?.Settings, targetLps = p?.discharge;
  requireValue(Number.isFinite(targetLps) && targetLps > 0, 'a positive discharge target is required');
  requireValue(Number.isFinite(p.duration) && p.duration >= 1 && p.duration <= 1440, 'check storm duration');
  const inflow = job.Nodes.filter(n => n.Type === 'Gully').reduce((q, n) => q + localRunoff(n, p), 0);
  const excess = Math.max(0, inflow - targetLps) * p.duration * 60 / 1000;
  const activeVolumeM3 = Math.max(1, Math.ceil(1.25 * excess));
  const drainHours = Math.min(72, Math.max(3, Math.ceil(2 * activeVolumeM3 / (3.6 * targetLps))));
  return {targetLps, areaM2: activeVolumeM3, activeDepthM: 1, freeboardM: 0.3,
    activeVolumeM3, thresholdM: 0.1, drainHours};
}

export type ControlledStudy = ReturnType<typeof controlledStudy>;

function controlSections(study: ControlledStudy, outlet: DrainageNode) {
  const level = number(outlet.InvertLevel), depth = number(study.activeDepthM + study.freeboardM);
  const flow = number(study.targetLps);
  return [
    '[STORAGE]',
    ';;ID Invert FullDepth InitialDepth Type A1 A2 Area Surcharge Evaporation',
    ['ATTEN', level, depth, '0 FUNCTIONAL 0 1', number(study.areaM2), '0 0'].join(' '),
    '',
    '[OUTLETS]',
    ';;ID From To CrestElevation Type Curve Gated',
    ['CONTROL ATTEN', outlet.Id, level, 'TABULAR/DEPTH TARGET YES'].join(' '),
    '',
    '[CURVES]',
    ';;ID Type DepthM ReleaseLps',
    'TARGET RATING 0 0',
    ['TARGET', number(study.thresholdM), flow].join(' '),
    ['TARGET', depth, flow].join(' '),
    '',
  ];
}

export function writeSwmm(job: DrainageJob) { return writeModel(job); }
export function writeControlled(job: DrainageJob) { return writeModel(job, controlledStudy(job)); }

/** Direct gully hydrographs, with no duplicate catchment runoff model. */
function writeModel(job: DrainageJob, study?: ControlledStudy) {
  const {Nodes: nodes, Pipes: pipes, Settings: p} = job;
  requireValue(job?.Units === 'm' && nodes?.length && pipes?.length, 'a metric drainage job is required');
  requireValue(Number.isFinite(p?.duration) && p.duration >= 1 && p.duration <= 1440, 'duration must be 1 to 1440 minutes');
  requireValue(p?.n > 0 && p.rain > 0 && p.runoff > 0 && p.runoff <= 1, 'check rainfall, runoff and roughness');
  ids(nodes);
  ids(pipes);
  if (study) requireValue(![...nodes, ...pipes].some(x => /^(ATTEN|CONTROL)$/i.test(x.Id)),
    'ATTEN and CONTROL are reserved for the illustrative storage study');
  const byId = new Map(nodes.map(n => [n.Id, n]));
  const inlets = nodes.filter(n => n.Type === 'Gully');
  const outlets = nodes.filter(n => n.Type === 'Outfall');
  requireValue(inlets.length && outlets.length === 1 && outlets[0], 'expected gullies and one free outfall');
  const outlet = outlets[0];
  const downstream = new Map<DrainageNode, DrainageNode>();
  const links = pipes.map(pipe => {
    const u = byId.get(pipe.USNode), d = byId.get(pipe.DSNode);
    requireValue(u && d && u !== d && u !== outlet && !downstream.has(u), 'check connections at ' + pipe.Id);
    downstream.set(u, d);
    requireValue(pipe.Length > 0 && pipe.Diameter > 0 && pipe.USInvert > pipe.DSInvert,
      'check length, internal diameter and fall at ' + pipe.Id);
    requireValue(pipe.USInvert >= u.InvertLevel - 1e-7 && pipe.DSInvert >= d.InvertLevel - 1e-7,
      'pipe end below node invert at ' + pipe.Id);
    return [pipe.Id, u.Id, study && d === outlet ? 'ATTEN' : d.Id, number(pipe.Length), number(p.n),
      number(pipe.USInvert), number(pipe.DSInvert), 0, 0].join(' ');
  });
  requireValue(pipes.filter(e => e.DSNode === outlet.Id).length === 1, 'outfall must have one incoming conduit');
  const connected = new Set([outlet]);
  for (const node of nodes) {
    const trail = new Set<DrainageNode>();
    let n: DrainageNode | undefined = node;
    while (!n || !connected.has(n)) {
      requireValue(n && !trail.has(n), 'cycle or disconnected node at ' + node.Id);
      trail.add(n);
      n = downstream.get(n);
    }
    for (const n of trail) connected.add(n);
  }
  const inflows = inlets.map(n => {
    const rate = localRunoff(n, p);
    return [n.Id, 'FLOW BLOCK FLOW 1', number(rate, 'gully inflow'), 0].join(' ');
  });
  const seconds = Math.round(p.duration * 60);
  const end = seconds + (study?.drainHours ?? 2) * 3600;
  const [endDate, endTime] = stamp(end);
  const factors: [number, number][] = [[0, 1], [seconds - 1, 1], [seconds + 1, 0], [end, 0]];
  const hydrograph = factors.map(([s, factor]) => ['BLOCK', ...stamp(s), factor].join(' '));
  const text = (value: unknown) => String(value ?? '').replace(/[^A-Za-z0-9 ._+-]/g, '_').slice(0, 80);
  const points = nodes.map(n => [n.Id, number(n.Easting), number(n.Northing)].join(' '));
  const east = nodes.map(n => n.Easting), north = nodes.map(n => n.Northing);
  const bounds = [Math.min(...east)-5, Math.min(...north)-5, Math.max(...east)+5, Math.max(...north)+5];
  return [
    '[TITLE]',
    'Highway drainage - hydraulic screening only - ' + text(job.ProjectId) + ' r' + text(job.Revision),
    study ? 'Illustrative storage and idealised outlet, dynamic wave. No site selected.'
      : 'Direct gully runoff, dynamic wave, free outfall. No discharge control.',
    '',
    '; EPA SWMM 5.2. Synthetic calendar. Elevations and plan lengths in metres.',
    '; Rain ' + number(p.rain) + ' mm/h, runoff coefficient ' + number(p.runoff) + ', block duration ' + seconds + ' s.',
    '; Each gully receives its local runoff once. Full capture from time zero.',
    '; A two-second linear cutoff centred on the end preserves the input volume.',
    study ? '; Run for ' + study.drainHours + ' hours after the storm. Check residual storage and extend if needed.'
      : '; Allow two further hours for drainage. Confirm recession for this network.',
    '; No capture losses, bypass, catchment lag, surface routing or sewer base flow.',
    '; Junction inverts exclude dead sumps. No explicit chamber storage or minor losses.',
    ...(study ? [
      '; Virtual store immediately upstream of the free outfall. No coordinates or location assumed.',
      '; Storage floor and control crest at the job outfall invert. Check backwater at the terminal pipe.',
      '; Initially empty, constant area ' + study.areaM2 + ' m2, 1 m active depth plus 0.30 m freeboard.',
      '; Trial active volume ' + study.activeVolumeM3 + ' m3 = 125% of block excess rounded up, minimum 1 m3.',
      '; Ideal rating rises linearly to ' + number(study.targetLps) + ' L/s at 0.10 m depth, then stays constant.',
      '; No selected product, tailwater, seepage, emergency spillway or consent assumed.',
      '; Flooding leaves the system. Confirm storage, clearance, surcharge and drawdown independently.',
    ] : [
      '; Flooded water leaves the system. No tailwater, attenuation or flow controls.',
      '; The design discharge target is not enforced. Review peak flows and continuity.',
    ]),
    '',
    '[OPTIONS]',
    'FLOW_UNITS LPS',
    'FLOW_ROUTING DYNWAVE',
    'LINK_OFFSETS ELEVATION',
    'ALLOW_PONDING NO',
    'START_DATE 01/01/2025',
    'START_TIME 00:00:00',
    'REPORT_START_DATE 01/01/2025',
    'REPORT_START_TIME 00:00:00',
    'END_DATE ' + endDate,
    'END_TIME ' + endTime,
    'REPORT_STEP 00:00:15',
    'ROUTING_STEP 00:00:01',
    'VARIABLE_STEP 0.75',
    'MINIMUM_STEP 0.05',
    '',
    '[JUNCTIONS]',
    ';;ID  Invert  DepthToCover  InitialDepth  SurchargeDepth  PondedArea',
    ...nodes.filter(n => n !== outlet).map(n => {
      const depth = n.CoverLevel - n.InvertLevel;
      requireValue(depth > 0, 'invalid cover at ' + n.Id);
      return [n.Id, number(n.InvertLevel), number(depth), 0, 0, 0].join(' ');
    }),
    '',
    '[OUTFALLS]',
    ';;ID  Invert  Type  Gated',
    [outlet.Id, number(outlet.InvertLevel), 'FREE NO'].join(' '),
    '',
    ...(study ? controlSections(study, outlet) : []),
    '[CONDUITS]',
    ';;ID From To Length ManningN InletElevation OutletElevation InitialFlow MaxFlow',
    ...links,
    '',
    '[XSECTIONS]',
    ';;ID Shape Bore Geom2 Geom3 Geom4 Barrels',
    ...pipes.map(q => [q.Id, 'CIRCULAR', number(q.Diameter), 0, 0, 0, 1].join(' ')),
    '',
    '[INFLOWS]',
    ';;Node Constituent TimeSeries Type MassFactor ScaleLps Baseline',
    ...inflows,
    '',
    '[TIMESERIES]',
    ';;ID Date Time Multiplier',
    ...hydrograph,
    '',
    '[REPORT]',
    'INPUT NO',
    'CONTINUITY YES',
    'FLOWSTATS YES',
    'SUBCATCHMENTS NONE',
    'NODES ALL',
    'LINKS ALL',
    '',
    '[MAP]',
    'DIMENSIONS ' + bounds.map(v => number(v)).join(' '),
    'UNITS METERS',
    '',
    '[COORDINATES]',
    ';;Node Easting Northing',
    ...points,
    '',
  ].join('\n');
}

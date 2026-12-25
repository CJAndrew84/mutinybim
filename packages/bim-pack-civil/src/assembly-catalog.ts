// SPDX-License-Identifier: Apache-2.0
import { assemblyDefinitionsSchema, type AssemblyDefinition, type CivilComponent } from "./assembly-types";

// Generic, editable detail studies in millimetres. No standards or manufacturer implied.
function part(id: string, name: string, kind: CivilComponent["kind"], material: string,
  fromMm: number, toMm: number, offsetMm: number, widthMm: number, heightMm: number, levelMm: number,
  extra: Partial<CivilComponent> = {}): CivilComponent {
  return { id, name, kind, material, fromMm, toMm, offsetMm, widthMm, heightMm, levelMm,
    side: "near", anchor: "back", ...extra };
}
function arrangement(id: string, name: string, category: string, description: string, ...components: CivilComponent[]): AssemblyDefinition {
  return { id, name, category, description, revision: 1, components };
}
function kerb(half: number, upstand = 0, taperMm = 1000) {
  return part("kerb", "Transition kerb", "kerb", "Precast concrete", -half, half, 0, 150, 285, upstand, { anchor: "edge", taperMm });
}
function pole(id: string, name: string, at: number, offset: number, height: number, width = 100) {
  return part(id, name, "post", "Steel", at - width / 2, at + width / 2, offset, width, height, height + 125);
}
function mirror(rows: CivilComponent[]): CivilComponent[] {
  return [...rows, ...rows.map(c => ({ ...c, id: c.id + "-opposite", side: "far" as const }))];
}
function crossing(half: number, level = 0) {
  return [kerb(half + 1000, level),
    part("ramp", "Footway ramp", "slab", "Concrete", -half - 1000, half + 1000, 0, 1600, 150, level, { outerLevelMm: 125, taperMm: 1000 }),
    part("tactile", "Blister paving", "slab", "Tactile paving", -half, half, 0, 800, 6, level + 6, { outerLevelMm: (level + 125) / 2 + 6 }),
    part("landing", "Landing", "slab", "Concrete flags", -half - 1000, half + 1000, 1600, 1400, 150, 125)];
}
function apron(half: number) {
  const end = half + 1000;
  return [kerb(end, 25),
    part("apron", "Vehicle crossover", "slab", "Concrete", -end, end, 0, 1500, 200, 25, { outerLevelMm: 125, taperMm: 1000 }),
    part("footway", "Reinforced footway", "slab", "Concrete", -end, end, 1500, 1500, 200, 125),
    part("drive", "Access tie-in", "slab", "Block paving", -half, half, 3000, 2500, 100, 125, { outerLevelMm: 175 })];
}
const bar = part("bar", "Transverse stripe", "marking", "White thermoplastic", -250, 250, 0, 100, 3, 3, { anchor: "span" });
const line = part("line", "Edge line", "marking", "White thermoplastic", -3000, 3000, -250, 100, 3, 3, { anchor: "edge" });
const bollard = pole("bollard", "Bollard", 0, 400, 1000, 150);
const bench = [
  part("seat", "Bench seat", "panel", "Timber", -900, 900, 1750, 450, 75, 575),
  pole("leg-a", "Seat leg A", -750, 1925, 375), pole("leg-b", "Seat leg B", 750, 1925, 375)];
const canopy = [
  ...bench, pole("support-a", "Shelter post A", -1700, 2400, 2350), pole("support-b", "Shelter post B", 1700, 2400, 2350),
  part("roof", "Shelter canopy", "panel", "Aluminium", -2000, 2000, 850, 1800, 100, 2575),
  part("screen", "Shelter screen", "panel", "Glass", -1650, 1650, 2450, 25, 2150, 2425)];
// The boarding pad falls from +160 to +125. Carry the same transverse slope through
// each support and panel so the feet, seats and canopy retain their shared interfaces.
function onPlatform(c: CivilComponent): CivilComponent {
  const rise = (distance: number) => 35 * (1 - distance / 3000);
  return { ...c, levelMm: c.levelMm + rise(c.offsetMm), outerLevelMm: c.levelMm + rise(c.offsetMm + c.widthMm) };
}
const boarding = [
  kerb(9000, 160), part("pad", "Boarding platform", "slab", "Concrete flags", -9000, 9000, 0, 3000, 150, 160, { outerLevelMm: 125, taperMm: 1000 }),
  onPlatform(pole("pole", "Bus stop pole", 6200, 550, 2700)),
  onPlatform(part("flag", "Bus stop flag", "panel", "Aluminium", 6250, 6750, 590, 20, 450, 2825)),
  { ...line, name: "Stop edge", material: "Yellow thermoplastic", fromMm: -8000, toMm: 8000 }];
const footway = part("surface", "Footway surfacing", "slab", "Asphalt", -5000, 5000, 0, 2000, 25, 125, { outerLevelMm: 165 });
const verge = part("verge", "Grass verge", "slab", "Topsoil", -5000, 5000, 0, 2000, 150, 125, { outerLevelMm: 85 });
const bay = [
  part("bay", "Lay-by surface", "slab", "Block paving", -3000, 3000, 0, 2500, 80, 0, { anchor: "back" }),
  part("stop", "Wheel stop", "slab", "Rubber", 2450, 2600, 450, 1600, 100, 100)];
const drop = crossing(1200);
export const civilComponents: readonly CivilComponent[] = [
  ...drop, footway, verge, bar, line, bollard, ...bench.slice(0, 1), ...canopy.slice(5),
  ...boarding.slice(1, 4), ...apron(1500).slice(1, 2), ...bay,
  pole("column", "Lighting column", 0, 850, 6000, 175),
  part("channel", "Drainage channel", "slab", "Polymer concrete", -2500, 2500, 0, 300, 250, 125),
  part("wall", "Low wall", "panel", "Masonry", -2000, 2000, 2000, 225, 800, 925),
];
export const civilAssemblies: readonly AssemblyDefinition[] = assemblyDefinitionsSchema.parse([
  arrangement("bus-stop", "Bus stop with shelter", "Public transport", "18 m raised boarding kerb, platform, flag, shelter, seat and stop line.", ...boarding,
    ...canopy.map(onPlatform)),
  arrangement("bus-boarder", "Bus stop platform", "Public transport", "Raised kerb and boarding platform with a pole and flag.", ...boarding),
  arrangement("shelter", "Passenger shelter", "Public transport", "Freestanding canopy, screen and seat for an existing platform.", ...canopy),
  arrangement("dropped-kerb", "Dropped kerb", "Crossings", "Single 2.4 m flush opening with transitions, ramp, tactile surface and landing.", ...drop),
  arrangement("crossing", "Paired pedestrian crossing", "Crossings", "Matching dropped kerbs, ramps, tactile surfaces and landings across the road.", ...mirror(drop)),
  arrangement("marked-crossing", "Striped pedestrian crossing", "Crossings", "Pair of 5 m openings with full-width surface stripes. Illustrative layout.", ...mirror(crossing(2500)),
    ...[-2, -1, 0, 1, 2].map(i => ({ ...bar, id: "stripe-" + (i + 3), fromMm: i * 1000 - 250, toMm: i * 1000 + 250 }))),
  arrangement("cycle-crossing", "Cycle crossing", "Crossings", "Wide opposing ramps and a coloured surface strip.", ...mirror(crossing(2000)),
    { ...bar, id: "strip", material: "Coloured surfacing", name: "Cycle strip", fromMm: -2000, toMm: 2000 }),
  arrangement("vehicle-access", "Vehicular access", "Accesses", "3 m driveway with transition kerbs, apron and strengthened footway.", ...apron(1500)),
  arrangement("double-access", "Double driveway", "Accesses", "6 m crossover and reinforced pedestrian strip.", ...apron(3000)),
  arrangement("yard-access", "Service yard access", "Accesses", "9 m industrial crossover with an entrance slab.", ...apron(4500)),
  arrangement("footway", "Footway construction", "Paths", "10 m layered footway with crossfall.", footway,
    { ...footway, id: "binder", name: "Binder course", heightMm: 50, levelMm: 100, outerLevelMm: 140 },
    { ...footway, id: "subbase", name: "Sub-base", material: "Granular fill", heightMm: 150, levelMm: 50, outerLevelMm: 90 }),
  arrangement("cycle-track", "Segregated cycle track", "Paths", "Verge buffer, cycleway and footway.", { ...verge, widthMm: 1000, outerLevelMm: 125 },
    { ...footway, id: "track", name: "Cycle track", offsetMm: 1000, widthMm: 3000, outerLevelMm: 185 },
    { ...footway, offsetMm: 4000, levelMm: 185, outerLevelMm: 225 }),
  arrangement("verge-posts", "Verged edge with posts", "Roadside", "10 m grass verge with a pair of marker posts.", verge,
    ...[-3500, 3500].map((x, i) => ({ ...pole("post-" + i, "Marker post", x, 950, 1000), levelMm: 1105 }))),
  arrangement("guardrail", "Pedestrian guardrail", "Roadside", "Two railing bays with three uprights.",
    ...[-2000, 0, 2000].map((x, i) => pole("upright-" + i, "Upright", x, 400, 1100)),
    ...[-1000, 1000].map((x, i) => part("rail-" + i, "Rail panel", "panel", "Steel mesh", x - 950, x + 950, 425, 50, 950, 1225))),
  arrangement("bollards", "Bollard group", "Roadside", "Three bollards at 1.5 m centres.",
    ...[-1500, 0, 1500].map((x, i) => pole("post-" + i, "Bollard", x, 400, 1000, 150))),
  arrangement("bench", "Bench", "Roadside", "Timber seat with two steel legs.", ...bench),
  arrangement("parking", "Parking bay", "Parking", "6 m bay and wheel stop behind a flush kerb.", kerb(4000), ...bay),
  arrangement("ev-bay", "EV charging bay", "Parking", "Parking bay, charging post and protective bollards.", kerb(4000), ...bay,
    { ...pole("charger", "Charger", 1600, 2800, 1400, 350), levelMm: 1400 },
    ...[1100, 2100].map((x, i) => ({ ...pole("guard-" + i, "Guard post", x, 2600, 900, 125), levelMm: 900 }))),
  ...civilComponents.map(c => arrangement("component-" + c.id, c.name, "Components", "Individual " + c.name.toLowerCase() + " for a corridor or custom arrangement.", c)),
]);

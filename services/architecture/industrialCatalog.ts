// services/architecture/industrialCatalog.ts
//
// The 200-Building Plajah Industrial, Warehouse, Logistics, Port & Rail Architectural Library.
// Built entirely on Plajah's native parametric closed-shell stack (playkit/parts/families/industrial.ts)
// with zero repeats:
//   - 100 Industrial Buildings (IND-001 .. IND-100):
//       steel mills, blast furnaces, rolling mills, sawtooth factories, coastal oil refineries,
//       tank farms / Horton spheres, automotive / EV assembly plants, grain elevators / paper / lumber mills,
//       power turbine halls / cooling towers, and heavy foundry / coke oven complexes.
//   - 100 Warehouse, Logistics, Port & Rail Buildings (WHS-001 .. WHS-100):
//       cross-dock fulfillment hubs, refrigerated cold-storage centers, maritime port freight transit sheds,
//       locomotive roundhouses / diesel shops, intermodal rail transfer hubs, switch towers, bulk tipples,
//       and dockyard accessory buildings (weighbridges, customs houses, pump houses, maintenance garages, gatehouses).

import type { PartRecipe } from '../../playkit/parts/types';
import type { IndustrialArchetype } from '../../playkit/parts/families/industrial';

export type IndustrialCollection = 'industrial_100' | 'warehouse_port_rail_100';
export type IndustrialZoneTag =
  | 'steelworks'
  | 'manufacturing'
  | 'refinery'
  | 'tank_farm'
  | 'auto_ev'
  | 'grain_mill'
  | 'power_water'
  | 'foundry'
  | 'warehouse'
  | 'cold_storage'
  | 'port_transit'
  | 'rail_depot'
  | 'rail_intermodal'
  | 'accessory';

export interface PlajahIndustrialSpec {
  id: string; // IND-001..IND-100 | WHS-001..WHS-100
  slug: string;
  collection: IndustrialCollection;
  zone: IndustrialZoneTag;
  name: string;
  archetype: IndustrialArchetype;
  w: number;
  d: number;
  h: number;
  approxHeightM: number;
  recipe: PartRecipe;
  preferredDistrict: 'ironworks' | 'harbor' | 'either';
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 999983 + 1;
}

const pick = <T,>(arr: readonly T[], i: number): T => arr[((i % arr.length) + arr.length) % arr.length];

const STEEL_NAMES = [
  'North Harbor Blast Furnace No. 1', 'Riverbend Basic Oxygen Converter', 'Ironworks Hot Strip Mill A',
  'Great Lakes Cold Rolling Plant', 'Bessemer Structural Beam Hall', 'Michigan Slab Casting Facility',
  'Rouge Valley Blooming Mill', 'Superior Rail Rolling Works', 'Harborfront Plate Mill East',
  'Erie Alloy Forging Annex', 'Foundry Basin Electric Arc Hall', 'Lakeview Pickling & Coating Line',
  'Quay Ore Sintering Plant', 'Calumet Rod & Bar Mill', 'Huron Galvanizing Complex',
  'Canal Pier Continuous Caster', 'Ironport Billet Finishing Mill', 'Saginaw Heavy Steel Rolling Shed',
];

const SAWTOOTH_NAMES = [
  'Albert Kahn Stamping Hall B', 'Midwest Machine Tool Works', 'Ironworks Precision Die Shop',
  'Harbor Gear & Axle Foundry', 'Riverfront Turbine Blade Plant', 'Great Lakes Boiler Works',
  'Old Wharf Rivet & Fastener Mill', 'Superior Hydraulic Press Hall', 'Canal Street Pump Factory',
  'Detroit Valve & Pipe Works', 'Portside Structural Welding Shop', 'East Basin Sheet Metal Plant',
  'Ironport Heavy Casting Annex', 'Bayside Electric Motor Factory', 'North Pier Crane Parts Shop',
  'Harborline Compressor Works',
];

const REFINERY_NAMES = [
  'Coastal Crude Distillation Unit 1', 'Great Lakes Catalytic Cracker', 'Harborview Hydrotreater Train',
  'North Channel Alkylation Plant', 'East Quay Sulfur Recovery Unit', 'Bayshore Delayed Coker Tower',
  'Ironworks Aromatics Reformer', 'Marine Terminal Vapor Recovery', 'Port District Bitumen Plant',
  'Lake Erie Naphtha Splitter', 'Canal Refinery Isomerization Unit', 'Deepwater Lube Oil Hydrocracker',
  'Refinery Loop Amine Treating Unit', 'Superior Desalter & Heater Bay', 'Pointe Aux Barques Fractionator',
  'Sarnia-Line Hydrogen Reformer',
];

const TANK_NAMES = [
  'Crude Oil Tank Farm Alpha', 'Refined Diesel Bund Cluster B', 'Marine Bunker Fuel Tank Row',
  'Propane Horton Sphere Pair 1', 'Butane Pressurized Sphere Yard', 'Jet-A Coastal Reserve Tanks',
  'Asphalt Heated Tank Battery', 'Chemical Feedstock Tank Yard', 'LNG Peak-Shaving Sphere Site',
  'Ballast Water Retention Tanks', 'Ethanol Blending Tank Cluster', 'Lubricant Base-Oil Tank Row',
];

const AUTO_NAMES = [
  'Ironport EV Chassis Assembly Hall', 'North Harbor Body-in-White Plant', 'Great Lakes Stamping Press Line 2',
  'Motor City Battery Cell Gigahall', 'Riverbend Powertrain Plant West', 'Midwest Drivetrain Machining Bay',
  'Harbor Parkway Paint & Cure Shop', 'Lakeshore Aluminum Casting Hall', 'Superior Commercial Van Plant',
  'Ironworks Trim & Final Assembly', 'Portside Autonomous Truck Depot', 'Metro Die-Cast Subframe Works',
];

const GRAIN_NAMES = [
  'Great Lakes Grain Elevator No. 4', 'Superior Terminal Malt Silos', 'Portside Wheat & Soy Annex',
  'Harborfront Cement Clinker Silos', 'Northern Timber & Pulp Mill', 'Riverbend Kraft Paper Plant',
  'Canal Pier Bulk Flour Mill', 'East Basin Barley Elevator', 'Bayshore Aggregate Silo Battery',
  'Ironworks Limestone Grinding Mill',
];

const POWER_NAMES = [
  'Ironworks Cogeneration Turbine Hall', 'Harborfront Combined-Cycle Station', 'North Quay Steam Boiler House',
  'Great Lakes Cooling Water Plant', 'Lakeview Industrial Substation', 'Port District Desalination Hall',
  'Canal Side Waste-Heat Power Plant', 'Superior Municipal Pumping Works',
];

const FOUNDRY_NAMES = [
  'Ironworks Coke Oven Battery A', 'Riverfront Quench & Coal Tower', 'Old Mill Pig-Iron Foundry',
  'Great Lakes Sinter & Coke Works', 'Harbor Basin Brick Kiln Complex', 'Canal Smelting & Slag Works',
  'Superior Refractory Brick Plant', 'North Pier Heavy Mold Foundry',
];

const CROSSDOCK_NAMES = [
  'Ironport Cross-Dock Hub 01', 'Great Lakes Regional Fulfillment', 'North Harbor Express Parcel Hub',
  'Midwest E-Commerce Logistics A', 'Portside 3PL Distribution Center', 'Superior Freight Consolidation B',
  'Interstate 94 Cold-Chain Cross-Dock', 'Riverbend Bulk Cargo Hub East', 'Canal Parkway Mega Warehouse',
  'Harborfront Import Deconsolidation', 'Lakeshore Appliance Logistics', 'East Basin Automotive Parts DC',
  'Bayshore Pallet Transfer Terminal', 'Ironworks Steel Coil Logistics', 'Detroit Corridor Freight Hub 3',
  'Metro Retail Supply Depot West', 'Quayside Last-Mile Sort Facility', 'Superior Container Stuffing Shed',
  'Port Highway Dedicated Freight DC', 'Northside High-Bay Fulfillment', 'Ironport Industrial Park Block C',
  'Lakeview Cross-Dock Terminal 4', 'Midwest Paper & Packaging Hub', 'Harbor Loop E-Freight Station',
  'Grand Lakes Beverage Distributor', 'Canal Yard Tire & Rubber Depot', 'East Quay Heavy Machinery DC',
  'Superior Fast-Freight Annex 2',
];

const COLD_NAMES = [
  'Great Lakes Cold Storage No. 1', 'Harbor Fisheries Blast Freezer', 'Northern Produce Chill Terminal',
  'Portside Reefer Transfer Warehouse', 'Superior Dairy & Meat Vault', 'Lakeview Frozen Goods Hub',
  'Midwest Food Logistics Center B', 'East Pier Seafood Ice House', 'Bayshore Cryo-Temp Vault 3',
  'Ironport Perishables Cross-Dock', 'Harborline Cold-Chain Annex', 'Canal Reefer Consolidation Shed',
  'Lakeshore Brewery Cold Cellar', 'Metro Fresh Supply Depot', 'North Quay Temperature Terminal',
  'Superior Frozen Distribution A',
];

const PORT_SHED_NAMES = [
  'Pier 1 Maritime Transit Shed', 'Pier 2 General Cargo Freight Shed', 'North Quay Breakbulk Warehouse',
  'East Slip Lumber & Steel Shed', 'Harbor Basin Container Stuffing', 'Deepwater Export Freight Hall',
  'Lakefront Marine Customs Shed', 'River Mouth Ro-Ro Cargo Shed', 'Slip 4 Bulk Cement Transit Hall',
  'Port Halcyon Coastal Freight Shed', 'Wharf B Heavy Project Cargo Hall', 'Container Yard B Strip Warehouse',
  'Old Dockside Tobacco & Grain Shed', 'Outer Breakwater Gear Warehouse', 'Harbor Loop Bonded Freight Shed',
  'Marine Mile Spare-Parts Depot', 'Quay 7 Bagged Cargo Shed', 'Pier 3 Marine Provision Warehouse',
];

const ROUNDHOUSE_NAMES = [
  'Port Branch Brick Roundhouse', 'Ironworks Diesel Locomotive Shop', 'Harbor Yard Engine Shed East',
  'Great Lakes Car Repair Shop', 'Northside Switcher Maintenance', 'Canal Railcar Wheel & Axle Shop',
  'Superior Freight Car Paint Bay', 'East Yard Traction Motor Depot', 'Midwest Hopper Rebuild Shed',
  'Riverbend Tanker Inspection Bay', 'Old Junction Steam Shed Annex', 'Ironport Locomotive Sand & Fuel',
  'Harbor Spur Heavy Wreck Shop', 'Lakeshore Rail Welding Barn',
];

const INTERMODAL_NAMES = [
  'Ironworks Intermodal Transfer Hub', 'Port Branch Yardmaster Tower', 'Harbor Loop Interlocking Tower B',
  'Great Lakes Bulk Ore Tipple', 'East Quay Coal Unloading Shed', 'North Yard Container Rail Portal',
  'Canal Junction Signal Tower 1', 'Superior Grain Rail Dump House', 'Ironport Aggregate Rail Tipple',
  'Bayshore Freight Dispatch Tower', 'Marine Rail Ramp Operations Hub', 'Steelworks Torpedo Track Shed',
];

const ACCESSORY_NAMES = [
  'South Gate Weighbridge House', 'Pier 1 Marine Customs Canopy', 'Refinery West Pump House',
  'Harbor Salvage & Scrap Shed', 'Port Authority Fleet Garage', 'North Yard Security Gatehouse',
  'Bulk Terminal Compressor Shed', 'Container Gate Inspection Plaza', 'Rail Yard Crew & Locker House',
  'Steelworks Electrical Switchhouse', 'Quay Crane Maintenance Workshop', 'Dockside Boiler & Utility Shed',
];

const IND_WALL_PAIRS: readonly [string, string, string][] = [
  ['corrugated_steel', 'slag_dark', 'metal_dark'],
  ['corrugated_rust', 'corten_rust', 'corten_rust'],
  ['corrugated_blue', 'corrugated_steel', 'painted_steel_navy'],
  ['corrugated_green', 'slag_dark', 'metal_dark'],
  ['corrugated_cream', 'corrugated_steel', 'steel_frame'],
  ['soot_brick', 'slag_dark', 'metal_dark'],
  ['brick_red', 'slate', 'metal_dark'],
  ['brick_brown', 'corrugated_rust', 'corten_rust'],
  ['industrial_concrete', 'slag_dark', 'steel_frame'],
  ['precast', 'industrial_concrete', 'painted_steel_navy'],
  ['boardformed', 'slag_dark', 'painted_steel_red'],
  ['metal_panel', 'corrugated_blue', 'painted_steel_yellow'],
];

const TANK_FINISHES = ['tank_white', 'tank_silver', 'corrugated_steel', 'corten_rust', 'industrial_concrete'] as const;

let _cached200: PlajahIndustrialSpec[] | null = null;

export function getIndustrialCatalog200(): PlajahIndustrialSpec[] {
  if (_cached200) return _cached200;
  const list: PlajahIndustrialSpec[] = [];

  const pushSpec = (
    prefix: 'IND' | 'WHS',
    idx1: number,
    collection: IndustrialCollection,
    zone: IndustrialZoneTag,
    name: string,
    archetype: IndustrialArchetype,
    preferredDistrict: 'ironworks' | 'harbor' | 'either',
    opts: {
      w: number; d: number; h: number;
      wall: string; roof: string; frame: string; tank: string;
      stacks: number; stackH: number; docks: number; bays: number;
      hasCanopy: boolean; hasOffice: boolean; hasSilo: boolean; hasPipeRack: boolean;
    },
  ) => {
    const id = `${prefix}-${String(idx1).padStart(3, '0')}`;
    const seed = hashSeed(`${id}:${name}:${archetype}`);
    const approxHeightM = Math.max(opts.h + 2, opts.stacks > 0 ? opts.stackH : opts.h + 3);
    list.push({
      id,
      slug: slugify(`${id}-${name}`),
      collection,
      zone,
      name,
      archetype,
      w: +opts.w.toFixed(1),
      d: +opts.d.toFixed(1),
      h: +opts.h.toFixed(1),
      approxHeightM: +approxHeightM.toFixed(1),
      preferredDistrict,
      recipe: {
        family: 'industrial',
        seed,
        params: {
          archetype,
          wall: opts.wall,
          roof: opts.roof,
          frame: opts.frame,
          tank: opts.tank,
          w: opts.w,
          d: opts.d,
          h: opts.h,
          stacks: opts.stacks,
          stackH: opts.stackH,
          docks: opts.docks,
          bays: opts.bays,
          hasCanopy: opts.hasCanopy,
          hasOffice: opts.hasOffice,
          hasSilo: opts.hasSilo,
          hasPipeRack: opts.hasPipeRack,
          includeSubterranean: false,
        },
      },
    });
  };

  // =========================================================================
  // GROUP A: 100 BESPOKE INDUSTRIAL BUILDINGS (IND-001 .. IND-100)
  // =========================================================================
  let ii = 1;
  STEEL_NAMES.forEach((name, i) => {
    const [wM, rM, fM] = pick(IND_WALL_PAIRS, i * 3);
    pushSpec('IND', ii++, 'industrial_100', 'steelworks', name, 'steel_blast_mill', i % 3 === 0 ? 'either' : 'ironworks', {
      w: 36 + (i % 6) * 6, d: 22 + (i % 4) * 4, h: 11 + (i % 4) * 2.5,
      wall: i % 2 === 0 ? 'corrugated_blue' : wM, roof: rM, frame: i % 3 === 0 ? 'corten_rust' : fM,
      tank: pick(TANK_FINISHES, i),
      stacks: 1 + (i % 3), stackH: 34 + (i % 5) * 7, docks: 2 + (i % 3), bays: 4 + (i % 4),
      hasCanopy: i % 2 === 0, hasOffice: false, hasSilo: i % 3 === 1, hasPipeRack: i % 2 === 1,
    });
  });
  SAWTOOTH_NAMES.forEach((name, i) => {
    const [wM, rM, fM] = pick(['brick_red', 'soot_brick', 'brick_brown', 'corrugated_rust', 'industrial_concrete'].map((x, k) => [x, k % 2 ? 'corrugated_steel' : 'slag_dark', k % 2 ? 'metal_dark' : 'corten_rust'] as [string, string, string]), i);
    pushSpec('IND', ii++, 'industrial_100', 'manufacturing', name, 'sawtooth_factory', 'either', {
      w: 28 + (i % 5) * 6, d: 22 + (i % 4) * 4, h: 8.5 + (i % 3) * 2,
      wall: wM, roof: rM, frame: fM, tank: pick(TANK_FINISHES, i + 1),
      stacks: 1 + (i % 2), stackH: 22 + (i % 4) * 5, docks: 2 + (i % 4), bays: 3 + (i % 4),
      hasCanopy: true, hasOffice: i % 3 === 0, hasSilo: i % 2 === 0, hasPipeRack: i % 3 === 1,
    });
  });
  REFINERY_NAMES.forEach((name, i) => {
    pushSpec('IND', ii++, 'industrial_100', 'refinery', name, 'refinery_process_unit', 'ironworks', {
      w: 22 + (i % 5) * 5, d: 18 + (i % 4) * 4, h: 9 + (i % 3) * 2.5,
      wall: pick(['corrugated_steel', 'industrial_concrete', 'metal_panel'], i),
      roof: 'slag_dark', frame: pick(['steel_frame', 'painted_steel_yellow', 'metal_dark'], i),
      tank: pick(['tank_silver', 'tank_white'], i),
      stacks: 2 + (i % 3), stackH: 28 + (i % 6) * 6, docks: 0, bays: 3,
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: true,
    });
  });
  TANK_NAMES.forEach((name, i) => {
    pushSpec('IND', ii++, 'industrial_100', 'tank_farm', name, 'tank_farm_cluster', 'either', {
      w: 24 + (i % 4) * 8, d: 18 + (i % 3) * 6, h: 10 + (i % 4) * 2.5,
      wall: 'industrial_concrete', roof: 'slag_dark', frame: 'steel_frame',
      tank: pick(['tank_white', 'tank_silver', 'corrugated_steel'], i),
      stacks: 0, stackH: 18, docks: 0, bays: 2,
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: i % 2 === 0,
    });
  });
  AUTO_NAMES.forEach((name, i) => {
    const [wM, rM, fM] = pick([
      ['precast', 'slag_dark', 'painted_steel_navy'],
      ['corrugated_cream', 'corrugated_steel', 'metal_dark'],
      ['metal_panel', 'slag_dark', 'painted_steel_red'],
      ['industrial_concrete', 'slag_dark', 'steel_frame'],
    ] as [string, string, string][], i);
    pushSpec('IND', ii++, 'industrial_100', 'auto_ev', name, 'auto_assembly_plant', 'either', {
      w: 44 + (i % 5) * 6, d: 28 + (i % 4) * 5, h: 10.5 + (i % 3) * 1.5,
      wall: wM, roof: rM, frame: fM, tank: 'tank_silver',
      stacks: i % 3, stackH: 24 + (i % 3) * 4, docks: 4 + (i % 5), bays: 5 + (i % 4),
      hasCanopy: true, hasOffice: true, hasSilo: false, hasPipeRack: i % 2 === 1,
    });
  });
  GRAIN_NAMES.forEach((name, i) => {
    pushSpec('IND', ii++, 'industrial_100', 'grain_mill', name, 'grain_paper_mill', 'either', {
      w: 22 + (i % 4) * 6, d: 14 + (i % 3) * 3, h: 11 + (i % 4) * 2,
      wall: 'industrial_concrete', roof: 'industrial_concrete', frame: 'corten_rust',
      tank: i % 3 === 0 ? 'tank_silver' : 'industrial_concrete',
      stacks: 0, stackH: 38 + (i % 3) * 6, docks: 0, bays: 3,
      hasCanopy: true, hasOffice: false, hasSilo: false, hasPipeRack: false,
    });
  });
  POWER_NAMES.forEach((name, i) => {
    pushSpec('IND', ii++, 'industrial_100', 'power_water', name, 'power_turbine_hall', 'either', {
      w: 34 + (i % 4) * 6, d: 22 + (i % 3) * 4, h: 13 + (i % 3) * 2,
      wall: pick(['boardformed', 'soot_brick', 'industrial_concrete', 'brick_brown'], i),
      roof: 'slag_dark', frame: pick(['metal_dark', 'painted_steel_red', 'steel_frame'], i),
      tank: 'industrial_concrete',
      stacks: 1 + (i % 2), stackH: 40 + (i % 4) * 8, docks: 0, bays: 4 + (i % 3),
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: true,
    });
  });
  FOUNDRY_NAMES.forEach((name, i) => {
    pushSpec('IND', ii++, 'industrial_100', 'foundry', name, 'foundry_coke_works', 'ironworks', {
      w: 36 + (i % 4) * 7, d: 18 + (i % 3) * 3, h: 9.5 + (i % 3) * 1.5,
      wall: 'soot_brick', roof: 'slag_dark', frame: pick(['corten_rust', 'metal_dark'], i),
      tank: 'industrial_concrete',
      stacks: 1, stackH: 44 + (i % 4) * 7, docks: 0, bays: 4,
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: true,
    });
  });

  // =========================================================================
  // GROUP B: 100 WAREHOUSE, LOGISTICS, PORT & RAIL BUILDINGS (WHS-001 .. WHS-100)
  // =========================================================================
  let wi = 1;
  CROSSDOCK_NAMES.forEach((name, i) => {
    const [wM, rM, fM] = pick([
      ['precast', 'slag_dark', 'painted_steel_navy'],
      ['corrugated_cream', 'corrugated_steel', 'metal_dark'],
      ['corrugated_blue', 'slag_dark', 'steel_frame'],
      ['industrial_concrete', 'slag_dark', 'painted_steel_red'],
      ['corrugated_steel', 'slag_dark', 'painted_steel_yellow'],
      ['corrugated_green', 'corrugated_steel', 'metal_dark'],
    ] as [string, string, string][], i);
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'warehouse', name, 'cross_dock_fulfillment', i % 2 === 0 ? 'harbor' : 'ironworks', {
      w: 32 + (i % 7) * 6, d: 20 + (i % 5) * 3.5, h: 9.5 + (i % 4) * 1.5,
      wall: wM, roof: rM, frame: fM, tank: 'tank_silver',
      stacks: 0, stackH: 12, docks: 5 + (i % 7), bays: 4 + (i % 4),
      hasCanopy: true, hasOffice: i % 3 !== 2, hasSilo: false, hasPipeRack: false,
    });
  });
  COLD_NAMES.forEach((name, i) => {
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'cold_storage', name, 'cold_storage_hub', i % 3 === 0 ? 'ironworks' : 'harbor', {
      w: 26 + (i % 5) * 5, d: 18 + (i % 4) * 3, h: 10 + (i % 3) * 2,
      wall: pick(['corrugated_cream', 'precast', 'corrugated_steel'], i),
      roof: 'slag_dark', frame: pick(['painted_steel_navy', 'steel_frame'], i), tank: 'tank_silver',
      stacks: 0, stackH: 14, docks: 4 + (i % 5), bays: 3 + (i % 3),
      hasCanopy: true, hasOffice: i % 2 === 0, hasSilo: false, hasPipeRack: false,
    });
  });
  PORT_SHED_NAMES.forEach((name, i) => {
    const [wM, rM, fM] = pick([
      ['corrugated_green', 'corrugated_rust', 'metal_dark'],
      ['corrugated_blue', 'corrugated_steel', 'painted_steel_navy'],
      ['corrugated_rust', 'corrugated_rust', 'corten_rust'],
      ['corrugated_steel', 'slag_dark', 'painted_steel_red'],
      ['soot_brick', 'slate', 'metal_dark'],
      ['corrugated_cream', 'corrugated_blue', 'painted_steel_navy'],
    ] as [string, string, string][], i);
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'port_transit', name, 'port_transit_shed', 'harbor', {
      w: 30 + (i % 6) * 6, d: 16 + (i % 4) * 3, h: 8.5 + (i % 3) * 1.5,
      wall: wM, roof: rM, frame: fM, tank: 'tank_silver',
      stacks: 0, stackH: 12, docks: 4 + (i % 4), bays: 4 + (i % 3),
      hasCanopy: true, hasOffice: false, hasSilo: false, hasPipeRack: false,
    });
  });
  ROUNDHOUSE_NAMES.forEach((name, i) => {
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'rail_depot', name, 'rail_roundhouse_depot', i % 2 === 0 ? 'ironworks' : 'harbor', {
      w: 28 + (i % 5) * 6, d: 18 + (i % 3) * 3, h: 10 + (i % 3) * 1.5,
      wall: pick(['soot_brick', 'brick_red', 'brick_brown', 'corrugated_rust'], i),
      roof: pick(['slate', 'slag_dark', 'corrugated_rust'], i),
      frame: pick(['metal_dark', 'corten_rust', 'painted_steel_red'], i), tank: 'tank_silver',
      stacks: i % 2, stackH: 26 + (i % 3) * 4, docks: 0, bays: 4 + (i % 3),
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: false,
    });
  });
  INTERMODAL_NAMES.forEach((name, i) => {
    const isTower = i % 3 === 1;
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'rail_intermodal', name, 'intermodal_rail_hub', i % 2 === 0 ? 'ironworks' : 'harbor', {
      w: isTower ? 9 + (i % 4) : 28 + (i % 4) * 6,
      d: isTower ? 9 + (i % 3) : 14 + (i % 3) * 3,
      h: isTower ? 13 + (i % 5) * 2.5 : 10 + (i % 3) * 2,
      wall: pick(['corrugated_steel', 'soot_brick', 'industrial_concrete', 'corrugated_blue'], i),
      roof: 'slag_dark', frame: pick(['painted_steel_yellow', 'painted_steel_navy', 'corten_rust'], i),
      tank: 'tank_silver',
      stacks: 0, stackH: 18, docks: 0, bays: isTower ? 2 : 4 + (i % 3),
      hasCanopy: false, hasOffice: false, hasSilo: false, hasPipeRack: false,
    });
  });
  ACCESSORY_NAMES.forEach((name, i) => {
    pushSpec('WHS', wi++, 'warehouse_port_rail_100', 'accessory', name, 'accessory_dock_yard', 'either', {
      w: 10 + (i % 4) * 4, d: 8 + (i % 3) * 2.5, h: 4.5 + (i % 4) * 1.4,
      wall: pick(['corrugated_cream', 'corrugated_steel', 'brick_brown', 'industrial_concrete', 'corrugated_green'], i),
      roof: pick(['slag_dark', 'corrugated_steel', 'slate'], i),
      frame: pick(['painted_steel_yellow', 'metal_dark', 'painted_steel_navy'], i), tank: 'tank_white',
      stacks: 0, stackH: 10, docks: i % 2 === 0 ? 2 : 0, bays: 2,
      hasCanopy: i % 2 === 1, hasOffice: false, hasSilo: i % 4 === 0, hasPipeRack: i % 3 === 1,
    });
  });

  _cached200 = list;
  return list;
}

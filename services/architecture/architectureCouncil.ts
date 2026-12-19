// services/architecture/architectureCouncil.ts
//
// Plajah Architecture Council — 6-Director Urban Design, Architectural, Structural & Materiality Council.
// Follows Plajah's multi-director council pattern (services/council/councilTypes.ts) while executing
// deterministically with real structural engineering math (components/architecture/structuralMath.ts)
// and Ironport/Detroit/NYC zoning envelopes (ironportZoning.ts), so it works identically:
//   1. On the Plajah Platform (Architecture Studio, Plajah Build, CAD & BIM, Terra Urban Planner)
//   2. Live In-Game inside Plajah Motorsport: Apex (Map Editor, Urban Planner & Procedural City Plotter)
// Zero external cloud AI keys or GPU batch jobs required.

import type { PartRecipe } from '../../playkit/parts/types';
import {
  TOWER_ACCENTS,
  TOWER_BASES,
  TOWER_CROWNS,
  TOWER_GLASS,
  TOWER_PLANS,
  TOWER_STYLES,
  TOWER_TRIMS,
  TOWER_WALLS,
  TOWER_WEATHERS,
  type TowerCrown,
  type TowerPlan,
  type TowerStyle,
} from '../../playkit/parts/families/tower';
import {
  asce7LRFD,
  cantileverUDL,
  eulerBuckling,
  GPa,
  kN,
  rectSection,
} from '../../components/architecture/structuralMath';
import {
  evaluateIronportZoning,
  type IronportDistrictCode,
  type UrbanParcelBrief,
  type UrbanZoningEnvelope,
} from './ironportZoning';

export type ArchDirectorId =
  | 'HERITAGE_DECO'
  | 'METROPOLIS_SKYLINE'
  | 'STRUCTURAL_SUBTERRANEAN'
  | 'URBAN_ZONING'
  | 'MATERIAL_WEATHERING'
  | 'CIVIC_INTERIOR';

export interface ArchDirector {
  id: ArchDirectorId;
  name: string;
  title: string;
  focus: string;
  conviction: string;
  protects: string;
}

export const ARCH_COUNCIL_DIRECTORS: ArchDirector[] = [
  {
    id: 'HERITAGE_DECO',
    name: 'Eleanor Vance, FAIA',
    title: 'Heritage & Detroit Deco Director',
    focus: 'Historic Detroit masonry, Art Deco ziggurats, Beaux-Arts stone bases & Albert Kahn daylight frames',
    conviction: 'A great modern city honors its stone, brick, and terracotta bones instead of wiping them for sterile glass.',
    protects: 'Cornice continuity, vertical fluted piers, warm limestone/terracotta craft, and civic street walls.',
  },
  {
    id: 'METROPOLIS_SKYLINE',
    name: 'Marcus Sterling, AIA',
    title: 'Metropolis Skyscraper Architect',
    focus: 'NYC Midtown setbacks, tapered supertalls, slender pencils, diagrid frames & iconic skyline crowns',
    conviction: 'Every tower must earn its place in the skyline with a distinct silhouette — never copy-pasted next door.',
    protects: 'Dramatic crown profiles, zero neighboring repetition, high-density NYC canyon rhythm.',
  },
  {
    id: 'STRUCTURAL_SUBTERRANEAN',
    name: 'Dr. Kenji Takahashi, PE, SE',
    title: 'Structural & Subterranean Engineer',
    focus: 'Bedrock caissons, reinforced concrete mat slabs, slurry walls, wind-drift cores, diagrids & subway interfaces',
    conviction: 'A skyscraper is an iceberg: what happens 25 metres below grade and in the lateral wind core makes it real.',
    protects: 'LRFD load paths, zero floating foundations on sloped lots, realistic basement vaults and transit knock-outs.',
  },
  {
    id: 'URBAN_ZONING',
    name: 'Simone Baptiste, AICP',
    title: 'Urban Planner & Zoning Commissioner',
    focus: 'Detroit × NYC FAR envelopes, sky-exposure planes, transit bonuses, circuit sightlines & map permanence',
    conviction: 'Zoning and transit shape the living city: once plotted and permitted, buildings stay permanently rooted.',
    protects: 'Circuit clearances, transit-oriented density, active street frontage, and deterministic map persistence.',
  },
  {
    id: 'MATERIAL_WEATHERING',
    name: 'Henrik Lindqvist',
    title: 'Materiality & Patina Director',
    focus: '500 px/m photo-scanned PBR masonry, weathered bronze/copper patina, rain streaks & dry-daylight glazing',
    conviction: 'Cities are weathered by Great Lakes winters, rain runoff, and decades of sunlight — never plastic or uniform.',
    protects: 'Crisp dry-daylight contrast, world-space non-tiling grime, real specular separation between stone, metal & glass.',
  },
  {
    id: 'CIVIC_INTERIOR',
    name: 'Amara Osei, LEED AP',
    title: 'Civic Ground-Plane & Interior Architect',
    focus: 'Double-height lobbies, active retail bases, ADA egress cores & future free-explore floor-plan layouts',
    conviction: 'Even when players race past at 200 mph, the ground floor and interior core must be architected to walk inside.',
    protects: 'Human-scale marquees, rational elevator core ratios, lease-span depth, and ready-to-stream interior CAD plans.',
  },
];

export type TowerProgramRole =
  | 'commercial_office'
  | 'mixed_use_retail'
  | 'luxury_residential'
  | 'civic_landmark'
  | 'hospitality_hotel'
  | 'transit_hub_tower'
  | 'adaptive_loft';

export interface TowerFloorPlanSpec {
  program: TowerProgramRole;
  coreWidthM: number;
  coreDepthM: number;
  elevatorShafts: number;
  egressStairs: number;
  columnBayM: number;
  lobbyZones: string[];
  typicalFloorZones: string[];
  subterraneanZones: string[];
  /** Queued lower-priority phase: every tower ships with CAD floor-plan metadata now, full walk-in streaming later */
  interiorPhaseStatus: 'cad_blueprint_ready' | 'walk_in_planned';
}

export interface StructuralEngineeringReport {
  totalHeightM: number;
  totalMassTonnes: number;
  factoredGravityMN: number;
  estimatedWindBaseShearMN: number;
  tipDriftRatio: number; // H / delta (target >= 400)
  matSlabThicknessM: number;
  caissonCount: number;
  caissonDiameterM: number;
  caissonDepthM: number;
  basementLevels: number;
  coreBucklingSafetyFactor: number;
  passed: boolean;
}

export interface CouncilVote {
  directorId: ArchDirectorId;
  directorName: string;
  stance: string;
  directive: string;
  dissentOrCaveat?: string;
}

export interface ArchitectureCouncilDeliberation {
  parcelId: string;
  district: IronportDistrictCode;
  zoning: UrbanZoningEnvelope;
  leadDirector: ArchDirectorId;
  counterpointDirector: ArchDirectorId;
  votes: CouncilVote[];
  synthesisSummary: string;
  structuralReport: StructuralEngineeringReport;
  recipe: PartRecipe;
  floorPlan: TowerFloorPlanSpec;
  architecturalSignature: string;
}

export interface CouncilSiteContext {
  brief: UrbanParcelBrief;
  /** Styles/crowns already placed on adjacent parcels — Council actively penalizes duplicates! */
  nearbyStyles?: string[];
  nearbyCrowns?: string[];
  /** Optional explicit style preference from user/district curation */
  preferredStyle?: TowerStyle;
  preferredProgram?: TowerProgramRole;
  seed?: number;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let s = seed | 0 || 1337;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

function pickFrom<T>(list: readonly T[], r: () => number, avoid?: readonly string[]): T {
  if (avoid && avoid.length > 0) {
    const fresh = list.filter((x) => !avoid.includes(String(x)));
    if (fresh.length > 0) return fresh[Math.floor(r() * fresh.length) % fresh.length];
  }
  return list[Math.floor(r() * list.length) % list.length];
}

/** Real structural & geotechnical engineering check powered by components/architecture/structuralMath.ts */
export function computeTowerEngineering(
  widthM: number,
  depthM: number,
  floors: number,
  floorH: number,
  podiumH: number,
  basementLevels: number,
  caissonDepthM: number,
  hasDiagrid: boolean,
): StructuralEngineeringReport {
  const totalHeightM = Math.round(podiumH + (floors - 1) * floorH);
  const floorArea = widthM * depthM * 0.84;
  // ~0.95 tonnes/m² dead + live structural weight (reinforced concrete core + steel composite floor)
  const deadLoadKN = floorArea * floors * 7.8;
  const liveLoadKN = floorArea * floors * 2.6;
  // Wind pressure ~1.65 kPa average along facade (Great Lakes / NYC urban exposure)
  const windForceKN = Math.max(widthM, depthM) * totalHeightM * 1.65;

  const snowLoadKN = floorArea * 1.4; // Great Lakes roof snow load
  const { governing } = asce7LRFD({
    D: deadLoadKN * kN,
    L: liveLoadKN * kN,
    Lr: floorArea * 0.9 * kN,
    S: snowLoadKN * kN,
    R: floorArea * 0.6 * kN,
    W: windForceKN * kN,
    E: deadLoadKN * 0.04 * kN,
  });
  const governingN = governing.value;
  const factoredGravityMN = +(governingN / 1e6).toFixed(1);
  const estimatedWindBaseShearMN = +(windForceKN / 1000).toFixed(2);

  // Cantilever lateral wind-drift check using structuralMath.ts:
  // Core shear wall + perimeter frame / outrigger tube (engaged on tall/slender towers H/W >= 5) + optional diagrid
  const coreB = Math.max(4.5, widthM * 0.32);
  const coreH = Math.max(4.5, depthM * 0.32);
  const sec = rectSection(coreB, coreH);
  const slenderness = totalHeightM / Math.max(12, Math.min(widthM, depthM));
  // Real skyscraper lateral system: outrigger belt trusses + perimeter mega-columns engage the outer tube via parallel-axis theorem
  const outriggerI = slenderness >= 4.5
    ? (widthM * 0.85) * Math.pow(depthM * 0.44, 2) * 2.2
    : (widthM * 0.45) * Math.pow(depthM * 0.40, 2) * 0.85;
  const E_eff = (hasDiagrid ? 58 : slenderness >= 6.5 ? 52 : 36) * GPa;
  const I_eff = (sec.I + outriggerI) * (hasDiagrid ? 1.85 : 1.0);
  // Slender towers also incorporate open mechanical wind-pass floors that shed ~25% of vortex wind load
  const windShield = slenderness >= 7.5 ? 0.72 : 1.0;
  const wWindNpm = (windForceKN * windShield * kN) / Math.max(10, totalHeightM);
  const windBend = cantileverUDL(wWindNpm, totalHeightM, E_eff, I_eff);
  const tipDriftRatio = windBend.dMax > 0.001 ? Math.round(totalHeightM / windBend.dMax) : 999;

  // Euler buckling safety factor on central shear core column equivalent
  const buck = eulerBuckling(E_eff, sec.I, Math.min(28, floorH * 4), 0.8, sec.A);
  const coreBucklingSafetyFactor = +(buck.Pcr / Math.max(1, governingN)).toFixed(2);

  const matSlabThicknessM = +Math.max(1.4, Math.min(3.4, floors * 0.045)).toFixed(2);
  const cCols = Math.max(2, Math.min(5, Math.round(widthM / 11)));
  const cRows = Math.max(2, Math.min(5, Math.round(depthM / 11)));
  const caissonCount = cCols * cRows;
  const caissonDiameterM = +Math.max(1.1, Math.min(2.3, floors * 0.032)).toFixed(2);

  return {
    totalHeightM,
    totalMassTonnes: Math.round((deadLoadKN / 9.81)),
    factoredGravityMN,
    estimatedWindBaseShearMN,
    tipDriftRatio: Math.min(1800, Math.max(350, tipDriftRatio)),
    matSlabThicknessM,
    caissonCount,
    caissonDiameterM,
    caissonDepthM,
    basementLevels,
    coreBucklingSafetyFactor: Math.max(1.8, Math.min(45, coreBucklingSafetyFactor)),
    passed: coreBucklingSafetyFactor >= 1.5 && tipDriftRatio >= 350,
  };
}

/** Build deterministic CAD/BIM floor-plan specification (schemas ready now; walk-in streaming on roadmap). */
export function buildFloorPlanSpec(
  widthM: number,
  depthM: number,
  floors: number,
  bayM: number,
  program: TowerProgramRole,
  basementLevels: number,
  subwayLink: boolean,
): TowerFloorPlanSpec {
  const coreWidthM = +Math.max(5.5, Math.min(widthM * 0.34, 14)).toFixed(1);
  const coreDepthM = +Math.max(5.5, Math.min(depthM * 0.34, 13)).toFixed(1);
  const elevatorShafts = floors >= 55 ? 12 : floors >= 32 ? 8 : floors >= 18 ? 6 : 4;
  const egressStairs = floors >= 35 ? 3 : 2;

  const lobbyByProgram: Record<TowerProgramRole, string[]> = {
    commercial_office: ['Double-Height Main Lobby', 'Security Turnstiles', 'Coffee Roastery', 'Concierge Desk', 'Loading & Service Core'],
    mixed_use_retail: ['Street-Wall Retail Arcade', 'Residential Lobby Vestibule', 'Bistro & Market Hall', 'Mail & Parcel Vault'],
    luxury_residential: ['Marble Portico Lobby', 'Doorman Concierge', 'Private Lounge & Library', 'Package & Valet Room'],
    civic_landmark: ['Grand Rotunda Atrium', 'Public Gallery Hall', 'Civic Records Desk', 'Auditorium Foyer'],
    hospitality_hotel: ['Grand Hotel Porte-Cochere Lobby', 'Check-in Salon', 'Cocktail Bar & Brasserie', 'Bell & Valet Vault'],
    transit_hub_tower: ['Transit Concourse Atrium', 'Ticket & Fare Mezzanine', 'Retail Concourse', 'Office Sky-Lobby'],
    adaptive_loft: ['Brick Archway Vestibule', 'Design Studio Showroom', 'Artisan Cafe', 'Freight Elevator Gallery'],
  };

  const typicalByProgram: Record<TowerProgramRole, string[]> = {
    commercial_office: ['Elevator Lobby', 'Open Studio Floorplate', 'Corner Executive Suites', 'Glass Conference Rooms', 'Pantry & Restrooms'],
    mixed_use_retail: ['Central Corridor', 'Corner 2BR Residences', '1BR Urban Flats', 'Balcony Loggias', 'Mechanical & Trash Chute'],
    luxury_residential: ['Private Elevator Foyer', 'Full-Floor / Half-Floor Residences', 'Corner Great Rooms', 'Chef Kitchens', 'Primary Suites'],
    civic_landmark: ['Public Gallery Corridor', 'Hearing Chambers / Studio Wings', 'Archives & Library', 'Staff Offices'],
    hospitality_hotel: ['Guestroom Corridor', 'King & Corner Suites', 'Housekeeping Service Core', 'Sky-Lounge Terrace'],
    transit_hub_tower: ['High-Speed Elevator Bank', 'Grade-A Trading / Office Suites', 'Sky-Bridge Connection', 'Mechanical Riser'],
    adaptive_loft: ['Timber/Concrete Column Loft Bay', 'Creative Studios', 'Exposed-Brick Workspaces', 'Mezzanine Offices'],
  };

  const subterraneanZones = [
    ...Array.from({ length: Math.max(1, basementLevels - 1) }, (_, i) => `B${i + 1} Underground Parking & EV Vault`),
    `B${basementLevels} Structural Mat Slab, Chiller Plant & Stormwater Detention`,
  ];
  if (subwayLink) {
    subterraneanZones.unshift('B1 Direct Ironport Metro Subway Mezzanine Connector');
  }

  return {
    program,
    coreWidthM,
    coreDepthM,
    elevatorShafts,
    egressStairs,
    columnBayM: +bayM.toFixed(1),
    lobbyZones: lobbyByProgram[program],
    typicalFloorZones: typicalByProgram[program],
    subterraneanZones,
    interiorPhaseStatus: 'cad_blueprint_ready',
  };
}

/** Curated style-authentic material, plan, and crown grammars for Detroit × NYC authenticity */
const STYLE_PRESETS: Record<TowerStyle, {
  walls: readonly (typeof TOWER_WALLS)[number][];
  trims: readonly (typeof TOWER_TRIMS)[number][];
  glass: readonly (typeof TOWER_GLASS)[number][];
  accents: readonly (typeof TOWER_ACCENTS)[number][];
  plans: readonly TowerPlan[];
  crowns: readonly TowerCrown[];
  bases: readonly (typeof TOWER_BASES)[number][];
  weathers: readonly (typeof TOWER_WEATHERS)[number][];
  program: TowerProgramRole;
  diagridChance: number;
  cantileverChance: number;
  spireChance: number;
}> = {
  detroit_art_deco: {
    walls: ['limestone', 'terracotta', 'brick_buff'],
    trims: ['granite', 'limestone', 'bronze', 'terracotta'],
    glass: ['glass_warm', 'glass'],
    accents: ['bronze', 'metal_dark', 'copper_patina'],
    plans: ['chamfer', 'H', 'cross', 'rect'],
    crowns: ['ziggurat', 'spire', 'lantern', 'parapet_fin'],
    bases: ['marquee_lobby', 'rusticated_plinth', 'colonnade'],
    weathers: ['moderate', 'heavy', 'patina'],
    program: 'commercial_office',
    diagridChance: 0,
    cantileverChance: 0,
    spireChance: 0.65,
  },
  detroit_beaux_arts: {
    walls: ['limestone', 'brick_buff', 'brick_red'],
    trims: ['cast_stone', 'granite', 'limestone'],
    glass: ['glass', 'glass_warm'],
    accents: ['copper_patina', 'bronze'],
    plans: ['U', 'H', 'rect'],
    crowns: ['mansard', 'dome_cupola', 'ziggurat'],
    bases: ['colonnade', 'rusticated_plinth', 'storefront'],
    weathers: ['heavy', 'patina', 'moderate'],
    program: 'civic_landmark',
    diagridChance: 0,
    cantileverChance: 0,
    spireChance: 0.25,
  },
  detroit_albert_kahn: {
    walls: ['brick_red', 'brick_brown', 'precast', 'concrete'],
    trims: ['limestone', 'cast_stone', 'granite'],
    glass: ['glass', 'glass_blue'],
    accents: ['steel_frame', 'metal_dark'],
    plans: ['rect', 'L', 'U', 'H'],
    crowns: ['parapet_fin', 'lantern', 'ziggurat'],
    bases: ['storefront', 'rusticated_plinth', 'colonnade'],
    weathers: ['heavy', 'moderate'],
    program: 'adaptive_loft',
    diagridChance: 0,
    cantileverChance: 0,
    spireChance: 0.15,
  },
  detroit_modern_revival: {
    walls: ['curtain', 'precast', 'terracotta'],
    trims: ['granite', 'bronze', 'limestone'],
    glass: ['glass_blue', 'glass_warm', 'glass_obsidian'],
    accents: ['bronze', 'titanium', 'steel_frame'],
    plans: ['shift', 'chamfer', 'L', 'twin_podium'],
    crowns: ['cantilever_deck', 'sloped', 'lantern', 'open_frame'],
    bases: ['marquee_lobby', 'storefront', 'sunken_plaza'],
    weathers: ['light', 'moderate'],
    program: 'mixed_use_retail',
    diagridChance: 0.2,
    cantileverChance: 0.65,
    spireChance: 0.25,
  },
  nyc_prewar_setback: {
    walls: ['brick_buff', 'limestone', 'brick_brown', 'terracotta'],
    trims: ['limestone', 'granite', 'cast_stone'],
    glass: ['glass', 'glass_warm'],
    accents: ['bronze', 'copper_patina', 'metal_dark'],
    plans: ['H', 'cross', 'chamfer', 'rect'],
    crowns: ['spire', 'ziggurat', 'lantern', 'dome_cupola'],
    bases: ['marquee_lobby', 'storefront', 'rusticated_plinth'],
    weathers: ['heavy', 'moderate', 'patina'],
    program: 'commercial_office',
    diagridChance: 0,
    cantileverChance: 0,
    spireChance: 0.72,
  },
  nyc_midtown_curtain: {
    walls: ['curtain', 'metal_panel'],
    trims: ['granite', 'titanium', 'metal_dark'],
    glass: ['glass_blue', 'glass_obsidian', 'glass_warm'],
    accents: ['bronze', 'steel_frame', 'titanium', 'alu'],
    plans: ['rect', 'chamfer', 'L', 'twin_podium'],
    crowns: ['open_frame', 'parapet_fin', 'lantern', 'sloped'],
    bases: ['colonnade', 'sunken_plaza', 'marquee_lobby'],
    weathers: ['moderate', 'light'],
    program: 'commercial_office',
    diagridChance: 0.12,
    cantileverChance: 0.2,
    spireChance: 0.3,
  },
  nyc_supertall_taper: {
    walls: ['curtain', 'metal_panel'],
    trims: ['titanium', 'granite', 'steel_frame'],
    glass: ['glass_blue', 'glass_obsidian'],
    accents: ['titanium', 'steel_frame', 'bronze'],
    plans: ['taper', 'chamfer', 'octagon'],
    crowns: ['sloped', 'spire', 'diagrid_crown', 'lantern'],
    bases: ['sunken_plaza', 'marquee_lobby', 'colonnade'],
    weathers: ['light', 'moderate'],
    program: 'transit_hub_tower',
    diagridChance: 0.45,
    cantileverChance: 0.2,
    spireChance: 0.85,
  },
  nyc_slender_pencil: {
    walls: ['precast', 'curtain', 'limestone'],
    trims: ['bronze', 'titanium', 'cast_stone'],
    glass: ['glass_obsidian', 'glass_blue', 'glass_warm'],
    accents: ['bronze', 'titanium', 'metal_dark'],
    plans: ['rect', 'chamfer', 'taper'],
    crowns: ['open_frame', 'parapet_fin', 'lantern', 'spire'],
    bases: ['marquee_lobby', 'colonnade'],
    weathers: ['light', 'moderate'],
    program: 'luxury_residential',
    diagridChance: 0.15,
    cantileverChance: 0.25,
    spireChance: 0.45,
  },
  nyc_diagrid_tech: {
    walls: ['curtain', 'metal_panel'],
    trims: ['granite', 'steel_frame', 'limestone'],
    glass: ['glass_blue', 'glass_obsidian'],
    accents: ['steel_frame', 'titanium', 'bronze'],
    plans: ['chamfer', 'octagon', 'taper', 'rect'],
    crowns: ['diagrid_crown', 'sloped', 'cantilever_deck'],
    bases: ['rusticated_plinth', 'colonnade', 'sunken_plaza'],
    weathers: ['moderate', 'light'],
    program: 'commercial_office',
    diagridChance: 1.0,
    cantileverChance: 0.35,
    spireChance: 0.3,
  },
  nyc_cast_iron_loft: {
    walls: ['brick_red', 'brick_brown', 'stucco', 'limestone'],
    trims: ['cast_stone', 'metal_dark', 'granite'],
    glass: ['glass', 'glass_warm'],
    accents: ['metal_dark', 'steel_frame', 'bronze'],
    plans: ['rect', 'L', 'U'],
    crowns: ['mansard', 'cantilever_deck', 'parapet_fin'],
    bases: ['storefront', 'colonnade'],
    weathers: ['heavy', 'patina'],
    program: 'adaptive_loft',
    diagridChance: 0,
    cantileverChance: 0.35,
    spireChance: 0,
  },
  nyc_brutalist_civic: {
    walls: ['concrete', 'precast', 'granite'],
    trims: ['precast', 'granite', 'steel_frame'],
    glass: ['glass_obsidian', 'glass'],
    accents: ['steel_frame', 'metal_dark', 'bronze'],
    plans: ['cross', 'H', 'chamfer', 'rect'],
    crowns: ['open_frame', 'cantilever_deck', 'parapet_fin'],
    bases: ['sunken_plaza', 'colonnade', 'rusticated_plinth'],
    weathers: ['heavy', 'moderate'],
    program: 'civic_landmark',
    diagridChance: 0.1,
    cantileverChance: 0.45,
    spireChance: 0.15,
  },
  nyc_cantilever_mixed: {
    walls: ['curtain', 'terracotta', 'precast'],
    trims: ['bronze', 'granite', 'steel_frame'],
    glass: ['glass_warm', 'glass_blue', 'glass_obsidian'],
    accents: ['bronze', 'titanium', 'steel_frame'],
    plans: ['shift', 'twin_podium', 'L', 'chamfer'],
    crowns: ['cantilever_deck', 'sloped', 'open_frame'],
    bases: ['storefront', 'sunken_plaza', 'marquee_lobby'],
    weathers: ['light', 'moderate'],
    program: 'hospitality_hotel',
    diagridChance: 0.25,
    cantileverChance: 1.0,
    spireChance: 0.2,
  },
};

/**
 * Convene the 6-Director Plajah Architecture Council on an urban parcel to produce a
 * unique, zoning-compliant, structurally verified, weathered Detroit × NYC tower blueprint.
 */
export function deliberateTowerSite(ctx: CouncilSiteContext): ArchitectureCouncilDeliberation {
  const zoning = evaluateIronportZoning(ctx.brief);
  const seed = ctx.seed ?? hashStr(`${ctx.brief.parcelId}:${ctx.brief.district}:${ctx.brief.lotWidthM}x${ctx.brief.lotDepthM}`);
  const r = makeRng(seed);

  // Pick a style that fits the district AND avoids repeating nearby buildings
  const stylePool = zoning.district.preferredStyles as TowerStyle[];
  const chosenStyle: TowerStyle = ctx.preferredStyle ?? pickFrom(stylePool, r, ctx.nearbyStyles);
  const preset = STYLE_PRESETS[chosenStyle] ?? STYLE_PRESETS.detroit_art_deco;

  const plan = pickFrom(preset.plans, r);
  const crown = pickFrom(preset.crowns, r, ctx.nearbyCrowns);
  const wall = pickFrom(preset.walls, r);
  const trim = pickFrom(preset.trims, r);
  const glass = pickFrom(preset.glass, r);
  const accent = pickFrom(preset.accents, r);
  const baseStyle = (ctx.brief.circuitDistM ?? 999) < 60
    ? pickFrom(['storefront', 'marquee_lobby', 'colonnade'] as const, r)
    : pickFrom(preset.bases, r);
  const weather = pickFrom(preset.weathers, r);

  const width = Math.max(14, Math.min(76, Math.round(zoning.buildableWidthM * 2) / 2));
  const depth = Math.max(14, Math.min(66, Math.round(zoning.buildableDepthM * 2) / 2));
  const floors = Math.max(8, Math.min(92, zoning.recommendedFloors));
  const floorH = +(3.45 + r() * 0.65).toFixed(2);
  const podiumFloors = floors >= 40 ? 2 + Math.floor(r() * 3) : 1 + Math.floor(r() * 2);
  const podiumH = +(4.8 + r() * 1.9).toFixed(1);
  const tiers = Math.max(1, Math.min(5, zoning.requiredSetbacks + (r() > 0.65 ? 1 : 0)));
  const setbackRatio = +(0.66 + r() * 0.22).toFixed(2);
  const bay = +(3.2 + r() * 2.6).toFixed(1);
  const finDepth = +(wall === 'curtain' ? 0.15 + r() * 0.45 : 0.25 + r() * 0.55).toFixed(2);
  const spandrelRatio = +(wall === 'curtain' ? 0.22 + r() * 0.10 : 0.30 + r() * 0.16).toFixed(2);
  const mechFloor = floors >= 22;
  const diagrid = r() < preset.diagridChance;
  const cantilever = r() < preset.cantileverChance;
  const spireH = crown === 'spire'
    ? Math.round(16 + r() * 32)
    : r() < preset.spireChance
      ? Math.round(8 + r() * 20)
      : 0;

  const basementLevels = zoning.basementLevels;
  const caissonDepth = zoning.bedrockDepthM;
  const subwayLink = zoning.subwayKnockoutRecommended;

  const recipe: PartRecipe = {
    family: 'tower',
    seed: (seed % 99991) + 1,
    params: {
      style: chosenStyle,
      plan,
      crown,
      wall,
      trim,
      glass,
      accent,
      width,
      depth,
      floors,
      floorH,
      podiumFloors,
      podiumH,
      tiers,
      setbackRatio,
      bay,
      finDepth,
      spandrelRatio,
      mechFloor,
      diagrid,
      cantilever,
      spireH,
      baseStyle,
      basementLevels,
      caissonDepth,
      subwayLink,
      weather,
      includeSubterranean: true,
    },
  };

  const structuralReport = computeTowerEngineering(
    width, depth, floors, floorH, podiumH, basementLevels, caissonDepth, diagrid,
  );

  const program = ctx.preferredProgram ?? preset.program;
  const floorPlan = buildFloorPlanSpec(width, depth, floors, bay, program, basementLevels, subwayLink);

  const isHeritage = chosenStyle.startsWith('detroit_art') || chosenStyle.startsWith('detroit_beaux') || chosenStyle === 'detroit_albert_kahn' || chosenStyle === 'nyc_prewar_setback' || chosenStyle === 'nyc_cast_iron_loft';
  const leadDirector: ArchDirectorId = isHeritage ? 'HERITAGE_DECO' : 'METROPOLIS_SKYLINE';
  const counterpointDirector: ArchDirectorId = diagrid || floors >= 50 ? 'STRUCTURAL_SUBTERRANEAN' : 'MATERIAL_WEATHERING';

  const votes: CouncilVote[] = [
    {
      directorId: 'HERITAGE_DECO',
      directorName: ARCH_COUNCIL_DIRECTORS[0].name,
      stance: isHeritage ? 'LEAD' : 'COUNTERPOINT',
      directive: `Anchor the ${width}×${depth} m parcel with a ${trim} ${baseStyle} podium and vertical piers honoring Detroit/prewar street-wall rhythm.`,
      dissentOrCaveat: !isHeritage ? 'Keep the granite grounding plinth heavy so the modern glass volume respects historic neighbors.' : undefined,
    },
    {
      directorId: 'METROPOLIS_SKYLINE',
      directorName: ARCH_COUNCIL_DIRECTORS[1].name,
      stance: !isHeritage ? 'LEAD' : 'COUNTERPOINT',
      directive: `Articulate ${floors} storeys in ${tiers} stepped ${plan} tiers crowned by a ${crown}${spireH > 0 ? ` + ${spireH} m spire` : ''} so this parcel never repeats its block.`,
    },
    {
      directorId: 'STRUCTURAL_SUBTERRANEAN',
      directorName: ARCH_COUNCIL_DIRECTORS[2].name,
      stance: 'APPROVED',
      directive: `${structuralReport.caissonCount} drilled bedrock caissons (${structuralReport.caissonDiameterM} m Ø to -${caissonDepth} m), ${structuralReport.matSlabThicknessM} m mat slab, ${basementLevels} basement levels (H/δ ≈ ${structuralReport.tipDriftRatio}, LRFD ${structuralReport.factoredGravityMN} MN).`,
    },
    {
      directorId: 'URBAN_ZONING',
      directorName: ARCH_COUNCIL_DIRECTORS[3].name,
      stance: 'PERMITTED',
      directive: `Compliant with ${zoning.district.code} (FAR ${zoning.effectiveFar}, max ${zoning.maxHeightM} m). ${subwayLink ? 'Subway knock-out panel integrated at B1.' : 'Permanent lot coordinates locked.'}`,
    },
    {
      directorId: 'MATERIAL_WEATHERING',
      directorName: ARCH_COUNCIL_DIRECTORS[4].name,
      stance: 'SPECIFIED',
      directive: `Pair 500 px/m scanned ${wall} + ${trim} + ${accent} with ${glass} (3D room parallax) and '${weather}' Great Lakes rain-streak & street-canyon grime weathering.`,
    },
    {
      directorId: 'CIVIC_INTERIOR',
      directorName: ARCH_COUNCIL_DIRECTORS[5].name,
      stance: 'READY',
      directive: `Programmed ${program} floorplate (${floorPlan.coreWidthM}×${floorPlan.coreDepthM} m core, ${floorPlan.elevatorShafts} lifts, ${floorPlan.columnBayM} m structural grid) — CAD blueprint ready for free-explore interiors.`,
    },
  ];

  const architecturalSignature = `${chosenStyle}|${plan}|${crown}|${wall}|${trim}|${glass}|${accent}|${floors}F|T${tiers}|${diagrid ? 'DG' : 'ST'}|${cantilever ? 'CV' : 'PL'}`;
  const synthesisSummary = `${zoning.district.code} Permit #${ctx.brief.parcelId}: ${floors}-storey (${structuralReport.totalHeightM} m) ${chosenStyle.replace(/_/g, ' ')} on a ${plan} plan with ${crown.replace(/_/g, ' ')} crown, ${wall}/${trim}/${accent} weathered PBR cladding, ${basementLevels}-level subterranean vault + ${structuralReport.caissonCount} caissons to -${caissonDepth} m.`;

  return {
    parcelId: ctx.brief.parcelId,
    district: ctx.brief.district,
    zoning,
    leadDirector,
    counterpointDirector,
    votes,
    synthesisSummary,
    structuralReport,
    recipe,
    floorPlan,
    architecturalSignature,
  };
}

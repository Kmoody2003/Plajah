// services/architecture/ironportTowerCatalog.ts
//
// The 100-Tower Plajah Architectural Showcase Library for Ironport (Modern Downtown Detroit x Dense NYC).
// Every single tower (IPT-001 .. IPT-100) is uniquely designed and authored entirely on Plajah's native
// stack:
//   - Urban Planner & Zoning Envelope (services/architecture/ironportZoning.ts)
//   - 6-Director Architecture Council (services/architecture/architectureCouncil.ts)
//   - Parametric Closed-Shell 3D Modeler (playkit/parts/families/tower.ts + Argilla PolyMesh)
//   - Structural & Subterranean Foundation Engineering (structuralMath.ts + caissons/mat/basements)
//   - CAD/BIM Floor Plans & IFC4/DXF Export (services/cad/towerCadBuilder.ts)
//
// Zero repeats: every tower has a distinct architectural identity, silhouette, massing, cladding,
// crown, weathering grade, and engineered foundation/subterranean profile.

import type { PartRecipe } from '../../playkit/parts/types';
import type { TowerCrown, TowerPlan, TowerStyle } from '../../playkit/parts/families/tower';
import type { IronportDistrictCode } from './ironportZoning';
import { RAW_TOWERS_GLOBAL_100 } from './ironportTowerCatalogGlobal';
import {
  RAW_TOWERS_DECO_GOTHIC_AND_CATHEDRALS_125,
  type ExtendedTowerCollection as TowerCollection,
} from './ironportTowerCatalogDecoGothic';
export type { TowerCollection };
import {
  buildFloorPlanSpec,
  computeTowerEngineering,
  deliberateTowerSite,
  type ArchitectureCouncilDeliberation,
  type StructuralEngineeringReport,
  type TowerFloorPlanSpec,
  type TowerProgramRole,
} from './architectureCouncil';

export interface PlajahTowerSpec {
  id: string; // IPT-001 .. IPT-325
  slug: string;
  collection: TowerCollection;
  name: string;
  neighborhood: string;
  era: string;
  district: IronportDistrictCode;
  style: TowerStyle;
  plan: TowerPlan;
  crown: TowerCrown;
  program: TowerProgramRole;
  /** Approximate architectural total height in meters including spire/crown */
  approxHeightM: number;
  /** Architectural showcase narrative highlighting Detroit / NYC / Singapore / China / London / Europe lineage */
  tagline: string;
  recipe: PartRecipe;
  structural: StructuralEngineeringReport;
  floorPlan: TowerFloorPlanSpec;
  signature: string;
  /** Lazily expanded 6-director Architecture Council deliberation record */
  councilSummary: string;
  leadDirector: ArchitectureCouncilDeliberation['leadDirector'];
  builtWith: readonly ['Plajah Parts Engine', 'Argilla 3D Modeler', 'Plajah CAD/BIM', 'Plajah Build Studio', 'Architecture Council'];
}

interface TowerSeedDef {
  name: string;
  neighborhood: string;
  era: string;
  district: IronportDistrictCode;
  style: TowerStyle;
  plan: TowerPlan;
  crown: TowerCrown;
  wall: string;
  trim: string;
  glass: string;
  accent: string;
  baseStyle: string;
  w: number;
  d: number;
  floors: number;
  tiers: number;
  setback: number;
  bay: number;
  fin: number;
  spandrel: number;
  diagrid?: boolean;
  cantilever?: boolean;
  gargoyles?: boolean;
  flyingButtresses?: boolean;
  spireH: number;
  basements: number;
  caisson: number;
  subwayLink?: boolean;
  weather: 'light' | 'moderate' | 'heavy' | 'patina';
  program: TowerProgramRole;
  tagline: string;
}

const BUILT_WITH = [
  'Plajah Parts Engine',
  'Argilla 3D Modeler',
  'Plajah CAD/BIM',
  'Plajah Build Studio',
  'Architecture Council',
] as const;

// 100 handcrafted, curated Detroit × NYC architectural tower definitions across all 6 districts.
// Grouped in 5 architectural chapters (20 each = 100 unique towers):
//   01–20: Detroit Heritage Art Deco, Beaux-Arts & Albert Kahn Landmarks
//   21–40: Modern Downtown Detroit Revitalization & Riverfront Glass Towers
//   41–60: NYC Prewar Setback Skyscrapers & SoHo/Tribeca Cast-Iron Lofts
//   61–80: NYC Midtown Curtain-Wall, Tapered Supertalls & Diagrid Icons
//   81–100: NYC Slender Pencils, Cantilevered Sky-Terraces & Brutalist Civic Towers
const RAW_TOWERS_100: readonly TowerSeedDef[] = [
  // ── CHAPTER 1 (01–20): DETROIT HERITAGE ART DECO, BEAUX-ARTS & ALBERT KAHN ──────────────────
  { name: 'Griswold Meridian Tower', neighborhood: 'Financial District', era: '1929 Art Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'H', crown: 'ziggurat', wall: 'limestone', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 46, d: 34, floors: 48, tiers: 4, setback: 0.76, bay: 4.0, fin: 0.45, spandrel: 0.36, spireH: 28, basements: 4, caisson: 30, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Stepped Indiana limestone Art Deco flagship with bronze mullions and illuminated spire.' },
  { name: 'Guardian Terracotta Spire', neighborhood: 'Financial District', era: '1929 Art Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'chamfer', crown: 'spire', wall: 'terracotta', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'rusticated_plinth', w: 38, d: 30, floors: 42, tiers: 3, setback: 0.78, bay: 3.6, fin: 0.5, spandrel: 0.34, spireH: 34, basements: 4, caisson: 28, subwayLink: true, weather: 'patina', program: 'commercial_office', tagline: 'Warm glazed terracotta vertical piers echoing Detroit’s cathedral of finance.' },
  { name: 'Book-Washington Beaux-Arts', neighborhood: 'Washington Blvd', era: '1926 Beaux-Arts', district: 'B5-CORE', style: 'detroit_beaux_arts', plan: 'U', crown: 'mansard', wall: 'limestone', trim: 'cast_stone', glass: 'glass', accent: 'copper_patina', baseStyle: 'colonnade', w: 42, d: 32, floors: 36, tiers: 3, setback: 0.80, bay: 4.2, fin: 0.4, spandrel: 0.38, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'patina', program: 'hospitality_hotel', tagline: 'U-plan light-court grand hotel topped with verdigris copper mansard.' },
  { name: 'Fisher Arcade Ziggurat', neighborhood: 'New Center / Grand Blvd', era: '1928 Art Deco', district: 'B4-BLVD', style: 'detroit_art_deco', plan: 'cross', crown: 'ziggurat', wall: 'limestone', trim: 'granite', glass: 'glass_warm', accent: 'copper_patina', baseStyle: 'colonnade', w: 50, d: 38, floors: 32, tiers: 4, setback: 0.72, bay: 4.4, fin: 0.55, spandrel: 0.36, spireH: 18, basements: 3, caisson: 24, weather: 'moderate', program: 'civic_landmark', tagline: 'Cruciform limestone landmark with stepped copper-patina pyramid roof.' },
  { name: 'David Whitney Rotunda Block', neighborhood: 'Grand Circus', era: '1915 Neo-Renaissance', district: 'B5-CORE', style: 'detroit_beaux_arts', plan: 'H', crown: 'dome_cupola', wall: 'brick_buff', trim: 'limestone', glass: 'glass', accent: 'copper_patina', baseStyle: 'storefront', w: 40, d: 30, floors: 22, tiers: 2, setback: 0.84, bay: 3.8, fin: 0.3, spandrel: 0.40, spireH: 0, basements: 2, caisson: 22, subwayLink: true, weather: 'heavy', program: 'mixed_use_retail', tagline: 'Buff brick and limestone Neo-Renaissance arcade crowned by a copper cupola.' },
  { name: 'Kahn Motor Exchange', neighborhood: 'Midtown / Cass', era: '1921 Kahn Daylight', district: 'B4-BLVD', style: 'detroit_albert_kahn', plan: 'H', crown: 'parapet_fin', wall: 'brick_red', trim: 'limestone', glass: 'glass', accent: 'steel_frame', baseStyle: 'storefront', w: 48, d: 34, floors: 18, tiers: 2, setback: 0.86, bay: 5.2, fin: 0.35, spandrel: 0.32, spireH: 0, basements: 2, caisson: 18, weather: 'heavy', program: 'adaptive_loft', tagline: 'Expansive industrial steel-sash daylight bays framed by red brick piers.' },
  { name: 'Buhl Granite Banking House', neighborhood: 'Financial District', era: '1925 Romanesque Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'cross', crown: 'lantern', wall: 'limestone', trim: 'granite', glass: 'glass', accent: 'bronze', baseStyle: 'rusticated_plinth', w: 44, d: 34, floors: 30, tiers: 3, setback: 0.78, bay: 4.0, fin: 0.45, spandrel: 0.38, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Cruciform granite-trimmed office tower with illuminated limestone crown lantern.' },
  { name: 'Stott Red-Brick Needle', neighborhood: 'Capitol Park', era: '1929 Art Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'rect', crown: 'ziggurat', wall: 'brick_red', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 24, d: 24, floors: 38, tiers: 4, setback: 0.74, bay: 3.4, fin: 0.4, spandrel: 0.34, spireH: 14, basements: 3, caisson: 28, subwayLink: true, weather: 'heavy', program: 'luxury_residential', tagline: 'Slender red-brick and granite Detroit Art Deco setback needle.' },
  { name: 'Cadillac Square Exchange', neighborhood: 'Campus Martius', era: '1927 Commercial Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'chamfer', crown: 'parapet_fin', wall: 'brick_buff', trim: 'terracotta', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 36, d: 28, floors: 28, tiers: 3, setback: 0.80, bay: 3.8, fin: 0.5, spandrel: 0.36, spireH: 0, basements: 3, caisson: 24, subwayLink: true, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Chamfered buff-brick corner tower with proud vertical terracotta fins.' },
  { name: 'Kahn Daylight Annex', neighborhood: 'Corktown Loft Belt', era: '1918 Industrial Modern', district: 'SD2-LOFT', style: 'detroit_albert_kahn', plan: 'L', crown: 'lantern', wall: 'precast', trim: 'cast_stone', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'rusticated_plinth', w: 38, d: 28, floors: 16, tiers: 2, setback: 0.84, bay: 5.4, fin: 0.3, spandrel: 0.30, spireH: 0, basements: 2, caisson: 16, weather: 'heavy', program: 'adaptive_loft', tagline: 'Board-formed precast industrial daylight frame adapted for design studios.' },
  { name: 'Lafayette Beaux-Arts Palace', neighborhood: 'Lafayette Park Edge', era: '1923 Beaux-Arts', district: 'B4-BLVD', style: 'detroit_beaux_arts', plan: 'rect', crown: 'mansard', wall: 'brick_red', trim: 'limestone', glass: 'glass', accent: 'copper_patina', baseStyle: 'colonnade', w: 34, d: 26, floors: 20, tiers: 2, setback: 0.82, bay: 3.8, fin: 0.35, spandrel: 0.40, spireH: 0, basements: 2, caisson: 20, weather: 'patina', program: 'hospitality_hotel', tagline: 'Red brick shaft over a limestone colonnade with steep patinated mansard.' },
  { name: 'Fort Street Trust Citadel', neighborhood: 'Financial District', era: '1930 Art Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'octagon', crown: 'spire', wall: 'limestone', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 36, d: 36, floors: 44, tiers: 4, setback: 0.74, bay: 4.0, fin: 0.55, spandrel: 0.34, spireH: 30, basements: 4, caisson: 30, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Octagonal limestone Art Deco banking tower with soaring bronze pinnacle.' },
  { name: 'Shelby Chronicle Press', neighborhood: 'Capitol Park', era: '1924 Kahn Press', district: 'SD2-LOFT', style: 'detroit_albert_kahn', plan: 'rect', crown: 'ziggurat', wall: 'brick_brown', trim: 'limestone', glass: 'glass', accent: 'metal_dark', baseStyle: 'storefront', w: 32, d: 26, floors: 15, tiers: 2, setback: 0.82, bay: 4.6, fin: 0.35, spandrel: 0.36, spireH: 0, basements: 2, caisson: 18, weather: 'heavy', program: 'commercial_office', tagline: 'Dark wire-cut brick newspaper printing plant with limestone cornice steps.' },
  { name: 'Grand Circus Opera Suites', neighborhood: 'Theatre District', era: '1922 Beaux-Arts', district: 'B4-BLVD', style: 'detroit_beaux_arts', plan: 'L', crown: 'dome_cupola', wall: 'limestone', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 38, d: 30, floors: 24, tiers: 2, setback: 0.80, bay: 4.0, fin: 0.4, spandrel: 0.38, spireH: 8, basements: 3, caisson: 22, weather: 'patina', program: 'hospitality_hotel', tagline: 'Theatre-district limestone hotel with bronze marquee and corner cupola.' },
  { name: 'Congress Street Terracotta', neighborhood: 'Financial District', era: '1928 Gothic Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'U', crown: 'parapet_fin', wall: 'terracotta', trim: 'cast_stone', glass: 'glass', accent: 'steel_frame', baseStyle: 'storefront', w: 34, d: 28, floors: 32, tiers: 3, setback: 0.78, bay: 3.5, fin: 0.6, spandrel: 0.34, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Deep vertical terracotta fins shooting past the parapet into a Gothic-Deco comb.' },
  { name: 'Brush Park Masonry Lofts', neighborhood: 'Brush Park', era: '1916 Kahn Warehouse', district: 'SD2-LOFT', style: 'detroit_albert_kahn', plan: 'U', crown: 'parapet_fin', wall: 'brick_red', trim: 'cast_stone', glass: 'glass_warm', accent: 'metal_dark', baseStyle: 'storefront', w: 36, d: 28, floors: 12, tiers: 2, setback: 0.88, bay: 4.8, fin: 0.25, spandrel: 0.34, spireH: 0, basements: 2, caisson: 16, weather: 'heavy', program: 'adaptive_loft', tagline: 'Weathered Detroit brick industrial loft converted to street-front studios.' },
  { name: 'Witherell Park Beaux-Arts', neighborhood: 'Grand Circus', era: '1919 Beaux-Arts', district: 'B4-BLVD', style: 'detroit_beaux_arts', plan: 'chamfer', crown: 'mansard', wall: 'brick_buff', trim: 'granite', glass: 'glass', accent: 'copper_patina', baseStyle: 'colonnade', w: 32, d: 26, floors: 19, tiers: 2, setback: 0.84, bay: 3.6, fin: 0.3, spandrel: 0.40, spireH: 0, basements: 2, caisson: 20, weather: 'patina', program: 'luxury_residential', tagline: 'Chamfered park-facing Beaux-Arts residences with verdigris roof.' },
  { name: 'Michigan Central Commerce', neighborhood: 'Corktown Corridor', era: '1924 Beaux-Arts', district: 'M4-TECH', style: 'detroit_beaux_arts', plan: 'H', crown: 'ziggurat', wall: 'limestone', trim: 'granite', glass: 'glass_blue', accent: 'bronze', baseStyle: 'colonnade', w: 54, d: 34, floors: 24, tiers: 3, setback: 0.80, bay: 4.6, fin: 0.45, spandrel: 0.38, spireH: 0, basements: 3, caisson: 24, subwayLink: true, weather: 'heavy', program: 'transit_hub_tower', tagline: 'Monumental transit-oriented limestone H-plan office slab over grand colonnade.' },
  { name: 'Cass Corridor Industrial Hub', neighborhood: 'Midtown / Cass', era: '1920 Kahn Factory', district: 'M4-TECH', style: 'detroit_albert_kahn', plan: 'rect', crown: 'lantern', wall: 'concrete', trim: 'limestone', glass: 'glass', accent: 'steel_frame', baseStyle: 'rusticated_plinth', w: 42, d: 30, floors: 14, tiers: 2, setback: 0.86, bay: 5.8, fin: 0.3, spandrel: 0.30, spireH: 0, basements: 2, caisson: 18, weather: 'heavy', program: 'adaptive_loft', tagline: 'Reinforced concrete industrial daylight frame with glazed rooftop studio lantern.' },
  { name: 'Woodward Deco Sentinel', neighborhood: 'Campus Martius', era: '1931 Late Deco', district: 'B5-CORE', style: 'detroit_art_deco', plan: 'chamfer', crown: 'lantern', wall: 'brick_brown', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 34, d: 30, floors: 36, tiers: 4, setback: 0.76, bay: 3.8, fin: 0.5, spandrel: 0.34, spireH: 20, basements: 4, caisson: 28, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Deep espresso wire-cut brick and limestone Deco sentinel with glowing crown.' },

  // ── CHAPTER 2 (21–40): MODERN DOWNTOWN DETROIT REVIVAL & RIVERFRONT GLASS TOWERS ────────────
  { name: 'Hudson-Ironport Flagship', neighborhood: 'Woodward Corridor', era: '2026 Modern Revival', district: 'B5-NYC', style: 'detroit_modern_revival', plan: 'chamfer', crown: 'sloped', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'bronze', baseStyle: 'marquee_lobby', w: 48, d: 38, floors: 56, tiers: 3, setback: 0.78, bay: 4.6, fin: 0.35, spandrel: 0.24, cantilever: true, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'light', program: 'mixed_use_retail', tagline: 'Modern Detroit signature skyscraper: faceted bronze-finned glass over grand civic podium.' },
  { name: 'One Campus Martius West', neighborhood: 'Campus Martius', era: '2024 Contemporary', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'shift', crown: 'cantilever_deck', wall: 'curtain', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 42, d: 34, floors: 38, tiers: 3, setback: 0.80, bay: 4.8, fin: 0.3, spandrel: 0.26, cantilever: true, spireH: 0, basements: 3, caisson: 28, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Shifted warm-bronze glass volumes with planted sky-terraces overlooking the square.' },
  { name: 'Atwater Riverfront Glass', neighborhood: 'Civic Riverfront', era: '2025 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'twin_podium', crown: 'sloped', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'titanium', baseStyle: 'sunken_plaza', w: 54, d: 34, floors: 44, tiers: 3, setback: 0.80, bay: 4.4, fin: 0.25, spandrel: 0.22, cantilever: true, spireH: 0, basements: 3, caisson: 32, weather: 'light', program: 'luxury_residential', tagline: 'Twin riverfront residential glass blades rising above a terraced promenade podium.' },
  { name: 'Monroe Blocks Exchange', neighborhood: 'Campus Martius', era: '2026 Mixed-Use', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'L', crown: 'open_frame', wall: 'terracotta', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 46, d: 36, floors: 34, tiers: 3, setback: 0.82, bay: 4.5, fin: 0.4, spandrel: 0.28, cantilever: true, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Contemporary terracotta-ribbed office & retail block bridging historic and modern Detroit.' },
  { name: 'Great Lakes Mariner Tower', neighborhood: 'Civic Riverfront', era: '2025 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'octagon', crown: 'cantilever_deck', wall: 'curtain', trim: 'precast', glass: 'glass_blue', accent: 'titanium', baseStyle: 'colonnade', w: 38, d: 38, floors: 40, tiers: 3, setback: 0.78, bay: 4.2, fin: 0.3, spandrel: 0.24, cantilever: true, spireH: 14, basements: 3, caisson: 30, weather: 'light', program: 'hospitality_hotel', tagline: 'Octagonal riverfront hotel crowned by a cantilevered observation sky-garden.' },
  { name: 'Jefferson Promenade North', neighborhood: 'Riverfront East', era: '2023 Contemporary', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'shift', crown: 'lantern', wall: 'precast', trim: 'granite', glass: 'glass_obsidian', accent: 'steel_frame', baseStyle: 'sunken_plaza', w: 36, d: 28, floors: 30, tiers: 3, setback: 0.80, bay: 4.6, fin: 0.35, spandrel: 0.28, cantilever: true, spireH: 0, basements: 2, caisson: 26, weather: 'moderate', program: 'luxury_residential', tagline: 'Crisp precast concrete and obsidian glass shifts facing the Ironport riverfront.' },
  { name: 'Beaubien Tech Pavilion', neighborhood: 'Greektown Edge', era: '2024 Innovation', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'chamfer', crown: 'diagrid_crown', wall: 'curtain', trim: 'bronze', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'storefront', w: 38, d: 30, floors: 32, tiers: 2, setback: 0.82, bay: 4.4, fin: 0.25, spandrel: 0.24, diagrid: true, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Sleek glass-and-steel innovation tower topped with a sculptural diagrid lantern.' },
  { name: 'Randolph Plaza Spire', neighborhood: 'Grand Circus', era: '2026 Revival', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'rect', crown: 'spire', wall: 'curtain', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 34, d: 30, floors: 46, tiers: 3, setback: 0.78, bay: 4.2, fin: 0.35, spandrel: 0.24, spireH: 26, basements: 4, caisson: 28, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Limestone-framed modern curtain-wall tower honoring neighboring Deco silhouettes.' },
  { name: 'Hart Civic Overlook', neighborhood: 'Civic Riverfront', era: '2025 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'L', crown: 'sloped', wall: 'curtain', trim: 'granite', glass: 'glass_obsidian', accent: 'titanium', baseStyle: 'sunken_plaza', w: 44, d: 32, floors: 36, tiers: 3, setback: 0.80, bay: 4.8, fin: 0.3, spandrel: 0.22, cantilever: true, spireH: 0, basements: 3, caisson: 30, weather: 'light', program: 'civic_landmark', tagline: 'Dark obsidian riverfront tower with sweeping angled glass roof.' },
  { name: 'Larned Sky-Garden', neighborhood: 'Financial District', era: '2024 Biophilic', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'shift', crown: 'cantilever_deck', wall: 'terracotta', trim: 'limestone', glass: 'glass_blue', accent: 'bronze', baseStyle: 'storefront', w: 36, d: 28, floors: 28, tiers: 3, setback: 0.80, bay: 4.4, fin: 0.4, spandrel: 0.28, cantilever: true, spireH: 0, basements: 3, caisson: 24, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Warm terracotta piers stepping back into lush multi-level sky-gardens.' },
  { name: 'Rivard Quay Residences', neighborhood: 'Riverfront East', era: '2025 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'twin_podium', crown: 'open_frame', wall: 'precast', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'colonnade', w: 50, d: 30, floors: 32, tiers: 2, setback: 0.84, bay: 4.6, fin: 0.3, spandrel: 0.28, cantilever: true, spireH: 0, basements: 2, caisson: 28, weather: 'light', program: 'luxury_residential', tagline: 'Twin precast and warm-glass residential towers straddling a waterfront courtyard.' },
  { name: 'Fort-Cass Innovation Tower', neighborhood: 'Midtown Edge', era: '2025 Tech', district: 'B4-BLVD', style: 'detroit_modern_revival', plan: 'chamfer', crown: 'lantern', wall: 'curtain', trim: 'cast_stone', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'storefront', w: 34, d: 28, floors: 26, tiers: 2, setback: 0.82, bay: 4.6, fin: 0.3, spandrel: 0.24, spireH: 0, basements: 2, caisson: 22, weather: 'light', program: 'commercial_office', tagline: 'Midtown glass cube over a cast-stone retail podium with glowing crown.' },
  { name: 'Adams Street Conservatory', neighborhood: 'Grand Circus', era: '2024 Mixed-Use', district: 'B4-BLVD', style: 'detroit_modern_revival', plan: 'rect', crown: 'cantilever_deck', wall: 'curtain', trim: 'brick_red', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 32, d: 26, floors: 24, tiers: 2, setback: 0.82, bay: 4.2, fin: 0.25, spandrel: 0.26, cantilever: true, spireH: 0, basements: 2, caisson: 20, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Warm bronze glass tower floating over a preserved red-brick commercial base.' },
  { name: 'Bates Harbor Exchange', neighborhood: 'Civic Riverfront', era: '2026 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'taper', crown: 'sloped', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 40, d: 34, floors: 48, tiers: 3, setback: 0.82, bay: 4.6, fin: 0.25, spandrel: 0.22, spireH: 18, basements: 4, caisson: 34, weather: 'light', program: 'commercial_office', tagline: 'Tapered silver-blue glass waterfront landmark with diagonal sky-blade crown.' },
  { name: 'Greektown Lantern Hotel', neighborhood: 'Greektown', era: '2023 Hospitality', district: 'B4-BLVD', style: 'detroit_modern_revival', plan: 'L', crown: 'lantern', wall: 'terracotta', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 34, d: 28, floors: 22, tiers: 2, setback: 0.82, bay: 4.0, fin: 0.4, spandrel: 0.30, spireH: 0, basements: 2, caisson: 20, weather: 'moderate', program: 'hospitality_hotel', tagline: 'Terracotta-framed boutique hotel glowing above Greektown’s nightlife strip.' },
  { name: 'Shelby Modern Annex', neighborhood: 'Financial District', era: '2025 Contemporary', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'rect', crown: 'parapet_fin', wall: 'curtain', trim: 'granite', glass: 'glass_obsidian', accent: 'bronze', baseStyle: 'colonnade', w: 32, d: 28, floors: 34, tiers: 3, setback: 0.80, bay: 4.2, fin: 0.45, spandrel: 0.24, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Deep anodized bronze blade fins over dark obsidian glazing.' },
  { name: 'Orleans Wharf Towers', neighborhood: 'Riverfront East', era: '2026 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'twin_podium', crown: 'cantilever_deck', wall: 'curtain', trim: 'limestone', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'sunken_plaza', w: 56, d: 32, floors: 38, tiers: 3, setback: 0.80, bay: 4.5, fin: 0.3, spandrel: 0.24, cantilever: true, spireH: 0, basements: 3, caisson: 32, weather: 'light', program: 'mixed_use_retail', tagline: 'Twin sky-garden waterfront towers anchored by limestone public steps.' },
  { name: 'Capitol Park Glass House', neighborhood: 'Capitol Park', era: '2024 Residential', district: 'B5-CORE', style: 'detroit_modern_revival', plan: 'chamfer', crown: 'open_frame', wall: 'precast', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 28, d: 26, floors: 26, tiers: 2, setback: 0.82, bay: 4.0, fin: 0.35, spandrel: 0.28, spireH: 0, basements: 2, caisson: 22, subwayLink: true, weather: 'moderate', program: 'luxury_residential', tagline: 'Precast and warm bronze residential infill respecting Capitol Park’s scale.' },
  { name: 'St. Antoine Medical Spire', neighborhood: 'Midtown / Medical', era: '2025 Civic', district: 'B4-BLVD', style: 'detroit_modern_revival', plan: 'H', crown: 'sloped', wall: 'curtain', trim: 'precast', glass: 'glass_blue', accent: 'titanium', baseStyle: 'colonnade', w: 46, d: 34, floors: 28, tiers: 2, setback: 0.82, bay: 4.8, fin: 0.25, spandrel: 0.26, spireH: 0, basements: 3, caisson: 24, weather: 'light', program: 'civic_landmark', tagline: 'High-efficiency daylight research tower with sloped crystalline solar roof.' },
  { name: 'Belle Isle Viewpoint Tower', neighborhood: 'Riverfront East', era: '2026 Waterfront', district: 'PD-WATER', style: 'detroit_modern_revival', plan: 'shift', crown: 'spire', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 38, d: 32, floors: 52, tiers: 4, setback: 0.78, bay: 4.4, fin: 0.3, spandrel: 0.22, cantilever: true, spireH: 24, basements: 4, caisson: 34, weather: 'light', program: 'luxury_residential', tagline: 'Stepped riverfront glass spire with panoramic Great Lakes sky-decks.' },

  // ── CHAPTER 3 (41–60): NYC PREWAR SETBACK SKYSCRAPERS & CAST-IRON LOFT TOWERS ───────────────
  { name: 'Ironport Empire Pinnacle', neighborhood: 'Grand Circuit Canyon', era: '1931 NYC Setback', district: 'B5-NYC', style: 'nyc_prewar_setback', plan: 'H', crown: 'spire', wall: 'limestone', trim: 'granite', glass: 'glass', accent: 'titanium', baseStyle: 'marquee_lobby', w: 54, d: 40, floors: 72, tiers: 5, setback: 0.74, bay: 4.2, fin: 0.45, spandrel: 0.34, spireH: 48, basements: 5, caisson: 36, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Iconic 5-tier NYC 1916 zoning limestone skyscraper with brushed steel spire.' },
  { name: 'Forty Ironport Wall Spire', neighborhood: 'Financial District', era: '1930 NYC Prewar', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'cross', crown: 'spire', wall: 'brick_buff', trim: 'limestone', glass: 'glass_warm', accent: 'copper_patina', baseStyle: 'rusticated_plinth', w: 46, d: 38, floors: 60, tiers: 5, setback: 0.74, bay: 3.8, fin: 0.4, spandrel: 0.36, spireH: 38, basements: 4, caisson: 34, subwayLink: true, weather: 'patina', program: 'commercial_office', tagline: 'Lower Manhattan-inspired stepped buff-brick spire with verdigris copper needle.' },
  { name: 'Lexington Chrome Crown', neighborhood: 'Grand Circuit Canyon', era: '1930 Art Deco NYC', district: 'B5-NYC', style: 'nyc_prewar_setback', plan: 'chamfer', crown: 'ziggurat', wall: 'brick_buff', trim: 'granite', glass: 'glass', accent: 'titanium', baseStyle: 'marquee_lobby', w: 42, d: 36, floors: 64, tiers: 4, setback: 0.74, bay: 3.8, fin: 0.4, spandrel: 0.34, spireH: 42, basements: 4, caisson: 34, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Stepped masonry setback tower culminating in a gleaming terraced steel crown.' },
  { name: 'Rockefeller Slab Exchange', neighborhood: 'Midtown Circuit', era: '1933 Prewar Slab', district: 'B5-NYC', style: 'nyc_prewar_setback', plan: 'rect', crown: 'lantern', wall: 'limestone', trim: 'granite', glass: 'glass', accent: 'bronze', baseStyle: 'sunken_plaza', w: 50, d: 30, floors: 58, tiers: 4, setback: 0.78, bay: 4.0, fin: 0.5, spandrel: 0.36, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Knife-edge limestone setback slab rising dramatically above a sunken civic plaza.' },
  { name: 'Broad Street Wedding Cake', neighborhood: 'Financial District', era: '1928 NYC Setback', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'H', crown: 'ziggurat', wall: 'brick_brown', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 40, d: 34, floors: 44, tiers: 4, setback: 0.75, bay: 3.8, fin: 0.35, spandrel: 0.38, spireH: 14, basements: 3, caisson: 28, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Deep brown prewar brick setbacks framed by weathered limestone terrace copings.' },
  { name: 'Woolworth Terracotta Cathedral', neighborhood: 'Civic Core', era: '1918 Neo-Gothic NYC', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'U', crown: 'spire', wall: 'terracotta', trim: 'cast_stone', glass: 'glass', accent: 'copper_patina', baseStyle: 'colonnade', w: 44, d: 34, floors: 52, tiers: 4, setback: 0.72, bay: 3.4, fin: 0.65, spandrel: 0.34, spireH: 32, basements: 4, caisson: 32, subwayLink: true, weather: 'patina', program: 'civic_landmark', tagline: 'Soaring Neo-Gothic terracotta piers rising from a U-court base to a spire.' },
  { name: 'Madison Park Setback Hotel', neighborhood: 'Grand Blvd', era: '1927 Prewar NYC', district: 'B4-BLVD', style: 'nyc_prewar_setback', plan: 'chamfer', crown: 'dome_cupola', wall: 'brick_buff', trim: 'limestone', glass: 'glass_warm', accent: 'copper_patina', baseStyle: 'marquee_lobby', w: 38, d: 30, floors: 34, tiers: 3, setback: 0.78, bay: 3.6, fin: 0.35, spandrel: 0.38, spireH: 10, basements: 3, caisson: 24, weather: 'patina', program: 'hospitality_hotel', tagline: 'Prewar luxury hotel with stepped setbacks and a copper-clad pavilion cupola.' },
  { name: 'Mercer Cast-Iron Lofts', neighborhood: 'Corktown / SoHo Belt', era: '1892 Cast-Iron', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'rect', crown: 'mansard', wall: 'limestone', trim: 'metal_dark', glass: 'glass', accent: 'metal_dark', baseStyle: 'storefront', w: 30, d: 24, floors: 14, tiers: 2, setback: 0.88, bay: 3.2, fin: 0.4, spandrel: 0.32, spireH: 0, basements: 2, caisson: 16, weather: 'patina', program: 'adaptive_loft', tagline: 'Ornate dark cast-iron pilaster loft bays over ground-floor gallery storefronts.' },
  { name: 'Broome Street Iron Foundry', neighborhood: 'Historic Loft Belt', era: '1896 Cast-Iron', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'L', crown: 'cantilever_deck', wall: 'brick_red', trim: 'metal_dark', glass: 'glass_warm', accent: 'steel_frame', baseStyle: 'storefront', w: 34, d: 26, floors: 16, tiers: 2, setback: 0.86, bay: 3.4, fin: 0.35, spandrel: 0.34, cantilever: true, spireH: 0, basements: 2, caisson: 16, weather: 'heavy', program: 'adaptive_loft', tagline: 'Historic brick & iron loft block crowned by a cantilevered modern glass penthouse.' },
  { name: 'Tribeca Freight & Penthouse', neighborhood: 'Historic Loft Belt', era: '1904 Warehousing', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'U', crown: 'parapet_fin', wall: 'brick_brown', trim: 'cast_stone', glass: 'glass', accent: 'bronze', baseStyle: 'storefront', w: 40, d: 28, floors: 18, tiers: 2, setback: 0.84, bay: 3.8, fin: 0.35, spandrel: 0.36, spireH: 0, basements: 2, caisson: 18, weather: 'heavy', program: 'luxury_residential', tagline: 'Heavy masonry freight warehouse reborn as high-ceiling Tribeca-style residences.' },
  { name: 'Cedar Street Prewar Spire', neighborhood: 'Financial District', era: '1932 NYC Setback', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'octagon', crown: 'spire', wall: 'limestone', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 34, d: 34, floors: 50, tiers: 4, setback: 0.74, bay: 3.8, fin: 0.45, spandrel: 0.34, spireH: 30, basements: 4, caisson: 30, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Octagonal setback limestone tower with deeply recessed bronze spandrels.' },
  { name: 'Bryant Avenue Terrace Tower', neighborhood: 'Midtown Circuit', era: '1929 NYC Prewar', district: 'B5-NYC', style: 'nyc_prewar_setback', plan: 'cross', crown: 'lantern', wall: 'terracotta', trim: 'limestone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 44, d: 36, floors: 48, tiers: 4, setback: 0.76, bay: 4.0, fin: 0.45, spandrel: 0.34, spireH: 0, basements: 4, caisson: 30, subwayLink: true, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Warm terracotta setback tower framing the Grand Circuit with street retail.' },
  { name: 'Greene Street Cast-Iron Annex', neighborhood: 'Historic Loft Belt', era: '1889 Cast-Iron', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'rect', crown: 'mansard', wall: 'stucco', trim: 'metal_dark', glass: 'glass', accent: 'metal_dark', baseStyle: 'colonnade', w: 28, d: 22, floors: 12, tiers: 2, setback: 0.90, bay: 3.0, fin: 0.38, spandrel: 0.32, spireH: 0, basements: 2, caisson: 15, weather: 'patina', program: 'adaptive_loft', tagline: 'Pale painted cast-iron facade rhythm with weathered slate mansard.' },
  { name: 'Fulton Street Exchange', neighborhood: 'Financial District', era: '1926 NYC Setback', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'rect', crown: 'ziggurat', wall: 'brick_buff', trim: 'granite', glass: 'glass', accent: 'metal_dark', baseStyle: 'rusticated_plinth', w: 38, d: 30, floors: 40, tiers: 3, setback: 0.76, bay: 3.8, fin: 0.4, spandrel: 0.38, spireH: 12, basements: 3, caisson: 28, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Stepped buff-brick downtown exchange anchored by rusticated granite.' },
  { name: 'Crosby Loft Collective', neighborhood: 'Historic Loft Belt', era: '1908 Cast-Iron', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'L', crown: 'cantilever_deck', wall: 'brick_red', trim: 'cast_stone', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 32, d: 24, floors: 14, tiers: 2, setback: 0.86, bay: 3.4, fin: 0.3, spandrel: 0.34, cantilever: true, spireH: 0, basements: 2, caisson: 16, weather: 'heavy', program: 'adaptive_loft', tagline: 'Weathered red brick loft corner topped with an airy bronze rooftop terrace.' },
  { name: 'Varick Printing Tower', neighborhood: 'Grand Blvd', era: '1927 Industrial Setback', district: 'B4-BLVD', style: 'nyc_prewar_setback', plan: 'H', crown: 'parapet_fin', wall: 'brick_brown', trim: 'cast_stone', glass: 'glass', accent: 'steel_frame', baseStyle: 'storefront', w: 46, d: 34, floors: 28, tiers: 3, setback: 0.80, bay: 4.4, fin: 0.35, spandrel: 0.36, spireH: 0, basements: 3, caisson: 22, weather: 'heavy', program: 'commercial_office', tagline: 'Heavy-timber-to-steel era masonry printing house with bold setback terraces.' },
  { name: 'Cortlandt Deco Tower', neighborhood: 'Midtown Circuit', era: '1930 Prewar NYC', district: 'B5-NYC', style: 'nyc_prewar_setback', plan: 'chamfer', crown: 'spire', wall: 'limestone', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 40, d: 34, floors: 56, tiers: 4, setback: 0.75, bay: 3.8, fin: 0.5, spandrel: 0.34, spireH: 34, basements: 4, caisson: 32, subwayLink: true, weather: 'moderate', program: 'transit_hub_tower', tagline: 'Chamfered limestone skyscraper directly wired to Ironport Metro at B1.' },
  { name: 'Wooster Iron & Glass', neighborhood: 'Historic Loft Belt', era: '1898 Cast-Iron Hybrid', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'rect', crown: 'parapet_fin', wall: 'brick_buff', trim: 'metal_dark', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'storefront', w: 30, d: 24, floors: 15, tiers: 2, setback: 0.86, bay: 3.2, fin: 0.38, spandrel: 0.34, spireH: 0, basements: 2, caisson: 16, weather: 'patina', program: 'mixed_use_retail', tagline: 'Buff brick and dark steel cast-iron loft with sky-reflective double-hung bays.' },
  { name: 'Vesey Street Setback', neighborhood: 'Financial District', era: '1929 NYC Prewar', district: 'B5-CORE', style: 'nyc_prewar_setback', plan: 'U', crown: 'lantern', wall: 'brick_buff', trim: 'limestone', glass: 'glass', accent: 'copper_patina', baseStyle: 'colonnade', w: 42, d: 34, floors: 46, tiers: 4, setback: 0.76, bay: 4.0, fin: 0.4, spandrel: 0.36, spireH: 0, basements: 4, caisson: 28, subwayLink: true, weather: 'heavy', program: 'commercial_office', tagline: 'Deeply courted prewar skyscraper rising to a backlit limestone lantern.' },
  { name: 'Canal Street Cast-Iron', neighborhood: 'Historic Loft Belt', era: '1894 Cast-Iron', district: 'SD2-LOFT', style: 'nyc_cast_iron_loft', plan: 'rect', crown: 'mansard', wall: 'brick_brown', trim: 'granite', glass: 'glass_warm', accent: 'metal_dark', baseStyle: 'storefront', w: 26, d: 22, floors: 11, tiers: 1, setback: 0.90, bay: 3.0, fin: 0.35, spandrel: 0.36, spireH: 0, basements: 1, caisson: 14, weather: 'heavy', program: 'mixed_use_retail', tagline: 'Intimate weathered brown-brick corner loft with dark cast-iron piers.' },

  // ── CHAPTER 4 (61–80): NYC MIDTOWN CURTAIN-WALL, TAPERED SUPERTALLS & DIAGRID ICONS ─────────
  { name: 'One Ironport World Spire', neighborhood: 'Grand Circuit Canyon', era: '2026 Supertall', district: 'B5-NYC', style: 'nyc_supertall_taper', plan: 'taper', crown: 'spire', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'sunken_plaza', w: 54, d: 54, floors: 86, tiers: 3, setback: 0.84, bay: 4.8, fin: 0.25, spandrel: 0.20, spireH: 54, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'transit_hub_tower', tagline: 'Tapered chamfered crystalline supertall anchoring Ironport’s skyline at 370 m.' },
  { name: 'Ironport Yards 30 Slope', neighborhood: 'Grand Circuit Canyon', era: '2025 Supertall', district: 'B5-NYC', style: 'nyc_supertall_taper', plan: 'chamfer', crown: 'sloped', wall: 'curtain', trim: 'steel_frame', glass: 'glass_obsidian', accent: 'steel_frame', baseStyle: 'marquee_lobby', w: 50, d: 42, floors: 76, tiers: 3, setback: 0.82, bay: 4.6, fin: 0.3, spandrel: 0.22, diagrid: true, spireH: 0, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Diagrid-braced obsidian supertall with razor-sharp angled glass wedge roof.' },
  { name: 'One Vanderbilt-Ironport', neighborhood: 'Central Station Core', era: '2025 Transit Supertall', district: 'B5-NYC', style: 'nyc_supertall_taper', plan: 'taper', crown: 'spire', wall: 'curtain', trim: 'terracotta', glass: 'glass_blue', accent: 'bronze', baseStyle: 'colonnade', w: 48, d: 40, floors: 74, tiers: 4, setback: 0.78, bay: 4.2, fin: 0.35, spandrel: 0.22, spireH: 44, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'transit_hub_tower', tagline: 'Stepped tapered supertall fusing terracotta spandrels, sky-glass & transit concourse.' },
  { name: 'Park-Woodward Bronze Slab', neighborhood: 'Midtown Circuit', era: '1958 International', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'rect', crown: 'open_frame', wall: 'curtain', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'sunken_plaza', w: 46, d: 28, floors: 44, tiers: 2, setback: 0.88, bay: 3.8, fin: 0.45, spandrel: 0.24, spireH: 0, basements: 3, caisson: 28, subwayLink: true, weather: 'patina', program: 'commercial_office', tagline: 'Seagram-inspired dark bronze I-beam mullion monolith over a granite plaza.' },
  { name: 'Hearst-Ironport Diagrid', neighborhood: 'Midtown Circuit', era: '2024 Diagrid', district: 'B5-NYC', style: 'nyc_diagrid_tech', plan: 'chamfer', crown: 'diagrid_crown', wall: 'curtain', trim: 'limestone', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'rusticated_plinth', w: 44, d: 38, floors: 52, tiers: 2, setback: 0.86, bay: 4.6, fin: 0.25, spandrel: 0.22, diagrid: true, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Exposed triangulated steel diagrid soaring out of a historic limestone base.' },
  { name: 'Avenue of the Lakes 600', neighborhood: 'Midtown Circuit', era: '1972 Modernist Slab', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'rect', crown: 'parapet_fin', wall: 'curtain', trim: 'granite', glass: 'glass_obsidian', accent: 'titanium', baseStyle: 'colonnade', w: 50, d: 32, floors: 54, tiers: 2, setback: 0.90, bay: 3.6, fin: 0.5, spandrel: 0.26, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Crisp vertical brushed-steel fins marching up a sheer Midtown dark-glass slab.' },
  { name: 'Midtown Lever Pavilion', neighborhood: 'Grand Blvd', era: '1954 International', district: 'B4-BLVD', style: 'nyc_midtown_curtain', plan: 'L', crown: 'open_frame', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'alu', baseStyle: 'colonnade', w: 42, d: 32, floors: 28, tiers: 2, setback: 0.82, bay: 4.2, fin: 0.2, spandrel: 0.26, spireH: 0, basements: 2, caisson: 22, weather: 'light', program: 'commercial_office', tagline: 'Floating blue-green curtain slab poised above an open perimeter colonnade.' },
  { name: 'Citigroup Sloped Beacon', neighborhood: 'Midtown Circuit', era: '1979 Postmodern NYC', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'rect', crown: 'sloped', wall: 'metal_panel', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'colonnade', w: 44, d: 44, floors: 62, tiers: 2, setback: 0.92, bay: 4.4, fin: 0.25, spandrel: 0.30, spireH: 0, basements: 4, caisson: 34, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Aluminum-clad horizontal ribbon tower with unmistakable 45-degree sloped crown.' },
  { name: 'Apex Diagrid Spire', neighborhood: 'Grand Circuit Canyon', era: '2026 Supertall', district: 'B5-NYC', style: 'nyc_diagrid_tech', plan: 'octagon', crown: 'diagrid_crown', wall: 'curtain', trim: 'steel_frame', glass: 'glass_obsidian', accent: 'titanium', baseStyle: 'sunken_plaza', w: 42, d: 42, floors: 68, tiers: 3, setback: 0.80, bay: 4.6, fin: 0.2, spandrel: 0.20, diagrid: true, spireH: 32, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Octagonal titanium-steel diagrid supertall anchoring the Grand Circuit straight.' },
  { name: 'Manhattan-Detroit Twin Blade', neighborhood: 'Midtown Circuit', era: '2025 Contemporary', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'twin_podium', crown: 'lantern', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'marquee_lobby', w: 58, d: 34, floors: 50, tiers: 2, setback: 0.88, bay: 4.2, fin: 0.3, spandrel: 0.24, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'light', program: 'mixed_use_retail', tagline: 'Twin sky-blue glass blades rising symmetrically from a dark granite retail deck.' },
  { name: 'One Great Lakes Taper', neighborhood: 'Civic Riverfront', era: '2026 Supertall', district: 'PD-WATER', style: 'nyc_supertall_taper', plan: 'taper', crown: 'lantern', wall: 'curtain', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'sunken_plaza', w: 46, d: 40, floors: 66, tiers: 3, setback: 0.82, bay: 4.6, fin: 0.3, spandrel: 0.22, spireH: 26, basements: 4, caisson: 35, weather: 'light', program: 'commercial_office', tagline: 'Warm champagne-glass tapered waterfront tower glowing at golden hour.' },
  { name: 'Ironworks Diagrid Hub', neighborhood: 'Ironworks Innovation', era: '2025 Tech Diagrid', district: 'M4-TECH', style: 'nyc_diagrid_tech', plan: 'rect', crown: 'sloped', wall: 'metal_panel', trim: 'steel_frame', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'colonnade', w: 42, d: 32, floors: 36, tiers: 2, setback: 0.84, bay: 4.8, fin: 0.25, spandrel: 0.24, diagrid: true, spireH: 0, basements: 3, caisson: 26, weather: 'moderate', program: 'commercial_office', tagline: 'Exposed structural steel diagrid celebrating Ironport’s industrial heritage.' },
  { name: 'Sixth Avenue Black Monolith', neighborhood: 'Midtown Circuit', era: '1968 Miesian', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'rect', crown: 'parapet_fin', wall: 'curtain', trim: 'metal_dark', glass: 'glass_obsidian', accent: 'metal_dark', baseStyle: 'sunken_plaza', w: 48, d: 30, floors: 48, tiers: 1, setback: 0.92, bay: 3.4, fin: 0.55, spandrel: 0.24, spireH: 0, basements: 4, caisson: 30, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Pure Miesian black-steel and obsidian-glass Midtown corporate slab.' },
  { name: 'Bryant Diagrid Crown', neighborhood: 'Midtown Circuit', era: '2026 Diagrid', district: 'B5-NYC', style: 'nyc_diagrid_tech', plan: 'taper', crown: 'diagrid_crown', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'bronze', baseStyle: 'marquee_lobby', w: 44, d: 36, floors: 58, tiers: 3, setback: 0.82, bay: 4.6, fin: 0.25, spandrel: 0.22, diagrid: true, spireH: 18, basements: 4, caisson: 34, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Bronze-finished tapered diagrid exoskeleton with glazed crown pavilion.' },
  { name: 'Chrysler-Axis Taper Spire', neighborhood: 'Grand Circuit Canyon', era: '2025 Supertall', district: 'B5-NYC', style: 'nyc_supertall_taper', plan: 'octagon', crown: 'spire', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 40, d: 40, floors: 70, tiers: 4, setback: 0.78, bay: 4.4, fin: 0.3, spandrel: 0.22, spireH: 46, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Faceted octagonal glass shaft tapering cleanly into a 46 m chrome mast.' },
  { name: 'Battery Park Glass Curve', neighborhood: 'Civic Riverfront', era: '2024 Waterfront', district: 'PD-WATER', style: 'nyc_midtown_curtain', plan: 'chamfer', crown: 'cantilever_deck', wall: 'curtain', trim: 'granite', glass: 'glass_blue', accent: 'alu', baseStyle: 'colonnade', w: 44, d: 32, floors: 42, tiers: 2, setback: 0.84, bay: 4.4, fin: 0.25, spandrel: 0.24, cantilever: true, spireH: 0, basements: 3, caisson: 30, weather: 'light', program: 'commercial_office', tagline: 'Chamfered aluminum-and-glass waterfront tower with rooftop viewing deck.' },
  { name: 'Hudson-Midtown Diagrid Cube', neighborhood: 'Ironworks Innovation', era: '2025 Diagrid', district: 'M4-TECH', style: 'nyc_diagrid_tech', plan: 'chamfer', crown: 'cantilever_deck', wall: 'curtain', trim: 'steel_frame', glass: 'glass_obsidian', accent: 'steel_frame', baseStyle: 'rusticated_plinth', w: 40, d: 34, floors: 38, tiers: 2, setback: 0.84, bay: 4.8, fin: 0.2, spandrel: 0.22, diagrid: true, cantilever: true, spireH: 0, basements: 3, caisson: 26, weather: 'moderate', program: 'commercial_office', tagline: 'Heavy dark-steel diagrid lab tower crowned by a cantilevered green roof.' },
  { name: 'Water Street Mirror Tower', neighborhood: 'Financial District', era: '1984 Late Modern', district: 'B5-CORE', style: 'nyc_midtown_curtain', plan: 'chamfer', crown: 'sloped', wall: 'curtain', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'sunken_plaza', w: 44, d: 36, floors: 46, tiers: 2, setback: 0.84, bay: 4.0, fin: 0.3, spandrel: 0.26, spireH: 0, basements: 4, caisson: 30, subwayLink: true, weather: 'moderate', program: 'commercial_office', tagline: 'Amber-bronze mirrored chamfered tower catching golden-hour reflections.' },
  { name: 'Spiral-Cut Supertall', neighborhood: 'Grand Circuit Canyon', era: '2026 Supertall', district: 'B5-NYC', style: 'nyc_supertall_taper', plan: 'chamfer', crown: 'diagrid_crown', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'sunken_plaza', w: 48, d: 40, floors: 78, tiers: 5, setback: 0.80, bay: 4.6, fin: 0.3, spandrel: 0.20, cantilever: true, spireH: 22, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'commercial_office', tagline: 'Five-tier terraced glass supertall with cascading sky-gardens & diagrid crown.' },
  { name: 'Lexington-Griswold Meridian', neighborhood: 'Midtown Circuit', era: '2025 Curtain Wall', district: 'B5-NYC', style: 'nyc_midtown_curtain', plan: 'L', crown: 'lantern', wall: 'metal_panel', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 42, d: 34, floors: 52, tiers: 3, setback: 0.82, bay: 4.4, fin: 0.35, spandrel: 0.24, spireH: 14, basements: 4, caisson: 32, subwayLink: true, weather: 'light', program: 'transit_hub_tower', tagline: 'Brushed metallic L-plan tower with illuminated glass sky-lantern.' },

  // ── CHAPTER 5 (81–100): NYC SLENDER PENCILS, CANTILEVERED MIXED-USE & BRUTALIST CIVIC ───────
  { name: '432 Ironport Pencil', neighborhood: 'Grand Circuit Canyon', era: '2024 Slender Supertall', district: 'B5-NYC', style: 'nyc_slender_pencil', plan: 'rect', crown: 'open_frame', wall: 'precast', trim: 'cast_stone', glass: 'glass_obsidian', accent: 'titanium', baseStyle: 'marquee_lobby', w: 22, d: 22, floors: 84, tiers: 2, setback: 0.92, bay: 3.6, fin: 0.4, spandrel: 0.34, spireH: 0, basements: 4, caisson: 36, subwayLink: true, weather: 'light', program: 'luxury_residential', tagline: 'Ultra-slender white architectural concrete grid pencil tower with wind-pass bays.' },
  { name: '111 Woodward Feather', neighborhood: 'Grand Circuit Canyon', era: '2026 Slender Supertall', district: 'B5-NYC', style: 'nyc_slender_pencil', plan: 'taper', crown: 'spire', wall: 'terracotta', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'colonnade', w: 20, d: 24, floors: 80, tiers: 4, setback: 0.78, bay: 3.2, fin: 0.45, spandrel: 0.28, spireH: 36, basements: 4, caisson: 36, subwayLink: true, weather: 'moderate', program: 'luxury_residential', tagline: 'Feathered stepped bronze-and-terracotta Billionaires’-Row-inspired needle.' },
  { name: 'Central Park-Ironport Needle', neighborhood: 'Grand Circus North', era: '2025 Slender Supertall', district: 'B5-NYC', style: 'nyc_slender_pencil', plan: 'chamfer', crown: 'parapet_fin', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 24, d: 22, floors: 74, tiers: 3, setback: 0.84, bay: 3.4, fin: 0.45, spandrel: 0.24, cantilever: true, spireH: 18, basements: 4, caisson: 34, weather: 'light', program: 'luxury_residential', tagline: 'Sleek stainless-finned residential needle soaring above Grand Circus.' },
  { name: '53 West Ironport Cantilever', neighborhood: 'Midtown Circuit', era: '2025 Cantilever', district: 'B5-NYC', style: 'nyc_cantilever_mixed', plan: 'shift', crown: 'cantilever_deck', wall: 'curtain', trim: 'bronze', glass: 'glass_obsidian', accent: 'bronze', baseStyle: 'storefront', w: 38, d: 30, floors: 54, tiers: 4, setback: 0.82, bay: 4.4, fin: 0.35, spandrel: 0.24, cantilever: true, spireH: 0, basements: 4, caisson: 32, subwayLink: true, weather: 'light', program: 'hospitality_hotel', tagline: 'Dramatically shifted obsidian-and-bronze cantilevered sky-boxes with green terraces.' },
  { name: 'Jenga-Leonard Sky Stack', neighborhood: 'Riverfront West', era: '2024 Cantilever', district: 'PD-WATER', style: 'nyc_cantilever_mixed', plan: 'shift', crown: 'open_frame', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'sunken_plaza', w: 34, d: 30, floors: 48, tiers: 5, setback: 0.84, bay: 4.2, fin: 0.25, spandrel: 0.22, cantilever: true, spireH: 0, basements: 3, caisson: 32, weather: 'light', program: 'luxury_residential', tagline: 'Five staggered glass residential trays cantilevered over the Ironport skyline.' },
  { name: 'Breuer Brutalist Civic Center', neighborhood: 'Civic Core', era: '1971 Brutalist', district: 'M4-TECH', style: 'nyc_brutalist_civic', plan: 'cross', crown: 'open_frame', wall: 'concrete', trim: 'granite', glass: 'glass_obsidian', accent: 'steel_frame', baseStyle: 'sunken_plaza', w: 46, d: 38, floors: 28, tiers: 2, setback: 0.82, bay: 4.2, fin: 0.75, spandrel: 0.42, cantilever: true, spireH: 0, basements: 3, caisson: 26, weather: 'heavy', program: 'civic_landmark', tagline: 'Deeply coffered weathered board-formed concrete brutalist municipal citadel.' },
  { name: 'Long Lines Concrete Monolith', neighborhood: 'Financial Edge', era: '1974 Brutalist', district: 'M4-TECH', style: 'nyc_brutalist_civic', plan: 'H', crown: 'parapet_fin', wall: 'granite', trim: 'concrete', glass: 'glass_obsidian', accent: 'metal_dark', baseStyle: 'rusticated_plinth', w: 42, d: 36, floors: 34, tiers: 2, setback: 0.86, bay: 5.0, fin: 0.8, spandrel: 0.48, spireH: 0, basements: 4, caisson: 28, weather: 'heavy', program: 'civic_landmark', tagline: 'Monumental granite-and-concrete telecom fortress with dramatic shadow fins.' },
  { name: 'One57 Sky-Pencil', neighborhood: 'Midtown Circuit', era: '2024 Slender Tower', district: 'B5-NYC', style: 'nyc_slender_pencil', plan: 'rect', crown: 'sloped', wall: 'curtain', trim: 'bronze', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'marquee_lobby', w: 24, d: 26, floors: 68, tiers: 3, setback: 0.84, bay: 3.6, fin: 0.3, spandrel: 0.24, spireH: 0, basements: 4, caisson: 34, subwayLink: true, weather: 'light', program: 'hospitality_hotel', tagline: 'Waterfall-sloped slender glass residential & five-star hotel spire.' },
  { name: 'Terracotta Cantilever Exchange', neighborhood: 'Grand Blvd', era: '2025 Cantilever', district: 'B4-BLVD', style: 'nyc_cantilever_mixed', plan: 'L', crown: 'cantilever_deck', wall: 'terracotta', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 38, d: 30, floors: 36, tiers: 3, setback: 0.82, bay: 4.2, fin: 0.4, spandrel: 0.28, cantilever: true, spireH: 0, basements: 3, caisson: 24, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Warm terracotta cantilevered blocks framing a lively Grand Boulevard corner.' },
  { name: 'Beaubien Brutalist Courts', neighborhood: 'Civic Core', era: '1969 Brutalist', district: 'B5-CORE', style: 'nyc_brutalist_civic', plan: 'chamfer', crown: 'cantilever_deck', wall: 'precast', trim: 'concrete', glass: 'glass', accent: 'steel_frame', baseStyle: 'colonnade', w: 44, d: 34, floors: 24, tiers: 2, setback: 0.84, bay: 4.0, fin: 0.7, spandrel: 0.40, cantilever: true, spireH: 0, basements: 3, caisson: 24, subwayLink: true, weather: 'heavy', program: 'civic_landmark', tagline: 'Deep precast concrete waffle ribs over a monumental civic colonnade.' },
  { name: 'Gramercy Pencil Limestone', neighborhood: 'Grand Blvd', era: '2025 Classical Pencil', district: 'B4-BLVD', style: 'nyc_slender_pencil', plan: 'chamfer', crown: 'lantern', wall: 'limestone', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'colonnade', w: 22, d: 22, floors: 52, tiers: 3, setback: 0.80, bay: 3.4, fin: 0.45, spandrel: 0.34, spireH: 12, basements: 3, caisson: 28, weather: 'moderate', program: 'luxury_residential', tagline: 'Slender hand-dressed limestone residential tower with bronze lantern crown.' },
  { name: 'Riverfront Twin Cantilever', neighborhood: 'Civic Riverfront', era: '2026 Waterfront', district: 'PD-WATER', style: 'nyc_cantilever_mixed', plan: 'twin_podium', crown: 'cantilever_deck', wall: 'curtain', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'sunken_plaza', w: 56, d: 34, floors: 46, tiers: 3, setback: 0.82, bay: 4.6, fin: 0.3, spandrel: 0.24, cantilever: true, spireH: 0, basements: 3, caisson: 34, weather: 'light', program: 'hospitality_hotel', tagline: 'Twin bronze-glass waterfront towers stepping into cantilevered sky-gardens.' },
  { name: 'Sutton Slender Obsidian', neighborhood: 'Midtown Circuit', era: '2025 Slender Tower', district: 'B5-NYC', style: 'nyc_slender_pencil', plan: 'rect', crown: 'open_frame', wall: 'curtain', trim: 'steel_frame', glass: 'glass_obsidian', accent: 'bronze', baseStyle: 'marquee_lobby', w: 20, d: 24, floors: 64, tiers: 2, setback: 0.88, bay: 3.4, fin: 0.35, spandrel: 0.26, spireH: 0, basements: 4, caisson: 34, subwayLink: true, weather: 'light', program: 'luxury_residential', tagline: 'Blackened-steel and obsidian slender tower capped by a glowing portal frame.' },
  { name: 'Harlem-Ironport Precast Civic', neighborhood: 'Ironworks Innovation', era: '1973 Brutalist', district: 'M4-TECH', style: 'nyc_brutalist_civic', plan: 'rect', crown: 'open_frame', wall: 'concrete', trim: 'concrete', glass: 'glass_obsidian', accent: 'metal_dark', baseStyle: 'colonnade', w: 40, d: 30, floors: 22, tiers: 2, setback: 0.86, bay: 4.4, fin: 0.65, spandrel: 0.42, spireH: 0, basements: 2, caisson: 22, weather: 'heavy', program: 'civic_landmark', tagline: 'Sculptural weathered concrete civic tower with cantilevered upper loggia.' },
  { name: 'NoMad Cantilever Loft Tower', neighborhood: 'Grand Blvd', era: '2025 Mixed-Use', district: 'B4-BLVD', style: 'nyc_cantilever_mixed', plan: 'shift', crown: 'sloped', wall: 'precast', trim: 'bronze', glass: 'glass_warm', accent: 'bronze', baseStyle: 'storefront', w: 34, d: 28, floors: 34, tiers: 3, setback: 0.82, bay: 4.0, fin: 0.35, spandrel: 0.28, cantilever: true, spireH: 0, basements: 3, caisson: 24, weather: 'moderate', program: 'mixed_use_retail', tagline: 'Shifted warm precast & bronze cantilevered loft volumes over street shops.' },
  { name: 'Beekman Slender Diagrid', neighborhood: 'Financial District', era: '2026 Slender Diagrid', district: 'B5-CORE', style: 'nyc_slender_pencil', plan: 'chamfer', crown: 'diagrid_crown', wall: 'curtain', trim: 'titanium', glass: 'glass_blue', accent: 'titanium', baseStyle: 'marquee_lobby', w: 24, d: 24, floors: 62, tiers: 3, setback: 0.84, bay: 3.8, fin: 0.25, spandrel: 0.22, diagrid: true, spireH: 20, basements: 4, caisson: 32, subwayLink: true, weather: 'light', program: 'luxury_residential', tagline: 'Slender residential spire wrapped in shimmering titanium diagrid bracing.' },
  { name: 'Foley Brutalist Archive', neighborhood: 'Civic Core', era: '1976 Brutalist', district: 'B5-CORE', style: 'nyc_brutalist_civic', plan: 'H', crown: 'parapet_fin', wall: 'precast', trim: 'granite', glass: 'glass', accent: 'bronze', baseStyle: 'rusticated_plinth', w: 42, d: 34, floors: 30, tiers: 2, setback: 0.84, bay: 3.8, fin: 0.72, spandrel: 0.40, spireH: 0, basements: 3, caisson: 26, subwayLink: true, weather: 'heavy', program: 'civic_landmark', tagline: 'Deeply finned architectural precast civic archive with granite plinth.' },
  { name: 'Chelsea Sky-Terrace Tower', neighborhood: 'Riverfront West', era: '2026 Cantilever', district: 'PD-WATER', style: 'nyc_cantilever_mixed', plan: 'chamfer', crown: 'cantilever_deck', wall: 'curtain', trim: 'steel_frame', glass: 'glass_blue', accent: 'steel_frame', baseStyle: 'storefront', w: 38, d: 32, floors: 44, tiers: 4, setback: 0.80, bay: 4.4, fin: 0.3, spandrel: 0.24, cantilever: true, spireH: 0, basements: 3, caisson: 30, weather: 'light', program: 'mixed_use_retail', tagline: 'Stepped steel-framed glass terraces stepping down toward the waterfront.' },
  { name: 'Mercantile Slender Crown', neighborhood: 'Financial District', era: '2025 Slender Deco', district: 'B5-CORE', style: 'nyc_slender_pencil', plan: 'octagon', crown: 'ziggurat', wall: 'limestone', trim: 'granite', glass: 'glass_warm', accent: 'bronze', baseStyle: 'marquee_lobby', w: 22, d: 22, floors: 58, tiers: 4, setback: 0.78, bay: 3.2, fin: 0.45, spandrel: 0.32, spireH: 24, basements: 4, caisson: 32, subwayLink: true, weather: 'moderate', program: 'luxury_residential', tagline: 'Neo-Deco slender octagonal limestone spire marrying 1929 Detroit to 2026 NYC.' },
  { name: 'Ironport Horizon Apex Tower', neighborhood: 'Grand Circuit Finish', era: '2026 Iconic Flagship', district: 'B5-NYC', style: 'nyc_cantilever_mixed', plan: 'taper', crown: 'spire', wall: 'curtain', trim: 'bronze', glass: 'glass_obsidian', accent: 'titanium', baseStyle: 'sunken_plaza', w: 50, d: 44, floors: 88, tiers: 4, setback: 0.80, bay: 4.6, fin: 0.35, spandrel: 0.22, diagrid: true, cantilever: true, spireH: 52, basements: 5, caisson: 36, subwayLink: true, weather: 'light', program: 'transit_hub_tower', tagline: 'Plajah’s 100th showcase skyscraper: cantilevered diagrid supertall with 52 m spire & Metro hub.' },
];

function toSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Build the deterministic 325-building Plajah catalog (memoized once per process). */
let _cachedCatalog325: PlajahTowerSpec[] | null = null;

function buildSpec(def: TowerSeedDef & { collection?: TowerCollection }, idx: number): PlajahTowerSpec {
  const numId = String(idx + 1).padStart(3, '0');
  const id = `IPT-${numId}`;
  const slug = `${id.toLowerCase()}-${toSlug(def.name)}`;
  const collection: TowerCollection = def.collection ?? 'detroit_nyc';
  const floorH = +(def.floors >= 60 ? 3.85 : def.floors >= 35 ? 3.7 : 3.55).toFixed(2);
  const podiumFloors = def.floors >= 50 ? 3 : def.floors >= 25 ? 2 : 1;
  const podiumH = +(def.floors >= 45 ? 6.4 : 5.4).toFixed(1);

  const recipe: PartRecipe = {
    family: 'tower',
    seed: 1001 + idx * 97,
    params: {
      style: def.style,
      plan: def.plan,
      crown: def.crown,
      wall: def.wall,
      trim: def.trim,
      glass: def.glass,
      accent: def.accent,
      width: def.w,
      depth: def.d,
      floors: def.floors,
      floorH,
      podiumFloors,
      podiumH,
      tiers: def.tiers,
      setbackRatio: def.setback,
      bay: def.bay,
      finDepth: def.fin,
      spandrelRatio: def.spandrel,
      mechFloor: def.floors >= 22,
      diagrid: Boolean(def.diagrid),
      cantilever: Boolean(def.cantilever),
      gargoyles: Boolean(def.gargoyles),
      flyingButtresses: Boolean(def.flyingButtresses),
      spireH: def.spireH,
      baseStyle: def.baseStyle,
      basementLevels: def.basements,
      caissonDepth: def.caisson,
      subwayLink: Boolean(def.subwayLink),
      weather: def.weather,
      includeSubterranean: true,
    },
  };

  const structural = computeTowerEngineering(
    def.w, def.d, def.floors, floorH, podiumH, def.basements, def.caisson, Boolean(def.diagrid),
  );
  const floorPlan = buildFloorPlanSpec(
    def.w, def.d, def.floors, def.bay, def.program, def.basements, Boolean(def.subwayLink),
  );
  const isCathedral = def.style.startsWith('cathedral_');
  const isHeritage =
    isCathedral
    || def.style.startsWith('detroit_art')
    || def.style.startsWith('detroit_beaux')
    || def.style === 'detroit_albert_kahn'
    || def.style === 'nyc_prewar_setback'
    || def.style === 'nyc_cast_iron_loft'
    || def.style === 'eu_haussmann_modern'
    || def.style === 'eu_art_deco_cathedral'
    || def.style.startsWith('gothic_19')
    || def.style.startsWith('deco_19');
  const leadDirector = isHeritage ? 'HERITAGE_DECO' : 'METROPOLIS_SKYLINE';
  const approxHeightM = isCathedral
    ? Math.round(
      def.style === 'cathedral_german_twin_spire'
        ? Math.max(52, def.floors * 2.1) + Math.max(28, def.spireH * 1.15) * 1.22 + 5
        : def.style === 'cathedral_french_high_gothic'
          ? Math.max(44, def.floors * 1.85) + 28
          : Math.max(48, Math.min(46, def.floors * 1.12) * 1.95) + 19,
    )
    : Math.round(structural.totalHeightM + def.spireH);
  const signature = `${id}|${def.style}|${def.plan}|${def.crown}|${def.wall}|${def.trim}|${def.glass}|${def.accent}|${def.floors}F|T${def.tiers}|${def.w}x${def.d}`;
  const councilSummary = isCathedral
    ? `${id} (${def.district}): Cruciform all-stone Catholic cathedral (${approxHeightM} m peak, ${def.w}×${def.d} m parvis) with stained-glass rose windows, vaulted nave, ${def.basements} subterranean crypt levels & ${structural.caissonCount} bedrock caissons to -${def.caisson} m.`
    : `${id} (${def.district}): ${def.floors}F / ${approxHeightM} m ${def.era} ${def.plan}-plan tower with ${def.crown} crown${def.gargoyles ? ', sculpted gargoyles' : ''}${def.flyingButtresses ? ', flying buttresses' : ''}, ${def.basements} subterranean levels + ${structural.caissonCount} bedrock caissons to -${def.caisson} m.`;

  return {
    id,
    slug,
    collection,
    name: def.name,
    neighborhood: def.neighborhood,
    era: def.era,
    district: def.district,
    style: def.style,
    plan: def.plan,
    crown: def.crown,
    program: def.program,
    approxHeightM,
    tagline: def.tagline,
    recipe,
    structural,
    floorPlan,
    signature,
    councilSummary,
    leadDirector,
    builtWith: BUILT_WITH,
  };
}

/** Return ALL 325 handcrafted Ironport Plajah Architectural Showcase Models:
 *   - IPT-001 .. IPT-100: Modern Downtown Detroit x Dense NYC (100)
 *   - IPT-101 .. IPT-150: Modern Singapore & China Glass-and-Steel (50)
 *   - IPT-151 .. IPT-200: Modern London, Europe & Transatlantic Art Deco (50)
 *   - IPT-201 .. IPT-300: 1920s–1940s Art Deco & Neo-Gothic Ornate Stone Towers (100)
 *   - IPT-301 .. IPT-325: Great Catholic Cathedrals — Grand Sacred Stonework (25)
 */
export function getIronportTowerCatalog325(): PlajahTowerSpec[] {
  if (_cachedCatalog325) return _cachedCatalog325;
  const combined: Array<TowerSeedDef & { collection?: TowerCollection }> = [
    ...RAW_TOWERS_100.map((t) => ({ ...t, collection: 'detroit_nyc' as const })),
    ...RAW_TOWERS_GLOBAL_100,
    ...RAW_TOWERS_DECO_GOTHIC_AND_CATHEDRALS_125,
  ];
  _cachedCatalog325 = combined.map((def, idx) => buildSpec(def, idx));
  return _cachedCatalog325;
}

/** First 200 towers (IPT-001 .. IPT-200) retained for backward compatibility. */
export function getIronportTowerCatalog200(): PlajahTowerSpec[] {
  return getIronportTowerCatalog325().slice(0, 200);
}

/** Original 100 Detroit x NYC chapter (IPT-001 .. IPT-100) retained for backward compatibility. */
export function getIronportTowerCatalog100(): PlajahTowerSpec[] {
  return getIronportTowerCatalog325().slice(0, 100);
}

export function getTowerById(id: string): PlajahTowerSpec | undefined {
  return getIronportTowerCatalog325().find((t) => t.id === id || t.slug === id);
}

/** Run full live 6-director Architecture Council deliberation for any catalog tower. */
export function deliberateCatalogTower(tower: PlajahTowerSpec): ArchitectureCouncilDeliberation {
  const p = tower.recipe.params;
  const delib = deliberateTowerSite({
    brief: {
      parcelId: tower.id,
      district: tower.district,
      lotWidthM: Number(p.width),
      lotDepthM: Number(p.depth),
      targetHeightM: tower.structural.totalHeightM,
      transitDistM: p.subwayLink ? 120 : 420,
      circuitDistM: tower.district === 'B5-NYC' ? 40 : 140,
    },
    preferredStyle: tower.style,
    preferredProgram: tower.program,
    seed: tower.recipe.seed,
  });
  return {
    ...delib,
    recipe: tower.recipe,
    structuralReport: tower.structural,
    floorPlan: tower.floorPlan,
    synthesisSummary: tower.councilSummary,
  };
}

// services/architecture/ironportZoning.ts
//
// Ironport Urban Planner & Zoning Engine (Modern Downtown Detroit x Dense NYC).
// Extends Plajah Terra's zoning rule structure (services/terra/zoning/detroitZoning.ts &
// envelopeEngine.ts) with high-density urban commercial, supertall corridor, waterfront PD,
// historic loft, and transit-oriented overlay rules used both on the Plajah platform and
// live inside Plajah Motorsport: Apex.

import type { ZoningRule } from '../terra/terraTypes';

export type IronportDistrictCode =
  | 'B5-CORE'    // Downtown Detroit Core (Campus Martius / Woodward / Financial District)
  | 'B5-NYC'     // Super-Dense Midtown & Skyscraper Canyon Corridor (NYC 1916-style setback + supertall FAR)
  | 'B4-BLVD'    // Grand Boulevard / Retail & Mixed-Use Mid-Rise / High-Rise
  | 'PD-WATER'   // Riverfront Planned Development (terraced podiums, view corridors, modern glass)
  | 'SD2-LOFT'   // Historic Arts, Cast-Iron & Albert Kahn Adaptive-Reuse Lofts
  | 'M4-TECH';   // Ironworks / Transit-Adjacent Commercial & Innovation District

export interface IronportZoningDistrict {
  code: IronportDistrictCode;
  name: string;
  inspiration: string;
  baseFar: number;
  transitBonusFar: number;
  maxHeightM: number;
  minHeightM: number;
  streetWallMinM: number;
  streetWallMaxM: number;
  /** NYC 1916-style sky exposure plane ratio (vertical rise : horizontal setback) above street wall */
  skyExposureRatio: number;
  maxLotCoveragePct: number;
  preferredStyles: string[];
  /** Geotechnical bedrock depth range in Ironport (Detroit limestone / Great Lakes glacial till) */
  bedrockDepthM: [number, number];
  typicalBasementLevels: [number, number];
  /** Ground-floor active frontage requirement (storefront, colonnade, marquee lobby) */
  activeGroundFloor: boolean;
  /** Terra-compatible ZoningRule record for interoperability with services/terra/zoning/envelopeEngine.ts */
  terraRule: ZoningRule;
}

const CITE_IRONPORT = 'Ironport Municipal Zoning Ordinance & Urban Master Plan (Detroit Ch. 50 x NYC ZR hybrid)';
const EFFECTIVE = '2026-12-01';

function makeTerraRule(
  code: IronportDistrictCode,
  label: string,
  maxHeightM: number,
  maxFar: number,
  maxLotCoveragePct: number,
  frontSetFt: number,
): ZoningRule {
  return {
    id: `ironport:${code}:mixed_tower`,
    jurisdiction: 'detroit',
    district: code,
    useKey: 'mixed_tower',
    useLabel: label,
    minLotSqFt: 4500,
    minLotWidthFt: 45,
    frontSetback: { kind: 'fixed', feet: frontSetFt },
    sideSetback: { each: { kind: 'fixed', feet: 0 } },
    rearSetback: { kind: 'fixed', feet: 10 },
    maxHeightFt: Math.round(maxHeightM * 3.28084),
    maxLotCoveragePct,
    maxFar,
    citation: CITE_IRONPORT,
    effectiveDate: EFFECTIVE,
    sources: [{
      system: 'plajah-ironport-urban-planner',
      label: 'Ironport Urban Master Plan',
      retrievedAt: Date.parse('2026-12-18'),
      observed: 'estimated',
      attribution: 'Plajah Architecture Council & Urban Planning Commission',
    }],
  };
}

export const IRONPORT_ZONING_DISTRICTS: Record<IronportDistrictCode, IronportZoningDistrict> = {
  'B5-CORE': {
    code: 'B5-CORE',
    name: 'Downtown Financial & Art Deco Core',
    inspiration: 'Downtown Detroit (Woodward / Griswold / Campus Martius) × Lower Manhattan density',
    baseFar: 16,
    transitBonusFar: 4,
    maxHeightM: 280,
    minHeightM: 68,
    streetWallMinM: 18,
    streetWallMaxM: 42,
    skyExposureRatio: 3.5,
    maxLotCoveragePct: 92,
    preferredStyles: ['detroit_art_deco', 'detroit_modern_revival', 'nyc_prewar_setback', 'detroit_beaux_arts'],
    bedrockDepthM: [22, 34],
    typicalBasementLevels: [3, 5],
    activeGroundFloor: true,
    terraRule: makeTerraRule('B5-CORE', 'Downtown Core High-Rise / Mixed-Use', 280, 20, 92, 0),
  },
  'B5-NYC': {
    code: 'B5-NYC',
    name: 'Metropolis Skyscraper Corridor',
    inspiration: 'NYC Midtown / Hudson Yards / Billionaires’ Row super-dense canyon flanking Ironport Grand Circuit',
    baseFar: 22,
    transitBonusFar: 6,
    maxHeightM: 365,
    minHeightM: 95,
    streetWallMinM: 22,
    streetWallMaxM: 52,
    skyExposureRatio: 4.5,
    maxLotCoveragePct: 90,
    preferredStyles: ['nyc_supertall_taper', 'nyc_midtown_curtain', 'nyc_diagrid_tech', 'nyc_slender_pencil', 'nyc_cantilever_mixed'],
    bedrockDepthM: [24, 36],
    typicalBasementLevels: [3, 5],
    activeGroundFloor: true,
    terraRule: makeTerraRule('B5-NYC', 'Supertall Commercial / Residential Tower', 365, 28, 90, 0),
  },
  'B4-BLVD': {
    code: 'B4-BLVD',
    name: 'Grand Boulevard & Transit Avenue',
    inspiration: 'Woodward Avenue Midtown Detroit × Upper West Side / Park Ave avenues',
    baseFar: 9,
    transitBonusFar: 3,
    maxHeightM: 145,
    minHeightM: 40,
    streetWallMinM: 14,
    streetWallMaxM: 32,
    skyExposureRatio: 2.7,
    maxLotCoveragePct: 86,
    preferredStyles: ['detroit_beaux_arts', 'nyc_prewar_setback', 'detroit_albert_kahn', 'detroit_modern_revival'],
    bedrockDepthM: [16, 24],
    typicalBasementLevels: [2, 3],
    activeGroundFloor: true,
    terraRule: makeTerraRule('B4-BLVD', 'Grand Boulevard Mixed-Use Tower', 145, 12, 86, 0),
  },
  'PD-WATER': {
    code: 'PD-WATER',
    name: 'Civic Riverfront Planned Development',
    inspiration: 'Detroit International Riverfront × Battery Park / Hudson Riverfront terraced towers',
    baseFar: 14,
    transitBonusFar: 3,
    maxHeightM: 245,
    minHeightM: 56,
    streetWallMinM: 12,
    streetWallMaxM: 28,
    skyExposureRatio: 3.2,
    maxLotCoveragePct: 78,
    preferredStyles: ['detroit_modern_revival', 'nyc_cantilever_mixed', 'nyc_diagrid_tech', 'nyc_supertall_taper'],
    bedrockDepthM: [24, 35],
    typicalBasementLevels: [2, 4],
    activeGroundFloor: true,
    terraRule: makeTerraRule('PD-WATER', 'Waterfront Terraced Tower', 245, 17, 78, 10),
  },
  'SD2-LOFT': {
    code: 'SD2-LOFT',
    name: 'Historic Cast-Iron & Kahn Loft District',
    inspiration: 'Corktown / Brush Park / Eastern Market Detroit × SoHo / Tribeca cast-iron & rooftop glass additions',
    baseFar: 7.5,
    transitBonusFar: 2,
    maxHeightM: 110,
    minHeightM: 32,
    streetWallMinM: 14,
    streetWallMaxM: 28,
    skyExposureRatio: 2.2,
    maxLotCoveragePct: 88,
    preferredStyles: ['nyc_cast_iron_loft', 'detroit_albert_kahn', 'detroit_beaux_arts', 'nyc_brutalist_civic'],
    bedrockDepthM: [14, 22],
    typicalBasementLevels: [1, 3],
    activeGroundFloor: true,
    terraRule: makeTerraRule('SD2-LOFT', 'Adaptive-Reuse Loft High-Rise', 110, 9.5, 88, 0),
  },
  'M4-TECH': {
    code: 'M4-TECH',
    name: 'Ironworks Civic & Innovation Zone',
    inspiration: 'Detroit New Center / Packard Innovation × Brooklyn Navy Yard / LIC commercial towers',
    baseFar: 10,
    transitBonusFar: 2.5,
    maxHeightM: 165,
    minHeightM: 44,
    streetWallMinM: 12,
    streetWallMaxM: 30,
    skyExposureRatio: 2.8,
    maxLotCoveragePct: 82,
    preferredStyles: ['detroit_albert_kahn', 'nyc_brutalist_civic', 'nyc_diagrid_tech', 'nyc_midtown_curtain'],
    bedrockDepthM: [18, 28],
    typicalBasementLevels: [2, 3],
    activeGroundFloor: false,
    terraRule: makeTerraRule('M4-TECH', 'Innovation / Civic Office Tower', 165, 12.5, 82, 5),
  },
};

export interface UrbanParcelBrief {
  parcelId: string;
  district: IronportDistrictCode;
  lotWidthM: number;
  lotDepthM: number;
  /** Distance to nearest Ironport Metro subway or El station (metres). <= 300m unlocks Transit FAR bonus + subway knock-out! */
  transitDistM?: number;
  /** Distance to Ironport Grand Circuit (metres). <= 65m triggers signature circuit-facing storefront/lobby articulation. */
  circuitDistM?: number;
  /** Target height override in metres (clamped within zoning envelope). */
  targetHeightM?: number;
  /** Optional world coordinates when plotting directly onto the persistent Ironport map. */
  worldX?: number;
  worldZ?: number;
  rotY?: number;
}

export interface UrbanZoningEnvelope {
  district: IronportZoningDistrict;
  lotAreaM2: number;
  effectiveFar: number;
  maxGfaM2: number;
  maxHeightM: number;
  recommendedHeightM: number;
  buildableWidthM: number;
  buildableDepthM: number;
  recommendedFloors: number;
  requiredSetbacks: number;
  transitBonusApplied: boolean;
  subwayKnockoutRecommended: boolean;
  bedrockDepthM: number;
  basementLevels: number;
  notes: string[];
}

/**
 * Evaluate an Ironport parcel under Detroit × NYC urban zoning rules.
 * Pure, deterministic, and usable identically on the Plajah platform and inside Apex.
 */
export function evaluateIronportZoning(brief: UrbanParcelBrief): UrbanZoningEnvelope {
  const z = IRONPORT_ZONING_DISTRICTS[brief.district];
  const lotW = Math.max(14, brief.lotWidthM);
  const lotD = Math.max(14, brief.lotDepthM);
  const lotAreaM2 = lotW * lotD;

  const transitNear = (brief.transitDistM ?? 999) <= 320;
  const effectiveFar = z.baseFar + (transitNear ? z.transitBonusFar : 0);
  const maxGfaM2 = Math.round(lotAreaM2 * effectiveFar);

  const covScale = Math.sqrt(z.maxLotCoveragePct / 100);
  const buildableWidthM = Math.max(14, Math.min(76, +(lotW * covScale).toFixed(1)));
  const buildableDepthM = Math.max(14, Math.min(66, +(lotD * covScale).toFixed(1)));

  const footprintM2 = buildableWidthM * buildableDepthM;
  const farFloors = Math.max(8, Math.round(maxGfaM2 / Math.max(180, footprintM2 * 0.82)));
  const maxFloorsByH = Math.max(8, Math.floor(z.maxHeightM / 3.75));
  const minFloorsByH = Math.max(8, Math.ceil(z.minHeightM / 3.75));

  let recommendedFloors = Math.max(minFloorsByH, Math.min(maxFloorsByH, farFloors));
  if (brief.targetHeightM && Number.isFinite(brief.targetHeightM)) {
    const clampedH = Math.max(z.minHeightM, Math.min(z.maxHeightM, brief.targetHeightM));
    recommendedFloors = Math.max(8, Math.min(92, Math.round(clampedH / 3.75)));
  }

  const recommendedHeightM = Math.round(recommendedFloors * 3.75);
  const requiredSetbacks = recommendedHeightM > 180 ? 4 : recommendedHeightM > 110 ? 3 : recommendedHeightM > 60 ? 2 : 1;

  // Deep foundations scale with height & district glacial-till overburden above Detroit limestone bedrock
  const heightFrac = Math.min(1, recommendedHeightM / 300);
  const bedrockDepthM = Math.round(z.bedrockDepthM[0] + (z.bedrockDepthM[1] - z.bedrockDepthM[0]) * heightFrac);
  const basementLevels = Math.round(z.typicalBasementLevels[0] + (z.typicalBasementLevels[1] - z.typicalBasementLevels[0]) * heightFrac);
  const subwayKnockoutRecommended = (brief.transitDistM ?? 999) <= 220 && (z.code === 'B5-CORE' || z.code === 'B5-NYC' || z.code === 'B4-BLVD');

  const notes: string[] = [
    `District ${z.code} (${z.name}): max FAR ${effectiveFar.toFixed(1)} (${maxGfaM2.toLocaleString()} m² GFA).`,
    `Sky-exposure plane ${z.skyExposureRatio}:1 above ${z.streetWallMaxM} m street wall -> ${requiredSetbacks} stepped tier(s).`,
    `Geotechnical: ${basementLevels} basement levels + drilled caissons to -${bedrockDepthM} m bedrock.`,
  ];
  if (transitNear) notes.push(`Transit-Oriented Bonus (+${z.transitBonusFar} FAR) unlocked within 320 m of Ironport Metro.`);
  if (subwayKnockoutRecommended) notes.push('Subterranean subway mezzanine knock-out wall mandated on primary frontage.');
  if ((brief.circuitDistM ?? 999) <= 65) notes.push('Grand Circuit frontage: high-contrast ground plinth, marquee & non-repeating silhouette required.');

  return {
    district: z,
    lotAreaM2: Math.round(lotAreaM2),
    effectiveFar,
    maxGfaM2,
    maxHeightM: z.maxHeightM,
    recommendedHeightM,
    buildableWidthM,
    buildableDepthM,
    recommendedFloors,
    requiredSetbacks,
    transitBonusApplied: transitNear,
    subwayKnockoutRecommended,
    bedrockDepthM,
    basementLevels,
    notes,
  };
}

/** Classify any Ironport world coordinate (x, z) into its urban zoning district. */
export function classifyIronportDistrict(x: number, z: number, circuitDistM = 999): IronportDistrictCode {
  // Downtown Ironport core around (5250, 1450); Grand Circuit bbox x: 4671..5868, z: 978..2301
  const distCore = Math.hypot(x - 5260, z - 1520);
  if (z > 2050 && x > 4550 && x < 6150) return 'PD-WATER'; // Civic Riverfront along south waterfront
  if (circuitDistM < 130 && distCore < 780) return 'B5-NYC'; // Super-dense NYC canyon flanking Grand Circuit
  if (distCore < 640) return 'B5-CORE'; // Detroit historic financial & Art Deco core
  if (x > 6150 && z < 800) return 'M4-TECH'; // Ironworks / northeast innovation zone
  if (x < 4850 || z < 960) return 'SD2-LOFT'; // West & north historic loft / Corktown / Brush Park belt
  return 'B4-BLVD';
}

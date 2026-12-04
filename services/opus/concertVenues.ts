// Opus 8.4 — 12 Architectural Concert Halls & Outdoor Amphitheaters (6 Indoor + 6 Outdoor).
//
// Every hall and town on screen or spoken is invented, so nothing is compared with or claims a real venue.
// The ids are internal keys only. A changed spoken place needs new host recordings (hostCast.ts HALL_PLACES).
//
// Rotates automatically every clock hour (`concertHallForHour(nowMs)`), alternating indoor grand
// halls and iconic outdoor symphonic pavilions across a 24/7 live television concert experience.
// Each venue defines its architectural archetype, sky/atmosphere mood, acoustic hall pairing
// (`AcousticVenueId`), and synchronized concert lighting palette for both 3D stage rigs and the
// viewer's Plajah Smart Home lights!

import type { AcousticVenueId } from './types';

export type ConcertHallSetting = 'indoor' | 'outdoor';

export type ConcertHallId =
  // 6 Grand Indoor Concert Halls
  | 'orchestra-hall-detroit'
  | 'musikverein-goldener-saal'
  | 'suntory-vineyard-tokyo'
  | 'palais-garnier-paris'
  | 'elbtower-glass-hamburg'
  | 'cathedral-nave-salzburg'
  // 6 Iconic Outdoor Amphitheaters & Pavilions
  | 'hollywood-bowl-shell'
  | 'tanglewood-shed-berkshires'
  | 'verona-roman-arena'
  | 'red-rocks-canyon'
  | 'sydney-harbor-pavilion'
  | 'waldbuhne-forest-berlin';

export type ConcertHallSkyMode =
  | 'indoor'
  | 'twilight-stars'
  | 'golden-sunset'
  | 'mediterranean-night'
  | 'canyon-alpenglow'
  | 'moonlit-harbor'
  | 'forest-dusk';

export interface ConcertHallSpec {
  id: ConcertHallId;
  name: string;
  shortName: string;
  city: string;
  setting: ConcertHallSetting;
  /** Matched physical acoustic reverb venue for the WASM audio engine. */
  acousticVenue: AcousticVenueId;
  yearBuilt: string;
  tagline: string;
  skyMode: ConcertHallSkyMode;
  /** Scene background / horizon zenith colors (hex). */
  bgHex: number;
  skyTopHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  /** Architectural material palette (hex). */
  primaryWallHex: number;
  secondaryTrimHex: number;
  accentMetalHex: number;
  velvetHex: number;
  stageWoodHex: number;
  /** Base lighting signature for 3D concert rig + Plajah Smart Home sync. */
  baseAmbientRgb: [number, number, number];
  accentWashRgb: [number, number, number];
  baseKelvin: number;
  /** Broadcast host spoken location line ("from Orchestra Hall in Iron Port"). */
  hostLocationPhrase: string;
}

export const CONCERT_HALLS: Record<ConcertHallId, ConcertHallSpec> = {
  // ── 6 GRAND INDOOR CONCERT HALLS ──────────────────────────────────────────

  'orchestra-hall-detroit': {
    id: 'orchestra-hall-detroit',
    name: 'Orchestra Hall · Iron Port',
    shortName: 'Iron Port Orchestra Hall',
    city: 'Iron Port',
    setting: 'indoor',
    acousticVenue: 'orchestra-hall-detroit',
    yearBuilt: '1921',
    tagline: 'Gilded shoebox acoustics, honey-maple stage & crystal chandeliers',
    skyMode: 'indoor',
    bgHex: 0x0b0705,
    skyTopHex: 0x160f0a,
    skyHorizonHex: 0x26180f,
    fogHex: 0x0d0806,
    fogDensity: 0.015,
    primaryWallHex: 0x3b2c20,
    secondaryTrimHex: 0x624c37,
    accentMetalHex: 0xdfb763,
    velvetHex: 0x4e1118,
    stageWoodHex: 0x764724,
    baseAmbientRgb: [255, 198, 126],
    accentWashRgb: [232, 168, 86],
    baseKelvin: 2700,
    hostLocationPhrase: 'from historic Orchestra Hall in Iron Port',
  },

  'musikverein-goldener-saal': {
    id: 'musikverein-goldener-saal',
    name: 'The Amber Hall · Valmora',
    shortName: 'Valmora Amber Hall',
    city: 'Valmora',
    setting: 'indoor',
    acousticVenue: 'musikverein-hall',
    yearBuilt: '1874',
    tagline: 'Gilded colonnade, marble figures & deep symphonic warmth',
    skyMode: 'indoor',
    bgHex: 0x110b06,
    skyTopHex: 0x22160a,
    skyHorizonHex: 0x382510,
    fogHex: 0x130c06,
    fogDensity: 0.014,
    primaryWallHex: 0x5c462e,
    secondaryTrimHex: 0x8c704c,
    accentMetalHex: 0xf1cc6c,
    velvetHex: 0x6a141c,
    stageWoodHex: 0x87562c,
    baseAmbientRgb: [255, 212, 134],
    accentWashRgb: [248, 194, 92],
    baseKelvin: 2850,
    hostLocationPhrase: 'from the Amber Hall in Valmora',
  },

  'suntory-vineyard-tokyo': {
    id: 'suntory-vineyard-tokyo',
    name: 'The Cedar Terraces · Kiyora',
    shortName: 'Kiyora Cedar Terraces',
    city: 'Kiyora',
    setting: 'indoor',
    acousticVenue: 'conservatory-stage',
    yearBuilt: '1989',
    tagline: 'Sculpted oak vineyard terraces encircling the orchestra in golden warmth',
    skyMode: 'indoor',
    bgHex: 0x0e0a07,
    skyTopHex: 0x1c140e,
    skyHorizonHex: 0x322316,
    fogHex: 0x110b07,
    fogDensity: 0.0135,
    primaryWallHex: 0x6b4728,
    secondaryTrimHex: 0x8f643c,
    accentMetalHex: 0xe6c88a,
    velvetHex: 0x3f2419,
    stageWoodHex: 0x996b3c,
    baseAmbientRgb: [255, 218, 162],
    accentWashRgb: [240, 190, 128],
    baseKelvin: 3100,
    hostLocationPhrase: 'from the Cedar Terraces in Kiyora',
  },

  'palais-garnier-paris': {
    id: 'palais-garnier-paris',
    name: 'The Velvet Salon · Belcourte',
    shortName: 'Belcourte Velvet Salon',
    city: 'Belcourte',
    setting: 'indoor',
    acousticVenue: 'vienna-salon',
    yearBuilt: '1882',
    tagline: 'Crimson velvet boxes, marble columns & grand chandelier splendor',
    skyMode: 'indoor',
    bgHex: 0x0d0608,
    skyTopHex: 0x1c0b10,
    skyHorizonHex: 0x2d1118,
    fogHex: 0x100709,
    fogDensity: 0.0155,
    primaryWallHex: 0x3f1b1f,
    secondaryTrimHex: 0x6e4f3c,
    accentMetalHex: 0xe4b85e,
    velvetHex: 0x6b0f1e,
    stageWoodHex: 0x673c1f,
    baseAmbientRgb: [248, 174, 122],
    accentWashRgb: [204, 72, 92],
    baseKelvin: 2550,
    hostLocationPhrase: 'from the Velvet Salon in Belcourte',
  },

  'elbtower-glass-hamburg': {
    id: 'elbtower-glass-hamburg',
    name: 'The Tidewave Hall · Greywater Quay',
    shortName: 'Greywater Tidewave Hall',
    city: 'Greywater Quay',
    setting: 'indoor',
    acousticVenue: 'musikverein-hall',
    yearBuilt: '2012',
    tagline: 'Carved ivory acoustic wave panels, crisp floating glass orbs & crystalline detail',
    skyMode: 'indoor',
    bgHex: 0x0a0d12,
    skyTopHex: 0x141b24,
    skyHorizonHex: 0x222c38,
    fogHex: 0x0c1016,
    fogDensity: 0.0125,
    primaryWallHex: 0x5c5b59,
    secondaryTrimHex: 0x918e87,
    accentMetalHex: 0xd8d3c8,
    velvetHex: 0x283242,
    stageWoodHex: 0x9c7b56,
    baseAmbientRgb: [232, 226, 218],
    accentWashRgb: [148, 184, 232],
    baseKelvin: 3800,
    hostLocationPhrase: 'from the Tidewave Hall in Greywater Quay',
  },

  'cathedral-nave-salzburg': {
    id: 'cathedral-nave-salzburg',
    name: 'The Abbey Nave · Saint Aurel',
    shortName: 'Saint Aurel Abbey Nave',
    city: 'Saint Aurel',
    setting: 'indoor',
    acousticVenue: 'baroque-chapel',
    yearBuilt: '1642',
    tagline: 'Soaring limestone piers, stained-glass rose arches & sacred candlelight acoustics',
    skyMode: 'indoor',
    bgHex: 0x0a090d,
    skyTopHex: 0x16141f,
    skyHorizonHex: 0x241d29,
    fogHex: 0x0c0a10,
    fogDensity: 0.014,
    primaryWallHex: 0x4b443e,
    secondaryTrimHex: 0x73695e,
    accentMetalHex: 0xd9b368,
    velvetHex: 0x311c33,
    stageWoodHex: 0x5e4028,
    baseAmbientRgb: [242, 198, 146],
    accentWashRgb: [152, 126, 212],
    baseKelvin: 2600,
    hostLocationPhrase: 'from the Abbey Nave in Saint Aurel',
  },

  // ── 6 ICONIC OUTDOOR AMPHITHEATERS & SYMPHONIC PAVILIONS ──────────────────

  'hollywood-bowl-shell': {
    id: 'hollywood-bowl-shell',
    name: 'The Halfmoon Shell · Solvara Hills',
    shortName: 'Solvara Halfmoon Shell (Outdoors)',
    city: 'Solvara Hills',
    setting: 'outdoor',
    acousticVenue: 'conservatory-stage',
    yearBuilt: '1927',
    tagline: 'Luminous white acoustic arches glowing beneath starlit hills',
    skyMode: 'twilight-stars',
    bgHex: 0x090d1c,
    skyTopHex: 0x070a18,
    skyHorizonHex: 0x232042,
    fogHex: 0x0d1022,
    fogDensity: 0.010,
    primaryWallHex: 0xe8e2d8,
    secondaryTrimHex: 0xc9c2b8,
    accentMetalHex: 0xf0c97a,
    velvetHex: 0x2a233d,
    stageWoodHex: 0x7a4e2b,
    baseAmbientRgb: [245, 206, 152],
    accentWashRgb: [120, 154, 248],
    baseKelvin: 3300,
    hostLocationPhrase: 'under the stars at the Halfmoon Shell in Solvara Hills',
  },

  'tanglewood-shed-berkshires': {
    id: 'tanglewood-shed-berkshires',
    name: 'The Timber Shed · Fernhollow',
    shortName: 'Fernhollow Timber Shed (Outdoors)',
    city: 'Fernhollow',
    setting: 'outdoor',
    acousticVenue: 'orchestra-hall-detroit',
    yearBuilt: '1934',
    tagline: 'Open-air timber symphonic pavilion surrounded by tall pines at golden hour',
    skyMode: 'golden-sunset',
    bgHex: 0x1a1214,
    skyTopHex: 0x1c2544,
    skyHorizonHex: 0xc26c3b,
    fogHex: 0x241815,
    fogDensity: 0.0105,
    primaryWallHex: 0x422b1b,
    secondaryTrimHex: 0x6b472b,
    accentMetalHex: 0xe2b768,
    velvetHex: 0x243a24,
    stageWoodHex: 0x85542c,
    baseAmbientRgb: [255, 194, 122],
    accentWashRgb: [245, 134, 72],
    baseKelvin: 2500,
    hostLocationPhrase: 'live outdoors from the Timber Shed in Fernhollow',
  },

  'verona-roman-arena': {
    id: 'verona-roman-arena',
    name: 'The Old Stone Ring · Castellume',
    shortName: 'Castellume Stone Ring (Outdoors)',
    city: 'Castellume',
    setting: 'outdoor',
    acousticVenue: 'baroque-chapel',
    yearBuilt: '212',
    tagline: 'Ancient rose-limestone arches, torchlit parapets & open starlight',
    skyMode: 'mediterranean-night',
    bgHex: 0x090b17,
    skyTopHex: 0x060814,
    skyHorizonHex: 0x1c1f3a,
    fogHex: 0x0e0f1c,
    fogDensity: 0.010,
    primaryWallHex: 0x8a7562,
    secondaryTrimHex: 0xa8927c,
    accentMetalHex: 0xe8b25a,
    velvetHex: 0x5c1a20,
    stageWoodHex: 0x734b2c,
    baseAmbientRgb: [255, 186, 110],
    accentWashRgb: [232, 132, 64],
    baseKelvin: 2400,
    hostLocationPhrase: 'under the night sky at the Old Stone Ring in Castellume',
  },

  'red-rocks-canyon': {
    id: 'red-rocks-canyon',
    name: 'The Redrock Bowl · Ember Mesa',
    shortName: 'Ember Mesa Redrock Bowl (Outdoors)',
    city: 'Ember Mesa',
    setting: 'outdoor',
    acousticVenue: 'conservatory-stage',
    yearBuilt: '1946',
    tagline: 'Towering terracotta monolith rock walls glowing in high-desert dusk alpenglow',
    skyMode: 'canyon-alpenglow',
    bgHex: 0x160c14,
    skyTopHex: 0x11122b,
    skyHorizonHex: 0x9c3f34,
    fogHex: 0x1d1117,
    fogDensity: 0.010,
    primaryWallHex: 0x7d3726,
    secondaryTrimHex: 0xa14d35,
    accentMetalHex: 0xedb874,
    velvetHex: 0x47231e,
    stageWoodHex: 0x693e24,
    baseAmbientRgb: [252, 164, 110],
    accentWashRgb: [224, 92, 68],
    baseKelvin: 2350,
    hostLocationPhrase: 'live from the Redrock Bowl in Ember Mesa',
  },

  'sydney-harbor-pavilion': {
    id: 'sydney-harbor-pavilion',
    name: 'The Sail Pavilion · Pearlwater Bay',
    shortName: 'Pearlwater Sail Pavilion (Outdoors)',
    city: 'Pearlwater Bay',
    setting: 'outdoor',
    acousticVenue: 'musikverein-hall',
    yearBuilt: '1978',
    tagline: 'Sculpted white acoustic sails over shimmering moonlit waters',
    skyMode: 'moonlit-harbor',
    bgHex: 0x07101c,
    skyTopHex: 0x060d1a,
    skyHorizonHex: 0x142c47,
    fogHex: 0x0a1524,
    fogDensity: 0.0095,
    primaryWallHex: 0xe6e3dc,
    secondaryTrimHex: 0xbac4cf,
    accentMetalHex: 0xebd194,
    velvetHex: 0x162a42,
    stageWoodHex: 0x875d38,
    baseAmbientRgb: [218, 226, 245],
    accentWashRgb: [78, 164, 232],
    baseKelvin: 4100,
    hostLocationPhrase: 'live beside the moonlit waters at the Sail Pavilion in Pearlwater Bay',
  },

  'waldbuhne-forest-berlin': {
    id: 'waldbuhne-forest-berlin',
    name: 'The Forest Stage · Thornwald',
    shortName: 'Thornwald Forest Stage (Outdoors)',
    city: 'Thornwald',
    setting: 'outdoor',
    acousticVenue: 'orchestra-hall-detroit',
    yearBuilt: '1931',
    tagline: 'Sunken woodland amphitheater ringed by ancient oaks & lantern-lit summer dusk',
    skyMode: 'forest-dusk',
    bgHex: 0x081112,
    skyTopHex: 0x0b1628,
    skyHorizonHex: 0x1e383b,
    fogHex: 0x0c191a,
    fogDensity: 0.0115,
    primaryWallHex: 0x454a42,
    secondaryTrimHex: 0x6b7064,
    accentMetalHex: 0xebc678,
    velvetHex: 0x1f3328,
    stageWoodHex: 0x734a28,
    baseAmbientRgb: [232, 208, 152],
    accentWashRgb: [94, 192, 148],
    baseKelvin: 3000,
    hostLocationPhrase: 'live outdoors from the Forest Stage in Thornwald',
  },
};

/**
 * Ordered 12-hour rotation schedule alternating Indoor Grand Hall ↔ Outdoor Amphitheater every
 * single hour so a 24/7 broadcast viewer experiences rich architectural variety all day and night!
 */
export const HOURLY_CONCERT_HALL_ROTATION: readonly ConcertHallId[] = [
  'orchestra-hall-detroit',     // Hour 0 / 12 — Indoor (Iron Port)
  'hollywood-bowl-shell',       // Hour 1 / 13 — Outdoor (Solvara Twilight)
  'musikverein-goldener-saal',  // Hour 2 / 14 — Indoor (Valmora Amber Hall)
  'tanglewood-shed-berkshires', // Hour 3 / 15 — Outdoor (Fernhollow Golden Hour)
  'suntory-vineyard-tokyo',     // Hour 4 / 16 — Indoor (Kiyora Terraces)
  'verona-roman-arena',         // Hour 5 / 17 — Outdoor (Castellume Stone Ring)
  'palais-garnier-paris',       // Hour 6 / 18 — Indoor (Belcourte Salon)
  'red-rocks-canyon',           // Hour 7 / 19 — Outdoor (Ember Mesa Alpenglow)
  'elbtower-glass-hamburg',     // Hour 8 / 20 — Indoor (Greywater Tidewave)
  'sydney-harbor-pavilion',     // Hour 9 / 21 — Outdoor (Pearlwater Moonlight)
  'cathedral-nave-salzburg',    // Hour 10 / 22 — Indoor (Saint Aurel Abbey)
  'waldbuhne-forest-berlin',    // Hour 11 / 23 — Outdoor (Thornwald Forest Dusk)
];

export const ALL_CONCERT_HALLS: readonly ConcertHallSpec[] =
  HOURLY_CONCERT_HALL_ROTATION.map((id) => CONCERT_HALLS[id]);

export const INDOOR_CONCERT_HALLS: readonly ConcertHallSpec[] =
  ALL_CONCERT_HALLS.filter((h) => h.setting === 'indoor');

export const OUTDOOR_CONCERT_HALLS: readonly ConcertHallSpec[] =
  ALL_CONCERT_HALLS.filter((h) => h.setting === 'outdoor');

const HOUR_MS = 3_600_000;

/** Deterministic concert hall active for any wall-clock timestamp (switches cleanly on the hour!). */
export function concertHallForTimestamp(nowMs = Date.now()): {
  hall: ConcertHallSpec;
  hourIndex: number;
  minutesRemaining: number;
  nextHall: ConcertHallSpec;
} {
  const absHour = Math.floor(nowMs / HOUR_MS);
  const idx = ((absHour % HOURLY_CONCERT_HALL_ROTATION.length) + HOURLY_CONCERT_HALL_ROTATION.length)
    % HOURLY_CONCERT_HALL_ROTATION.length;
  const nextIdx = (idx + 1) % HOURLY_CONCERT_HALL_ROTATION.length;
  const elapsedInHour = nowMs - absHour * HOUR_MS;
  const minutesRemaining = Math.max(1, Math.ceil((HOUR_MS - elapsedInHour) / 60_000));
  return {
    hall: CONCERT_HALLS[HOURLY_CONCERT_HALL_ROTATION[idx]],
    hourIndex: idx,
    minutesRemaining,
    nextHall: CONCERT_HALLS[HOURLY_CONCERT_HALL_ROTATION[nextIdx]],
  };
}

// ELEKTRA parameter IDs — TypeScript mirror of ELEKTRA_BASE (2700..2799) in
// rust/plajah-audio/src/params.rs.

export const ELEKTRA_BASE = 2700;

export const EL_OFF = {
  ENABLE: 0,
  MODEL: 1,
  TINE: 2,
  BARK: 3,
  HAMMER: 4,
  DECAY: 5,
  DAMP: 6,
  PICKUP_MODE: 7,
  BASS: 8,
  TREBLE: 9,
  TREM_DEPTH: 10,
  TREM_RATE: 11,
  TREM_STEREO: 12,
  DRIVE: 13,
  PHASER: 14,
  PHASER_RATE: 15,
  CHORUS: 16,
  WAH: 17,
  CAB: 18,
  PEDAL: 19,
  VEL_SENS: 20,
  WIDTH: 21,
  AGE: 22,
  KEY_NOISE: 23,
} as const;

export const EL = {
  ENABLE: ELEKTRA_BASE + EL_OFF.ENABLE,
  MODEL: ELEKTRA_BASE + EL_OFF.MODEL,
  TINE: ELEKTRA_BASE + EL_OFF.TINE,
  BARK: ELEKTRA_BASE + EL_OFF.BARK,
  HAMMER: ELEKTRA_BASE + EL_OFF.HAMMER,
  DECAY: ELEKTRA_BASE + EL_OFF.DECAY,
  DAMP: ELEKTRA_BASE + EL_OFF.DAMP,
  PICKUP_MODE: ELEKTRA_BASE + EL_OFF.PICKUP_MODE,
  BASS: ELEKTRA_BASE + EL_OFF.BASS,
  TREBLE: ELEKTRA_BASE + EL_OFF.TREBLE,
  TREM_DEPTH: ELEKTRA_BASE + EL_OFF.TREM_DEPTH,
  TREM_RATE: ELEKTRA_BASE + EL_OFF.TREM_RATE,
  TREM_STEREO: ELEKTRA_BASE + EL_OFF.TREM_STEREO,
  DRIVE: ELEKTRA_BASE + EL_OFF.DRIVE,
  PHASER: ELEKTRA_BASE + EL_OFF.PHASER,
  PHASER_RATE: ELEKTRA_BASE + EL_OFF.PHASER_RATE,
  CHORUS: ELEKTRA_BASE + EL_OFF.CHORUS,
  WAH: ELEKTRA_BASE + EL_OFF.WAH,
  CAB: ELEKTRA_BASE + EL_OFF.CAB,
  PEDAL: ELEKTRA_BASE + EL_OFF.PEDAL,
  VEL_SENS: ELEKTRA_BASE + EL_OFF.VEL_SENS,
  WIDTH: ELEKTRA_BASE + EL_OFF.WIDTH,
  AGE: ELEKTRA_BASE + EL_OFF.AGE,
  KEY_NOISE: ELEKTRA_BASE + EL_OFF.KEY_NOISE,
} as const;

export const RV = {
  SIZE: 1200,
  DECAY: 1201,
  DIFFUSION: 1202,
  SHIMMER: 1203,
  SHIMMER_IVL: 1204,
  BLUR: 1205,
  FREEZE: 1206,
  MIX: 1207,
} as const;

export const ELEKTRA_MODELS = [
  'Fender Rhodes Mk I / Suitcase 73',
  'Wurlitzer 200A Reed EP',
  'Hohner Clavinet D6',
  'Yamaha CP-70 / CP-80 Electric Grand',
  'Hohner Pianet N Vintage Reed',
] as const;

export const ELEKTRA_CABS = [
  'Direct Studio DI',
  'Suitcase 4×10 Stereo',
  'Twin 2×12 Tube Combo',
  'Wurlitzer Internal Twin',
] as const;

export function elektraPickupLabels(model: number): readonly [string, string, string, string] {
  if (model === 2) {
    return ['CB · Brilliant Funk', 'CA · Treble Snap', 'DB · Medium Woody', 'DA · Soft Neck'];
  }
  return ['Stage Mk I', 'Suitcase 73', 'Dyno-My-Piano', 'Warm Mk II'];
}

export const elektraDefaults = (): Record<number, number> => ({
  [EL.ENABLE]: 1,
  [EL.MODEL]: 0,
  [EL.TINE]: 0.54,
  [EL.BARK]: 0.48,
  [EL.HAMMER]: 0.48,
  [EL.DECAY]: 0.62,
  [EL.DAMP]: 0.0,
  [EL.PICKUP_MODE]: 1,
  [EL.BASS]: 0.54,
  [EL.TREBLE]: 0.56,
  [EL.TREM_DEPTH]: 0.36,
  [EL.TREM_RATE]: 0.34,
  [EL.TREM_STEREO]: 1,
  [EL.DRIVE]: 0.16,
  [EL.PHASER]: 0.0,
  [EL.PHASER_RATE]: 0.32,
  [EL.CHORUS]: 0.14,
  [EL.WAH]: 0.0,
  [EL.CAB]: 1,
  [EL.PEDAL]: 0,
  [EL.VEL_SENS]: 0.86,
  [EL.WIDTH]: 0.68,
  [EL.AGE]: 0.28,
  [EL.KEY_NOISE]: 0.22,
  [RV.SIZE]: 0.52,
  [RV.DECAY]: 0.40,
  [RV.DIFFUSION]: 0.74,
  [RV.SHIMMER]: 0,
  [RV.BLUR]: 0.32,
  [RV.MIX]: 0.16,
});

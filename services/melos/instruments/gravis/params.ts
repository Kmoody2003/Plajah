// GRAVIS parameter IDs — TypeScript mirror of GRAVIS_BASE (3200..3299) in
// rust/plajah-audio/src/params.rs. Physically modeled electric bass: modal steel string, frets,
// magnetic pickups as flux + RLC circuit, active preamp, compressor, drive, amp and cabinet.

export const GRAVIS_BASE = 3200;

export const GV_OFF = {
  ENABLE: 0,
  PICKUP: 1,
  PICKUP_BLEND: 2,
  PICKUP_HEIGHT: 3,
  APERTURE: 4,
  STRINGS: 5,
  STRING_AGE: 6,
  TUNING: 7,
  TECHNIQUE: 8,
  PLUCK_POS: 9,
  FINGER: 10,
  ACTION: 11,
  FRETLESS: 12,
  SUSTAIN: 13,
  MUTE: 14,
  GHOST: 15,
  LEGATO: 16,
  SLIDE: 17,
  POSITION: 18,
  TONE: 19,
  PREAMP: 20,
  EQ_BASS: 21,
  EQ_MID: 22,
  EQ_MID_FREQ: 23,
  EQ_TREBLE: 24,
  COMP: 25,
  DRIVE: 26,
  AMP_TYPE: 27,
  AMP_GAIN: 28,
  CAB: 29,
  BLEND: 30,
  DEADSPOT: 31,
  NOISE: 32,
  VEL_SENS: 33,
  AMP_TONE: 34,
} as const;

export type GravisParamKey = keyof typeof GV_OFF;

export const GV = Object.fromEntries(
  Object.entries(GV_OFF).map(([k, v]) => [k, GRAVIS_BASE + v]),
) as { readonly [K in GravisParamKey]: number };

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

/** GV.PICKUP values. */
export const GRAVIS_PICKUPS = ['Split single coil', 'Two single coils', 'Humbucker (active)'] as const;
/** GV.TUNING values. */
export const GRAVIS_TUNINGS = ['4-string E A D G', '5-string B E A D G', 'Drop D', '4-string B E A D', '5-string drop A'] as const;
/** GV.TECHNIQUE values. */
export const GRAVIS_TECHNIQUES = ['Fingers', 'Pick', 'Slap & pop', 'Thumb'] as const;
/** GV.PREAMP values. */
export const GRAVIS_PREAMPS = ['Passive', 'Active 2-band', 'Active 3-band'] as const;
/** GV.AMP_TYPE values. */
export const GRAVIS_AMPS = ['Tube', 'Solid state'] as const;
/** GV.CAB values. */
export const GRAVIS_CABS = ['1×15', '4×10', '8×10'] as const;

/** Engine defaults (mirror Params::defaults), with the engine switched on and the hall dry. */
export const gravisDefaults = (): Record<number, number> => ({
  [GV.ENABLE]: 1,
  [GV.PICKUP]: 0,
  [GV.PICKUP_BLEND]: 0.5,
  [GV.PICKUP_HEIGHT]: 0.5,
  [GV.APERTURE]: 0.5,
  [GV.STRINGS]: 1,
  [GV.STRING_AGE]: 0.25,
  [GV.TUNING]: 0,
  [GV.TECHNIQUE]: 0,
  [GV.PLUCK_POS]: 0.45,
  [GV.FINGER]: 0.5,
  [GV.ACTION]: 0.5,
  [GV.FRETLESS]: 0,
  [GV.SUSTAIN]: 0.5,
  [GV.MUTE]: 0,
  [GV.GHOST]: 0.3,
  [GV.LEGATO]: 0,
  [GV.SLIDE]: 0,
  [GV.POSITION]: 0,
  [GV.TONE]: 0.8,
  [GV.PREAMP]: 0,
  [GV.EQ_BASS]: 0.5,
  [GV.EQ_MID]: 0.5,
  [GV.EQ_MID_FREQ]: 0.4,
  [GV.EQ_TREBLE]: 0.5,
  [GV.COMP]: 0.3,
  [GV.DRIVE]: 0,
  [GV.AMP_TYPE]: 0,
  [GV.AMP_GAIN]: 0.3,
  [GV.CAB]: 1,
  [GV.BLEND]: 0.35,
  [GV.DEADSPOT]: 0.4,
  [GV.NOISE]: 0.4,
  [GV.VEL_SENS]: 0.8,
  [GV.AMP_TONE]: 0.4,
  [RV.SIZE]: 0.35,
  [RV.DECAY]: 0.3,
  [RV.DIFFUSION]: 0.6,
  [RV.SHIMMER]: 0,
  [RV.BLUR]: 0.2,
  [RV.MIX]: 0,
});

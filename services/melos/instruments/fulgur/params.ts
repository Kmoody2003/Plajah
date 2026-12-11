// FULGUR parameter IDs — TypeScript mirror of FULGUR_BASE (3100..3199) in
// rust/plajah-audio/src/params.rs. Physically modeled electric guitar: modal strings, pick and
// fret hand, magnetic pickups with their tone circuit, then pedals and tube amps solved from
// Electronics Lab schematics (services/elec/ampCircuits.ts), cabinet, mics, room, double tracking.

export const FULGUR_BASE = 3100;

export const FG_OFF = {
  ENABLE: 0,
  PICKUP: 1,
  COILS: 2,
  BODY: 3,
  TONE: 4,
  VOLUME: 5,
  ATTACK: 6,
  PICK_POS: 7,
  PALM: 8,
  PINCH: 9,
  BUZZ: 10,
  SUSTAIN: 11,
  STRINGS: 12,
  FINGERS: 13,
  VIBRATO: 14,
  DEAD: 15,
  PEDAL: 20,
  PEDAL_DRIVE: 21,
  PEDAL_LEVEL: 22,
  AMP: 24,
  GAIN: 25,
  BASS: 26,
  MID: 27,
  TREBLE: 28,
  PRESENCE: 29,
  MASTER: 30,
  CUT: 31,
  GATE: 32,
  CAB: 33,
  MIC: 34,
  MIC_POS: 35,
  ROOM: 36,
  DOUBLE: 37,
  WIDTH: 38,
  OUTPUT: 39,
  LOW_CUT: 40,
  HIGH_CUT: 41,
} as const;

export type FulgurParamKey = keyof typeof FG_OFF;

export const FG = Object.fromEntries(
  Object.entries(FG_OFF).map(([k, v]) => [k, FULGUR_BASE + v]),
) as { readonly [K in FulgurParamKey]: number };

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

/** FG.PICKUP values (the selector switch). */
export const FULGUR_PICKUPS = ['Neck', 'Neck + middle', 'Middle', 'Middle + bridge', 'Bridge', 'Neck + bridge'] as const;
/** FG.COILS values. */
export const FULGUR_COILS = ['Single coil', 'Wide single coil', 'Humbucker', 'High-output humbucker'] as const;
/** FG.BODY values. */
export const FULGUR_BODIES = ['Solid, bolt-on neck', 'Solid, set neck', 'Semi-hollow', 'Hollow archtop'] as const;
/** FG.PEDAL values. */
export const FULGUR_PEDALS = ['No pedal', 'Mid overdrive', 'Germanium fuzz'] as const;
/** FG.AMP values — each is a tube circuit from the Electronics Lab. */
export const FULGUR_AMPS = ['American clean', 'British stack', 'British chime', 'Modern high gain', 'Tweed combo', 'Direct (no amp)'] as const;
/** FG.CAB values. */
export const FULGUR_CABS = ['4×12 closed, modern', '4×12 closed, vintage', '2×12 open, alnico', '1×12 open', '4×10 open', '1×15 jazz'] as const;
/** FG.MIC values. */
export const FULGUR_MICS = ['Dynamic', 'Ribbon', 'Condenser', 'Dynamic + ribbon'] as const;

/** Engine defaults (mirror Params::defaults), with the engine switched on and the hall dry. */
export const fulgurDefaults = (): Record<number, number> => ({
  [FG.ENABLE]: 1,
  [FG.PICKUP]: 4,
  [FG.COILS]: 2,
  [FG.BODY]: 1,
  [FG.TONE]: 1,
  [FG.VOLUME]: 1,
  [FG.ATTACK]: 0.6,
  [FG.PICK_POS]: 0.35,
  [FG.PALM]: 0,
  [FG.PINCH]: 0,
  [FG.BUZZ]: 0.2,
  [FG.SUSTAIN]: 0.6,
  [FG.STRINGS]: 0.75,
  [FG.FINGERS]: 0,
  [FG.VIBRATO]: 0.5,
  [FG.DEAD]: 0,
  [FG.PEDAL]: 0,
  [FG.PEDAL_DRIVE]: 0.5,
  [FG.PEDAL_LEVEL]: 0.6,
  [FG.AMP]: 1,
  [FG.GAIN]: 0.6,
  [FG.BASS]: 0.5,
  [FG.MID]: 0.5,
  [FG.TREBLE]: 0.5,
  [FG.PRESENCE]: 0.5,
  [FG.MASTER]: 0.75,
  [FG.CUT]: 0.3,
  [FG.GATE]: 0,
  [FG.CAB]: 0,
  [FG.MIC]: 0,
  [FG.MIC_POS]: 0.3,
  [FG.ROOM]: 0.2,
  [FG.DOUBLE]: 0,
  [FG.WIDTH]: 0.8,
  [FG.OUTPUT]: 0.7,
  [FG.LOW_CUT]: 0.25,
  [FG.HIGH_CUT]: 0.15,
  [RV.SIZE]: 0.35,
  [RV.DECAY]: 0.3,
  [RV.DIFFUSION]: 0.6,
  [RV.SHIMMER]: 0,
  [RV.BLUR]: 0.2,
  [RV.MIX]: 0,
});

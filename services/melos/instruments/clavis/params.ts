// CLAVIS parameter IDs — TypeScript mirror of CLAVIS_BASE (2600..2699) in
// rust/plajah-audio/src/params.rs.

export const CLAVIS_BASE = 2600;

export const CL_OFF = {
  ENABLE: 0,
  ENGINE: 1,
  MODEL: 2,
  HAMMER: 3,
  BRIGHTNESS: 4,
  DECAY: 5,
  BODY: 6,
  LID: 7,
  UNISON: 8,
  INHARM: 9,
  SYMPATHETIC: 10,
  PEDAL: 11,
  DUPLEX: 12,
  KEY_NOISE: 13,
  AGE: 14,
  VEL_SENS: 15,
  WIDTH: 16,
  DRAW_16: 17,
  DRAW_513: 18,
  DRAW_8: 19,
  DRAW_4: 20,
  DRAW_223: 21,
  DRAW_2: 22,
  DRAW_135: 23,
  DRAW_113: 24,
  DRAW_1: 25,
  PERC: 26,
  PERC_FAST: 27,
  VIBRATO: 28,
  DRIVE: 29,
  ROTARY_ON: 30,
  ROTARY_FAST: 31,
  ROTARY_MIX: 32,
  SWELL: 33,
} as const;

export const CL = {
  ENABLE: CLAVIS_BASE + CL_OFF.ENABLE,
  ENGINE: CLAVIS_BASE + CL_OFF.ENGINE,
  MODEL: CLAVIS_BASE + CL_OFF.MODEL,
  HAMMER: CLAVIS_BASE + CL_OFF.HAMMER,
  BRIGHTNESS: CLAVIS_BASE + CL_OFF.BRIGHTNESS,
  DECAY: CLAVIS_BASE + CL_OFF.DECAY,
  BODY: CLAVIS_BASE + CL_OFF.BODY,
  LID: CLAVIS_BASE + CL_OFF.LID,
  UNISON: CLAVIS_BASE + CL_OFF.UNISON,
  INHARM: CLAVIS_BASE + CL_OFF.INHARM,
  SYMPATHETIC: CLAVIS_BASE + CL_OFF.SYMPATHETIC,
  PEDAL: CLAVIS_BASE + CL_OFF.PEDAL,
  DUPLEX: CLAVIS_BASE + CL_OFF.DUPLEX,
  KEY_NOISE: CLAVIS_BASE + CL_OFF.KEY_NOISE,
  AGE: CLAVIS_BASE + CL_OFF.AGE,
  VEL_SENS: CLAVIS_BASE + CL_OFF.VEL_SENS,
  WIDTH: CLAVIS_BASE + CL_OFF.WIDTH,
  DRAW_16: CLAVIS_BASE + CL_OFF.DRAW_16,
  DRAW_513: CLAVIS_BASE + CL_OFF.DRAW_513,
  DRAW_8: CLAVIS_BASE + CL_OFF.DRAW_8,
  DRAW_4: CLAVIS_BASE + CL_OFF.DRAW_4,
  DRAW_223: CLAVIS_BASE + CL_OFF.DRAW_223,
  DRAW_2: CLAVIS_BASE + CL_OFF.DRAW_2,
  DRAW_135: CLAVIS_BASE + CL_OFF.DRAW_135,
  DRAW_113: CLAVIS_BASE + CL_OFF.DRAW_113,
  DRAW_1: CLAVIS_BASE + CL_OFF.DRAW_1,
  PERC: CLAVIS_BASE + CL_OFF.PERC,
  PERC_FAST: CLAVIS_BASE + CL_OFF.PERC_FAST,
  VIBRATO: CLAVIS_BASE + CL_OFF.VIBRATO,
  DRIVE: CLAVIS_BASE + CL_OFF.DRIVE,
  ROTARY_ON: CLAVIS_BASE + CL_OFF.ROTARY_ON,
  ROTARY_FAST: CLAVIS_BASE + CL_OFF.ROTARY_FAST,
  ROTARY_MIX: CLAVIS_BASE + CL_OFF.ROTARY_MIX,
  SWELL: CLAVIS_BASE + CL_OFF.SWELL,
} as const;

/** Shared engine Veil reverb parameters (VEIL_BASE = 1200). */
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

export const CLAVIS_ENGINES = [
  'Acoustic Pianos & Clavier',
  'Pipe Organs',
  'Tonewheel & Combo Organs',
] as const;

export const CLAVIS_PIANO_MODELS = [
  '1926 Concert Grand D (9-ft)',
  'Bösendorfer Imperial 290',
  'Fazioli F308 Concert Grand',
  'Blüthner Aliquot Salon Grand',
  '1790 Viennese Fortepiano',
  '1840 Érard Romantic Grand',
  'Intimate Felt Upright',
  'Flemish Double Harpsichord',
  'Orchestral Celesta',
] as const;

export const CLAVIS_PIPE_MODELS = [
  'Cathedral Grand Tutti',
  'Leipzig Bach Positive',
  "Principal Chorale 8'+4'+2'",
  'Cavaillé-Coll Swell & Céleste',
  "Gothic 16' Pedal & Posaune",
  "Flute 8' & French Cornet V",
] as const;

export const CLAVIS_ORGAN_MODELS = [
  'Hammond B3 Jazz (888 + Perc)',
  'Hammond B3 Gospel Full',
  'Hammond B3 Soul / R&B C3',
  'Hammond B3 Rock Overdrive',
  '1965 Vox Continental',
  '1966 Farfisa Compact',
] as const;

export const CLAVIS_DRAWBAR_IDS = [
  CL.DRAW_16,
  CL.DRAW_513,
  CL.DRAW_8,
  CL.DRAW_4,
  CL.DRAW_223,
  CL.DRAW_2,
  CL.DRAW_135,
  CL.DRAW_113,
  CL.DRAW_1,
] as const;

export const CLAVIS_DRAWBAR_LABELS = [
  "16'",
  "5⅓'",
  "8'",
  "4'",
  "2⅔'",
  "2'",
  "1⅗'",
  "1⅓'",
  "1'",
] as const;

export const CLAVIS_ROTARY_MODES = ['Chorale (Slow)', 'Tremolo (Fast)', 'Brake (Stop)'] as const;

export function clavisModelsForEngine(engine: number): readonly string[] {
  if (engine === 1) return CLAVIS_PIPE_MODELS;
  if (engine === 2) return CLAVIS_ORGAN_MODELS;
  return CLAVIS_PIANO_MODELS;
}

export const clavisDefaults = (): Record<number, number> => ({
  [CL.ENABLE]: 1,
  [CL.ENGINE]: 0,
  [CL.MODEL]: 0,
  [CL.HAMMER]: 0.54,
  [CL.BRIGHTNESS]: 0.56,
  [CL.DECAY]: 0.62,
  [CL.BODY]: 0.72,
  [CL.LID]: 0.85,
  [CL.UNISON]: 0.34,
  [CL.INHARM]: 0.42,
  [CL.SYMPATHETIC]: 0.52,
  [CL.PEDAL]: 0,
  [CL.DUPLEX]: 0.38,
  [CL.KEY_NOISE]: 0.22,
  [CL.AGE]: 0.24,
  [CL.VEL_SENS]: 0.86,
  [CL.WIDTH]: 0.64,
  [CL.DRAW_16]: 0.85,
  [CL.DRAW_513]: 0.55,
  [CL.DRAW_8]: 0.90,
  [CL.DRAW_4]: 0.55,
  [CL.DRAW_223]: 0.25,
  [CL.DRAW_2]: 0.35,
  [CL.DRAW_135]: 0.12,
  [CL.DRAW_113]: 0.15,
  [CL.DRAW_1]: 0.22,
  [CL.PERC]: 1,
  [CL.PERC_FAST]: 1,
  [CL.VIBRATO]: 0.18,
  [CL.DRIVE]: 0.14,
  [CL.ROTARY_ON]: 1,
  [CL.ROTARY_FAST]: 0,
  [CL.ROTARY_MIX]: 0.82,
  [CL.SWELL]: 0.85,
  [RV.SIZE]: 0.62,
  [RV.DECAY]: 0.48,
  [RV.DIFFUSION]: 0.78,
  [RV.SHIMMER]: 0,
  [RV.BLUR]: 0.36,
  [RV.MIX]: 0.18,
});

// KLASMA parameter IDs — TypeScript mirror of KLASMA_BASE (3300..3399) in
// rust/plajah-audio/src/params.rs (defaults mirror `klasma_defaults` in klasma.rs).

export const KLASMA_BASE = 3300;

export const KL_OFF = {
  ENABLE: 0, ENGINE: 1, WT_POS: 2, WT_BANK: 3, FM_RATIO: 4, FM_INDEX: 5, FM_FEEDBACK: 6, DETUNE: 7, UNISON: 8, WIDTH: 9,
  VOWEL: 10, FOLD: 11, SUB: 12, SUB_OCT: 13, NOISE: 14, FILTER_TYPE: 15, CUTOFF: 16, RES: 17, FILTER_DRIVE: 18, FENV_AMT: 19,
  AMP_A: 20, AMP_D: 21, AMP_S: 22, AMP_R: 23, FENV_A: 24, FENV_D: 25, FENV_S: 26, FENV_R: 27, PENV_AMT: 28, PENV_TIME: 29,
  WOB_RATE: 30, WOB_SYNC: 31, WOB_SHAPE: 32, WOB_DEPTH: 33, WOB_DEST: 34, WOB_STEP0: 35, WOB_STEPS: 43, WOB_SMOOTH: 44,
  DIST_TYPE: 45, DIST_DRIVE: 46, DIST_MIX: 47, GLIDE: 48, MONO: 49, LEVEL: 50, FX_MODE: 51, FX_TIME: 52, PHASER: 53, DRIFT: 54,
  COMB: 55, COMB_RATIO: 56, CHORD: 57, VEL_SENS: 58, WOB_RETRIG: 59, OTT_DEPTH: 60, OTT_TIME: 61, OTT_UP: 62, OTT_DOWN: 63,
  OTT_GAIN: 64, OTT_XLO: 65, OTT_XHI: 66, STEREO_MODE: 67, STEREO_AMT: 68, BASS_MONO: 69, BUS_DRIVE: 70, BUS_CLIP: 71,
  ARP_RATE: 72, ARP_MODE: 73, ARP_OCT: 74, ARP_GATE: 75, AIR: 76, SHIMMER: 77, GLITCH: 78, GLITCH_RATE: 79,
} as const;

export type KlKey = keyof typeof KL_OFF;
export const KL = Object.fromEntries(Object.entries(KL_OFF).map(([k, v]) => [k, KLASMA_BASE + v])) as { [K in KlKey]: number };

/** Engine reverb (the shared Veil), used for the Space macro. */
export const KL_RV = { SIZE: 1200, DECAY: 1201, DIFFUSION: 1202, MIX: 1207 } as const;

export const KLASMA_ENGINES = ['Wavetable', 'FM', 'Reese', 'Neuro', 'Vowel', 'Stab', 'Ear-candy FX', 'Sub / 808'] as const;
export const KLASMA_BANKS = ['Analog', 'Growl', 'Metal', 'Digital', 'Vocal', 'Harsh'] as const;
export const KLASMA_FILTERS = ['LP 24', 'LP 12', 'Band-pass', 'High-pass', 'Notch', 'Off'] as const;
export const KLASMA_WOB_SHAPES = ['Sine', 'Triangle', 'Saw down', 'Saw up', 'Square', 'Sample & hold', 'Smooth random', 'Steps', 'Wub'] as const;
export const KLASMA_DISTS = ['Soft', 'Hard', 'Fold', 'Crush', 'Rectify', 'Tube'] as const;
export const KLASMA_FX_MODES = ['Riser', 'Downlifter', 'Impact', 'Sweep', 'Laser', 'Reverse swell', 'Drop', 'Siren', 'Chirp', 'Data bleeps', 'Zap', 'Glitter'] as const;
export const KLASMA_ARP_MODES = ['Up', 'Down', 'Up–down', 'Random'] as const;
/** Arp and glitch rates, in steps per beat. */
export const ARP_RATES = { Off: 0, '1/8': 2, '1/8T': 3, '1/16': 4, '1/16T': 6, '1/32': 8 } as const;
export const GLITCH_RATES = { '1/8': 2, '1/16': 4, '1/32': 8 } as const;
export const KLASMA_CHORDS = ['Single', 'Octave', 'Fifth', 'Minor', 'Major', 'Minor 7', 'Sus 4', 'Minor 9'] as const;
export const KLASMA_STEREO = ['Off', 'Haas', 'Mid / side', 'Dimension'] as const;

/** Wobble destinations (bit flags for KL.WOB_DEST). */
export const WOB = { CUTOFF: 1, WT_POS: 2, FM: 4, VOWEL: 8, FOLD: 16, AMP: 32, PITCH: 64, COMB: 128 } as const;

/** Tempo-synced wobble rates, in cycles per beat. */
export const WOB_RATES = { '1/1': 0.25, '1/2': 0.5, '1/4': 1, '1/4T': 1.5, '1/8': 2, '1/8T': 3, '1/16': 4, '1/16T': 6, '1/32': 8 } as const;

export const klasmaDefaults = (): Record<number, number> => ({
  [KL.ENABLE]: 1, [KL.ENGINE]: 0, [KL.WT_POS]: 0.66, [KL.WT_BANK]: 0, [KL.FM_RATIO]: 1, [KL.FM_INDEX]: 0, [KL.FM_FEEDBACK]: 0,
  [KL.DETUNE]: 0.2, [KL.UNISON]: 1, [KL.WIDTH]: 0.5, [KL.VOWEL]: 0, [KL.FOLD]: 0, [KL.SUB]: 0.4, [KL.SUB_OCT]: 0, [KL.NOISE]: 0,
  [KL.FILTER_TYPE]: 0, [KL.CUTOFF]: 0.75, [KL.RES]: 0.2, [KL.FILTER_DRIVE]: 0.2, [KL.FENV_AMT]: 0,
  [KL.AMP_A]: 0.003, [KL.AMP_D]: 0.3, [KL.AMP_S]: 1, [KL.AMP_R]: 0.12, [KL.FENV_A]: 0.003, [KL.FENV_D]: 0.25, [KL.FENV_S]: 0, [KL.FENV_R]: 0.2,
  [KL.PENV_AMT]: 0, [KL.PENV_TIME]: 0.05, [KL.WOB_RATE]: 2, [KL.WOB_SYNC]: 1, [KL.WOB_SHAPE]: 0, [KL.WOB_DEPTH]: 0, [KL.WOB_DEST]: WOB.CUTOFF,
  [KL.WOB_STEP0]: 1, [KL.WOB_STEP0 + 1]: 0.2, [KL.WOB_STEP0 + 2]: 0.7, [KL.WOB_STEP0 + 3]: 0, [KL.WOB_STEP0 + 4]: 1, [KL.WOB_STEP0 + 5]: 0.5,
  [KL.WOB_STEP0 + 6]: 0.3, [KL.WOB_STEP0 + 7]: 0.8, [KL.WOB_STEPS]: 8, [KL.WOB_SMOOTH]: 0.1,
  [KL.DIST_TYPE]: 0, [KL.DIST_DRIVE]: 0, [KL.DIST_MIX]: 1, [KL.GLIDE]: 0, [KL.MONO]: 0, [KL.LEVEL]: 0.8, [KL.FX_MODE]: 0, [KL.FX_TIME]: 2,
  [KL.PHASER]: 0, [KL.DRIFT]: 0, [KL.COMB]: 0, [KL.COMB_RATIO]: 1, [KL.CHORD]: 0, [KL.VEL_SENS]: 0.3, [KL.WOB_RETRIG]: 1,
  [KL.OTT_DEPTH]: 0, [KL.OTT_TIME]: 0.5, [KL.OTT_UP]: 1, [KL.OTT_DOWN]: 1, [KL.OTT_GAIN]: 0, [KL.OTT_XLO]: 120, [KL.OTT_XHI]: 2500,
  [KL.STEREO_MODE]: 0, [KL.STEREO_AMT]: 0, [KL.BASS_MONO]: 120, [KL.BUS_DRIVE]: 0, [KL.BUS_CLIP]: 1,
  [KL.ARP_RATE]: 0, [KL.ARP_MODE]: 0, [KL.ARP_OCT]: 1, [KL.ARP_GATE]: 0.5, [KL.AIR]: 0, [KL.SHIMMER]: 0, [KL.GLITCH]: 0, [KL.GLITCH_RATE]: 4,
  [KL_RV.SIZE]: 0.4, [KL_RV.DECAY]: 0.35, [KL_RV.DIFFUSION]: 0.7, [KL_RV.MIX]: 0,
});

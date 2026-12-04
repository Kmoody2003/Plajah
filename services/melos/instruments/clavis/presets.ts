import { CL, RV, clavisDefaults } from './params';

export type ClavisCategory = 'grand' | 'historical' | 'upright' | 'pipe' | 'organ' | 'combo';

export const CLAVIS_CATEGORY_ORDER: ClavisCategory[] = [
  'grand',
  'historical',
  'upright',
  'pipe',
  'organ',
  'combo',
];

export const CLAVIS_CATEGORY_LABELS: Record<ClavisCategory, string> = {
  grand: 'Concert Grands',
  historical: 'Historical Clavier',
  upright: 'Felt & Studio',
  pipe: 'Pipe Organs',
  organ: 'Tonewheel Organs (B3)',
  combo: 'Vintage Combo Organs',
};

export type ClavisMacro = 'hammer' | 'brightness' | 'body' | 'character' | 'rotary' | 'space';

export const CLAVIS_MACRO_ORDER: ClavisMacro[] = [
  'hammer',
  'brightness',
  'body',
  'character',
  'rotary',
  'space',
];

export const CLAVIS_MACRO_LABELS: Record<ClavisMacro, string> = {
  hammer: 'Hammer / Chiff',
  brightness: 'Lid / Brilliance',
  body: 'Soundboard / Wind',
  character: 'Sympathetic / Drive',
  rotary: 'Duplex / Leslie',
  space: 'Hall Space',
};

export interface ClavisPreset {
  id: string;
  name: string;
  category: ClavisCategory;
  description: string;
  params: Record<number, number>;
  macros: Record<ClavisMacro, number>;
}

const mk = (
  id: string,
  name: string,
  category: ClavisCategory,
  description: string,
  overrides: Record<number, number>,
  macros?: Partial<Record<ClavisMacro, number>>,
): ClavisPreset => ({
  id,
  name,
  category,
  description,
  params: { ...clavisDefaults(), ...overrides },
  macros: {
    hammer: 0.5,
    brightness: 0.5,
    body: 0.5,
    character: 0.5,
    rotary: 0.5,
    space: overrides[RV.MIX] ?? 0.22,
    ...macros,
  },
});

export function expandClavisMacros(
  base: Record<number, number>,
  m: Record<ClavisMacro, number>,
): Record<number, number> {
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const out = { ...clavisDefaults(), ...base };
  const eng = Math.round(out[CL.ENGINE] ?? 0);

  const dHammer = (m.hammer - 0.5) * 0.6;
  const dBright = (m.brightness - 0.5) * 0.6;
  const dBody = (m.body - 0.5) * 0.6;
  const dChar = (m.character - 0.5) * 0.6;
  const dRot = (m.rotary - 0.5) * 0.6;

  out[CL.HAMMER] = clamp((out[CL.HAMMER] ?? 0.54) + dHammer);
  out[CL.BRIGHTNESS] = clamp((out[CL.BRIGHTNESS] ?? 0.56) + dBright);
  out[CL.LID] = clamp((out[CL.LID] ?? 0.82) + dBright * 0.5);
  out[CL.BODY] = clamp((out[CL.BODY] ?? 0.72) + dBody);

  if (eng === 0) {
    out[CL.SYMPATHETIC] = clamp((out[CL.SYMPATHETIC] ?? 0.5) + dChar);
    out[CL.DUPLEX] = clamp((out[CL.DUPLEX] ?? 0.38) + dRot);
  } else if (eng === 1) {
    out[CL.SWELL] = clamp((out[CL.SWELL] ?? 0.85) + dBright * 0.45);
    out[CL.PERC] = clamp((out[CL.PERC] ?? 0.35) + dChar * 0.65);
    out[CL.UNISON] = clamp((out[CL.UNISON] ?? 0.32) + dRot * 0.6);
  } else {
    out[CL.DRIVE] = clamp((out[CL.DRIVE] ?? 0.2) + dChar);
    out[CL.ROTARY_MIX] = clamp((out[CL.ROTARY_MIX] ?? 0.82) + dRot);
  }

  out[RV.MIX] = clamp(m.space, 0, 0.85);
  return out;
}

export const CLAVIS_PRESETS: ClavisPreset[] = [
  // ── Concert & Salon Grands ──
  mk(
    'concert-grand-d',
    '1926 Concert Grand D',
    'grand',
    '9-foot Hamburg/New York Steinway concert grand with Stulov felt-hammer physics, Sitka spruce soundboard convolution, duplex aliquot glow & 12-pitch sympathetic harp.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 0,
      [CL.HAMMER]: 0.54, [CL.BRIGHTNESS]: 0.58, [CL.DECAY]: 0.72,
      [CL.BODY]: 0.76, [CL.LID]: 0.88, [CL.UNISON]: 0.34, [CL.INHARM]: 0.40,
      [CL.SYMPATHETIC]: 0.58, [CL.DUPLEX]: 0.44, [CL.KEY_NOISE]: 0.22,
      [CL.AGE]: 0.22, [CL.WIDTH]: 0.68, [RV.SIZE]: 0.66, [RV.DECAY]: 0.52, [RV.MIX]: 0.22,
    },
  ),
  mk(
    'bosendorfer-imperial',
    'Bösendorfer Imperial 290',
    'grand',
    'Monumental Viennese spruce concert grand with deep velvet bass authority, dark romantic warmth, and singing resonant sustain.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 1,
      [CL.HAMMER]: 0.44, [CL.BRIGHTNESS]: 0.46, [CL.DECAY]: 0.82,
      [CL.BODY]: 0.86, [CL.LID]: 0.82, [CL.UNISON]: 0.30, [CL.INHARM]: 0.34,
      [CL.SYMPATHETIC]: 0.68, [CL.DUPLEX]: 0.36, [CL.KEY_NOISE]: 0.20,
      [CL.AGE]: 0.32, [CL.WIDTH]: 0.72, [RV.SIZE]: 0.72, [RV.DECAY]: 0.58, [RV.MIX]: 0.25,
    },
  ),
  mk(
    'fazioli-f308',
    'Fazioli F308 Italian Grand',
    'grand',
    'Val di Fiemme red-spruce 10-foot concert grand — luminous clarity, shimmering singing treble, and effortless virtuoso articulation.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 2,
      [CL.HAMMER]: 0.66, [CL.BRIGHTNESS]: 0.72, [CL.DECAY]: 0.76,
      [CL.BODY]: 0.70, [CL.LID]: 0.96, [CL.UNISON]: 0.24, [CL.INHARM]: 0.36,
      [CL.SYMPATHETIC]: 0.54, [CL.DUPLEX]: 0.56, [CL.KEY_NOISE]: 0.18,
      [CL.AGE]: 0.12, [CL.WIDTH]: 0.70, [RV.SIZE]: 0.64, [RV.DECAY]: 0.48, [RV.MIX]: 0.20,
    },
  ),
  mk(
    'bluthner-aliquot',
    'Blüthner Aliquot Salon',
    'grand',
    'Leipzig golden-age grand with sympathetic 4th octave aliquot strings adding poetic halo shimmer to every lyrical phrase.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 3,
      [CL.HAMMER]: 0.48, [CL.BRIGHTNESS]: 0.54, [CL.DECAY]: 0.74,
      [CL.BODY]: 0.78, [CL.LID]: 0.78, [CL.UNISON]: 0.38, [CL.INHARM]: 0.40,
      [CL.SYMPATHETIC]: 0.66, [CL.DUPLEX]: 0.78, [CL.KEY_NOISE]: 0.24,
      [CL.AGE]: 0.36, [CL.WIDTH]: 0.64, [RV.SIZE]: 0.58, [RV.DECAY]: 0.50, [RV.MIX]: 0.24,
    },
  ),
  mk(
    'erard-chopin-salon',
    '1840 Érard Romantic Grand',
    'grand',
    'Parisian straight-strung Romantic grand tailored for Chopin Nocturnes, Ballades, and intimate singing legato.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 5,
      [CL.HAMMER]: 0.46, [CL.BRIGHTNESS]: 0.52, [CL.DECAY]: 0.64,
      [CL.BODY]: 0.74, [CL.LID]: 0.72, [CL.UNISON]: 0.42, [CL.INHARM]: 0.46,
      [CL.SYMPATHETIC]: 0.60, [CL.DUPLEX]: 0.32, [CL.KEY_NOISE]: 0.28,
      [CL.AGE]: 0.45, [CL.WIDTH]: 0.58, [RV.SIZE]: 0.54, [RV.DECAY]: 0.44, [RV.MIX]: 0.24,
    },
  ),

  // ── Historical Clavier ──
  mk(
    'viennese-fortepiano',
    '1790 Viennese Fortepiano',
    'historical',
    'Anton Walter leather-hammer classical fortepiano — transparent Mozart/Beethoven voice separation and crisp woody articulation.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 4,
      [CL.HAMMER]: 0.62, [CL.BRIGHTNESS]: 0.64, [CL.DECAY]: 0.46,
      [CL.BODY]: 0.64, [CL.LID]: 0.80, [CL.UNISON]: 0.44, [CL.INHARM]: 0.30,
      [CL.SYMPATHETIC]: 0.38, [CL.DUPLEX]: 0.16, [CL.KEY_NOISE]: 0.34,
      [CL.AGE]: 0.48, [CL.WIDTH]: 0.56, [RV.SIZE]: 0.48, [RV.DECAY]: 0.38, [RV.MIX]: 0.20,
    },
  ),
  mk(
    'flemish-harpsichord',
    'Flemish Double Harpsichord',
    'historical',
    "Ruckers-style Baroque harpsichord with crow-quill pluck physics, coupled 8'+4' octave choirs, and crisp woody jack release.",
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 7,
      [CL.HAMMER]: 0.76, [CL.BRIGHTNESS]: 0.78, [CL.DECAY]: 0.42,
      [CL.BODY]: 0.66, [CL.LID]: 0.90, [CL.UNISON]: 0.36, [CL.INHARM]: 0.28,
      [CL.SYMPATHETIC]: 0.26, [CL.DUPLEX]: 0.10, [CL.KEY_NOISE]: 0.42,
      [CL.AGE]: 0.35, [CL.WIDTH]: 0.58, [RV.SIZE]: 0.56, [RV.DECAY]: 0.44, [RV.MIX]: 0.22,
    },
  ),
  mk(
    'orchestral-celesta',
    'Parisian Orchestral Celesta',
    'historical',
    'Mustel felt-struck steel bar modes over individual birch resonator boxes — silvery Tchaikovsky & Debussy sparkle.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 8,
      [CL.HAMMER]: 0.48, [CL.BRIGHTNESS]: 0.68, [CL.DECAY]: 0.66,
      [CL.BODY]: 0.52, [CL.LID]: 0.86, [CL.UNISON]: 0.18, [CL.INHARM]: 0.20,
      [CL.SYMPATHETIC]: 0.24, [CL.DUPLEX]: 0.12, [CL.KEY_NOISE]: 0.26,
      [CL.AGE]: 0.20, [CL.WIDTH]: 0.54, [RV.SIZE]: 0.70, [RV.DECAY]: 0.56, [RV.MIX]: 0.32,
    },
  ),

  // ── Felt & Studio Uprights ──
  mk(
    'nordic-felt-upright',
    'Reykjavik Felt Upright',
    'upright',
    'Intimate studio upright with thick wool muffler strip between hammers and strings — velvety soft attack, close keybed thump & warm cinema bloom.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 6,
      [CL.HAMMER]: 0.22, [CL.BRIGHTNESS]: 0.28, [CL.DECAY]: 0.62,
      [CL.BODY]: 0.82, [CL.LID]: 0.46, [CL.UNISON]: 0.46, [CL.INHARM]: 0.58,
      [CL.SYMPATHETIC]: 0.56, [CL.DUPLEX]: 0.14, [CL.KEY_NOISE]: 0.52,
      [CL.AGE]: 0.56, [CL.WIDTH]: 0.52, [RV.SIZE]: 0.58, [RV.DECAY]: 0.54, [RV.MIX]: 0.28,
    },
  ),
  mk(
    'jazz-club-grand',
    'Midnight Jazz Club Grand',
    'upright',
    'Half-stick Steinway grand voiced warm and woody for smoky chord voicings, Bill Evans balladry & trio comping.',
    {
      [CL.ENGINE]: 0, [CL.MODEL]: 0,
      [CL.HAMMER]: 0.46, [CL.BRIGHTNESS]: 0.48, [CL.DECAY]: 0.64,
      [CL.BODY]: 0.78, [CL.LID]: 0.58, [CL.UNISON]: 0.44, [CL.INHARM]: 0.42,
      [CL.SYMPATHETIC]: 0.52, [CL.DUPLEX]: 0.28, [CL.KEY_NOISE]: 0.30,
      [CL.AGE]: 0.44, [CL.WIDTH]: 0.60, [RV.SIZE]: 0.42, [RV.DECAY]: 0.34, [RV.MIX]: 0.16,
    },
  ),

  // ── Cathedral & Baroque Pipe Organs ──
  mk(
    'cathedral-grand-tutti',
    'Cathedral Grand Tutti',
    'pipe',
    "Monumental European cathedral pipe organ: full 16'–1' Principal & Mixture IV chorus, brassy 8' Posaune reed, C/C♯ stereo facade & windchest chiff.",
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 0,
      [CL.HAMMER]: 0.46, [CL.BRIGHTNESS]: 0.76, [CL.DECAY]: 0.64,
      [CL.BODY]: 0.82, [CL.LID]: 0.90, [CL.UNISON]: 0.38, [CL.KEY_NOISE]: 0.36,
      [CL.AGE]: 0.34, [CL.WIDTH]: 0.88, [CL.SWELL]: 0.92,
      [CL.DRAW_16]: 0.88, [CL.DRAW_513]: 0.48, [CL.DRAW_8]: 1.0,
      [CL.DRAW_4]: 0.84, [CL.DRAW_223]: 0.54, [CL.DRAW_2]: 0.72,
      [CL.DRAW_135]: 0.42, [CL.DRAW_113]: 0.56, [CL.DRAW_1]: 0.64,
      [CL.PERC]: 0.58, [CL.PERC_FAST]: 0.42, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.0, [CL.DRIVE]: 0.06,
      [RV.SIZE]: 0.92, [RV.DECAY]: 0.82, [RV.DIFFUSION]: 0.86, [RV.MIX]: 0.42,
    },
  ),
  mk(
    'bach-leipzig-positive',
    'Leipzig Bach Positive',
    'pipe',
    'Articulate North-German Baroque tracker organ with lively edge-tone chiff, crisp Principal 8′+4′+2′ & Baroque Larigot shimmer for fugues.',
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 1,
      [CL.HAMMER]: 0.68, [CL.BRIGHTNESS]: 0.80, [CL.DECAY]: 0.38,
      [CL.BODY]: 0.64, [CL.LID]: 0.86, [CL.UNISON]: 0.24, [CL.KEY_NOISE]: 0.52,
      [CL.AGE]: 0.40, [CL.WIDTH]: 0.76, [CL.SWELL]: 0.88,
      [CL.DRAW_16]: 0.22, [CL.DRAW_513]: 0.18, [CL.DRAW_8]: 0.92,
      [CL.DRAW_4]: 0.78, [CL.DRAW_223]: 0.48, [CL.DRAW_2]: 0.68,
      [CL.DRAW_135]: 0.25, [CL.DRAW_113]: 0.52, [CL.DRAW_1]: 0.44,
      [CL.PERC]: 0.14, [CL.PERC_FAST]: 0.30, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.0, [CL.DRIVE]: 0.0,
      [RV.SIZE]: 0.78, [RV.DECAY]: 0.64, [RV.MIX]: 0.34,
    },
  ),
  mk(
    'principal-chorale',
    "Principal Chorale 8'+4'+2'",
    'pipe',
    'Noble, balanced church Diapason plenum for hymn harmonies, sacred choral accompaniment, and warm contrapuntal lines.',
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 2,
      [CL.HAMMER]: 0.38, [CL.BRIGHTNESS]: 0.62, [CL.DECAY]: 0.52,
      [CL.BODY]: 0.74, [CL.LID]: 0.78, [CL.UNISON]: 0.28, [CL.KEY_NOISE]: 0.28,
      [CL.AGE]: 0.28, [CL.WIDTH]: 0.78, [CL.SWELL]: 0.82,
      [CL.DRAW_16]: 0.52, [CL.DRAW_513]: 0.20, [CL.DRAW_8]: 0.96,
      [CL.DRAW_4]: 0.72, [CL.DRAW_223]: 0.22, [CL.DRAW_2]: 0.52,
      [CL.DRAW_135]: 0.10, [CL.DRAW_113]: 0.18, [CL.DRAW_1]: 0.14,
      [CL.PERC]: 0.08, [CL.PERC_FAST]: 0.24, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.0, [CL.DRIVE]: 0.0,
      [RV.SIZE]: 0.82, [RV.DECAY]: 0.70, [RV.MIX]: 0.36,
    },
  ),
  mk(
    'cavaille-coll-celeste',
    'Cavaillé-Coll Voix Céleste',
    'pipe',
    'Lush French Romantic symphonic swell organ with gently beating Voix Céleste string pipes and closed-shutter velvet warmth.',
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 3,
      [CL.HAMMER]: 0.24, [CL.BRIGHTNESS]: 0.44, [CL.DECAY]: 0.76,
      [CL.BODY]: 0.80, [CL.LID]: 0.54, [CL.UNISON]: 0.76, [CL.KEY_NOISE]: 0.16,
      [CL.AGE]: 0.30, [CL.WIDTH]: 0.84, [CL.SWELL]: 0.66,
      [CL.DRAW_16]: 0.62, [CL.DRAW_513]: 0.14, [CL.DRAW_8]: 0.95,
      [CL.DRAW_4]: 0.46, [CL.DRAW_223]: 0.10, [CL.DRAW_2]: 0.18,
      [CL.DRAW_135]: 0.0, [CL.DRAW_113]: 0.0, [CL.DRAW_1]: 0.0,
      [CL.PERC]: 0.04, [CL.PERC_FAST]: 0.20, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.08, [CL.DRIVE]: 0.0,
      [RV.SIZE]: 0.90, [RV.DECAY]: 0.80, [RV.MIX]: 0.44,
    },
  ),
  mk(
    'gothic-posaune-reed',
    "Gothic 16' Pedal & Posaune",
    'pipe',
    "Thunderous 16' Subbass Bourdon and fiery 8' Posaune cathedral reed for dramatic toccatas, Gothic cinema, and dark bass pedals.",
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 4,
      [CL.HAMMER]: 0.42, [CL.BRIGHTNESS]: 0.72, [CL.DECAY]: 0.68,
      [CL.BODY]: 0.88, [CL.LID]: 0.88, [CL.UNISON]: 0.34, [CL.KEY_NOISE]: 0.32,
      [CL.AGE]: 0.44, [CL.WIDTH]: 0.82, [CL.SWELL]: 0.92,
      [CL.DRAW_16]: 1.0, [CL.DRAW_513]: 0.52, [CL.DRAW_8]: 0.90,
      [CL.DRAW_4]: 0.66, [CL.DRAW_223]: 0.38, [CL.DRAW_2]: 0.48,
      [CL.DRAW_135]: 0.28, [CL.DRAW_113]: 0.34, [CL.DRAW_1]: 0.36,
      [CL.PERC]: 0.88, [CL.PERC_FAST]: 0.56, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.0, [CL.DRIVE]: 0.14,
      [RV.SIZE]: 0.94, [RV.DECAY]: 0.84, [RV.MIX]: 0.40,
    },
  ),
  mk(
    'french-cornet-flute',
    "Flute 8' & French Cornet V",
    'pipe',
    'Silky hollow Stopped Flute 8′ crowned by the classic 5-rank French Cornet solo registration for Baroque melodies.',
    {
      [CL.ENGINE]: 1, [CL.MODEL]: 5,
      [CL.HAMMER]: 0.58, [CL.BRIGHTNESS]: 0.66, [CL.DECAY]: 0.42,
      [CL.BODY]: 0.62, [CL.LID]: 0.76, [CL.UNISON]: 0.20, [CL.KEY_NOISE]: 0.42,
      [CL.AGE]: 0.30, [CL.WIDTH]: 0.70, [CL.SWELL]: 0.84,
      [CL.DRAW_16]: 0.10, [CL.DRAW_513]: 0.0, [CL.DRAW_8]: 0.92,
      [CL.DRAW_4]: 0.74, [CL.DRAW_223]: 0.68, [CL.DRAW_2]: 0.62,
      [CL.DRAW_135]: 0.64, [CL.DRAW_113]: 0.12, [CL.DRAW_1]: 0.0,
      [CL.PERC]: 0.0, [CL.PERC_FAST]: 0.22, [CL.ROTARY_ON]: 0, [CL.VIBRATO]: 0.0, [CL.DRIVE]: 0.0,
      [RV.SIZE]: 0.76, [RV.DECAY]: 0.62, [RV.MIX]: 0.32,
    },
  ),

  // ── Hammond B3 / C3 Tonewheel Organs ──
  mk(
    'b3-jazz-888',
    'Hammond B3 Jazz 888 + 3rd',
    'organ',
    'Iconic Jimmy Smith 888000000 tonewheel registration with snappy 3rd-harmonic percussion, 9-busbar key-click, C3 scanner & Leslie 122 Chorale.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 0,
      [CL.HAMMER]: 0.58, [CL.BRIGHTNESS]: 0.62, [CL.DECAY]: 0.24,
      [CL.BODY]: 0.66, [CL.LID]: 0.84, [CL.KEY_NOISE]: 0.54, [CL.AGE]: 0.34,
      [CL.WIDTH]: 0.72, [CL.SWELL]: 0.88,
      [CL.DRAW_16]: 1.0, [CL.DRAW_513]: 1.0, [CL.DRAW_8]: 1.0,
      [CL.DRAW_4]: 0.0, [CL.DRAW_223]: 0.0, [CL.DRAW_2]: 0.0,
      [CL.DRAW_135]: 0.0, [CL.DRAW_113]: 0.0, [CL.DRAW_1]: 0.0,
      [CL.PERC]: 2, [CL.PERC_FAST]: 1, [CL.VIBRATO]: 0.36, [CL.DRIVE]: 0.24,
      [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 0, [CL.ROTARY_MIX]: 0.86,
      [RV.SIZE]: 0.44, [RV.DECAY]: 0.32, [RV.MIX]: 0.14,
    },
  ),
  mk(
    'b3-gospel-full',
    'Hammond B3 Gospel Shout',
    'organ',
    'Glorious full-drawbar church B3 with spinning fast Leslie 122 Tremolo, rich 12AX7 tube warmth, and soaring top-end shimmer.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 1,
      [CL.HAMMER]: 0.62, [CL.BRIGHTNESS]: 0.78, [CL.DECAY]: 0.26,
      [CL.BODY]: 0.74, [CL.LID]: 0.90, [CL.KEY_NOISE]: 0.48, [CL.AGE]: 0.30,
      [CL.WIDTH]: 0.82, [CL.SWELL]: 0.95,
      [CL.DRAW_16]: 1.0, [CL.DRAW_513]: 0.88, [CL.DRAW_8]: 1.0,
      [CL.DRAW_4]: 0.88, [CL.DRAW_223]: 0.72, [CL.DRAW_2]: 0.84,
      [CL.DRAW_135]: 0.62, [CL.DRAW_113]: 0.74, [CL.DRAW_1]: 0.92,
      [CL.PERC]: 0, [CL.PERC_FAST]: 1, [CL.VIBRATO]: 0.44, [CL.DRIVE]: 0.38,
      [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 1, [CL.ROTARY_MIX]: 0.94,
      [RV.SIZE]: 0.68, [RV.DECAY]: 0.56, [RV.MIX]: 0.24,
    },
  ),
  mk(
    'b3-soul-rnb-c3',
    'Hammond C3 Neo-Soul Warmth',
    'organ',
    'Silky slow-Leslie Booker T. & D’Angelo soul pad registration (888400004) with sweet 2nd-harmonic percussion and tube hug.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 2,
      [CL.HAMMER]: 0.42, [CL.BRIGHTNESS]: 0.54, [CL.DECAY]: 0.28,
      [CL.BODY]: 0.70, [CL.LID]: 0.76, [CL.KEY_NOISE]: 0.36, [CL.AGE]: 0.38,
      [CL.WIDTH]: 0.76, [CL.SWELL]: 0.84,
      [CL.DRAW_16]: 1.0, [CL.DRAW_513]: 0.78, [CL.DRAW_8]: 0.94,
      [CL.DRAW_4]: 0.52, [CL.DRAW_223]: 0.14, [CL.DRAW_2]: 0.24,
      [CL.DRAW_135]: 0.0, [CL.DRAW_113]: 0.0, [CL.DRAW_1]: 0.36,
      [CL.PERC]: 1, [CL.PERC_FAST]: 0, [CL.VIBRATO]: 0.48, [CL.DRIVE]: 0.22,
      [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 0, [CL.ROTARY_MIX]: 0.88,
      [RV.SIZE]: 0.52, [RV.DECAY]: 0.42, [RV.MIX]: 0.18,
    },
  ),
  mk(
    'b3-rock-overdrive',
    'Hammond B3 Rock Overdrive',
    'organ',
    'Jon Lord / Deep Purple snarling 12AX7 overdriven tonewheel organ screaming into a fast-spinning Leslie 122.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 3,
      [CL.HAMMER]: 0.72, [CL.BRIGHTNESS]: 0.82, [CL.DECAY]: 0.22,
      [CL.BODY]: 0.72, [CL.LID]: 0.92, [CL.KEY_NOISE]: 0.64, [CL.AGE]: 0.42,
      [CL.WIDTH]: 0.78, [CL.SWELL]: 0.96,
      [CL.DRAW_16]: 1.0, [CL.DRAW_513]: 1.0, [CL.DRAW_8]: 1.0,
      [CL.DRAW_4]: 0.88, [CL.DRAW_223]: 0.64, [CL.DRAW_2]: 0.72,
      [CL.DRAW_135]: 0.38, [CL.DRAW_113]: 0.48, [CL.DRAW_1]: 0.62,
      [CL.PERC]: 2, [CL.PERC_FAST]: 1, [CL.VIBRATO]: 0.22, [CL.DRIVE]: 0.84,
      [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 1, [CL.ROTARY_MIX]: 0.88,
      [RV.SIZE]: 0.46, [RV.DECAY]: 0.36, [RV.MIX]: 0.14,
    },
  ),

  // ── Vintage 1960s Combo Organs ──
  mk(
    'vox-continental-65',
    '1965 Vox Continental',
    'combo',
    'British Invasion transistor combo organ — bright singing drawbar chime for The Doors, Animals, Ska & retro indie hooks.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 4,
      [CL.HAMMER]: 0.52, [CL.BRIGHTNESS]: 0.80, [CL.DECAY]: 0.18,
      [CL.BODY]: 0.52, [CL.LID]: 0.88, [CL.KEY_NOISE]: 0.32, [CL.AGE]: 0.42,
      [CL.WIDTH]: 0.58, [CL.SWELL]: 0.88,
      [CL.DRAW_16]: 0.76, [CL.DRAW_513]: 0.22, [CL.DRAW_8]: 0.96,
      [CL.DRAW_4]: 0.82, [CL.DRAW_223]: 0.34, [CL.DRAW_2]: 0.66,
      [CL.DRAW_135]: 0.24, [CL.DRAW_113]: 0.38, [CL.DRAW_1]: 0.46,
      [CL.PERC]: 0, [CL.PERC_FAST]: 1, [CL.VIBRATO]: 0.56, [CL.DRIVE]: 0.32,
      [CL.ROTARY_ON]: 0, [CL.ROTARY_FAST]: 0, [CL.ROTARY_MIX]: 0.0,
      [RV.SIZE]: 0.48, [RV.DECAY]: 0.42, [RV.MIX]: 0.22,
    },
  ),
  mk(
    'farfisa-compact-66',
    '1966 Farfisa Compact',
    'combo',
    'Italian reedy transistor combo organ with dual formant resonators, multi-tone boost bite, and hypnotic psychedelic vibrato.',
    {
      [CL.ENGINE]: 2, [CL.MODEL]: 5,
      [CL.HAMMER]: 0.56, [CL.BRIGHTNESS]: 0.84, [CL.DECAY]: 0.16,
      [CL.BODY]: 0.50, [CL.LID]: 0.90, [CL.KEY_NOISE]: 0.34, [CL.AGE]: 0.46,
      [CL.WIDTH]: 0.56, [CL.SWELL]: 0.90,
      [CL.DRAW_16]: 0.54, [CL.DRAW_513]: 0.18, [CL.DRAW_8]: 0.94,
      [CL.DRAW_4]: 0.88, [CL.DRAW_223]: 0.42, [CL.DRAW_2]: 0.76,
      [CL.DRAW_135]: 0.36, [CL.DRAW_113]: 0.44, [CL.DRAW_1]: 0.52,
      [CL.PERC]: 0, [CL.PERC_FAST]: 1, [CL.VIBRATO]: 0.64, [CL.DRIVE]: 0.42,
      [CL.ROTARY_ON]: 0, [CL.ROTARY_FAST]: 0, [CL.ROTARY_MIX]: 0.0,
      [RV.SIZE]: 0.52, [RV.DECAY]: 0.46, [RV.MIX]: 0.24,
    },
  ),
];

export const DEFAULT_CLAVIS_PRESET = CLAVIS_PRESETS[0]!;

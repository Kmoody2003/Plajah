import { EL, RV, elektraDefaults } from './params';

export type ElektraCategory = 'rhodes' | 'wurlitzer' | 'clavinet' | 'cp70' | 'pianet';

export const ELEKTRA_CATEGORY_ORDER: ElektraCategory[] = [
  'rhodes',
  'wurlitzer',
  'clavinet',
  'cp70',
  'pianet',
];

export const ELEKTRA_CATEGORY_LABELS: Record<ElektraCategory, string> = {
  rhodes: 'Tine EP (Rhodes)',
  wurlitzer: 'Reed EP (Wurlitzer 200A)',
  clavinet: 'Clavinet D6',
  cp70: 'Electric Grand (CP-70/80)',
  pianet: 'Pianet & Vintage Reeds',
};

export type ElektraMacro = 'tine' | 'bark' | 'tremolo' | 'fx' | 'drive' | 'space';

export const ELEKTRA_MACRO_ORDER: ElektraMacro[] = [
  'tine',
  'bark',
  'tremolo',
  'fx',
  'drive',
  'space',
];

export const ELEKTRA_MACRO_LABELS: Record<ElektraMacro, string> = {
  tine: 'Tine / Bell',
  bark: 'Pickup Bark',
  tremolo: 'Autopan / Trem',
  fx: 'Phaser / Wah',
  drive: 'Tube Amp',
  space: 'Studio Space',
};

export interface ElektraPreset {
  id: string;
  name: string;
  category: ElektraCategory;
  description: string;
  params: Record<number, number>;
  macros: Record<ElektraMacro, number>;
}

const mk = (
  id: string,
  name: string,
  category: ElektraCategory,
  description: string,
  overrides: Record<number, number>,
  macros?: Partial<Record<ElektraMacro, number>>,
): ElektraPreset => ({
  id,
  name,
  category,
  description,
  params: { ...elektraDefaults(), ...overrides },
  macros: {
    tine: 0.5,
    bark: 0.5,
    tremolo: overrides[EL.TREM_DEPTH] ?? 0.35,
    fx: Math.max(overrides[EL.PHASER] ?? 0, overrides[EL.WAH] ?? 0, overrides[EL.CHORUS] ?? 0),
    drive: overrides[EL.DRIVE] ?? 0.16,
    space: overrides[RV.MIX] ?? 0.16,
    ...macros,
  },
});

export function expandElektraMacros(
  base: Record<number, number>,
  m: Record<ElektraMacro, number>,
): Record<number, number> {
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const out = { ...elektraDefaults(), ...base };
  const model = Math.round(out[EL.MODEL] ?? 0);

  out[EL.TINE] = clamp((out[EL.TINE] ?? 0.54) + (m.tine - 0.5) * 0.65);
  out[EL.BARK] = clamp((out[EL.BARK] ?? 0.48) + (m.bark - 0.5) * 0.65);
  out[EL.TREM_DEPTH] = clamp(m.tremolo);
  out[EL.DRIVE] = clamp(m.drive);
  out[RV.MIX] = clamp(m.space, 0, 0.85);

  out[elektraFxTarget(base)] = clamp(m.fx);
  return out;
}

/**
 * The effect the FX macro drives: Auto-Wah on the Clavinet, else whichever of Phaser / Chorus is
 * set higher. The macro overwrites that param, so an editor that changes one of the three knobs
 * must also move the macro (see syncElektraFxMacro) or the knob is ignored.
 */
export function elektraFxTarget(base: Record<number, number>): number {
  if (Math.round(base[EL.MODEL] ?? 0) === 2) return EL.WAH;
  return (base[EL.PHASER] ?? 0) >= (base[EL.CHORUS] ?? 0) ? EL.PHASER : EL.CHORUS;
}

/** After a Wah / Phaser / Chorus (or model) edit, point the FX macro at the knob's own value. */
export function syncElektraFxMacro(params: Record<number, number>, macros: Record<ElektraMacro, number>): void {
  const target = elektraFxTarget(params);
  macros.fx = Math.max(0, Math.min(1, params[target] ?? 0));
}

export const ELEKTRA_PRESETS: ElektraPreset[] = [
  // ── Fender Rhodes Tine Electric Pianos ──
  mk(
    'rhodes-73-suitcase',
    "'73 Suitcase 73 Autopan",
    'rhodes',
    'Classic 1973 Suitcase Rhodes with coupled steel tine + aluminum tonebar physics, warm 2nd-harmonic pickup bark & hypnotic stereo autopan.',
    {
      [EL.MODEL]: 0, [EL.PICKUP_MODE]: 1, [EL.CAB]: 1,
      [EL.TINE]: 0.54, [EL.BARK]: 0.52, [EL.HAMMER]: 0.48, [EL.DECAY]: 0.68,
      [EL.BASS]: 0.56, [EL.TREBLE]: 0.56, [EL.TREM_DEPTH]: 0.58, [EL.TREM_RATE]: 0.34, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.18, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.10, [EL.WAH]: 0.0,
      [EL.AGE]: 0.32, [EL.KEY_NOISE]: 0.24, [RV.MIX]: 0.16,
    },
  ),
  mk(
    'rhodes-stage-mk1',
    'Rhodes Stage Mk I Twin',
    'rhodes',
    'Dynamic 1975 Stage 73 pushed through a Fender Twin 2×12 tube combo — silky velvet on soft chords, expressive growling bark on accents.',
    {
      [EL.MODEL]: 0, [EL.PICKUP_MODE]: 0, [EL.CAB]: 2,
      [EL.TINE]: 0.50, [EL.BARK]: 0.66, [EL.HAMMER]: 0.54, [EL.DECAY]: 0.64,
      [EL.BASS]: 0.54, [EL.TREBLE]: 0.60, [EL.TREM_DEPTH]: 0.18, [EL.TREM_RATE]: 0.30, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.30, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.0, [EL.WAH]: 0.0,
      [EL.AGE]: 0.36, [EL.KEY_NOISE]: 0.28, [RV.MIX]: 0.18,
    },
  ),
  mk(
    'rhodes-dyno-neosoul',
    'Dyno-My-Piano Neo-Soul',
    'rhodes',
    'Crystalline modified Dyno-My-Piano bell chime with lush vintage BBD stereo chorus for R&B, Quiet Storm & gospel chord voicings.',
    {
      [EL.MODEL]: 0, [EL.PICKUP_MODE]: 2, [EL.CAB]: 0,
      [EL.TINE]: 0.82, [EL.BARK]: 0.36, [EL.HAMMER]: 0.62, [EL.DECAY]: 0.74,
      [EL.BASS]: 0.58, [EL.TREBLE]: 0.74, [EL.TREM_DEPTH]: 0.26, [EL.TREM_RATE]: 0.28, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.08, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.62, [EL.WAH]: 0.0,
      [EL.AGE]: 0.18, [EL.KEY_NOISE]: 0.16, [RV.SIZE]: 0.64, [RV.MIX]: 0.24,
    },
  ),
  mk(
    'rhodes-phased-fusion',
    'Phased Rhodes Jazz Fusion',
    'rhodes',
    '1970s Herbie / Chick Corea electric jazz Rhodes swirling through a 4-stage optical Small Stone phaser and gritty tube preamp.',
    {
      [EL.MODEL]: 0, [EL.PICKUP_MODE]: 0, [EL.CAB]: 2,
      [EL.TINE]: 0.60, [EL.BARK]: 0.64, [EL.HAMMER]: 0.56, [EL.DECAY]: 0.62,
      [EL.BASS]: 0.52, [EL.TREBLE]: 0.64, [EL.TREM_DEPTH]: 0.0, [EL.TREM_RATE]: 0.35, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.34, [EL.PHASER]: 0.68, [EL.PHASER_RATE]: 0.28, [EL.CHORUS]: 0.0, [EL.WAH]: 0.0,
      [EL.AGE]: 0.38, [EL.KEY_NOISE]: 0.26, [RV.MIX]: 0.18,
    },
  ),
  mk(
    'rhodes-velvet-lofi',
    'Midnight Velvet Mk II',
    'rhodes',
    'Dark, intimate late-night Rhodes Mk II voiced soft and round with gentle flutter autopan and nostalgic cabinet warmth.',
    {
      [EL.MODEL]: 0, [EL.PICKUP_MODE]: 3, [EL.CAB]: 1,
      [EL.TINE]: 0.32, [EL.BARK]: 0.38, [EL.HAMMER]: 0.30, [EL.DECAY]: 0.70,
      [EL.BASS]: 0.64, [EL.TREBLE]: 0.36, [EL.TREM_DEPTH]: 0.46, [EL.TREM_RATE]: 0.24, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.22, [EL.PHASER]: 0.18, [EL.PHASER_RATE]: 0.18, [EL.CHORUS]: 0.24, [EL.WAH]: 0.0,
      [EL.AGE]: 0.56, [EL.KEY_NOISE]: 0.34, [RV.MIX]: 0.22,
    },
  ),

  // ── Wurlitzer 200A Reed Electric Pianos ──
  mk(
    'wurli-200a-soul',
    'Wurlitzer 200A Classic Bark',
    'wurlitzer',
    'Flat steel reed + electrostatic capacitive pickup through internal twin speakers — unmistakable Ray Charles / Donny Hathaway woody growl.',
    {
      [EL.MODEL]: 1, [EL.PICKUP_MODE]: 0, [EL.CAB]: 3,
      [EL.TINE]: 0.54, [EL.BARK]: 0.68, [EL.HAMMER]: 0.56, [EL.DECAY]: 0.54,
      [EL.BASS]: 0.52, [EL.TREBLE]: 0.58, [EL.TREM_DEPTH]: 0.44, [EL.TREM_RATE]: 0.46, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.28, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.0, [EL.WAH]: 0.0,
      [EL.AGE]: 0.36, [EL.KEY_NOISE]: 0.28, [RV.MIX]: 0.14,
    },
  ),
  mk(
    'wurli-200a-ballad',
    'Wurlitzer 200A Dream Vibrato',
    'wurlitzer',
    'Warm, tender Wurlitzer 200A with pulsing mono reed vibrato for Supertramp, indie soul, and cinematic singer-songwriter chords.',
    {
      [EL.MODEL]: 1, [EL.PICKUP_MODE]: 1, [EL.CAB]: 3,
      [EL.TINE]: 0.44, [EL.BARK]: 0.44, [EL.HAMMER]: 0.42, [EL.DECAY]: 0.62,
      [EL.BASS]: 0.58, [EL.TREBLE]: 0.50, [EL.TREM_DEPTH]: 0.64, [EL.TREM_RATE]: 0.42, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.14, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.18, [EL.WAH]: 0.0,
      [EL.AGE]: 0.30, [EL.KEY_NOISE]: 0.22, [RV.SIZE]: 0.58, [RV.MIX]: 0.22,
    },
  ),
  mk(
    'wurli-crunch-rock',
    'Wurlitzer Overdrive Twin',
    'wurlitzer',
    'Saturated Wurlitzer 200A cranked into a Twin 2×12 tube amp — snarling vintage rock & blues bite.',
    {
      [EL.MODEL]: 1, [EL.PICKUP_MODE]: 0, [EL.CAB]: 2,
      [EL.TINE]: 0.62, [EL.BARK]: 0.86, [EL.HAMMER]: 0.68, [EL.DECAY]: 0.48,
      [EL.BASS]: 0.48, [EL.TREBLE]: 0.66, [EL.TREM_DEPTH]: 0.18, [EL.TREM_RATE]: 0.48, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.68, [EL.PHASER]: 0.18, [EL.PHASER_RATE]: 0.40, [EL.CHORUS]: 0.0, [EL.WAH]: 0.0,
      [EL.AGE]: 0.42, [EL.KEY_NOISE]: 0.32, [RV.MIX]: 0.14,
    },
  ),

  // ── Hohner Clavinet D6 ──
  mk(
    'clavinet-d6-superstition',
    'Clavinet D6 Brilliant Funk (CB)',
    'clavinet',
    'Rubber-tangent struck waveguide steel string with out-of-phase CB pickup bite & crisp release thump — iconic Stevie Wonder funk.',
    {
      [EL.MODEL]: 2, [EL.PICKUP_MODE]: 0, [EL.CAB]: 2,
      [EL.TINE]: 0.78, [EL.BARK]: 0.52, [EL.HAMMER]: 0.76, [EL.DECAY]: 0.46, [EL.DAMP]: 0.08,
      [EL.BASS]: 0.54, [EL.TREBLE]: 0.72, [EL.TREM_DEPTH]: 0.0, [EL.TREM_RATE]: 0.35, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.30, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.0, [EL.WAH]: 0.0,
      [EL.AGE]: 0.24, [EL.KEY_NOISE]: 0.36, [RV.MIX]: 0.10,
    },
  ),
  mk(
    'clavinet-d6-autowah',
    'Clavinet D6 Mu-Tron Auto-Wah',
    'clavinet',
    'Touch-sensitive envelope Auto-Wah tracking every funky Clavinet D6 accent with snappy rubber-tangent bounce.',
    {
      [EL.MODEL]: 2, [EL.PICKUP_MODE]: 1, [EL.CAB]: 2,
      [EL.TINE]: 0.74, [EL.BARK]: 0.56, [EL.HAMMER]: 0.72, [EL.DECAY]: 0.44, [EL.DAMP]: 0.14,
      [EL.BASS]: 0.58, [EL.TREBLE]: 0.68, [EL.TREM_DEPTH]: 0.0, [EL.TREM_RATE]: 0.35, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.34, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.0, [EL.WAH]: 0.78,
      [EL.AGE]: 0.26, [EL.KEY_NOISE]: 0.34, [RV.MIX]: 0.10,
    },
  ),
  mk(
    'clavinet-d6-muted-reggae',
    'Clavinet D6 Felt-Muted Dub',
    'clavinet',
    'Engaged Clavinet felt mute-bar + warm DB neck pickup + stereo phaser for reggae bubble skanks & tight dub riffs.',
    {
      [EL.MODEL]: 2, [EL.PICKUP_MODE]: 2, [EL.CAB]: 1,
      [EL.TINE]: 0.52, [EL.BARK]: 0.44, [EL.HAMMER]: 0.64, [EL.DECAY]: 0.34, [EL.DAMP]: 0.68,
      [EL.BASS]: 0.62, [EL.TREBLE]: 0.48, [EL.TREM_DEPTH]: 0.0, [EL.TREM_RATE]: 0.35, [EL.TREM_STEREO]: 0,
      [EL.DRIVE]: 0.24, [EL.PHASER]: 0.44, [EL.PHASER_RATE]: 0.26, [EL.CHORUS]: 0.0, [EL.WAH]: 0.22,
      [EL.AGE]: 0.34, [EL.KEY_NOISE]: 0.30, [RV.MIX]: 0.18,
    },
  ),

  // ── Yamaha CP-70 / CP-80 Electric Grand ──
  mk(
    'cp70-electric-grand',
    'Yamaha CP-70 Electric Grand',
    'cp70',
    'Dual short-scale stiff steel strings + piezo bridge pickup — punchy 1978–84 pop, Peter Gabriel & Keane stadium piano signature.',
    {
      [EL.MODEL]: 3, [EL.PICKUP_MODE]: 0, [EL.CAB]: 0,
      [EL.TINE]: 0.68, [EL.BARK]: 0.38, [EL.HAMMER]: 0.64, [EL.DECAY]: 0.66,
      [EL.BASS]: 0.56, [EL.TREBLE]: 0.66, [EL.TREM_DEPTH]: 0.18, [EL.TREM_RATE]: 0.30, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.14, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.38, [EL.WAH]: 0.0,
      [EL.AGE]: 0.22, [EL.KEY_NOISE]: 0.20, [RV.SIZE]: 0.68, [RV.MIX]: 0.24,
    },
  ),
  mk(
    'cp80-arena-chorus',
    'CP-80 Wide Chorus Ballad',
    'cp70',
    'Lush stereo BBD chorus and shimmering hall decay over the iconic stiff-string piezo attack of the Yamaha CP-80.',
    {
      [EL.MODEL]: 3, [EL.PICKUP_MODE]: 1, [EL.CAB]: 0,
      [EL.TINE]: 0.62, [EL.BARK]: 0.28, [EL.HAMMER]: 0.52, [EL.DECAY]: 0.78,
      [EL.BASS]: 0.60, [EL.TREBLE]: 0.64, [EL.TREM_DEPTH]: 0.24, [EL.TREM_RATE]: 0.26, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.10, [EL.PHASER]: 0.0, [EL.CHORUS]: 0.72, [EL.WAH]: 0.0,
      [EL.AGE]: 0.20, [EL.KEY_NOISE]: 0.16, [RV.SIZE]: 0.76, [RV.DECAY]: 0.62, [RV.MIX]: 0.32,
    },
  ),

  // ── Hohner Pianet N ──
  mk(
    'pianet-n-60s',
    '1964 Hohner Pianet N',
    'pianet',
    'Sticky-pad plucked metal reed with zero hammer knock — soft velvety Beatles / Zombies / Led Zeppelin psychedelic chime.',
    {
      [EL.MODEL]: 4, [EL.PICKUP_MODE]: 0, [EL.CAB]: 1,
      [EL.TINE]: 0.54, [EL.BARK]: 0.42, [EL.HAMMER]: 0.36, [EL.DECAY]: 0.66,
      [EL.BASS]: 0.56, [EL.TREBLE]: 0.54, [EL.TREM_DEPTH]: 0.34, [EL.TREM_RATE]: 0.38, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.20, [EL.PHASER]: 0.24, [EL.PHASER_RATE]: 0.24, [EL.CHORUS]: 0.20, [EL.WAH]: 0.0,
      [EL.AGE]: 0.44, [EL.KEY_NOISE]: 0.08, [RV.MIX]: 0.22,
    },
  ),
  mk(
    'pianet-dream-bell',
    'Pianet N Velvet Dream Pad',
    'pianet',
    'Warm, silky Pianet N drenched in slow optical phaser, stereo BBD chorus & lush studio hall.',
    {
      [EL.MODEL]: 4, [EL.PICKUP_MODE]: 1, [EL.CAB]: 0,
      [EL.TINE]: 0.68, [EL.BARK]: 0.28, [EL.HAMMER]: 0.30, [EL.DECAY]: 0.84,
      [EL.BASS]: 0.58, [EL.TREBLE]: 0.62, [EL.TREM_DEPTH]: 0.42, [EL.TREM_RATE]: 0.22, [EL.TREM_STEREO]: 1,
      [EL.DRIVE]: 0.08, [EL.PHASER]: 0.42, [EL.PHASER_RATE]: 0.18, [EL.CHORUS]: 0.56, [EL.WAH]: 0.0,
      [EL.AGE]: 0.32, [EL.KEY_NOISE]: 0.05, [RV.SIZE]: 0.78, [RV.DECAY]: 0.66, [RV.MIX]: 0.34,
    },
  ),
];

export const DEFAULT_ELEKTRA_PRESET = ELEKTRA_PRESETS[0]!;

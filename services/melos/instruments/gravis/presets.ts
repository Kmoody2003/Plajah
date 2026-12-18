import { GV, RV, gravisDefaults } from './params';

// Presets are named by sound and era, never by brand, model or artist.

export type GravisCategory = 'soul' | 'funk' | 'fusion' | 'punk' | 'rock' | 'metal' | 'neosoul' | 'reggae' | 'studio' | 'pulse';

export const GRAVIS_CATEGORY_ORDER: GravisCategory[] = ['studio', 'soul', 'funk', 'fusion', 'rock', 'punk', 'metal', 'neosoul', 'reggae', 'pulse'];

export const GRAVIS_CATEGORY_LABELS: Record<GravisCategory, string> = {
  studio: 'Studio DI',
  soul: '60s Soul & R&B',
  funk: 'Funk Slap',
  fusion: 'Jazz Fusion Fretless',
  rock: 'Classic Rock',
  punk: 'Punk & Pick Rock',
  metal: 'Drop-Tuned Metal',
  neosoul: 'Neo-Soul',
  reggae: 'Reggae & Dub',
  pulse: 'Discovered by Pulse',
};

export type GravisMacro = 'bite' | 'punch' | 'tone' | 'amp' | 'drive' | 'space';

export const GRAVIS_MACRO_ORDER: GravisMacro[] = ['bite', 'punch', 'tone', 'amp', 'drive', 'space'];

export const GRAVIS_MACRO_LABELS: Record<GravisMacro, string> = {
  bite: 'Bite (pluck)',
  punch: 'Compressor',
  tone: 'Tone',
  amp: 'DI ↔ Amp',
  drive: 'Drive',
  space: 'Room',
};

export interface GravisPreset {
  id: string;
  name: string;
  category: GravisCategory;
  description: string;
  params: Record<number, number>;
  macros: Record<GravisMacro, number>;
}

const mk = (
  id: string,
  name: string,
  category: GravisCategory,
  description: string,
  overrides: Record<number, number>,
  macros?: Partial<Record<GravisMacro, number>>,
): GravisPreset => ({
  id,
  name,
  category,
  description,
  params: { ...gravisDefaults(), ...overrides },
  macros: {
    bite: 0.5,
    punch: overrides[GV.COMP] ?? 0.3,
    tone: 0.5,
    amp: overrides[GV.BLEND] ?? 0.35,
    drive: overrides[GV.DRIVE] ?? 0,
    space: overrides[RV.MIX] ?? 0,
    ...macros,
  },
});

/** Macros move the physics, not a filter: bite moves the pluck toward the bridge and hardens the
 *  finger; tone opens the passive pot or the active treble; amp is the DI/amp blend. */
export function expandGravisMacros(base: Record<number, number>, m: Record<GravisMacro, number>): Record<number, number> {
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const out = { ...gravisDefaults(), ...base };
  const b = m.bite - 0.5;
  out[GV.PLUCK_POS] = clamp((out[GV.PLUCK_POS] ?? 0.45) - b * 0.6);
  out[GV.FINGER] = clamp((out[GV.FINGER] ?? 0.5) - b * 0.6);
  out[GV.COMP] = clamp(m.punch);
  const t = m.tone - 0.5;
  if ((out[GV.PREAMP] ?? 0) > 0.5 || Math.round(out[GV.PICKUP] ?? 0) === 2) {
    out[GV.EQ_TREBLE] = clamp((out[GV.EQ_TREBLE] ?? 0.5) + t * 0.6);
  } else {
    out[GV.TONE] = clamp((out[GV.TONE] ?? 0.8) + t * 0.8);
  }
  out[GV.BLEND] = clamp(m.amp);
  out[GV.DRIVE] = clamp(m.drive);
  out[RV.MIX] = clamp(m.space, 0, 0.6);
  return out;
}

export const GRAVIS_PRESETS: GravisPreset[] = [
  mk('studio-split-coil-di', 'Studio Split-Coil DI', 'studio',
    'Passive split single coil on fresh roundwounds, plucked fingerstyle, straight into the desk with a touch of tube amp — the all-purpose session bass.',
    {}),
  mk('studio-five-string-active', 'Five-String Active Modern', 'studio',
    'Five-string with an active humbucker and 3-band preamp: tight low B, clear mids, polished highs for pop, gospel and worship.',
    { [GV.PICKUP]: 2, [GV.TUNING]: 1, [GV.PREAMP]: 2, [GV.EQ_BASS]: 0.6, [GV.EQ_MID]: 0.5, [GV.EQ_TREBLE]: 0.58, [GV.STRING_AGE]: 0.05, [GV.COMP]: 0.45, [GV.BLEND]: 0.2, [GV.AMP_TYPE]: 1 }),
  mk('soul-sixties-flats', 'Sixties Soul Flats', 'soul',
    'Old flatwounds on a split-coil bass, tone rolled back, plucked with one finger over the neck and a foam-muted bridge: the round, thumpy 60s soul and R&B session sound.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 0, [GV.STRING_AGE]: 0.6, [GV.TONE]: 0.45, [GV.PLUCK_POS]: 0.7, [GV.FINGER]: 0.8, [GV.MUTE]: 0.2,
      [GV.SUSTAIN]: 0.35, [GV.COMP]: 0.3, [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.3, [GV.CAB]: 0, [GV.BLEND]: 0.35, [GV.AMP_TONE]: 0.15, [GV.GHOST]: 0.3 }),
  mk('funk-slap-active', 'Funk Slap Active', 'funk',
    'Two single coils on bright new roundwounds, active 3-band scoop, low action: thumb on the low strings, pops on the octaves, ghosted dead notes and fret clack.',
    { [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.5, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0, [GV.TECHNIQUE]: 2, [GV.ACTION]: 0.25, [GV.PREAMP]: 2,
      [GV.EQ_BASS]: 0.66, [GV.EQ_MID]: 0.34, [GV.EQ_MID_FREQ]: 0.35, [GV.EQ_TREBLE]: 0.68, [GV.COMP]: 0.6, [GV.AMP_TYPE]: 1, [GV.AMP_GAIN]: 0.25,
      [GV.CAB]: 1, [GV.BLEND]: 0.25, [GV.AMP_TONE]: 0.7, [GV.GHOST]: 0.45, [GV.NOISE]: 0.5 }),
  mk('funk-thumb-seventies', 'Seventies Thumb Funk', 'funk',
    'Passive two-coil bass, all thumb, roundwounds a few gigs old, into a solid-state 4×10 — punchy disco and 70s funk.',
    { [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.55, [GV.TECHNIQUE]: 3, [GV.ACTION]: 0.3, [GV.STRING_AGE]: 0.3, [GV.COMP]: 0.5, [GV.AMP_TYPE]: 1, [GV.CAB]: 1, [GV.BLEND]: 0.4, [GV.AMP_TONE]: 0.55 }),
  mk('fusion-fretless-singing', 'Singing Fretless', 'fusion',
    'Fretless on roundwounds with the bridge coil up and a low action: the wooden "mwah", glides and slides between notes, long singing sustain for fusion melodies.',
    { [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.72, [GV.FRETLESS]: 1, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0.2, [GV.PLUCK_POS]: 0.25, [GV.FINGER]: 0.45,
      [GV.ACTION]: 0.15, [GV.PREAMP]: 1, [GV.EQ_BASS]: 0.55, [GV.EQ_TREBLE]: 0.6, [GV.COMP]: 0.45, [GV.LEGATO]: 1, [GV.SLIDE]: 0.3,
      [GV.SUSTAIN]: 0.7, [GV.BLEND]: 0.2, [GV.AMP_TYPE]: 1, [GV.CAB]: 1, [RV.MIX]: 0.12 }),
  mk('fusion-fretless-flats', 'Fretless Flats Upright-ish', 'fusion',
    'Fretless with flatwounds and the neck coil, plucked over the neck: a woody, round tone close to an upright.',
    { [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.2, [GV.FRETLESS]: 1, [GV.STRINGS]: 0, [GV.STRING_AGE]: 0.5, [GV.PLUCK_POS]: 0.8, [GV.FINGER]: 0.8,
      [GV.ACTION]: 0.3, [GV.LEGATO]: 1, [GV.SLIDE]: 0.2, [GV.BLEND]: 0.3, [GV.CAB]: 0, [GV.AMP_TONE]: 0.2 }),
  mk('rock-classic-tube-stack', 'Classic Rock Tube Stack', 'rock',
    'Split-coil bass on broken-in roundwounds through a pushed tube head and an 8×10 cabinet: warm growl, big low mids.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0.45, [GV.PLUCK_POS]: 0.4, [GV.FINGER]: 0.45, [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.55,
      [GV.CAB]: 2, [GV.BLEND]: 0.6, [GV.AMP_TONE]: 0.3, [GV.COMP]: 0.35, [GV.TONE]: 0.7 }),
  mk('punk-pick-drive', 'Punk Pick Drive', 'punk',
    'Picked hard on new roundwounds, overdrive with clean lows, tube amp into an 8×10: aggressive, clanky, driving 8ths.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0.15, [GV.TECHNIQUE]: 1, [GV.PLUCK_POS]: 0.35, [GV.ACTION]: 0.35, [GV.DRIVE]: 0.45,
      [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.6, [GV.CAB]: 2, [GV.BLEND]: 0.7, [GV.AMP_TONE]: 0.6, [GV.COMP]: 0.4 }),
  mk('punk-pick-clean', 'Seventies Pick Rock', 'punk',
    'Picked split-coil bass with a clean tube amp and 4×10: the articulate, slightly clicky pick tone of 70s rock and new wave.',
    { [GV.TECHNIQUE]: 1, [GV.PLUCK_POS]: 0.45, [GV.STRING_AGE]: 0.3, [GV.AMP_GAIN]: 0.35, [GV.CAB]: 1, [GV.BLEND]: 0.5, [GV.AMP_TONE]: 0.45 }),
  mk('metal-drop-a-clank', 'Drop-A Clank', 'metal',
    'Five-string tuned to drop A, active humbucker close to the strings, picked near the bridge with low action: clank, growl and scooped mids under down-tuned guitars.',
    { [GV.PICKUP]: 2, [GV.TUNING]: 4, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0, [GV.TECHNIQUE]: 1, [GV.PLUCK_POS]: 0.15, [GV.ACTION]: 0.12,
      [GV.PICKUP_HEIGHT]: 0.75, [GV.PREAMP]: 2, [GV.EQ_BASS]: 0.66, [GV.EQ_MID]: 0.3, [GV.EQ_MID_FREQ]: 0.3, [GV.EQ_TREBLE]: 0.75, [GV.DRIVE]: 0.35,
      [GV.AMP_TYPE]: 1, [GV.AMP_GAIN]: 0.5, [GV.CAB]: 1, [GV.BLEND]: 0.5, [GV.AMP_TONE]: 0.85, [GV.COMP]: 0.55, [GV.NOISE]: 0.6 }),
  mk('metal-drop-d-grind', 'Drop-D Grind', 'metal',
    'Four-string in drop D, fingers digging in near the bridge, solid-state drive into a 4×10.',
    { [GV.TUNING]: 2, [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.7, [GV.PLUCK_POS]: 0.15, [GV.FINGER]: 0.2, [GV.ACTION]: 0.2, [GV.DRIVE]: 0.55,
      [GV.AMP_TYPE]: 1, [GV.AMP_GAIN]: 0.55, [GV.CAB]: 1, [GV.BLEND]: 0.6, [GV.AMP_TONE]: 0.75, [GV.COMP]: 0.5 }),
  mk('neosoul-neck-pocket', 'Neo-Soul Neck Pocket', 'neosoul',
    'Neck coil soloed, soft fingers over the neck, slides and hammer-ons on one string, ghosted pickups: warm, laid-back and behind the beat.',
    { [GV.PICKUP]: 1, [GV.PICKUP_BLEND]: 0.15, [GV.STRINGS]: 1, [GV.STRING_AGE]: 0.5, [GV.PLUCK_POS]: 0.75, [GV.FINGER]: 0.85, [GV.TONE]: 0.6,
      [GV.LEGATO]: 1, [GV.SLIDE]: 0.15, [GV.COMP]: 0.45, [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.25, [GV.CAB]: 0, [GV.BLEND]: 0.35, [GV.GHOST]: 0.5, [GV.AMP_TONE]: 0.2 }),
  mk('reggae-one-drop', 'One-Drop Roots', 'reggae',
    'Dead flatwounds, tone all the way down, plucked over the neck with the side of the finger into a tube amp and 1×15: deep, round, felt more than heard.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 0, [GV.STRING_AGE]: 0.7, [GV.TONE]: 0.15, [GV.PLUCK_POS]: 1, [GV.FINGER]: 1, [GV.MUTE]: 0.12, [GV.SUSTAIN]: 0.4,
      [GV.COMP]: 0.5, [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.3, [GV.CAB]: 0, [GV.BLEND]: 0.5, [GV.AMP_TONE]: 0, [GV.EQ_BASS]: 0.6 }),
  mk('reggae-dub-sub', 'Dub Sub Weight', 'reggae',
    'Palm-muted flats with the active bass boost up and the treble down: short, sub-heavy dub notes for big systems.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 0, [GV.STRING_AGE]: 0.8, [GV.PREAMP]: 1, [GV.EQ_BASS]: 0.75, [GV.EQ_TREBLE]: 0.2, [GV.PLUCK_POS]: 0.9, [GV.FINGER]: 1,
      [GV.MUTE]: 0.45, [GV.COMP]: 0.55, [GV.BLEND]: 0.3, [GV.CAB]: 0, [GV.AMP_TONE]: 0 }),
  mk('pulse-sultry-upright', 'Pulse Sultry Upright Bass', 'pulse',
    'Smoky woody upright-style finger-plucked double bass with crisp finger transient (1.2–2.6 kHz), warm 140–380 Hz resonant wood chest, and lyrical slides for noir intros and stripped breakdowns.',
    { [GV.PICKUP]: 0, [GV.STRINGS]: 0, [GV.STRING_AGE]: 0.56, [GV.PLUCK_POS]: 0.64, [GV.FINGER]: 0.68, [GV.TONE]: 0.44,
      [GV.MUTE]: 0.12, [GV.SUSTAIN]: 0.60, [GV.LEGATO]: 1, [GV.SLIDE]: 0.24, [GV.COMP]: 0.48, [GV.AMP_TYPE]: 0, [GV.AMP_GAIN]: 0.28,
      [GV.CAB]: 0, [GV.BLEND]: 0.30, [GV.AMP_TONE]: 0.26, [RV.MIX]: 0.05 }),
];

export const DEFAULT_GRAVIS_PRESET = GRAVIS_PRESETS[0]!;

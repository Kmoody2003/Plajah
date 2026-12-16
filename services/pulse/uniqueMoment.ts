// Pulse 8.3 — Listener-Unique Sections ("Pulse Imprint" / Sola for Pulse).
//
// Inspired directly by The Endless Hour's `deviceSignature.ts` and `sola.ts`:
//   • Everyone tuned to channel 8.3 shares the exact same broadcast clock, BPM, Camelot key,
//     track drops, and set arc.
//   • Yet every listener's device carries a private, local-only signature (`deviceSeed()`) that
//     never leaves the device.
//   • At a designated section inside the track (or on demand when the listener triggers a
//     "Personal Moment"), Pulse opens a ONE-OF-A-KIND procedural solo/breakdown section composed
//     exclusively for THIS screen — using this device's Plajah soloist voice, modal-interchange
//     harmony, and ephemeral entropy so no other screen hears it and it never repeats.
//   • Because the shared stream is deterministic, this unique section stays locked to the exact
//     bar grid, BPM, and key — then swells and BEATMATCHES straight back into the shared drop
//     on the exact downbeat!

import { parseDirectProgression, type PulseProgression } from './harmony';
import { castMomentVoice, type MomentRole } from './moments/casting';
import { composeMomentForm, type HookNote, type MomentBand, type MomentFormId } from './moments/forms';
import {
  fnv1a,
  mulberry32,
  type PulseDrumHit,
  type PulseNoteEvent,
} from './algorithms';
import type { PulseStyleDef, SeatRecipe } from './styles';

export interface DevicePulseImprint {
  /** Persistent 32-bit device seed (from `deviceSignature.ts` `deviceSeed()`). */
  deviceSeed: number;
  /** Short non-identifying local display badge (e.g. "P·7F3A") shown in lab telemetry only. */
  badge: string;
  /** Signature Plajah soloist instrument drawn from this device's imprint. */
  signatureVoice: SeatRecipe;
  /** Stylistic phrasing archetype for this device's private moments. */
  phraseStyle: 'lyrical-solo' | 'cascading-arp' | 'hypnotic-acid' | 'choral-cloud';
  /** Subtle geometric prism variant (0..1) fed to WebGL shaders. */
  prismVariant: number;
}

/**
 * What the listener's own section is:
 *   breakdown — the quiet middle, now 16 bars or more (was 8–12)
 *   verse     — a whole 16-bar verse in place of the breakdown: beat, bass and chords under the soloist
 *   chorus    — the whole last drop is theirs: full energy, the soloist sings instead of the hook
 */
export type UniqueShape = 'breakdown' | 'verse' | 'chorus';

/** The listener's section is never shorter than this. */
export const UNIQUE_MIN_BARS = 16;

/** How often each shape comes up (breakdown most, a whole chorus sometimes). */
export const UNIQUE_SHAPE_ODDS: Record<UniqueShape, number> = { breakdown: 0.5, verse: 0.28, chorus: 0.22 };

export function uniqueShapeFor(momentSeed: number): UniqueShape {
  // Own stream, so adding shapes did not move any earlier pick (soloist, progression, copy).
  const x = mulberry32((momentSeed ^ 0x7a3c95e1) >>> 0)();
  if (x < UNIQUE_SHAPE_ODDS.breakdown) return 'breakdown';
  if (x < UNIQUE_SHAPE_ODDS.breakdown + UNIQUE_SHAPE_ODDS.verse) return 'verse';
  return 'chorus';
}

export interface UniqueMomentSpec {
  /** Breakdown, a whole verse, or the whole last drop as a chorus. */
  shape: UniqueShape;
  /** Combined seed (deviceSeed ^ trackSeed ^ ephemeralSalt). Never persisted anywhere. */
  momentSeed: number;
  /** True when ephemeral entropy was mixed in (strictly unrepeatable, like Endless Hour Sola). */
  unrepeatable: boolean;
  /** The musical idea of the moment (moments/forms.ts). */
  form: MomentFormId;
  /** What the band does under it (moments/bandTreatment.ts). */
  band: MomentBand;
  /** Semitones above the song's key the moment is written in (key-lift), else 0. */
  keyLift: number;
  /** Which Plajah instrument performs the listener-only section. */
  soloist: SeatRecipe;
  /** The soloist's sounding range (MIDI). */
  range: [number, number];
  /** A new sound designed for the channel (moments/discoveries.ts). */
  discovery: boolean;
  /** Borrowed harmony used exclusively during this section (already in the lifted key). */
  progression: PulseProgression;
  /** Legacy phrase family, kept for the lab readout. */
  phraseStyle: DevicePulseImprint['phraseStyle'];
  /** Opening / closing copy following `sola.ts` `SOLA_COPY` restraint rules. */
  openLine: string;
  subLine: string;
  closeLine: string;
}

/** Curated pool of Plajah's most expressive soloists across LYRA, VELA, VOLTA, AURA & ONDA. */
const DEVICE_SOLOISTS: Array<{
  recipe: SeatRecipe;
  phraseStyle: DevicePulseImprint['phraseStyle'];
}> = [
  {
    recipe: { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)', level: 0.68, pan: 0.04, verbSend: 0.48, delaySend: 0.30, sidechain: 0.20 },
    phraseStyle: 'lyrical-solo',
  },
  {
    recipe: { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Grand Pedal Harp)', level: 0.66, verbSend: 0.54, delaySend: 0.38, sidechain: 0.18 },
    phraseStyle: 'cascading-arp',
  },
  {
    recipe: { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)', level: 0.72, verbSend: 0.60, delaySend: 0.24, sidechain: 0.24 },
    phraseStyle: 'choral-cloud',
  },
  {
    recipe: { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Vibraphone)', level: 0.68, verbSend: 0.52, delaySend: 0.36, sidechain: 0.22 },
    phraseStyle: 'cascading-arp',
  },
  {
    recipe: { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Buchla 259 Wavefold)', level: 0.60, verbSend: 0.38, delaySend: 0.44, sidechain: 0.30 },
    phraseStyle: 'hypnotic-acid',
  },
  {
    recipe: { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (CS-80 Vangelis Brass)', level: 0.62, verbSend: 0.52, delaySend: 0.34, sidechain: 0.25 },
    phraseStyle: 'lyrical-solo',
  },
  {
    recipe: { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Thru-Zero Phase Bell)', level: 0.60, verbSend: 0.48, delaySend: 0.44, sidechain: 0.24 },
    phraseStyle: 'cascading-arp',
  },
  {
    recipe: { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)', level: 0.70, pan: 0.06, verbSend: 0.52, delaySend: 0.36, sidechain: 0.18 },
    phraseStyle: 'lyrical-solo',
  },
  {
    recipe: { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)', level: 0.68, pan: -0.04, verbSend: 0.50, delaySend: 0.38, sidechain: 0.18 },
    phraseStyle: 'lyrical-solo',
  },
  {
    recipe: { engine: 'lyra', preset: 'lyra-tine-dyno-80s', credit: 'LYRA (80s Dyno Bell EP)', level: 0.66, verbSend: 0.44, delaySend: 0.34, sidechain: 0.22 },
    phraseStyle: 'lyrical-solo',
  },
];

/** Copy following Endless Hour's `SOLA_COPY` philosophy: point at the making, not at a timer. */
export const PULSE_UNIQUE_COPY = [
  { open: 'Only on this screen.', sub: 'Made for you, once', close: 'Back on Pulse · that moment was yours.' },
  { open: 'Yours alone.', sub: 'No one else is hearing this break', close: 'Back on Pulse · locked to the drop.' },
  { open: 'Private room.', sub: 'Written live for this screen', close: 'That was yours.' },
] as const;

/** Derive this device's persistent musical & visual Pulse Imprint from `deviceSeed()`. */
export function buildDevicePulseImprint(deviceSeedVal: number): DevicePulseImprint {
  const mixed = fnv1a(`pulse:imprint:${deviceSeedVal >>> 0}`);
  const pick = DEVICE_SOLOISTS[mixed % DEVICE_SOLOISTS.length];
  const hex = (mixed & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return {
    deviceSeed: deviceSeedVal >>> 0,
    badge: `P·${hex}`,
    signatureVoice: pick.recipe,
    phraseStyle: pick.phraseStyle,
    prismVariant: ((mixed >>> 16) & 0xffff) / 65536,
  };
}

/** Generate non-persisted ephemeral entropy for a strictly unrepeatable Sola-like moment. */
export function mintEphemeralSalt(): number {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const a = new Uint32Array(1);
      globalThis.crypto.getRandomValues(a);
      return a[0] >>> 0;
    }
  } catch { /* fallback below */ }
  return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
}

/** What this screen heard in its last few moments (kept on the device only). */
export interface RecentMoments {
  forms: string[];
  voices: string[];
}

const FORM_ROLES: Record<MomentFormId, MomentRole[]> = {
  'solo-story': ['lyrical'],
  'key-lift': ['lyrical', 'brass'],
  'hook-echo': ['keys', 'mallet', 'pluck', 'lyrical'],
  'call-response': ['lyrical'],
  phase: ['mallet', 'pluck'],
  hemiola: ['pluck', 'mallet', 'keys'],
  'air-pocket': ['pad', 'choir'],
  chorale: ['brass', 'choir'],
  'glitch-edit': ['glitch'],
  'bass-lead': ['bassLead'],
};

const FORM_WEIGHT: Record<MomentFormId, number> = {
  'solo-story': 1, 'call-response': 3, 'hook-echo': 3, phase: 0.35, hemiola: 0.35,
  'air-pocket': 0.8, chorale: 0.6, 'glitch-edit': 0.7, 'bass-lead': 0.7, 'key-lift': 0.15,
};

/** A whole last drop wants a moment with energy; the quiet ideas belong in a breakdown. */
const CHORUS_FORMS: MomentFormId[] = ['solo-story', 'key-lift', 'call-response', 'hook-echo', 'glitch-edit', 'hemiola'];

function bandFor(form: MomentFormId, shape: UniqueShape): MomentBand {
  if (shape === 'chorus') return 'full';
  const byForm: Record<MomentFormId, MomentBand> = {
    'solo-story': 'groove-light', 'key-lift': 'groove-light', 'call-response': 'groove-light',
    'hook-echo': 'air-half', phase: 'pulse', hemiola: 'pulse', 'air-pocket': 'air', chorale: 'air-half',
    'glitch-edit': 'stutter', 'bass-lead': 'halftime',
  };
  const b = byForm[form];
  // A verse keeps a beat under it.
  if (shape === 'verse' && (b === 'air' || b === 'air-half')) return 'pulse';
  return b;
}

const FORM_COPY: Record<MomentFormId, string> = {
  'solo-story': 'A solo written for this screen',
  'key-lift': 'A step up, just here',
  'hook-echo': 'The hook, heard another way',
  'call-response': 'The hook calls, a new voice answers',
  phase: 'Two voices drifting apart',
  hemiola: 'Three against four',
  'air-pocket': 'The room breathes',
  chorale: 'A chorale for one',
  'glitch-edit': 'Cut up live, for you',
  'bass-lead': 'The bass takes the solo',
};

const LEGACY_PHRASE: Record<MomentFormId, DevicePulseImprint['phraseStyle']> = {
  'solo-story': 'lyrical-solo', 'key-lift': 'lyrical-solo', 'call-response': 'lyrical-solo', 'hook-echo': 'lyrical-solo',
  phase: 'cascading-arp', hemiola: 'cascading-arp', 'air-pocket': 'choral-cloud', chorale: 'choral-cloud',
  'glitch-edit': 'hypnotic-acid', 'bass-lead': 'hypnotic-acid',
};

// Borrowed and re-coloured harmony for the moment. Minor and major songs get their own sets.
const MINOR_CHARTS = [
  ['Private Lift', 'bVImaj9 | bVII9 | i9 | iv9'],
  ['Lydian Mirror', 'bVImaj7 | bIIImaj9 | iv9 | v7'],
  ['Velvet Turnaround', 'iv9 | bVII13 | bIIImaj9 | bVImaj7'],
  ['Suspended Horizon', 'i9 | isus4 | bVImaj9 | bVII'],
  ['Dorian Float', 'i9 | IV9 | i9 | IV9'],
  ['Phrygian Edge', 'i9 | bIImaj7 | i9 | bVII'],
  ['Andalusian Fall', 'i | bVII | bVImaj7 | V7'],
  ['Relative Sun', 'bIIImaj9 | bVIImaj9 | bVImaj7 | bIIImaj9'],
  ['Pedal Glow', 'i9 | bVImaj7/i | iv9/i | i9'],
  ['Minor Plagal Rise', 'iv9 | i9 | bVImaj9 | bVII'],
] as const;
const MAJOR_CHARTS = [
  ['Open Sky', 'Imaj9 | iii7 | vi9 | IVmaj9'],
  ['Minor Plagal', 'IVmaj9 | iv9 | Imaj9 | Imaj9'],
  ['Mixolydian Road', 'I | bVII | IV | I'],
  ['Relative Shade', 'vi9 | IVmaj7 | Imaj9 | V'],
  ['Lydian Lift', 'Imaj9 | II | Imaj9 | II'],
  ['Borrowed Gold', 'Imaj9 | bVImaj7 | bVII9 | Imaj9'],
  ['Soul Walk', 'ii9 | V13 | Imaj9 | vi9'],
  ['Pedal Shine', 'Imaj9 | IV/I | ii9/I | Imaj9'],
] as const;

function momentProgression(keyPc: number, major: boolean, seed: number, stretch: number, base: PulseProgression): PulseProgression {
  const charts = major ? MAJOR_CHARTS : MINOR_CHARTS;
  const [name, chart] = charts[seed % charts.length];
  const parsed = parseDirectProgression(chart, keyPc, 3, `unique-${seed >>> 0}`, name);
  const prog = parsed ? { ...parsed, source: 'pulse-club' as const } : base;
  if (stretch <= 1) return prog;
  return { ...prog, chords: prog.chords.flatMap((c) => Array.from({ length: stretch }, () => c)) };
}

/**
 * Plan a Listener-Unique section inside a track: the form (an idea this screen has not just heard),
 * the voice (cast from the ranked repertoire, never a recent one), its harmony and the band under it.
 */
export function planUniqueMoment(opts: {
  deviceSeed: number;
  trackSeed: number;
  style: PulseStyleDef;
  baseProgression: PulseProgression;
  keyPc: number;
  /** The song's scale id (major-family scales get the major chord set). */
  scaleId?: string;
  /** Pass a fixed salt for deterministic tests, or omit / pass `mintEphemeralSalt()` for one-time-only live moments. */
  ephemeralSalt?: number;
  unrepeatable?: boolean;
  /** What this screen heard lately; the moment avoids repeating it. */
  recent?: RecentMoments;
}): UniqueMomentSpec {
  const salt = opts.ephemeralSalt ?? 0;
  const momentSeed = fnv1a(`pulse:unique:${opts.deviceSeed >>> 0}:${opts.trackSeed >>> 0}:${salt >>> 0}`);
  const r = mulberry32(momentSeed);
  const shape = uniqueShapeFor(momentSeed);
  const band = (opts.style.mix ?? 'club') === 'band';
  const recentForms = (opts.recent?.forms ?? []).slice(0, 3);

  const forms = (Object.keys(FORM_WEIGHT) as MomentFormId[]).filter((f) =>
    (shape !== 'chorus' || CHORUS_FORMS.includes(f)) && !(band && f === 'glitch-edit') && !recentForms.includes(f));
  const pool = forms.length ? forms : CHORUS_FORMS;
  const total = pool.reduce((a, f) => a + FORM_WEIGHT[f], 0);
  let x = r() * total;
  let form = pool[pool.length - 1];
  for (const f of pool) { x -= FORM_WEIGHT[f]; if (x <= 0) { form = f; break; } }

  const keyLift = form === 'key-lift' ? [2, 2, 1, 1][Math.floor(r() * 4)] : 0;
  const major = /major|ionian|lydian|mixolydian/.test(opts.scaleId ?? '');
  const stretch = form === 'air-pocket' || form === 'chorale' ? 2 : 1;
  // Let the signature return over familiar changes. Save reharmonization for a real contrast.
  const progression = form === 'hook-echo' || form === 'call-response' || shape === 'chorus' && !keyLift
    ? opts.baseProgression
    : momentProgression((opts.keyPc + keyLift) % 12, major, momentSeed, stretch, opts.baseProgression);

  const inUse = Object.values(opts.style.seats).map((s) => s.preset);
  const voice = castMomentVoice({ roles: FORM_ROLES[form], genre: opts.style.id, band, recent: opts.recent?.voices ?? [], rnd: r, inUse });
  const copy = PULSE_UNIQUE_COPY[momentSeed % PULSE_UNIQUE_COPY.length];

  return {
    shape,
    momentSeed,
    unrepeatable: opts.unrepeatable ?? salt !== 0,
    form,
    band: bandFor(form, shape),
    keyLift,
    soloist: voice.recipe,
    range: voice.range,
    discovery: Boolean(voice.discovery),
    progression,
    phraseStyle: LEGACY_PHRASE[form],
    openLine: copy.open,
    subLine: `${FORM_COPY[form]} · ${voice.recipe.credit}`,
    closeLine: copy.close,
  };
}

/** The song's hook as heard before the moment: the busiest 8 bars of lead in the 16 before it. */
export function hookBefore(notes: readonly PulseNoteEvent[], beforeBeat: number): HookNote[] {
  const lead = notes.filter((n) => n.seat === 'lead' && n.beat < beforeBeat && n.beat >= beforeBeat - 64);
  if (!lead.length) {
    const last = notes.reduce((end, n) => n.seat === 'lead' && n.beat < beforeBeat ? Math.max(end, n.beat) : end, -1);
    return last < 0 ? [] : hookBefore(notes, (Math.floor(last / 4) + 1) * 4);
  }
  let best = beforeBeat - 32, bestN = -1;
  for (let w = beforeBeat - 64; w <= beforeBeat - 32; w += 16) {
    const n = lead.filter((x) => x.beat >= w && x.beat < w + 32).length;
    if (n > bestN) { bestN = n; best = w; }
  }
  return lead.filter((x) => x.beat >= best && x.beat < best + 32)
    .map((x) => ({ beat: x.beat - best, midi: x.midi, len: x.len, vel: x.vel }))
    .sort((a, b) => a.beat - b.beat);
}

/**
 * Write the moment: the form's music for the soloist, in the moment's (possibly lifted) key, locked
 * to the shared bar grid. `callback` = drop 2's closing bars, where the moment returns over the song.
 * The band treatment is applied by the generator once the whole song is written.
 */
export function composeUniqueMomentSection(opts: {
  spec: UniqueMomentSpec;
  style: PulseStyleDef;
  startBar: number;
  bars: number;
  keyPc: number;
  scaleId: string;
  /** The song's hook before the moment (hookBefore). */
  hook?: HookNote[];
  callback?: boolean;
}): { notes: PulseNoteEvent[]; hits: PulseDrumHit[] } {
  const { spec, style, startBar, bars, scaleId } = opts;
  const callback = Boolean(opts.callback);
  const lift = callback ? 0 : spec.keyLift ?? 0;
  const chords = spec.progression.chords;
  // A bass solo has no business over a full drop; it does not come back in the callback.
  if (callback && spec.form === 'bass-lead') return { notes: [], hits: [] };
  const range: [number, number] = spec.range ?? [60, 86];
  const notes = composeMomentForm(spec.form ?? 'solo-story', {
    startBar,
    bars,
    // The band reads the moment's chords by the song's absolute bar; the callback's are aligned from 0.
    chordAt: (b) => { const i = callback ? b : startBar + b; return chords[((i % chords.length) + chords.length) % chords.length]; },
    keyPc: (opts.keyPc + lift) % 12,
    scaleId,
    lo: range[0],
    hi: range[1],
    swing: style.swing,
    seed: spec.momentSeed,
    hook: opts.hook ?? [],
    callback,
  });
  return { notes, hits: [] };
}

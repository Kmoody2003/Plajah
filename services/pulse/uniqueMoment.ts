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

import { SCALES, snapToScale } from '../melos/theory';
import {
  createUniqueMomentProgression,
  placePcInRange,
  voiceSmoothClubChord,
  type PulseProgression,
} from './harmony';
import {
  euclidean,
  fnv1a,
  mulberry32,
  swungStepBeat,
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
  /** Which Plajah instrument performs the listener-only section. */
  soloist: SeatRecipe;
  /** Borrowed modal-interchange harmony used exclusively during this section. */
  progression: PulseProgression;
  /** Phrase style for the soloist. */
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

/**
 * Plan a Listener-Unique section inside a track.
 * Mixes the device imprint with the track seed (and optional ephemeral entropy) while staying
 * harmonically compatible with the track's key and style.
 */
export function planUniqueMoment(opts: {
  deviceSeed: number;
  trackSeed: number;
  style: PulseStyleDef;
  baseProgression: PulseProgression;
  keyPc: number;
  /** Pass a fixed salt for deterministic tests, or omit / pass `mintEphemeralSalt()` for one-time-only live moments. */
  ephemeralSalt?: number;
  unrepeatable?: boolean;
}): UniqueMomentSpec {
  const salt = opts.ephemeralSalt ?? 0;
  const momentSeed = fnv1a(`pulse:unique:${opts.deviceSeed >>> 0}:${opts.trackSeed >>> 0}:${salt >>> 0}`);
  const imprint = buildDevicePulseImprint(opts.deviceSeed);
  const r = mulberry32(momentSeed);

  // 55% chance to use the device's signature soloist, 45% chance to feature the genre's custom uniqueSolo
  const useDeviceVoice = r() < 0.55;
  const soloist = useDeviceVoice ? imprint.signatureVoice : opts.style.seats.uniqueSolo;
  const phraseStyle: DevicePulseImprint['phraseStyle'] = useDeviceVoice
    ? imprint.phraseStyle
    : soloist.engine === 'vela'
      ? 'choral-cloud'
      : soloist.engine === 'bajo'
        ? 'hypnotic-acid'
        : soloist.preset.includes('flute')
          ? 'lyrical-solo'
          : soloist.engine === 'volta' || soloist.engine === 'aura'
            ? (opts.style.id === 'peak-techno' || opts.style.id === 'tech-house' ? 'hypnotic-acid' : 'lyrical-solo')
            : 'cascading-arp';

  const progression = createUniqueMomentProgression(opts.baseProgression, opts.keyPc, momentSeed);
  const copy = PULSE_UNIQUE_COPY[momentSeed % PULSE_UNIQUE_COPY.length];

  return {
    shape: uniqueShapeFor(momentSeed),
    momentSeed,
    unrepeatable: opts.unrepeatable ?? salt !== 0,
    soloist,
    progression,
    phraseStyle,
    openLine: copy.open,
    subLine: `${copy.sub} · ${soloist.credit}`,
    closeLine: copy.close,
  };
}

/**
 * Compose the bespoke MIDI solo + shimmering counter-percussion for a Listener-Unique section.
 * Runs inside `[startBar, startBar + bars)`, locked strictly to the shared track's BPM & key,
 * ending with a soaring resolution note that launches straight into the shared Build / Drop 2!
 */
export function composeUniqueMomentSection(opts: {
  spec: UniqueMomentSpec;
  style: PulseStyleDef;
  startBar: number;
  bars: number;
  keyPc: number;
  scaleId: string;
}): { notes: PulseNoteEvent[]; hits: PulseDrumHit[] } {
  const { spec, style, startBar, bars, keyPc, scaleId } = opts;
  const notes: PulseNoteEvent[] = [];
  const hits: PulseDrumHit[] = [];
  const r = mulberry32(spec.momentSeed ^ 0x9e3779b9);
  const sw = style.swing;

  let prevChord: number[] | undefined;
  const keyRootMidi = placePcInRange(keyPc, 60, 71);
  const scaleIv =
    (SCALES.find((s) => s.id === scaleId) ?? SCALES.find((s) => s.id === 'minor'))?.intervals ??
    [0, 2, 3, 5, 7, 8, 10];
  const iv7 = scaleIv.length >= 7 ? scaleIv : [0, 2, 3, 5, 7, 8, 10];
  const degMidi = (base: number, deg: number): number => {
    const oct = Math.floor(deg / iv7.length);
    const idx = ((deg % iv7.length) + iv7.length) % iv7.length;
    return base + oct * 12 + iv7[idx];
  };

  // Spacious, deeply emotional 4-bar soloist phrases (long singing notes & breath — ZERO cheesy busy scales!)
  const LYRICAL_PHRASES: Array<Array<Array<[number, number, number]>>> = [
    [
      [[0, 4, 1.45], [8, 2, 1.35]],
      [[0, 1, 1.95]],
      [[0, 6, 1.45], [8, 4, 1.35]],
      [[0, 2, 1.15], [8, 0, 1.75]],
    ],
    [
      [[0, 0, 1.15], [6, 4, 1.55]],
      [[2, 2, 1.85]],
      [[0, 4, 1.15], [6, 7, 1.55]],
      [[2, 4, 1.05], [8, 0, 1.65]],
    ],
  ];
  const shape = spec.shape ?? 'breakdown';
  // Inside a chorus the soloist is the lead of a full drop: it sits higher and louder.
  const shapeVel = shape === 'chorus' ? 0.06 : 0;
  const sparkleFrom = shape === 'breakdown' ? Math.floor(bars / 2) : shape === 'verse' ? 4 : 0;

  for (let b = 0; b < bars; b++) {
    const bar = startBar + b;
    const t = bar * 4;
    const chord = spec.progression.chords[b % spec.progression.chords.length];
    const voicing = voiceSmoothClubChord(chord, 64, prevChord, { voices: 4, spread: true });
    prevChord = voicing;
    const progress = b / Math.max(1, bars - 1);
    const barIn4 = b % 4;

    if (spec.phraseStyle === 'choral-cloud') {
      // Lush wide modal-interchange choir / resonant swells + singing soprano motif
      for (const n of voicing) {
        notes.push({
          beat: t,
          seat: 'unique',
          midi: n,
          vel: Math.min(0.92, 0.56 + 0.28 * progress),
          len: 3.9,
        });
      }
      const sopranoDeg = [4, 5, 7, 4][barIn4];
      const topNote = Math.min(90, degMidi(keyRootMidi + 12, sopranoDeg));
      notes.push({
        beat: t + (barIn4 % 2 === 0 ? 1.0 : 0.5),
        seat: 'unique',
        midi: topNote,
        vel: 0.62 + 0.22 * progress,
        len: 2.4,
      });
    } else if (spec.phraseStyle === 'cascading-arp') {
      // Smooth, structured 8th-note harmonic harp/bell arpeggio (NEVER random jumps!)
      const arpSeq = [
        voicing[0], voicing[1] ?? voicing[0] + 3, voicing[2] ?? voicing[0] + 7,
        voicing[3] ?? voicing[0] + 10, voicing[0] + 12, voicing[2] ?? voicing[0] + 7,
        voicing[1] ?? voicing[0] + 3, voicing[0] + 12,
      ];
      for (let e = 0; e < 8; e++) {
        if (barIn4 === 3 && e >= 6) continue; // breathe cleanly before next 4-bar phrase
        const midi = Math.min(92, arpSeq[e % arpSeq.length]);
        notes.push({
          beat: t + e * 0.5,
          seat: 'unique',
          midi,
          vel: Math.min(0.92, 0.52 + 0.28 * progress + (e % 4 === 0 ? 0.10 : 0)),
          len: 0.62,
        });
      }
    } else if (spec.phraseStyle === 'hypnotic-acid') {
      // Structured hypnotic acid / Buchla riff or Riddim Wobble solo (locked motif, NOT random jumps!)
      const isWobbleSolo = spec.soloist.engine === 'bajo';
      const root = placePcInRange(chord.rootPc, isWobbleSolo ? 36 : 52, isWobbleSolo ? 47 : 63);
      const wobRates = [1.0, 0.5, 1 / 3, 0.25];
      if (isWobbleSolo) {
        for (const [s, len, rateIdx] of [[0, 1.4, 0], [6, 0.48, 2], [8, 1.0, 1], [12, 0.92, 3]] as const) {
          const jump = s === 12 ? 12 : s === 6 ? 7 : 0;
          const midi = snapToScale(root + jump, keyPc, scaleId);
          notes.push({
            beat: t + s * 0.25,
            seat: 'unique',
            midi: Math.max(33, Math.min(60, midi)),
            vel: Math.min(0.98, 0.80 + progress * 0.16),
            len,
            accent: s === 0 || s === 12,
            wobbleRate: wobRates[(rateIdx + b) % wobRates.length],
          });
        }
      } else {
        const acidBars: Array<Array<[number, number, boolean?]>> = [
          [[0, 0], [3, 7, true], [6, 0], [8, 2], [12, 4, true], [14, 2]],
          [[0, 0], [3, 7, true], [6, 3], [8, 2], [12, 0]],
          [[0, 0], [3, 7, true], [6, 5], [8, 4], [12, 7, true], [14, 5]],
          [[0, 4], [3, 2], [6, 1, true], [8, 0], [12, 4, true], [14, 2]],
        ];
        for (const [s, deg, slide] of acidBars[barIn4]) {
          const midi = Math.max(48, Math.min(84, degMidi(root, deg)));
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'unique',
            midi,
            vel: Math.min(0.94, (s === 0 || slide ? 0.86 : 0.68) + progress * 0.08),
            len: slide ? 0.34 : 0.22,
            ...(slide ? { slide: true } : {}),
            accent: s === 0 || Boolean(slide),
          });
        }
      }
    } else {
      // 'lyrical-solo' — expressive, singing 4-bar sax / flute / CS-80 brass solo anchored to the key!
      // Each 8-bar block alternates phrase and lifts its second half; a chorus peaks in its last 8.
      const block = Math.floor(b / 8);
      const chosenPhrase = LYRICAL_PHRASES[(spec.momentSeed + block) % LYRICAL_PHRASES.length];
      const secondHalfLift = (b % 8) >= 4 || (shape === 'chorus' && b >= bars - 8) ? 12 : 0;
      for (const [s, deg, len] of chosenPhrase[barIn4]) {
        const midi = Math.max(60, Math.min(90, degMidi(keyRootMidi, deg) + secondHalfLift));
        notes.push({
          beat: t + swungStepBeat(s, sw),
          seat: 'unique',
          midi,
          vel: Math.min(0.96, 0.64 + shapeVel + 0.24 * Math.sin(progress * Math.PI) + (s === 0 ? 0.08 : 0)),
          len,
        });
      }
    }

    // Subtle bespoke percussive sparkle unique to this listener's break
    if (b >= sparkleFrom) {
      const sparkle = euclidean(3 + (spec.momentSeed % 3), 16, b % 4);
      for (let s = 0; s < 16; s++) {
        if (sparkle[s]) {
          hits.push({
            beat: t + swungStepBeat(s, sw),
            drum: 'perc',
            vel: 0.28 + 0.18 * progress,
          });
        }
      }
    }
  }

  return { notes, hits };
}

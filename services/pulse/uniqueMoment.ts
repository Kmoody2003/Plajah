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

import { snapToScale } from '../melos/theory';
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

export interface UniqueMomentSpec {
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
  const rhythmMask = euclidean(
    spec.phraseStyle === 'hypnotic-acid' ? 11 : spec.phraseStyle === 'cascading-arp' ? 10 : 6,
    16,
    Math.floor(r() * 4),
  );

  let lastPitch = placePcInRange(keyPc, 66, 77);

  for (let b = 0; b < bars; b++) {
    const bar = startBar + b;
    const t = bar * 4;
    const chord = spec.progression.chords[b % spec.progression.chords.length];
    const voicing = voiceSmoothClubChord(chord, 64, prevChord, { voices: 4, spread: true });
    prevChord = voicing;
    const progress = b / Math.max(1, bars - 1);

    if (spec.phraseStyle === 'choral-cloud') {
      // Lush wide modal-interchange choir / resonant swells + high crystalline overtone voice
      for (const n of voicing) {
        notes.push({
          beat: t,
          seat: 'unique',
          midi: n,
          vel: Math.min(0.92, 0.56 + 0.28 * progress),
          len: 3.9,
        });
      }
      // Floating angel soprano motif on top of the choir
      const topNote = snapToScale(voicing[voicing.length - 1] + 12 + (b % 2 === 1 ? 2 : 0), keyPc, scaleId);
      notes.push({
        beat: t + (b % 2 === 0 ? 1.5 : 0.5),
        seat: 'unique',
        midi: Math.min(91, topNote),
        vel: 0.62 + 0.22 * progress,
        len: 2.2,
      });
    } else if (spec.phraseStyle === 'cascading-arp') {
      // Flowing harp / vibraphone / FM bell polyrhythmic cascade across 2 octaves
      const ladder = [
        ...voicing,
        ...voicing.map((n) => n + 12),
        voicing[0] + 24,
      ];
      let cursor = 0;
      for (let s = 0; s < 16; s++) {
        if (!rhythmMask[s] && s !== 0) continue;
        const idx = (cursor + b * 2) % ladder.length;
        cursor++;
        const midi = Math.min(94, ladder[idx]);
        notes.push({
          beat: t + swungStepBeat(s, sw, (r() - 0.5) * 0.012),
          seat: 'unique',
          midi,
          vel: Math.min(0.95, 0.54 + 0.30 * progress + (s % 4 === 0 ? 0.10 : 0)),
          len: 0.55 + r() * 0.45,
        });
      }
    } else if (spec.phraseStyle === 'hypnotic-acid') {
      // Expressive Buchla/Cytomic 16th-note acid workout — OR gnarly Riddim Wobble solo on BAJO!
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
        for (let s = 0; s < 16; s++) {
          if (!rhythmMask[s]) continue;
          const jump = r() < 0.25 ? 12 : r() < 0.35 ? 7 : r() < 0.3 ? 3 : 0;
          const midi = snapToScale(root + jump, keyPc, scaleId);
          const accent = s % 4 === 0 || r() < 0.30;
          const slide = r() < 0.32;
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'unique',
            midi: Math.max(46, Math.min(86, midi)),
            vel: Math.min(0.96, (accent ? 0.88 : 0.66) + progress * 0.08),
            len: slide ? 0.34 : 0.20,
            slide,
            accent,
          });
        }
      }
    } else {
      // 'lyrical-solo' — expressive saxophone / CS-80 brass / Dyno EP improvisational solo!
      // Plays phrase-based human gestures with breathing rests and melodic arc peaking at bar 6-7
      const targetCenter = Math.round(67 + Math.sin(progress * Math.PI) * 9);
      const phraseSteps = [0, 3, 6, 8, 11, 14];
      for (let i = 0; i < phraseSteps.length; i++) {
        const s = phraseSteps[i];
        // Leave natural musical breaths
        if (i > 0 && r() < (b % 2 === 1 && s >= 10 ? 0.55 : 0.28)) continue;
        const stepMove = Math.round((targetCenter - lastPitch) * 0.45 + (r() - 0.5) * 6);
        let pitch = snapToScale(lastPitch + stepMove, keyPc, scaleId);
        // Resolve strongly to a chord tone on downbeats
        if (s === 0 || s === 8) {
          const ct = voicing[Math.floor(r() * voicing.length)] + 12;
          pitch = Math.abs(ct - lastPitch) <= 9 ? ct : snapToScale(ct - 12, keyPc, scaleId);
        }
        pitch = Math.max(58, Math.min(88, pitch));
        lastPitch = pitch;

        const nextS = phraseSteps[i + 1] ?? 16;
        const maxLen = (nextS - s) * 0.25;
        const len = Math.max(0.30, Math.min(1.85, maxLen * (0.72 + r() * 0.25)));
        notes.push({
          beat: t + swungStepBeat(s, sw, (r() - 0.5) * 0.015),
          seat: 'unique',
          midi: pitch,
          vel: Math.min(0.96, 0.62 + 0.26 * Math.sin(progress * Math.PI) + (s === 0 ? 0.08 : 0)),
          len,
        });
      }
    }

    // Subtle bespoke percussive sparkle unique to this listener's break
    if (b >= Math.floor(bars / 2)) {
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

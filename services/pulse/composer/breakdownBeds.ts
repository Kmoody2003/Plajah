// Pulse 8.3 — Breakdowns that differ from song to song (songIdentity.ts `breakdown`).
//
// Every breakdown was the same bed: sustained chords, a bass pedal, a pad, with the soloist or the
// hook on top — "the breakdowns are the same but a different sound". Now each song draws one of
// twelve designed breakdowns, and each one is an arc in 4-bar units (statement, answer, growth,
// the lift into the build), so a 16-bar breakdown goes somewhere:
//
//   swell · piano-alone · keys-strings · arp-cascade · stab-echo · bass-voice · reharm-lift ·
//   perc-break · counterline · gospel · pulse-chords · halftime
//
// The piano (the keys chair) gets its moments here: the hook moves to the piano, the piano solos
// over the changes (the 8.9 jazz improviser, services/jazz/vocab.ts), or plays church chords with
// passing chords. Borrowed chords (iv, bVI, bVII, the relative) change the song's colour for the
// breakdown only. The listener's own section takes the beds that support a soloist.

import { mulberry32, swungStepBeat, type PulseAutoPoint, type PulseDrumHit, type PulseNoteEvent, type PulseSectionKind } from '../algorithms';
import { parseRomanToken, placePcInRange, voiceSmoothClubChord, type ResolvedChord } from '../harmony';
import { improvise, type Dialect } from '../../jazz/vocab';
import type { Chord, ChordQuality } from '../../jazz/harmony';
import type { BreakdownBed, SongIdentity } from './songIdentity';

export interface BedSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique: boolean;
}

export interface BedInput {
  identity: SongIdentity;
  sections: BedSection[];
  notes: PulseNoteEvent[];
  hits: PulseDrumHit[];
  automation: PulseAutoPoint[];
  /** The chord sounding in an absolute bar (the listener's section uses its own progression). */
  chordAt: (bar: number) => ResolvedChord;
  keyPc: number;
  minor: boolean;
  swing: number;
  seed: number;
  band: boolean;
  /** Improviser dialect for piano solos. */
  dialect: Dialect;
}

const MELODY_TO_KEYS: ReadonlySet<BreakdownBed> = new Set(['piano-alone', 'counterline']);

/** Borrowed progressions for the reharmonised breakdown, by mode. */
const REHARM_MINOR = [['bVImaj7', 'bIIImaj7', 'bVII', 'iv9'], ['iv9', 'bVImaj7', 'bVII', 'V7'], ['bVImaj7', 'bVII', 'i9', 'i9'], ['iv7', 'bVII9', 'bIIImaj7', 'bVImaj7']];
const REHARM_MAJOR = [['IVmaj7', 'iii7', 'vi9', 'bVIImaj7'], ['vi9', 'IVmaj7', 'Imaj7', 'V'], ['IVmaj7', 'iv6', 'Imaj7', 'Imaj7'], ['bVImaj7', 'bVII9', 'Imaj7', 'Imaj7']];

const clampVel = (v: number) => Math.max(0.08, Math.min(1, v));

export function applyBreakdownBeds(inp: BedInput): { bed: BreakdownBed; bars: number } | null {
  const { identity: id, notes } = inp;
  const r = mulberry32((inp.seed ^ 0xb3d5_0a11) >>> 0);
  let done: { bed: BreakdownBed; bars: number } | null = null;

  for (const sec of inp.sections) {
    const isBed = sec.section === 'breakdown' || (sec.isUnique && sec.section === 'unique');
    if (!isBed || sec.bars < 4) continue;
    const b0 = sec.startBar * 4;
    const b1 = (sec.startBar + sec.bars) * 4;
    const inSpan = (n: { beat: number }) => n.beat >= b0 - 0.01 && n.beat < b1 - 0.01;
    const withSolo = sec.isUnique;
    const bed = withSolo ? id.soloBed : id.breakdown;
    const keysSeat: 'keys' | 'harmony' = id.keys ? 'keys' : 'harmony';

    // The hook moves to the piano in the piano breakdowns; otherwise the lead stays as written.
    const leadInSpan = notes.filter((n) => n.seat === 'lead' && inSpan(n));
    const bedSeats = new Set(['harmony', 'pad', 'bass', 'keys']);
    const keep = notes.filter((n) => !(inSpan(n) && bedSeats.has(n.seat)) && !(MELODY_TO_KEYS.has(bed) && !withSolo && n.seat === 'lead' && inSpan(n)));
    notes.length = 0;
    notes.push(...keep);

    const chords: ResolvedChord[] = [];
    for (let k = 0; k < sec.bars; k++) chords.push(inp.chordAt(sec.startBar + k));
    if (bed === 'reharm-lift') {
      const sets = inp.minor ? REHARM_MINOR : REHARM_MAJOR;
      const set = sets[Math.floor(r() * sets.length)];
      for (let k = 0; k < sec.bars; k++) {
        // The last 2 bars return home so the build lands on the song's own chords.
        if (k >= sec.bars - 2) continue;
        const c = parseRomanToken(set[k % set.length], (inp.keyPc + 0) % 12, 2);
        if (c) chords[k] = c;
      }
    }

    const out: PulseNoteEvent[] = [];
    const soloVel = withSolo ? 0.72 : 1; // under a soloist the bed sits back
    let prevKeys: number[] | undefined;
    let prevPad: number[] | undefined;
    let prevHarm: number[] | undefined;
    const units = Math.ceil(sec.bars / 4);

    for (let k = 0; k < sec.bars; k++) {
      const bar = sec.startBar + k;
      const t = bar * 4;
      const ch = chords[k];
      const nextCh = chords[k + 1] ?? inp.chordAt(bar + 1);
      // The arc: unit 0 states, unit 1 answers, unit 2+ grows, the last unit lifts into the build.
      const u = Math.floor(k / 4);
      const lastUnit = u === units - 1 && units > 1;
      const grow = units <= 1 ? k / Math.max(1, sec.bars - 1) : u / (units - 1);
      const keysV = voiceSmoothClubChord(ch, 60, prevKeys, { voices: 4, spread: true });
      prevKeys = keysV;
      const padV = voiceSmoothClubChord(ch, 56, prevPad, { voices: 4, spread: true });
      prevPad = padV;
      const harmV = voiceSmoothClubChord(ch, 64, prevHarm, { voices: 3 });
      prevHarm = harmV;
      const root = placePcInRange(ch.bassPc, 33, 44);
      const pad = (vel: number) => padV.forEach((m) => out.push({ beat: t, seat: 'pad', midi: m, vel: clampVel(vel * soloVel), len: 3.86 }));
      const pedal = (vel: number, len = 3.85) => out.push({ beat: t, seat: 'bass', midi: root, vel: clampVel(vel), len });
      const rolled = (seat: 'keys' | 'harmony', v: number[], vel: number, at = 0, len = 3.7) =>
        v.forEach((m, i) => out.push({ beat: t + at + i * 0.028, seat, midi: m, vel: clampVel((vel - i * 0.03) * soloVel), len: len - i * 0.028 }));
      const broken8 = (seat: 'keys' | 'harmony', v: number[], vel: number) => {
        const order = [0, 2, 1, 3, 2, 1, 3, 2].map((i) => v[Math.min(v.length - 1, i)]);
        order.forEach((m, e) => out.push({ beat: t + swungStepBeat(e * 2, inp.swing), seat, midi: m, vel: clampVel(vel * (e % 2 === 0 ? 1 : 0.78) * soloVel), len: 0.6 }));
      };

      switch (bed) {
        case 'swell':
          harmV.forEach((m) => out.push({ beat: t, seat: 'harmony', midi: m, vel: clampVel(0.5 * soloVel), len: 3.85 }));
          pad(0.6);
          pedal(0.55);
          break;
        case 'piano-alone':
          // Unit 0: the piano alone. Unit 1: the pad joins. Then the bass. The last unit pulses.
          rolled(keysSeat, keysV, 0.62 + 0.14 * grow);
          if (k % 2 === 1) out.push({ beat: t + 2, seat: keysSeat, midi: keysV[keysV.length - 1], vel: clampVel(0.44 * soloVel), len: 1.8 });
          if (u >= 1) pad(0.38 + 0.2 * grow);
          if (u >= 2 || (units <= 2 && k >= sec.bars / 2)) pedal(0.5);
          if (lastUnit && sec.bars >= 8) for (let e = 0; e < 8; e++) harmV.forEach((m) => out.push({ beat: t + e * 0.5, seat: 'harmony', midi: m, vel: clampVel(0.3 + 0.4 * (e / 8)), len: 0.3 }));
          break;
        case 'keys-strings':
          broken8(keysSeat, keysV, 0.56 + 0.12 * grow);
          pad(0.48 + 0.22 * grow);
          if (k >= sec.bars / 2) pedal(0.5);
          break;
        case 'arp-cascade': {
          // 8ths, then 16ths, then 16ths across two octaves: the arp grows over the section.
          const per = u === 0 ? 2 : 4;
          const span = u >= 2 ? 2 : 1;
          const seq: number[] = [];
          for (let o = 0; o < span; o++) for (const m of harmV) seq.push(m + 12 * o);
          for (let i = 0; i < 4 * per; i++) {
            const m = seq[(i + k) % seq.length];
            out.push({ beat: t + swungStepBeat((i * 4) / per, inp.swing), seat: 'harmony', midi: m, vel: clampVel((0.42 + 0.3 * grow) * (i % per === 0 ? 1 : 0.76) * soloVel), len: per === 2 ? 0.42 : 0.22 });
          }
          pad(0.5);
          pedal(0.45);
          break;
        }
        case 'stab-echo':
          // Two stabs a bar, the rest is the echo (harmony delay send opened for the section).
          for (const s of k % 2 === 0 ? [0, 6] : [0, 10]) harmV.forEach((m) => out.push({ beat: t + swungStepBeat(s, inp.swing), seat: 'harmony', midi: m, vel: clampVel(0.6 * soloVel), len: 0.24 }));
          pad(0.34 + 0.2 * grow);
          if (k % 2 === 0) pedal(0.48, 7.6);
          break;
        case 'bass-voice': {
          // The bass sings: chord tones and passing notes in its upper register, under a pad.
          pad(0.5);
          const tones = ch.pcs.map((pc) => placePcInRange(pc, 40, 55)).sort((a, b) => a - b);
          const nextRoot = placePcInRange(nextCh.bassPc, 40, 55);
          const line = k % 2 === 0
            ? [[0, tones[0], 1.5, 0.66], [1.5, tones[Math.min(2, tones.length - 1)], 1, 0.56], [2.5, tones[1] ?? tones[0], 1.5, 0.58]]
            : [[0, tones[Math.min(2, tones.length - 1)], 2, 0.62], [2, tones[1] ?? tones[0], 1, 0.54], [3, nextRoot + (nextRoot > tones[0] ? -1 : 1), 1, 0.5]];
          for (const [b, m, len, v] of line) out.push({ beat: t + b, seat: 'bass', midi: m, vel: clampVel(v * (0.9 + 0.2 * grow)), len: len - 0.06, slide: b > 0 && r() < 0.3 });
          break;
        }
        case 'reharm-lift':
          if (id.keys) rolled('keys', keysV, 0.6 + 0.1 * grow);
          else harmV.forEach((m) => out.push({ beat: t, seat: 'harmony', midi: m, vel: clampVel(0.56 * soloVel), len: 3.85 }));
          pad(0.52 + 0.16 * grow);
          pedal(0.52);
          break;
        case 'perc-break':
          pad(0.36);
          if (k % 2 === 0) pedal(0.5, 1.5);
          break;
        case 'counterline': {
          rolled(keysSeat, keysV.slice(0, 3), 0.48 + 0.1 * grow, 0, 1.9);
          pad(0.3 + 0.2 * grow);
          // The bass moves against the melody: down while the hook climbs, up while it falls.
          const tones = ch.pcs.map((pc) => placePcInRange(pc, 38, 52)).sort((a, b) => a - b);
          const up = k % 2 === 1;
          const seq = up ? tones : [...tones].reverse();
          seq.slice(0, 4).forEach((m, i) => out.push({ beat: t + i, seat: 'bass', midi: m, vel: clampVel(0.52 + (i === 0 ? 0.08 : 0)), len: 0.92 }));
          break;
        }
        case 'gospel': {
          // Church chords: the chord on 1, pumps on the &s, a passing dominant into the next chord on 4.
          const v = keysV;
          rolled(keysSeat, v, 0.62, 0, 1.4);
          for (const s of [6, 10]) v.slice(-3).forEach((m) => out.push({ beat: t + swungStepBeat(s, inp.swing), seat: keysSeat, midi: m, vel: clampVel(0.42 * soloVel), len: 0.36 }));
          const dom = voiceSmoothClubChord({ ...nextCh, rootPc: (nextCh.rootPc + 7) % 12, bassPc: (nextCh.rootPc + 7) % 12, pcs: [0, 4, 7, 10].map((i) => (nextCh.rootPc + 7 + i) % 12) }, 60, v, { voices: 4 });
          dom.forEach((m) => out.push({ beat: t + 3, seat: keysSeat, midi: m, vel: clampVel(0.5 * soloVel), len: 0.9 }));
          pad(0.36);
          out.push({ beat: t, seat: 'bass', midi: root, vel: 0.56, len: 2.6 }, { beat: t + 3, seat: 'bass', midi: placePcInRange((nextCh.rootPc + 7) % 12, 33, 44), vel: 0.48, len: 0.9 });
          break;
        }
        case 'pulse-chords':
          for (let e = 0; e < 8; e++) harmV.forEach((m) => out.push({ beat: t + swungStepBeat(e * 2, inp.swing), seat: 'harmony', midi: m, vel: clampVel((0.4 + 0.3 * grow) * (e % 2 === 0 ? 1 : 0.7) * soloVel), len: 0.22 }));
          pad(0.4);
          pedal(0.46);
          break;
        case 'halftime':
          harmV.forEach((m) => out.push({ beat: t + 2, seat: 'harmony', midi: m, vel: clampVel(0.56 * soloVel), len: 0.4 }));
          pad(0.42);
          out.push({ beat: t, seat: 'bass', midi: root, vel: 0.62, len: 1.8 });
          break;
      }
    }

    // The piano breakdowns: the hook on the piano (one octave down if it sits high), and when the
    // keys chair is a soloist, it takes the second half over the changes.
    if (MELODY_TO_KEYS.has(bed) && !withSolo) {
      const soloFrom = id.keys?.role === 'solo' && sec.bars >= 8 ? b0 + Math.floor(sec.bars / 2) * 4 : b1;
      for (const n of leadInSpan) {
        if (n.beat >= soloFrom) continue;
        out.push({ ...n, seat: keysSeat, midi: n.midi > 84 ? n.midi - 12 : n.midi, vel: clampVel(n.vel * 1.05) });
      }
      if (soloFrom < b1) out.push(...pianoSolo(inp, chords, sec.startBar, soloFrom, b1, keysSeat, r));
    }
    if (bed === 'stab-echo') {
      inp.automation.push({ beat: b0, seat: 'harmony', target: 'delaySend', value: 0.82 }, { beat: b1 - 0.05, seat: 'harmony', target: 'delaySend', value: 0.82 }, { beat: b1, seat: 'harmony', target: 'delaySend', value: 0.3 });
    }
    if (bed === 'pulse-chords' || bed === 'arp-cascade') {
      inp.automation.push({ beat: b0, seat: 'harmony', target: 'cutoff', value: 0.3 }, { beat: b1 - 0.05, seat: 'harmony', target: 'cutoff', value: 0.86 });
    }
    if (bed === 'perc-break' || bed === 'halftime') inp.hits.push(...bedDrums(bed, sec.startBar, sec.bars, inp.swing, r));
    notes.push(...out);
    done = { bed, bars: sec.bars };
  }
  return done;
}

/** The breakdown's own drums: a percussion break, or the half-time groove. */
function bedDrums(bed: BreakdownBed, startBar: number, bars: number, swing: number, r: () => number): PulseDrumHit[] {
  const out: PulseDrumHit[] = [];
  for (let k = 0; k < bars; k++) {
    const t = (startBar + k) * 4;
    const grow = k / Math.max(1, bars - 1);
    if (bed === 'halftime') {
      if (k < 2 && bars > 4) continue;
      out.push({ beat: t, drum: 'kick', vel: 0.82 }, { beat: t + 2, drum: 'snare', vel: 0.78 });
      if (k % 2 === 1) out.push({ beat: t + swungStepBeat(10, swing), drum: 'kick', vel: 0.6 });
      for (let e = 0; e < 8; e++) out.push({ beat: t + swungStepBeat(e * 2, swing), drum: 'hatC', vel: 0.3 + (e % 2 === 0 ? 0.12 : 0) });
    } else {
      // Congas, a shaker and toms build from sparse to full.
      const conga = '...6..5....7.5..';
      for (let s = 0; s < 16; s++) {
        if (conga[s] !== '.' && (k >= 1 || s >= 8)) out.push({ beat: t + swungStepBeat(s, swing) + (r() - 0.5) * 0.01, drum: 'perc', vel: Number(conga[s]) / 10 * (0.8 + 0.25 * grow) });
        if (s % 2 === 0 && k >= bars / 4) out.push({ beat: t + swungStepBeat(s, swing), drum: 'shaker', vel: 0.22 + (s % 4 === 2 ? 0.12 : 0) });
      }
      if (k >= bars / 2) for (const s of [6, 14]) out.push({ beat: t + swungStepBeat(s, swing), drum: 'tom', vel: 0.48 + 0.2 * grow, semis: s === 14 ? -3 : 0 });
      if (k % 2 === 0) out.push({ beat: t, drum: 'kick', vel: 0.55 + 0.25 * grow });
    }
  }
  return out;
}

// ── Piano solo over the breakdown's changes ──────────────────────────────────

export function toJazzChord(c: ResolvedChord): Chord {
  const iv = new Set(c.pcs.map((pc) => (pc - c.rootPc + 12) % 12));
  let quality: ChordQuality;
  if (iv.has(3)) quality = iv.has(6) && iv.has(10) ? 'm7b5' : iv.has(2) && iv.has(10) ? 'm9' : iv.has(10) ? 'm7' : iv.has(9) ? 'm6' : 'min';
  else if (iv.has(11)) quality = 'maj7';
  else if (iv.has(10)) quality = iv.has(2) ? '9' : '7';
  else quality = iv.has(9) ? '6' : 'maj';
  return { root: c.rootPc, quality };
}

function pianoSolo(inp: BedInput, chords: ResolvedChord[], startBar: number, from: number, to: number, seat: 'keys' | 'harmony', r: () => number): PulseNoteEvent[] {
  const line = improvise({
    chordAt: (beat) => toJazzChord(chords[Math.max(0, Math.min(chords.length - 1, Math.floor(beat / 4) - startBar))]),
    keyPc: inp.keyPc,
    blues: inp.dialect === 'blues',
    lo: 62,
    hi: 86,
    centre: 72,
    energyAt: (beat) => 0.45 + 0.4 * ((beat - from) / Math.max(1, to - from)),
  }, from, to - 0.5, inp.dialect, r, { prev: 72, lastPhrase: [] }, 0.85);
  const out: PulseNoteEvent[] = [];
  for (const n of line) {
    if (n.grace !== undefined) out.push({ beat: n.at - 0.08, seat, midi: n.grace, vel: clampVel(n.vel * 0.55), len: 0.08 });
    out.push({ beat: n.at, seat, midi: n.midi, vel: clampVel(n.vel), len: Math.max(0.12, n.len) });
  }
  // The left hand: a rootless voicing on the chord change.
  for (let b = Math.ceil(from / 4); b * 4 < to; b++) {
    const c = chords[Math.max(0, Math.min(chords.length - 1, b - startBar))];
    const v = voiceSmoothClubChord(c, 54, undefined, { voices: 3 });
    v.forEach((m) => out.push({ beat: b * 4 + (b % 2 ? 0.5 : 0), seat, midi: m, vel: 0.4, len: 1.6 }));
  }
  return out;
}

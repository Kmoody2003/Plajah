// Pulse 8.3 — what the music is doing right now, for the picture.
//
// The visuals used to hear only the kick, the section energy, drops and risers. This reads the
// song's own score (every screen has it, and it is the exact music being printed) and turns it into
// the parts a lighting designer follows: the bass line, the lead and how high it sings, the snare,
// the hats' density, the harmony (each chord gets its own colour on the circle of fifths), the build's
// tension, the drop's impact and the calm of a breakdown.
//
// Everything is derived from note times, so the light leads nothing and lags nothing: it is on the
// note. Values are raw envelopes; the player smooths and governs them (flash safety lives there).

import type { PulseTrack } from './trackGenerator';
import { sectionAt } from './trackGenerator';

export interface PulseMusicFrame {
  /** Bass line activity 0..1 (decays ~0.35 s after each note). */
  bass: number;
  /** Lead / hook / soloist activity 0..1. */
  lead: number;
  /** How high the lead sings, 0 (low) .. 1 (high). Holds the last note. */
  leadPitch: number;
  /** Beats since the last snare / clap, and its velocity (for a ring that travels outwards). */
  snareAge: number;
  snareVel: number;
  /** Hi-hat density 0..1 (hits per beat over the last beat, normalised to 16ths). */
  hats: number;
  /** The chord's place on the circle of fifths, 0..1 (C = 0, G = 1/12 ...). */
  chordHue: number;
  /** Beats since the chord last changed. */
  chordAge: number;
  /** Build tension 0..1 (rises through a build, peaks on the last beat). */
  build: number;
  /** Beats since the current drop (or chorus) landed; Infinity outside one. */
  impactAge: number;
  /** Breakdown calm 0..1. */
  calm: number;
  /** Notes per beat across all melodic seats, normalised 0..1 (busy passages light up more). */
  density: number;
}

const LEAD_SEATS = new Set(['lead', 'unique', 'guest']);
const SNARES = new Set(['snare', 'clap', 'snareRoll']);
const HATS = new Set(['hatC', 'hatO', 'shaker', 'ride']);

function lastAtOrBefore(arr: Float64Array, beat: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= beat) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

function countIn(arr: Float64Array, from: number, to: number): number {
  return Math.max(0, lastAtOrBefore(arr, to) - lastAtOrBefore(arr, from));
}

interface Onsets { at: Float64Array; vel: Float32Array; extra: Float32Array }

function onsets(list: Array<{ beat: number; vel: number; extra?: number }>): Onsets {
  list.sort((a, b) => a.beat - b.beat);
  return {
    at: Float64Array.from(list, (x) => x.beat),
    vel: Float32Array.from(list, (x) => x.vel),
    extra: Float32Array.from(list, (x) => x.extra ?? 0),
  };
}

/** Indexes one song's score once; `at(beat)` is then a few binary searches. */
export class PulseMusicReader {
  private readonly bass: Onsets;
  private readonly lead: Onsets;
  private readonly snare: Onsets;
  private readonly hats: Float64Array;
  private readonly all: Float64Array;
  /** Root pitch class per bar (-1 = keep the previous). */
  private readonly barRoot: Int8Array;
  private readonly secPerBeat: number;
  private leadLo = 60;
  private leadHi = 84;

  constructor(private readonly track: PulseTrack) {
    this.secPerBeat = 60 / track.bpm;
    const bass: Array<{ beat: number; vel: number }> = [];
    const lead: Array<{ beat: number; vel: number; extra: number }> = [];
    const all: number[] = [];
    const bars = track.bars;
    const lowest = new Array<number>(bars).fill(999);
    for (const n of track.notes) {
      all.push(n.beat);
      if (n.seat === 'bass') bass.push({ beat: n.beat, vel: n.vel });
      else if (LEAD_SEATS.has(n.seat)) lead.push({ beat: n.beat, vel: n.vel, extra: n.midi });
      // The root: the lowest bass/harmony/pad note that starts in the bar's first beat.
      if (n.seat === 'bass' || n.seat === 'harmony' || n.seat === 'pad') {
        const bar = Math.floor(n.beat / 4);
        if (bar >= 0 && bar < bars && n.beat - bar * 4 < 1 && n.midi < lowest[bar]) lowest[bar] = n.midi;
      }
    }
    this.barRoot = Int8Array.from(lowest, (m) => (m === 999 ? -1 : m % 12));
    // Fill gaps (bars with no new chord note) with the chord still sounding.
    let prev = -1;
    for (let i = 0; i < bars; i++) { if (this.barRoot[i] < 0) this.barRoot[i] = prev; else prev = this.barRoot[i]; }
    if (lead.length) {
      const ms = lead.map((l) => l.extra).sort((a, b) => a - b);
      this.leadLo = ms[Math.floor(ms.length * 0.05)];
      this.leadHi = Math.max(this.leadLo + 7, ms[Math.floor(ms.length * 0.95)]);
    }
    this.bass = onsets(bass);
    this.lead = onsets(lead);
    this.snare = onsets(track.hits.filter((h) => SNARES.has(h.drum)).map((h) => ({ beat: h.beat, vel: h.vel })));
    this.hats = Float64Array.from(track.hits.filter((h) => HATS.has(h.drum)).map((h) => h.beat).sort((a, b) => a - b));
    this.all = Float64Array.from(all.sort((a, b) => a - b));
  }

  /** Decaying envelope from the last few onsets: max(vel · e^(−t/τ)). */
  private env(o: Onsets, beat: number, tauSec: number): number {
    const i = lastAtOrBefore(o.at, beat);
    let v = 0;
    for (let k = i; k >= 0 && k > i - 4; k--) {
      const dt = (beat - o.at[k]) * this.secPerBeat;
      if (dt > tauSec * 5) break;
      v = Math.max(v, o.vel[k] * Math.exp(-dt / tauSec));
    }
    return v;
  }

  at(beat: number): PulseMusicFrame {
    const t = this.track;
    const { span, progress01 } = sectionAt(t, beat);
    const bar = Math.max(0, Math.min(t.bars - 1, Math.floor(beat / 4)));

    const li = lastAtOrBefore(this.lead.at, beat);
    const leadMidi = li >= 0 ? this.lead.extra[li] : (this.leadLo + this.leadHi) / 2;
    const si = lastAtOrBefore(this.snare.at, beat);

    const root = this.barRoot[bar];
    let chordAge = beat - bar * 4;
    for (let b = bar - 1; b >= 0 && b > bar - 16 && this.barRoot[b] === root; b--) chordAge += 4;

    const isImpact = span.section === 'drop' || (span.isUnique && span.label.includes('chorus'));
    const isCalm = span.section === 'breakdown' || (span.isUnique && !span.label.includes('chorus') && !span.label.includes('verse'));

    return {
      bass: this.env(this.bass, beat, 0.35),
      lead: this.env(this.lead, beat, 0.5),
      leadPitch: Math.max(0, Math.min(1, (leadMidi - this.leadLo) / (this.leadHi - this.leadLo))),
      snareAge: si >= 0 ? beat - this.snare.at[si] : 99,
      snareVel: si >= 0 ? this.snare.vel[si] : 0,
      hats: Math.min(1, countIn(this.hats, beat - 1, beat) / 4),
      chordHue: root < 0 ? 0 : ((root * 7) % 12) / 12,
      chordAge,
      build: span.section === 'build' ? Math.pow(progress01, 1.6) : 0,
      impactAge: isImpact ? beat - span.startBar * 4 : Infinity,
      calm: isCalm ? 1 : 0,
      density: Math.min(1, countIn(this.all, beat - 2, beat) / 24),
    };
  }
}

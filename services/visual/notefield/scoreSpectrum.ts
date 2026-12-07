// A spectrum built from the score, for library visualizers that expect an audio texture.
//
// The Pixels/Stage library (Signature Series) reads a 512×2 texture: row 0 is an FFT, row 1 a
// waveform. Instead of measuring the speakers, NoteField writes that texture from what the score
// says is sounding: every note puts its fundamental and a few harmonics in the right bins, kicks
// fill the sub, snares the crack band, hats the air. So a library piece follows the written song
// exactly as NoteField does, and draws the same frame on every screen at the same beat.

import type { NoteFieldScore } from './score';

export const SPEC_BINS = 512;
/** Hz per bin: the library's kit assumes a 44.1 kHz analyser with 512 bins over 0–22 kHz. */
const HZ_PER_BIN = 22050 / SPEC_BINS;

export interface ScoreSpectrum {
  /** 512 × 2 bytes, row 0 FFT, row 1 waveform (128 = silence). */
  bytes: Uint8Array;
  bass: number;
  mid: number;
  treble: number;
  level: number;
}

function lowerBound<T extends { beat: number }>(arr: T[], beat: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].beat < beat) lo = m + 1; else hi = m; }
  return lo;
}

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function scoreSpectrum(score: NoteFieldScore, beat: number, out?: ScoreSpectrum): ScoreSpectrum {
  const s: ScoreSpectrum = out ?? { bytes: new Uint8Array(SPEC_BINS * 2), bass: 0, mid: 0, treble: 0, level: 0 };
  const spec = new Float32Array(SPEC_BINS);
  const add = (bin: number, amt: number, width: number) => {
    const c = Math.round(bin);
    const r = Math.ceil(width * 2);
    for (let b = Math.max(0, c - r); b <= Math.min(SPEC_BINS - 1, c + r); b++) {
      const d = (b - bin) / Math.max(0.5, width);
      spec[b] += amt * Math.exp(-d * d);
    }
  };
  // Sounding notes (and a short release), newest 64.
  const start = lowerBound(score.notes, beat - 16);
  const end = lowerBound(score.notes, beat + 0.001);
  const waveNotes: Array<{ hz: number; amp: number }> = [];
  for (let i = end - 1, n = 0; i >= start && n < 64; i--) {
    const note = score.notes[i];
    const after = beat - note.beat - note.len;
    if (after > 0.5) continue;
    const env = (after <= 0 ? 1 : 1 - after / 0.5) * Math.min(1, (beat - note.beat) / 0.05);
    const amp = note.vel * env * (note.layer === 'pad' ? 0.45 : note.layer === 'bass' ? 0.9 : 0.7);
    const hz = midiHz(note.midi);
    for (let h = 1; h <= 4; h++) add((hz * h) / HZ_PER_BIN, amp / h, 0.8 + h * 0.3);
    if (waveNotes.length < 6) waveNotes.push({ hz, amp });
    n++;
  }
  // Drums, decaying after each hit.
  const h0 = lowerBound(score.hits, beat - 2), h1 = lowerBound(score.hits, beat + 0.001);
  for (let i = h0; i < h1; i++) {
    const h = score.hits[i];
    const dt = beat - h.beat;
    if (h.kind === 'kick') { const a = h.vel * Math.exp(-dt * 7); add(1.2, a * 1.4, 1.5); add(2.5, a, 1.5); }
    else if (h.kind === 'snare') { const a = h.vel * Math.exp(-dt * 5); add(5, a * 0.6, 2); for (let b = 110; b < 190; b += 6) add(b, a * 0.35, 4); }
    else if (h.kind === 'hat') { const a = h.vel * Math.exp(-dt * 14); for (let b = 250; b < 420; b += 10) add(b, a * 0.3, 6); }
    else if (h.kind === 'crash') { const a = h.vel * Math.exp(-dt * 1.2); for (let b = 200; b < 500; b += 12) add(b, a * 0.25, 8); }
    else { const a = h.vel * Math.exp(-dt * 10); add(60 + (i % 7) * 9, a * 0.3, 3); }
  }
  let bass = 0, mid = 0, treble = 0;
  for (let b = 0; b < SPEC_BINS; b++) {
    const v = Math.min(1, spec[b]);
    s.bytes[b] = Math.round(v * 255);
    if (b < 44) bass += v; else if (b < 186) mid += v; else treble += v;
  }
  s.bass = Math.min(1, bass / 10);
  s.mid = Math.min(1, mid / 18);
  s.treble = Math.min(1, treble / 30);
  s.level = Math.min(1, (s.bass + s.mid + s.treble) / 2);
  // Waveform: the few loudest notes as sines over one short window.
  for (let i = 0; i < SPEC_BINS; i++) {
    const t = i / 44100 * 2;
    let x = 0;
    for (const w of waveNotes) x += w.amp * Math.sin(2 * Math.PI * w.hz * t) * 0.35;
    s.bytes[SPEC_BINS + i] = Math.round(128 + Math.max(-1, Math.min(1, x)) * 127);
  }
  return s;
}

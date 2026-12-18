// Pulse 8.3 — Long arcs: 8/16/24/32-bar shapes across the song (songIdentity.ts).
//
// Kenne: "we have to think in 4, 8, 12, 16, 24 and 32-measure arcs", "let a bassline build up over a
// long time, 8 or 16 bars, use arpeggiation, gates, flanger and chorus and the DJ effects we have —
// but not annoying, don't overcompensate". So:
//   • the bass builds over the last 8 or 16 bars before drop 1: roots on the one, then the beats,
//     then the full line, then the full line pushing (velocity), in four stages
//   • an arp grows across the build into drop 2 (8ths → 16ths → two octaves), on the keys or the
//     harmony seat
//   • the pad gates in 16ths over the last 8 bars of the last drop (club songs that asked for it)
//   • the keys answer the hook in the gaps (when the keys chair is a soloist), never over it
//   • a few DJ moves on arc points only (the end of a 16-bar line inside a drop, out of a
//     breakdown): at most identity.djMoves per song and never two within 16 bars, never where the
//     section machinery already put one

import { mulberry32, type PulseFxEvent, type PulseNoteEvent, type PulseSectionKind } from '../algorithms';
import { improvise, type Dialect } from '../../jazz/vocab';
import type { Chord } from '../../jazz/harmony';
import type { SongIdentity } from './songIdentity';

export interface ArcSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique: boolean;
}

export interface ArcInput {
  identity: SongIdentity;
  sections: ArcSection[];
  notes: PulseNoteEvent[];
  fx: PulseFxEvent[];
  seed: number;
  club: boolean;
  /** For the keys' answers: the song's chord in an absolute bar, as a jazz chord. */
  chordAt?: (bar: number) => Chord;
  keyPc: number;
  dialect: Dialect;
  /** Optional style id to enforce genre purity on aggressive DJ moves (e.g. no stutter chops on deep-house). */
  styleId?: string;
}

export interface ArcReport { bassBuild: number; arpBars: number; gateBars: number; answers: number; djMoves: string[] }

const clampVel = (v: number) => Math.max(0.08, Math.min(1, v));

export function applyArcs(inp: ArcInput): ArcReport {
  const { identity: id, sections, notes, fx } = inp;
  const r = mulberry32((inp.seed ^ 0xa4c5_1d77) >>> 0);
  const rep: ArcReport = { bassBuild: 0, arpBars: 0, gateBars: 0, answers: 0, djMoves: [] };
  const drops = sections.filter((s) => s.section === 'drop' && !s.isUnique);
  const firstDrop = drops[0];

  // ── 1. The bass builds over 8 or 16 bars into drop 1 ──
  if (id.bassBuildBars && firstDrop) {
    const endBeat = firstDrop.startBar * 4;
    const span = id.bassBuildBars * 4;
    const startBeat = Math.max(0, endBeat - span);
    const remove = new Set<PulseNoteEvent>();
    for (const n of notes) {
      if (n.seat !== 'bass' || n.beat < startBeat || n.beat >= endBeat) continue;
      const prog = (n.beat - startBeat) / span;
      const stage = Math.min(3, Math.floor(prog * 4));
      const inBar = n.beat - Math.floor(n.beat / 4) * 4;
      if (stage === 0 && inBar > 0.05) remove.add(n);
      else if (stage === 1 && Math.abs(inBar - Math.round(inBar)) > 0.05) remove.add(n);
      else if (stage === 0) n.len = Math.max(n.len, 1.9);
      n.vel = clampVel(n.vel * (0.72 + 0.34 * prog));
    }
    if (remove.size) {
      const kept = notes.filter((n) => !remove.has(n));
      notes.length = 0;
      notes.push(...kept);
    }
    rep.bassBuild = id.bassBuildBars;
  }

  // ── 2. An arp that grows across the build into the last drop ──
  if (id.arpBuild && drops.length) {
    const lastDrop = drops[drops.length - 1];
    const idx = sections.indexOf(lastDrop);
    const build = sections[idx - 1];
    if (build && build.section === 'build' && build.bars >= 4) {
      const seat: 'keys' | 'harmony' = id.keys ? 'keys' : 'harmony';
      for (let k = 0; k < build.bars; k++) {
        const bar = build.startBar + k;
        const t = bar * 4;
        const src = notes.filter((n) => (n.seat === 'harmony' || n.seat === 'pad') && n.beat >= t - 0.01 && n.beat < t + 4);
        const chord = [...new Set(src.map((n) => n.midi))].sort((a, b) => a - b).filter((m) => m >= 55 && m <= 79).slice(0, 4);
        if (chord.length < 2) continue;
        const prog = k / Math.max(1, build.bars - 1);
        const per = prog < 0.34 ? 2 : 4;
        const octaves = prog < 0.67 ? 1 : 2;
        const seq: number[] = [];
        for (let o = 0; o < octaves; o++) for (const m of chord) seq.push(m + 12 * o);
        const lastBar = k === build.bars - 1;
        for (let i = 0; i < 4 * per; i++) {
          if (lastBar && i / per >= 3.5) break; // the breath before the drop
          notes.push({ beat: t + i / per, seat, midi: seq[(i + k * 3) % seq.length], vel: clampVel((0.36 + 0.36 * prog) * (i % per === 0 ? 1 : 0.78)), len: per === 2 ? 0.4 : 0.2 });
        }
        rep.arpBars++;
      }
    }
  }

  // ── 3. The pad gates in the back half of the last drop (club only) ──
  if (inp.club && id.djMoves >= 2 && drops.length >= 2) {
    const d = drops[drops.length - 1];
    const from = (d.startBar + Math.max(0, d.bars - 8)) * 4;
    const to = (d.startBar + d.bars) * 4;
    const gate = '9.6.9.6.9.69.6.9';
    const pads = notes.filter((n) => n.seat === 'pad' && n.beat >= from && n.beat < to && n.len >= 1.5);
    if (pads.length) {
      const set = new Set(pads);
      const kept = notes.filter((n) => !set.has(n));
      for (const p of pads) {
        const end = p.beat + p.len;
        for (let b = Math.ceil(p.beat * 4) / 4; b < end - 0.05; b += 0.25) {
          const s = Math.round((b - Math.floor(b / 4) * 4) * 4) % 16;
          if (gate[s] === '.') continue;
          kept.push({ ...p, beat: b, len: 0.17, vel: clampVel(p.vel * (Number(gate[s]) / 9)) });
        }
      }
      notes.length = 0;
      notes.push(...kept);
      rep.gateBars = d.bars >= 8 ? 8 : d.bars;
    }
  }

  // ── 4. The keys answer the hook in its gaps ──
  if (id.keys?.role === 'solo' && inp.chordAt) {
    for (const d of drops) {
      for (let k = 3; k < d.bars; k += 4) {
        const bar = d.startBar + k;
        const t = bar * 4;
        // A gap: no lead note starting in the last 2 beats of the 4-bar line, and none sounding there.
        const busy = notes.some((n) => (n.seat === 'lead' || n.seat === 'unique') && n.beat < t + 4 && n.beat + n.len > t + 2);
        if (busy || r() < 0.35) continue;
        const line = improvise({
          chordAt: () => inp.chordAt!(bar),
          keyPc: inp.keyPc,
          blues: inp.dialect === 'blues',
          lo: 64, hi: 88, centre: 76,
          energyAt: () => 0.7,
        }, t + 2, t + 4, inp.dialect, r, { prev: 76, lastPhrase: [] }, 1);
        for (const n of line) notes.push({ beat: n.at, seat: 'keys', midi: n.midi, vel: clampVel(n.vel * 0.85), len: Math.max(0.1, Math.min(n.len, t + 4 - n.at)) });
        if (line.length) rep.answers++;
      }
    }
  }

  // ── 5. A few DJ moves, on arc points only ──
  if (id.djMoves > 0) {
    const allowStutter = /dubstep|riddim|glitchcore|stutter-house|trap-festival|jersey-club|footwork|booty-bass|hardstyle|neurofunk|jungle|apex-ritual/.test(inp.styleId ?? '');
    const taken = (beat: number) => fx.some((e) => Math.abs(e.beat - beat) < 16 && (e.kind === 'flangerSweep' || e.kind === 'stutterFade' || e.kind === 'tapeStop'));
    const spots: Array<{ beat: number; kind: PulseFxEvent['kind']; len: number; intensity: number; why: string }> = [];
    for (const d of drops) {
      // The end of each 16-bar line inside a long drop: a flanger/delay throw on pure house, or stutter on bass/chop genres.
      for (let k = 16; k < d.bars; k += 16) {
        const beat = (d.startBar + k) * 4;
        spots.push(!allowStutter || r() < 0.55
          ? { beat: beat - 8, kind: 'flangerSweep', len: 8, intensity: 0.5, why: 'flanger into bar 17 of the drop' }
          : { beat: beat - 2, kind: 'stutterFade', len: 2, intensity: 0.7, why: 'stutter into bar 17 of the drop' });
      }
      // The end of an 8-bar drop phrase before a breakdown: a delay throw.
      const after = sections[sections.indexOf(d) + 1];
      if (after && after.section === 'breakdown') spots.push({ beat: (d.startBar + d.bars) * 4 - 2, kind: 'delayThrow', len: 2, intensity: 0.66, why: 'delay throw into the breakdown' });
    }
    for (const s of sections) {
      if (s.section === 'breakdown' && s.bars >= 8) spots.push({ beat: (s.startBar + s.bars) * 4 - 8, kind: 'flangerSweep', len: 8, intensity: 0.42, why: 'flanger out of the breakdown' });
    }
    // Shuffle (seeded), then keep the first N that are clear of other moves.
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
    for (const s of spots) {
      if (rep.djMoves.length >= id.djMoves) break;
      if (taken(s.beat)) continue;
      fx.push({ kind: s.kind, beat: s.beat, len: s.len, intensity: s.intensity });
      rep.djMoves.push(s.why);
    }
  }
  return rep;
}

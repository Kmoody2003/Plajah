// Pulse 8.3 — what the band does under an "only yours" moment.
//
// A moment used to sit on the same breakdown every time. Each form now asks for its own floor:
//   full          the band as written (a moment that is the last drop)
//   groove-light  kick, snare and hats, softer; no toms, percussion or ghost notes
//   pulse         only the kick and 8th-note hats: a heartbeat under mallets or a phasing cell
//   air           drums, bass, stabs and the hook drop out: the room breathes
//   air-half      air for the first half, then the pulse comes in
//   halftime      the beat at half speed (kick on one, snare on three), 8th hats
//   stutter       the drums gate out on the off-beats of every other bar, like a live edit
// Applied after everything else is written (guests, hat life), so nothing writes over it. Mutates
// `hits`, `notes` and the sidechain `kicks` in place.

import type { PulseDrumHit, PulseNoteEvent } from '../algorithms';
import type { MomentBand } from './forms';

const FILLS = new Set(['perc', 'tom', 'cowbell', 'ghostSnare', 'ride', 'rim', 'conga', 'bongo']);

export function applyMomentBand(
  hits: PulseDrumHit[],
  notes: PulseNoteEvent[],
  kicks: number[],
  startBeat: number,
  endBeat: number,
  band: MomentBand,
  opts: { bassOut?: boolean } = {},
): void {
  if (band === 'full' && !opts.bassOut) return;
  const inR = (b: number) => b >= startBeat && b < endBeat;
  const mid = startBeat + Math.floor((endBeat - startBeat) / 8) * 4;
  const posInBar = (b: number) => (((b - startBeat) % 4) + 4) % 4;
  const on8th = (b: number) => Math.abs(posInBar(b) * 2 - Math.round(posInBar(b) * 2)) < 0.06;

  const modeAt = (b: number): MomentBand => (band === 'air-half' ? (b < mid ? 'air' : 'pulse') : band);
  const keepHit = (h: PulseDrumHit): boolean => {
    if (!inR(h.beat)) return true;
    const mode = modeAt(h.beat);
    const d = h.drum as string;
    switch (mode) {
      case 'air': return false;
      case 'pulse':
        if (d === 'kick') { h.vel *= 0.9; return true; }
        if ((d === 'hatC' || d === 'shaker') && on8th(h.beat)) { h.vel *= 0.7; return true; }
        return false;
      case 'groove-light':
        if (FILLS.has(d)) return false;
        if (d === 'crash') return Math.abs(h.beat - startBeat) < 0.1;
        if (d.startsWith('hat') || d === 'shaker') h.vel *= 0.78;
        if (d === 'snare' || d === 'clap') h.vel *= 0.85;
        return true;
      case 'halftime': {
        const p = posInBar(h.beat);
        if (d === 'kick') return p < 0.06 || (p >= 2.45 && p < 2.8);
        if (d === 'snare' || d === 'clap') return false; // re-placed on beat three below
        if ((d === 'hatC' || d === 'hatO' || d === 'shaker') && on8th(h.beat)) { h.vel *= 0.85; return true; }
        return d === 'crash' && Math.abs(h.beat - startBeat) < 0.1;
      }
      case 'stutter': {
        const bar = Math.floor((h.beat - startBeat) / 4);
        const p = posInBar(h.beat);
        if (bar % 2 === 1 && ((p >= 1.5 && p < 2) || (p >= 3.5 && p < 4))) return false;
        if (bar % 4 === 3 && p >= 3) return d === 'kick' || d === 'snare';
        return true;
      }
      default: return true;
    }
  };
  for (let i = hits.length - 1; i >= 0; i--) if (!keepHit(hits[i])) hits.splice(i, 1);

  if (band === 'halftime') {
    for (let b = startBeat; b < endBeat; b += 4) hits.push({ beat: b + 2, drum: 'snare', vel: 0.92 });
  }

  // Notes: air clears the bass, the stabs and the hook; bass-lead clears the bass.
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (!inR(n.beat) || n.seat === 'unique') continue;
    const air = modeAt(n.beat) === 'air';
    if ((opts.bassOut || air) && n.seat === 'bass') notes.splice(i, 1);
    else if (air && (n.seat === 'harmony' || n.seat === 'lead')) notes.splice(i, 1);
  }

  // Sidechain triggers follow the kicks that are left.
  for (let i = kicks.length - 1; i >= 0; i--) if (inR(kicks[i])) kicks.splice(i, 1);
  for (const h of hits) if (h.drum === 'kick' && inR(h.beat)) kicks.push(h.beat);
  kicks.sort((a, b) => a - b);
  hits.sort((a, b) => a.beat - b.beat);
}

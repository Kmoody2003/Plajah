// NoteField adapter for Pulse 8.3: a PulseTrack becomes a NoteFieldScore (cached per song).

import type { PulseTrack } from '../../pulse/trackGenerator';
import type { NoteFieldHitKind, NoteFieldLayer, NoteFieldScore } from './score';

const LAYER: Record<string, NoteFieldLayer> = { bass: 'bass', harmony: 'chord', pad: 'pad', lead: 'lead', unique: 'voice', guest: 'voice' };
const HIT: Record<string, NoteFieldHitKind> = {
  kick: 'kick', subKick: 'kick', snare: 'snare', clap: 'snare', snareRoll: 'snare', ghostSnare: 'perc',
  hatC: 'hat', hatO: 'hat', ride: 'hat', shaker: 'hat', crash: 'crash', rim: 'perc', cowbell: 'perc', perc: 'perc', tom: 'perc',
};

const cache = new WeakMap<PulseTrack, NoteFieldScore>();

export function noteFieldFromPulse(track: PulseTrack): NoteFieldScore {
  const hit = cache.get(track);
  if (hit) return hit;
  const score: NoteFieldScore = {
    notes: track.notes.map((n) => ({ beat: n.beat, len: Math.max(0.05, n.len), midi: n.midi, vel: n.vel, layer: LAYER[n.seat] ?? 'lead' })),
    hits: track.hits.map((h) => ({ beat: h.beat, kind: HIT[h.drum] ?? 'perc', vel: h.vel })),
    sections: track.sections.map((s) => ({
      startBeat: s.startBar * 4, endBeat: (s.startBar + s.bars) * 4,
      kind: s.isUnique ? 'unique' : s.section, energyStart: s.energyStart, energyEnd: s.energyEnd,
    })),
    keyPc: track.keyPc,
    bpm: track.bpm,
    seed: track.seed,
  };
  cache.set(track, score);
  return score;
}

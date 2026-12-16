import type { PulseTrack } from '../pulse/trackGenerator';

export interface VocalTone { t: number; dur: number; midi: number }

// Work against the actual recorded take's score. Leave the rhythm section and
// instrumental breaks untouched. Keep the attack of the keys over doubled pads.
export function accompanySinger(track: PulseTrack, score: readonly VocalTone[]) {
  const skip = new Set<PulseTrack['notes'][number]>();
  const rate = track.bpm / 60;
  for (const p of track.vocal) {
    const start = p.bar * 4;
    const end = start + p.bars * 4;
    const line = score.filter(v => v.t >= p.stemStartSec && v.t < p.stemStartSec + p.stemDurSec)
      .map(v => ({ beat: start + (v.t - p.stemStartSec) * rate, len: v.dur * rate, midi: v.midi }));
    if (!line.length) continue;
    const band = track.notes.filter(n => n.beat >= start && n.beat < end &&
      (n.seat === 'keys' || n.seat === 'harmony' || n.seat === 'pad'));
    const rank = (s: string) => s === 'pad' ? 2 : s === 'harmony' ? 1 : 0;
    band.sort((a,b) => rank(a.seat) - rank(b.seat) || b.len - a.len);
    const kept: typeof band = [];
    for (const n of band) {
      const doubled = kept.find(k => k.midi === n.midi && Math.abs(k.beat - n.beat) < 0.05);
      if (doubled) {
        // Preserve a long bed beneath a short stab without doubling its attack at full level.
        if (n.seat === 'pad' && n.len > doubled.len + 0.75) n.vel *= 0.48;
        else { skip.add(n); continue; }
      }
      const over = line.filter(v => Math.min(v.beat + v.len, n.beat + n.len) - Math.max(v.beat, n.beat) > 0.06);
      const rub = over.find(v => v.len >= 0.75 && [1,11].includes(Math.abs(n.midi - v.midi) % 12));
      if (rub) {
        // Release into the sung landing. A passing second is fine, a sustained one needs space.
        if (rub.beat - n.beat > 0.35) n.len = rub.beat - n.beat - 0.06;
        else if (kept.some(k => k.beat <= n.beat + 0.06 && k.beat + k.len > n.beat + 0.1)) {
          skip.add(n); continue;
        } else n.vel *= 0.48;
      }
      if (over.length) {
        const high = n.midi >= 72;
        const busy = p.section === 'bridge' && n.len < 0.5;
        if ((high || busy) && Math.abs(n.beat - Math.round(n.beat)) > 0.08) {
          skip.add(n); continue;
        }
        n.vel *= high ? 0.55 : p.section === 'bridge' ? 0.78 : 0.91;
      }
      kept.push(n);
    }
  }
  track.notes = track.notes.filter(n => !skip.has(n));
}

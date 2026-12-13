// Pulse 8.3 — designed transition FX (docs/pulse/pulse-composition-plan.md §3.5, Phase 3).
//
// Builds, drops and exits were marked with oscillator + noise sketches (a saw siren, a sine sub
// bomb, a filtered noise exhale). Chora ships sound-designed FX patches for exactly these moments;
// here they play on ONDA:
//   riser      → "Hyperspace Festival Riser"  (hypersaw + noise; Env 2 climbs pitch, cutoff, morph)
//   subImpact  → "Seismic Sub Drop Impact"    (octave-diving sub bomb with drive)
//   downlifter → "Quantum Downlifter Meltdown" (tape-stop fold decay)
// Each riser's Env 2 attack is set from its length (env time = 0.001 + 12·n³ s), so the climb peaks
// exactly on the drop whatever the tempo or build length. An event is always rendered whole from
// its own start (so a riser that spans two phrases sounds the same in both), cached per track and
// event, and peak-normalised to a per-kind level.
import { Instrument, getModule } from '../melos/beats/engine/InstrumentHost';
import { E, env } from '../melos/instruments/onda/params';
import { applyPatch as applyOndaPatch } from '../melos/instruments/onda/patch';
import { findPreset as findOndaPreset } from '../melos/instruments/onda/presets';
import type { PulseFxEvent, PulseFxKind } from './algorithms';
import type { PulseTrack } from './trackGenerator';

export const DESIGNED_FX: Partial<Record<PulseFxKind, { preset: string; octave: number; peakDb: number; tailSec: number }>> = {
  riser: { preset: 'Hyperspace Festival Riser', octave: 4, peakDb: -15, tailSec: 0.6 },
  subImpact: { preset: 'Seismic Sub Drop Impact', octave: 2, peakDb: -7.5, tailSec: 0.4 },
  downlifter: { preset: 'Quantum Downlifter Meltdown', octave: 4, peakDb: -17, tailSec: 0.8 },
};

/** Normalised env time for `sec` seconds (inverse of the engine's 0.001 + 12·n³). */
export function envNorm(sec: number): number {
  return Math.max(0, Math.min(1, Math.cbrt(Math.max(0, sec - 0.001) / 12)));
}

const cache = new Map<string, Promise<AudioBuffer | null>>();
const MAX = 24;
/** The longest climb ONDA's envelopes can draw, less a margin. */
const CLIMB_MAX = 11.5;

function eventKey(track: PulseTrack, ev: PulseFxEvent, sr: number): string {
  return `${track.seed}|${track.style.id}|${ev.kind}|${ev.beat}|${ev.len}|${ev.intensity}|${sr}`;
}

async function renderEvent(track: PulseTrack, ev: PulseFxEvent, sr: number): Promise<AudioBuffer | null> {
  const spec = DESIGNED_FX[ev.kind];
  if (!spec) return null;
  const preset = findOndaPreset(spec.preset);
  if (!preset) return null;
  const spb = 60 / track.bpm;
  const isOneShot = ev.kind === 'subImpact';
  const holdSec = isOneShot ? Math.min(2.4, Math.max(1.2, ev.len * spb)) : ev.len * spb;
  const totalSec = holdSec + spec.tailSec + 0.6;
  await getModule();
  const off = new OfflineAudioContext(2, Math.ceil(totalSec * sr), sr);
  const inst = await Instrument.create(off, {});
  try {
    await inst.whenReady();
    inst.setTempo(track.bpm / 60);
    applyOndaPatch(inst, structuredClone(preset));
    // ONDA's envelopes top out at 12 s (0.001 + 12·n³). A longer riser (a 31-beat build at 120 BPM is
    // 15.5 s) used to peak at 12 s and then sit at full pitch, cutoff and noise until the drop, the
    // "white-noise feedback build, like something ran away" Kenne heard (2026-12-11). So a long riser
    // starts late: the note begins CLIMB_MAX before the drop and the climb still lands on it.
    let onsetSec = 0;
    if (ev.kind === 'riser') {
      const climb = Math.min(holdSec, CLIMB_MAX);
      onsetSec = holdSec - climb;
      // Climb lands on the drop: Env 2 (pitch/cutoff/morph) over the whole climb, amp a little faster.
      inst.setParams([[env(1, E.ATTACK), envNorm(climb)], [env(0, E.ATTACK), envNorm(climb * 0.55)]]);
    } else if (ev.kind === 'downlifter') {
      inst.setParams([[env(1, E.DECAY), envNorm(Math.min(holdSec, CLIMB_MAX))], [env(0, E.DECAY), envNorm(Math.min(holdSec * 1.1, CLIMB_MAX))]]);
    }
    inst.output.connect(off.destination);
    const midi = 12 * spec.octave + ((track.keyPc % 12) + 12) % 12;
    const v = inst.scheduleNoteOn(midi, Math.max(0.4, Math.min(1, ev.intensity)), Math.round(onsetSec * sr));
    inst.scheduleNoteOff(v, Math.round(holdSec * sr));
    await inst.flush();
    const buf = await off.startRendering();
    // Peak-normalise to the kind's level (scaled by intensity).
    let peak = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    }
    if (peak < 1e-5) return null;
    const g = (Math.pow(10, spec.peakDb / 20) * (0.6 + 0.4 * ev.intensity)) / peak;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] *= g;
    }
    return buf;
  } finally {
    try { inst.dispose(); } catch { /* */ }
  }
}

/** The whole rendered event (from its own start), or null when the kind has no designed patch. */
export function designedFxBuffer(track: PulseTrack, ev: PulseFxEvent, sr: number): Promise<AudioBuffer | null> {
  if (!DESIGNED_FX[ev.kind]) return Promise.resolve(null);
  const key = eventKey(track, ev, sr);
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const job = renderEvent(track, ev, sr).catch((err) => { console.warn('[pulse] designed FX fallback:', err); return null; });
  cache.set(key, job);
  while (cache.size > MAX) cache.delete(cache.keys().next().value as string);
  return job;
}

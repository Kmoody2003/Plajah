// Pulse 8.3 — MEKA drum one-shots (docs/pulse/pulse-composition-plan.md §3.5, Phase 3).
//
// Every track already builds a key-tuned MEKA kit (pulseKit.ts: toms at 2× the key root, perc at
// 4×, an 808 sub tuned to the root, a booty cowbell, a rim) — but the renderer only ever played
// the generic club one-shots, so none of that tuning reached the speakers. Here the pitched and
// colour voices render through the real MEKA drum synth (drumSynthVoice.playDrumSynth), once per
// patch / velocity level / pitch, and are level-matched to the club one-shot they replace so the
// kit balance the mix was tuned on holds. Kick, snare, clap, hats and cymbals stay on the club
// layer (it is the punch the bus compressor and sidechain were calibrated around).
import type { DrumSynthPatch } from '../melos/beats/drumSynth';
import { playDrumSynth } from '../melos/beats/engine/drumSynthVoice';
import { drumSynthLength } from '../melos/beats/drumSynth';
import type { PulseDrumVoice } from './pulseKit';

/** Voices that play through MEKA at full instrument depth. */
export const MEKA_VOICES: ReadonlySet<PulseDrumVoice> = new Set<PulseDrumVoice>([
  'subKick', 'tom', 'perc', 'rim', 'cowbell', 'shaker', 'ghostSnare',
]);

const cache = new Map<string, Promise<AudioBuffer>>();
const MAX = 96;

const velLevel = (v: number) => (v >= 0.8 ? 1 : v >= 0.55 ? 0.72 : 0.48);

/** Render (or reuse) one MEKA hit at `sr`. Velocity is bucketed to three tone levels. */
export function renderMekaOneShot(patch: DrumSynthPatch, vel: number, sr: number): Promise<AudioBuffer> {
  const tv = velLevel(vel);
  const key = `${patch.engine}|${patch.model}|${JSON.stringify(patch.params)}|${tv}|${sr}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const len = Math.max(0.08, Math.min(3, drumSynthLength(patch) * (patch.engine === 'hat' ? 3.5 : 1.2) + 0.1));
  const job = (async () => {
    const off = new OfflineAudioContext(1, Math.ceil(len * sr), sr);
    playDrumSynth(off, off.destination, patch, 0, tv, 0, 1, 1);
    return off.startRendering();
  })();
  cache.set(key, job);
  while (cache.size > MAX) cache.delete(cache.keys().next().value as string);
  return job;
}

const peaks = new WeakMap<AudioBuffer, number>();
function peakOf(buf: AudioBuffer): number {
  const known = peaks.get(buf);
  if (known !== undefined) return known;
  let p = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
  }
  peaks.set(buf, p);
  return p;
}

/** Gain that brings `meka` to the peak of the club one-shot it replaces (bounded). */
export function matchPeakGain(meka: AudioBuffer, club: AudioBuffer | undefined): number {
  const pm = peakOf(meka);
  if (pm < 1e-5) return 0;
  const pc = club ? peakOf(club) : 0.7;
  return Math.max(0.1, Math.min(6, (pc || 0.7) / pm));
}

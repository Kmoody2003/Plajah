// Drummer audition — hear a drummer preset straight from the library, before anything is written
// into the Group. Plays the drummer's performance on the preset's era kit (Drum Synth, so nothing
// to fetch) through its own small Web Audio graph, and keeps going with a fresh take each phrase
// until stopped. Sampler kits get their crush and lowpass here too, so the preview sounds like
// the kit. Browser only; the doc is never touched.

import { newDrumSynth, type DrumSynthPatch } from '../drumSynth';
import { playDrumSynth } from '../engine/drumSynthVoice';
import { eraKitById, type EraPad } from './eraKits';
import { performDrums } from './performer';
import { DRUM_ROLES, type DrumRole } from './roles';
import type { DrummerPreset } from './library';

const FALLBACK: Record<DrumRole, DrumRole[]> = {
  kick: ['kick2', 'sub'], kick2: ['kick'], sub: ['kick2', 'kick'], tomLow: ['tomMid', 'tomHi'], snare: ['snare2', 'clap'], clap: ['snare'],
  snare2: ['snare'], rim: ['snare2', 'snare'], chat: ['phat'], ohat: ['chat'], phat: ['chat'], ride: ['chat'], tomHi: ['tomMid', 'tomLow'],
  tomMid: ['tomHi', 'tomLow'], crash: ['ride', 'ohat'], perc: ['rim', 'chat'],
};

export interface Audition { stop(): void; readonly playing: boolean }

let shared: AudioContext | null = null;
function audioCtx(): AudioContext {
  if (!shared || shared.state === 'closed') {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    shared = new AC();
  }
  return shared;
}

/** Start auditioning `preset` at `bpm` for `bars`-bar phrases; call stop() on the result. Must run from a click. */
export function startAudition(preset: DrummerPreset, bpm: number, bars: number, onEnd?: () => void): Audition {
  const ctx = audioCtx();
  void ctx.resume();
  const kit = eraKitById(preset.kit);
  const out = ctx.createGain(); out.gain.value = 0.55;
  let head: AudioNode = out;
  if (kit?.grit) {
    // Sampler grit: lowpass where the converters rolled off, plus a gentle bit-crush.
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kit.grit.lowpassHz; lp.Q.value = 0.5;
    const ws = ctx.createWaveShaper();
    const steps = 2 ** Math.max(4, Math.min(16, kit.grit.bits)) / 2;
    const curve = new Float32Array(4096);
    for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = Math.round(x * steps) / steps; }
    ws.curve = curve;
    head.connect(lp).connect(ws); head = ws;
  }
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
  head.connect(comp).connect(ctx.destination);

  const patches = new Map<DrumRole, { patch: DrumSynthPatch; pad: EraPad }>();
  for (const role of DRUM_ROLES) {
    const pad = kit?.pads[role] ?? FALLBACK[role].map((r) => kit?.pads[r]).find(Boolean);
    if (pad) patches.set(role, { pad, patch: newDrumSynth(pad.engine, pad.model, pad.params ?? {}) });
  }
  const panners = new Map<number, StereoPannerNode>();
  const panTo = (p: number) => {
    let n = panners.get(p);
    if (!n) { n = ctx.createStereoPanner(); n.pan.value = p; n.connect(out); panners.set(p, n); }
    return n;
  };

  const stepSec = 60 / bpm / 4;
  const phraseSec = bars * 16 * stepSec;
  let playing = true;
  let seed = (Math.random() * 2 ** 31) | 0;
  let start = ctx.currentTime + 0.12;
  const timers: number[] = [];

  const schedule = (t0: number) => {
    const perf = performDrums({ groove: preset.groove, drummer: preset.drummer, bars, bpm, seed: seed++ });
    for (const h of perf.hits) {
      const v = patches.get(h.role);
      if (!v) continue;
      const t = t0 + Math.max(0, h.pos) * stepSec;
      const gainDb = v.pad.gainDb ?? 0;
      const g = ctx.createGain(); g.gain.value = Math.pow(10, gainDb / 20);
      g.connect(panTo(v.pad.pan ?? 0));
      try { playDrumSynth(ctx, g, v.patch, t, h.vel, (v.pad.semis ?? 0) + (kit?.grit?.semis ?? 0)); } catch { /* one bad voice never stops the take */ }
    }
  };

  const tick = () => {
    if (!playing) return;
    schedule(start);
    start += phraseSec;
    // Schedule the next phrase a little before this one ends.
    timers.push(window.setTimeout(tick, Math.max(50, (start - ctx.currentTime - 0.4) * 1000)));
  };
  tick();

  return {
    get playing() { return playing; },
    stop() {
      if (!playing) return;
      playing = false;
      timers.forEach((id) => window.clearTimeout(id));
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.08);
      window.setTimeout(() => { try { out.disconnect(); comp.disconnect(); } catch { /* already gone */ } }, 200);
      onEnd?.();
    },
  };
}

// Melos Beats — voice allocation, AHDSR envelopes, chokes, holds. The live trigger path runs
// through here with NO React and no async: a MIDI hit must reach start(when) in the same task
// it arrived in. Trigger lineage: components/DJModeView.tsx:573-620, upgraded with polyphony
// caps, envelopes, click-free chokes, and sustain (held pads + legato-gated steps).

import { padLayersLive, type GrooveDoc, type PadConfig, type SampleRef } from '../grooveDoc';
import type { BeatsGraph } from './graph';
import { playSynthVoiceHit } from './synthVoices';
import { playDrumSynthHit } from './drumSynthVoice';
import { cutoffHz, tailMul, type StepMods } from './stepMods';

export type { StepMods } from './stepMods';

interface LiveVoice {
  padIdx: number;
  choke: number;
  gain: GainNode;
  src: AudioBufferSourceNode | null; // null for synth voices (they self-stop)
  releaseMs: number;
  held: boolean;                     // sustaining until release(padIdx) — live pad press
  endsAt: number;
}

const MAX_VOICES_PER_PAD = 8;
const CHOKE_RAMP = 0.004;  // 4ms ≈ 192 samples @48k — inaudible as a click, fast enough for hats
const MAX_HOLD_SEC = 30;   // safety cap for a held pad nobody releases

export function applyVelCurve(pad: PadConfig, vel127: number): number {
  const v = Math.max(0, Math.min(1, vel127 / 127));
  const curved = pad.velCurve === 'soft' ? Math.sqrt(v) : pad.velCurve === 'hard' ? v * v : v;
  // A layered (multi-sampled) pad already carries the dynamics in its recordings: a soft hit plays
  // a softly struck take. A full taper on top would bury the soft layers, so it gets a gentle one.
  return Math.pow(curved, padLayersLive(pad) ? 0.6 : 1.6); // perceptual gain taper
}

/** The take a hit plays on a layered pad: velocity picks the layer, a rotating counter the round robin. */
export function pickLayerSample(pad: PadConfig, vel127: number, rr: number): SampleRef | null {
  if (!padLayersLive(pad)) return pad.sample;
  const layers = pad.layers!;
  const layer = layers.find((l) => vel127 <= l.maxVel) ?? layers[layers.length - 1];
  if (!layer?.samples.length) return pad.sample;
  return layer.samples[rr % layer.samples.length];
}

export class VoiceBank {
  private live: LiveVoice[] = [];
  private buffers = new Map<string, AudioBuffer>(); // SampleRef.key → decoded buffer
  private rr = new Map<number, number>();            // pad → round-robin counter (layered pads)

  constructor(private graph: BeatsGraph) {}

  setBuffer(key: string, buf: AudioBuffer) { this.buffers.set(key, buf); }
  getBuffer(key: string): AudioBuffer | undefined { return this.buffers.get(key); }
  hasBuffer(key: string) { return this.buffers.has(key); }
  bufferEntries(): [string, AudioBuffer][] { return [...this.buffers.entries()]; }
  clearBuffers() { this.buffers.clear(); }

  activeCount(): number {
    const now = this.graph.ctx.currentTime;
    this.live = this.live.filter((v) => v.endsAt > now);
    return this.live.length;
  }

  /**
   * Sample-accurate trigger. `when` defaults to now; the scheduler passes future times.
   * gateSec: note length for sequenced/drawn notes — the envelope releases at t+gate.
   *          Omitted on live pad hits: sustain>0 pads then HOLD until release(padIdx).
   * semiOffset: per-note pitch (piano-roll notes), added to the pad's own tuning.
   * panOverride: per-step pan (Glass), replaces the pad strip's pan for this hit only via a
   *              private StereoPanner in the voice — so overlapping hits don't fight one panner.
   * destOverride: route this hit through a Step-FX chain input instead of the pad bus (feature 2).
   * skipChoke: pitched notes (piano-roll / melo lane) are polyphonic — a chord or an overlapping
   *            melody must NOT choke itself. Choke stays a drum-articulation feature for the step
   *            row (open/closed hat pairs), never for the pitch roll.
   * mods: per-step graph lanes — a private low-pass for this hit, and a longer/shorter tail.
   */
  trigger(doc: GrooveDoc, padIdx: number, vel127: number, when?: number, gateSec?: number, semiOffset = 0, panOverride?: number, destOverride?: AudioNode, skipChoke = false, mods?: StepMods): void {
    const ctx = this.graph.ctx;
    const pad = doc.kit[padIdx];
    if (!pad || pad.mute) return;
    const t = Math.max(when ?? ctx.currentTime, ctx.currentTime);
    const gain = applyVelCurve(pad, vel127);
    if (gain <= 0) return;

    if (!skipChoke) this.chokeGroup(pad.choke, t);
    this.reap(t);

    const dest = destOverride ?? this.graph.padDestination(padIdx);
    const env = pad.env;
    const atk = Math.max(0.001, (env.attackMs || 0) / 1000);
    const hold = Math.max(0, (env.holdMs || 0) / 1000);
    const tail = mods?.rel !== undefined ? tailMul(mods.rel) : 1;
    const dec = Math.max(0.005, ((env.decayMs || 0) / 1000) * (env.sustain > 0.001 ? 1 : tail));
    const sus = Math.max(0, Math.min(1, env.sustain || 0));
    const rel = Math.max(0.005, ((env.releaseMs || 80) / 1000) * (env.sustain > 0.001 ? tail : 1));
    const sustaining = sus > 0.001;
    const heldLive = sustaining && gateSec === undefined;

    // Mono retrigger for a sustaining (bass/sub) pad on the DRUM row: end any voice still sounding
    // on this pad before the new one starts. Without it, a looping bass note's release tail (and
    // its next pitch-drop transient) overlaps the next hit and the two detuned oscillators BEAT —
    // which reads as random pitch wobble on the drums, and as one note "cancelling" the other.
    // Pitched melo/piano-roll notes (skipChoke) stay fully polyphonic — chords must not self-cut.
    if (sustaining && !skipChoke) {
      for (const v of this.live) {
        if (v.padIdx === padIdx && v.endsAt > t) this.kill(v, t);
      }
    }
    // For a gated note the whole envelope is pre-scheduled (sample-accurate, works offline).
    const gate = sustaining && gateSec !== undefined ? Math.max(gateSec, atk + hold) : 0;

    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, t);
    vGain.gain.linearRampToValueAtTime(gain, t + atk);
    vGain.gain.setValueAtTime(gain, t + atk + hold);
    let audibleEnd: number;
    if (!sustaining) {
      vGain.gain.exponentialRampToValueAtTime(0.0001, t + atk + hold + dec);
      audibleEnd = t + atk + hold + dec;
    } else {
      const susLevel = Math.max(gain * sus, 0.0001);
      vGain.gain.exponentialRampToValueAtTime(susLevel, t + atk + hold + dec);
      if (heldLive) {
        audibleEnd = t + MAX_HOLD_SEC; // until release(padIdx) or the cap
      } else {
        // Param value persists at susLevel after the decay ramp; pin it at the gate end and
        // release from there — fully pre-scheduled, no timers.
        const tR = t + gate;
        vGain.gain.setValueAtTime(susLevel, Math.max(tR, t + atk + hold + dec));
        vGain.gain.exponentialRampToValueAtTime(0.0001, Math.max(tR, t + atk + hold + dec) + rel);
        audibleEnd = Math.max(tR, t + atk + hold + dec) + rel;
      }
    }
    // Per-step low-pass (graph lane): a private filter for this hit only.
    let out: AudioNode = vGain;
    if (mods?.cut !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(cutoffHz(mods.cut), t);
      f.Q.setValueAtTime(0.7 + Math.max(0, Math.min(1, mods.res ?? 0)) * 17, t);
      vGain.connect(f);
      out = f;
    }
    // Per-step pan: a private panner between the voice and the pad bus, so a hard-left hit and a
    // hard-right hit on the same pad don't clobber a shared StereoPanner.
    if (panOverride !== undefined && Math.abs(panOverride) > 0.001) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panOverride)), t);
      out.connect(panner); panner.connect(dest);
    } else {
      out.connect(dest);
    }

    const semis = (pad.pitchSemis || 0) + semiOffset;

    if (pad.source === 'synth' || !pad.sample) {
      const srcSec = Math.min(audibleEnd - t + 0.1, MAX_HOLD_SEC);
      // Rendered once, played like a sample (hitCache.ts) — live synthesis per hit overran the
      // audio thread on busy patterns. Velocity shapes the drum synth's tone; level is vGain's.
      if (pad.drumSynth) playDrumSynthHit(ctx, vGain, pad.drumSynth, t, Math.min(1, vel127 / 127), semis, srcSec);
      else playSynthVoiceHit(ctx, vGain, pad.synthVoice || 'kick', t, semis, srcSec);
      if (this.countForPad(padIdx) >= MAX_VOICES_PER_PAD) this.stealOldest(padIdx, t);
      this.live.push({ padIdx, choke: pad.choke, gain: vGain, src: null, releaseMs: env.releaseMs || 80, held: heldLive, endsAt: audibleEnd });
      return;
    }

    // Layered pad: velocity layer + round robin. A take that isn't resident yet falls back to the
    // pad's main sample rather than dropping the hit.
    let buf: AudioBuffer | undefined;
    if (pad.layers) {
      const n = this.rr.get(padIdx) ?? 0;
      this.rr.set(padIdx, n + 1);
      const take = pickLayerSample(pad, vel127, n);
      if (take) buf = this.buffers.get(take.key);
    }
    buf ??= this.buffers.get(pad.sample.key);
    if (!buf) { try { vGain.disconnect(); } catch { /* */ } return; } // not resident — silent miss beats a late hit

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, semis / 12);
    src.connect(vGain);
    const rate = src.playbackRate.value || 1;
    const naturalEnd = t + Math.max(0, (buf.duration - (pad.startSec || 0)) / rate);
    // A sample can't sustain past its own material — the envelope holds, the buffer decides.
    const endsAt = Math.min(audibleEnd, naturalEnd);
    src.start(t, pad.startSec || 0);
    src.stop(Math.min(naturalEnd, audibleEnd + 0.05));

    if (this.countForPad(padIdx) >= MAX_VOICES_PER_PAD) this.stealOldest(padIdx, t);
    this.live.push({ padIdx, choke: pad.choke, gain: vGain, src, releaseMs: env.releaseMs || 80, held: heldLive, endsAt });
  }

  /** Note-off for held pads (pointer up / key up / MIDI note-off). */
  release(padIdx: number, when?: number): void {
    const t = Math.max(when ?? this.graph.ctx.currentTime, this.graph.ctx.currentTime);
    for (const v of this.live) {
      if (v.padIdx !== padIdx || !v.held || v.endsAt <= t) continue;
      v.held = false;
      const relSec = Math.max(0.005, v.releaseMs / 1000);
      try {
        const g = v.gain.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
        if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
        else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
        g.exponentialRampToValueAtTime(0.0001, t + relSec);
        v.src?.stop(t + relSec + 0.05);
      } catch { /* voice already ended */ }
      v.endsAt = t + relSec;
    }
  }

  stopAll(at?: number): void {
    const t = at ?? this.graph.ctx.currentTime;
    for (const v of this.live) this.kill(v, t);
    this.live = [];
  }

  // ---- internals ----

  private chokeGroup(group: number, t: number) {
    if (!group) return;
    for (const v of this.live) {
      if (v.choke === group && v.endsAt > t) this.kill(v, t);
    }
  }

  private kill(v: LiveVoice, t: number) {
    try {
      // cancelAndHold keeps the current value, then a short linear ramp to silence — the
      // click-free choke. (Fallback for engines without cancelAndHoldAtTime.)
      const g = v.gain.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
      else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
      g.linearRampToValueAtTime(0.0001, t + CHOKE_RAMP);
      v.src?.stop(t + CHOKE_RAMP + 0.02);
    } catch { /* voice already ended */ }
    v.endsAt = t;
    v.held = false;
  }

  private countForPad(padIdx: number): number {
    const now = this.graph.ctx.currentTime;
    let n = 0;
    for (const v of this.live) if (v.padIdx === padIdx && v.endsAt > now) n++;
    return n;
  }

  private stealOldest(padIdx: number, t: number) {
    let oldest: LiveVoice | null = null;
    for (const v of this.live) {
      if (v.padIdx !== padIdx || v.endsAt <= t) continue;
      if (!oldest || v.endsAt < oldest.endsAt) oldest = v;
    }
    if (oldest) this.kill(oldest, t);
  }

  private reap(now: number) {
    if (this.live.length < 64) return;
    this.live = this.live.filter((v) => v.endsAt > now - 0.1);
  }
}

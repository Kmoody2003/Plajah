// Pulse 8.3 — Native Dual-Deck DJ Mixer (Web Audio C++ graph, Desktop + Android Smart TV).
//
// Two stereo DJ decks (Deck A & Deck B), each with a resonant DJ high-pass (bass-kill / swap),
// resonant low-pass (filter wash), and smooth equal-power channel fader feeding the master output.
// Handles sample-accurate tempo-ramped AudioBufferSourceNode playback (`playbackRate.linearRamp`)
// and zero-click deck promotion (`promoteIncomingDeck`) when a mix finishes.

import type { DjFilterKeyframe, DjTransitionPlan } from './djSync';

export type DeckSlot = 'A' | 'B';

interface DeckStrip {
  input: GainNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  gain: GainNode;
  sources: Map<string, AudioBufferSourceNode>;
}

function makeDeck(ctx: AudioContext, dest: AudioNode, startGain: number): DeckStrip {
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 24;
  hp.Q.value = 0.85;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 20000;
  lp.Q.value = 0.85;

  const gain = ctx.createGain();
  gain.gain.value = startGain;

  input.connect(hp).connect(lp).connect(gain).connect(dest);
  return { input, hp, lp, gain, sources: new Map() };
}

function applyEnvelope(strip: DeckStrip, env: DjFilterKeyframe[], t0: number): void {
  const now = strip.gain.context.currentTime;
  const anchor = Math.max(now, t0);
  strip.gain.gain.cancelScheduledValues(anchor);
  strip.hp.frequency.cancelScheduledValues(anchor);
  strip.lp.frequency.cancelScheduledValues(anchor);

  for (let i = 0; i < env.length; i++) {
    const kf = env[i];
    const t = Math.max(now, t0 + kf.sec);
    const hpVal = Math.max(20, Math.min(18000, kf.hpHz));
    const lpVal = Math.max(200, Math.min(20000, kf.lpHz));
    const gVal = Math.max(0, Math.min(1.2, kf.gain));
    if (i === 0) {
      strip.gain.gain.setValueAtTime(gVal, t);
      strip.hp.frequency.setValueAtTime(hpVal, t);
      strip.lp.frequency.setValueAtTime(lpVal, t);
    } else {
      strip.gain.gain.linearRampToValueAtTime(gVal, t);
      strip.hp.frequency.exponentialRampToValueAtTime(hpVal, t);
      strip.lp.frequency.exponentialRampToValueAtTime(lpVal, t);
    }
  }
}

export class DjDeckMixer {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly analyser: AnalyserNode;
  private decks: Record<DeckSlot, DeckStrip>;
  /** Which deck is currently carrying the primary track ('A' or 'B'). */
  activeDeck: DeckSlot = 'A';

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 1.0;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master.connect(this.analyser).connect(ctx.destination);

    this.decks = {
      A: makeDeck(ctx, this.master, 1.0),
      B: makeDeck(ctx, this.master, 0.0),
    };
  }

  get incomingDeck(): DeckSlot {
    return this.activeDeck === 'A' ? 'B' : 'A';
  }

  /** Reset a deck cleanly to full open neutral EQ + specified gain. */
  resetDeck(slot: DeckSlot, gainVal: number, atSec?: number): void {
    const d = this.decks[slot];
    const t = Math.max(this.ctx.currentTime, atSec ?? this.ctx.currentTime);
    d.gain.gain.cancelScheduledValues(t);
    d.hp.frequency.cancelScheduledValues(t);
    d.lp.frequency.cancelScheduledValues(t);
    d.gain.gain.setValueAtTime(gainVal, t);
    d.hp.frequency.setValueAtTime(24, t);
    d.lp.frequency.setValueAtTime(20000, t);
  }

  /** Schedule the full Dual-Deck EQ Bass-Swap + Filter Wash + Crossfade envelope for a transition. */
  scheduleTransition(plan: DjTransitionPlan, mixStartCtx: number): void {
    const outDeck = this.decks[this.activeDeck];
    const inDeck = this.decks[this.incomingDeck];
    applyEnvelope(outDeck, plan.deckAEnv, mixStartCtx);
    applyEnvelope(inDeck, plan.deckBEnv, mixStartCtx);
  }

  /**
   * Schedule one `AudioBuffer` slice onto `slot` with exact optional continuous `playbackRate`
   * tempo ramp (`rateStart → rateEnd` over `rampDurSec`). Deduplicated by `sourceKey`.
   */
  scheduleSlice(opts: {
    slot: DeckSlot;
    sourceKey: string;
    buffer: AudioBuffer;
    startCtx: number;
    offsetSec?: number;
    rateStart?: number;
    rateEnd?: number;
    rampDurSec?: number;
  }): { started: boolean; lateSec: number; expired?: boolean } {
    const d = this.decks[opts.slot];
    if (d.sources.has(opts.sourceKey)) return { started: true, lateSec: 0 };

    const now = this.ctx.currentTime;
    const rateStart = opts.rateStart ?? 1.0;
    const rateEnd = opts.rateEnd ?? rateStart;
    const rampDur = opts.rampDurSec ?? 0;

    let startAt = opts.startCtx;
    let offset = opts.offsetSec ?? 0;
    let lateSec = 0;

    if (startAt < now + 0.012) {
      lateSec = now + 0.012 - startAt;
      // Approximate elapsed buffer offset using average rate across the late gap
      const avgRate = (rateStart + rateEnd) * 0.5;
      offset += lateSec * avgRate;
      startAt = now + 0.012;
    }

    if (offset >= opts.buffer.duration - 0.04) {
      return { started: false, lateSec, expired: true };
    }

    const src = this.ctx.createBufferSource();
    src.buffer = opts.buffer;

    // Apply exact sample-locked tempo ramp (linearRamp matches `djSync.ts` integral!)
    if (rampDur > 0.01 && Math.abs(rateEnd - rateStart) > 1e-5) {
      const remFrac = Math.max(0, Math.min(1, lateSec / rampDur));
      const adjStartRate = rateStart + (rateEnd - rateStart) * remFrac;
      const rampEndCtx = opts.startCtx + rampDur;
      src.playbackRate.setValueAtTime(adjStartRate, startAt);
      if (rampEndCtx > startAt + 0.005) {
        src.playbackRate.linearRampToValueAtTime(rateEnd, rampEndCtx);
      } else {
        src.playbackRate.setValueAtTime(rateEnd, startAt);
      }
    } else {
      src.playbackRate.setValueAtTime(rateStart, startAt);
    }

    src.connect(d.input);
    src.start(startAt, offset);
    src.onended = () => {
      if (d.sources.get(opts.sourceKey) === src) d.sources.delete(opts.sourceKey);
    };
    d.sources.set(opts.sourceKey, src);
    return { started: true, lateSec };
  }

  /** Cancel a single future scheduled slice on `slot` (used when arming an on-demand DJ mix). */
  cancelSlice(slot: DeckSlot, sourceKey: string): void {
    const d = this.decks[slot];
    const src = d.sources.get(sourceKey);
    if (!src) return;
    try { src.stop(); } catch { /* */ }
    d.sources.delete(sourceKey);
  }

  /** Stop all active sources on one deck (or both when `slot` is omitted). */
  stopDeck(slot?: DeckSlot): void {
    const slots: DeckSlot[] = slot ? [slot] : ['A', 'B'];
    for (const s of slots) {
      const d = this.decks[s];
      for (const src of d.sources.values()) {
        try { src.stop(); } catch { /* */ }
      }
      d.sources.clear();
    }
  }

  /** Promote the incoming deck to become the new active deck once a mix finishes! */
  promoteIncomingDeck(atSec?: number): void {
    const oldActive = this.activeDeck;
    const newActive = this.incomingDeck;
    this.stopDeck(oldActive);
    this.resetDeck(oldActive, 0.0, atSec);
    this.activeDeck = newActive;
    this.resetDeck(newActive, 1.0, atSec);
  }
}

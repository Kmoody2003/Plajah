// Channel 8.3 playout: the live clock, two decks and the phrase print queue.
//
// The engine is services/pulse. This is only the transport that Live TV+ needs, ported from the
// live-mode path of labs/pulse/main.ts. No style forks, seeking by the viewer or on-demand mixes:
// a television channel is joined where the clock says it is and left running.

import { deviceSeed } from './deviceSignature';
import { getPerfTier } from '../tvPerformance';
import {
  PulseAudioBudget,
  detectDeviceAudioEnv,
  provisionalAudioTier,
  readStoredPulseTier,
  writeStoredPulseTier,
} from '../pulse/audioBudget';
import { DjDeckMixer } from '../pulse/djDeckMixer';
import { bpmAtRampSec, planDjTransition, secToRampBeat, type DjTransitionPlan } from '../pulse/djSync';
import { PHRASE_BEATS, renderPulsePhrase, type RenderedPhrase } from '../pulse/phraseRenderer';
import { planSet, positionAt, type PlannedSet, type TrackPlan } from '../pulse/schedule';
import { generatePulseTrack, type PulseTrack } from '../pulse/trackGenerator';
import { mintEphemeralSalt } from '../pulse/uniqueMoment';
import type { PulseRemixTicket } from '../pulse/remix';

const HOUR_MS = 3_600_000;
const MAX_PRINTED = 10;

interface ActiveMix {
  track: PulseTrack;
  plan: TrackPlan;
  dj: DjTransitionPlan;
  startBeatA: number;
  startSliceA: number;
  startCtx: number;
  endCtx: number;
  deckBStartCtx: number;
  deckBBeat: number;
  enveloped: boolean;
}

interface Job {
  key: string;
  track: PulseTrack;
  k: number;
  urgent: boolean;
}

export interface PulseClock {
  beat: number;
  bpm: number;
  inMix: boolean;
}

export class PulseBroadcast {
  readonly ctx: AudioContext;
  readonly seed = deviceSeed();
  private readonly mixer: DjDeckMixer;
  private readonly budget: PulseAudioBudget;

  track: PulseTrack;
  set: PlannedSet;
  private setHourMs: number;
  private plan: TrackPlan;

  private mix: ActiveMix | null = null;
  private next: { plan: TrackPlan; track: PulseTrack; set: PlannedSet; hourMs: number } | null = null;
  private startCtx = Number.MAX_SAFE_INTEGER;
  private startBeat = 0;
  private timer = 0;
  private stopped = false;

  private printed = new Map<string, RenderedPhrase>();
  private pending = new Set<string>();
  private queue: Job[] = [];
  private busy = false;
  private emergency = new Set<string>();
  private waiting = new Map<string, () => void>();

  onTrack?: (track: PulseTrack, set: PlannedSet) => void;
  onError?: (message: string) => void;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.mixer = new DjDeckMixer(ctx);
    const env = detectDeviceAudioEnv(getPerfTier());
    this.budget = new PulseAudioBudget(readStoredPulseTier() ?? provisionalAudioTier(env), {
      onPersist: writeStoredPulseTier,
    });
    const pos = positionAt(Date.now());
    this.set = pos.set;
    this.setHourMs = Math.floor(pos.nowMs / HOUR_MS) * HOUR_MS;
    this.plan = pos.track;
    this.track = this.build(pos.track);
    const lastSlice = Math.max(0, Math.ceil((this.track.bars * 4) / PHRASE_BEATS) - 1);
    this.startBeat = Math.min(lastSlice, Math.floor(pos.beatInTrack / PHRASE_BEATS)) * PHRASE_BEATS;
  }

  get gpuScale(): number { return this.budget.spec.gpuScale; }
  get targetFps(): number { return this.budget.spec.targetFps; }

  setMuted(muted: boolean): void {
    this.mixer.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.15);
  }

  /** Prints the phrase the clock is inside and the one after, then starts the audio. One phrase of
   *  head start is not enough: the second print can take as long as the first one plays. */
  async start(): Promise<void> {
    this.onTrack?.(this.track, this.set);
    const first = Math.floor(this.startBeat / PHRASE_BEATS);
    const total = Math.ceil((this.track.bars * 4) / PHRASE_BEATS);
    await Promise.all([first, first + 1].filter((k) => k < total).map((k) => new Promise<void>((resolve) => {
      this.waiting.set(this.keyOf(this.track, k), resolve);
      this.request(this.track, k, true);
    })));
    if (this.stopped) return;
    this.startCtx = this.ctx.currentTime + 0.05;
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 80);
  }

  stop(): void {
    this.stopped = true;
    window.clearInterval(this.timer);
    this.queue = [];
    this.printed.clear();
    this.waiting.forEach((resolve) => resolve());
    this.waiting.clear();
    this.mixer.stopDeck();
  }

  clock(): PulseClock {
    const now = this.ctx.currentTime;
    if (this.startCtx === Number.MAX_SAFE_INTEGER) return { beat: this.startBeat, bpm: this.track.bpm, inMix: false };
    const m = this.mix;
    if (m && now >= m.startCtx && now < m.endCtx) {
      const elapsed = now - m.startCtx;
      const { dj } = m;
      if (dj.mode === 'beatmatch-blend' || dj.mode === 'halftime-sync') {
        return {
          beat: m.startBeatA + secToRampBeat(elapsed, dj.mixBeats, dj.bpmA, dj.syncBpmB),
          bpm: bpmAtRampSec(elapsed, dj.mixBeats, dj.bpmA, dj.syncBpmB),
          inMix: true,
        };
      }
      return { beat: m.startBeatA + (elapsed * dj.bpmA) / 60, bpm: elapsed >= dj.bassSwapSec ? dj.bpmB : dj.bpmA, inMix: true };
    }
    return { beat: Math.max(0, this.beatAt(now)), bpm: this.track.bpm, inMix: false };
  }

  private beatAt(t: number): number { return this.startBeat + (t - this.startCtx) / (60 / this.track.bpm); }
  private timeOf(beat: number): number { return this.startCtx + (beat - this.startBeat) * (60 / this.track.bpm); }
  private keyOf(t: PulseTrack, k: number): string { return `${t.seed}:${t.uniqueMoment?.momentSeed ?? 0}:${k}`; }

  private build(plan: TrackPlan): PulseTrack {
    const ephemeralSalt = mintEphemeralSalt();
    const track = generatePulseTrack(plan, {
      deviceSeed: this.seed,
      enableUniqueSection: true,
      ephemeralSalt,
      unrepeatable: true,
    });
    this.salts.set(track, ephemeralSalt);
    return track;
  }

  /** Salts live only in memory, beside the song they made, so "Remix this song yourself" can
   *  rebuild this exact song (services/pulse/remix.ts). Gone when the song is. */
  private readonly salts = new WeakMap<PulseTrack, number>();

  /** Which song is on air, for "Remix this song yourself". */
  remixTicket(): PulseRemixTicket {
    return { hourMs: this.setHourMs, index: this.plan.index, deviceSeed: this.seed, ephemeralSalt: this.salts.get(this.track) };
  }

  /** The track after this one, rolling into the next hour's set when this set runs out. */
  private ensureNext() {
    if (this.next) return this.next;
    let { set } = this;
    let hourMs = this.setHourMs;
    let plan: TrackPlan | undefined = set.tracks[this.plan.index + 1];
    if (!plan) {
      hourMs += HOUR_MS;
      set = planSet(hourMs);
      plan = set.tracks[0];
    }
    this.next = { plan, track: this.build(plan), set, hourMs };
    return this.next;
  }

  private store(key: string, phrase: RenderedPhrase): void {
    this.printed.set(key, phrase);
    if (this.printed.size > MAX_PRINTED) this.printed.delete(this.printed.keys().next().value!);
    this.waiting.get(key)?.();
    this.waiting.delete(key);
  }

  private request(track: PulseTrack, k: number, urgent = false): void {
    const key = this.keyOf(track, k);
    if (this.stopped || this.printed.has(key) || this.pending.has(key)) return;
    this.pending.add(key);
    this.queue.push({ key, track, k, urgent });
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length && !this.stopped) {
      const urgentAt = this.queue.findIndex((j) => j.urgent);
      const job = this.queue.splice(Math.max(0, urgentAt), 1)[0];
      try {
        const res = await renderPulsePhrase(job.track, job.k, { tier: this.budget.tier });
        if (this.stopped) break;
        // The one-off drum cache warm-up is not representative of synth load.
        this.budget.recordRender(Math.max(120, res.stats.ms - res.stats.drumWarmupMs), res.stats.audioSec);
        this.store(job.key, res);
      } catch (e) {
        console.warn('[pulse] phrase render failed:', e);
        this.budget.reportWasmFailure();
        if (!this.printed.size) {
          this.onError?.(String((e as Error)?.message ?? e));
          this.waiting.forEach((resolve) => resolve());
          this.waiting.clear();
        }
      } finally {
        this.pending.delete(job.key);
      }
    }
    this.busy = false;
  }

  /** A phrase is due and not printed: print a cheap native one rather than leave a hole. */
  private renderFallback(track: PulseTrack, k: number): void {
    const key = this.keyOf(track, k);
    if (this.printed.has(key) || this.emergency.has(key)) return;
    this.emergency.add(key);
    void renderPulsePhrase(track, k, { tier: 'tv-fast' })
      .then((res) => {
        if (this.stopped) return;
        this.store(key, res);
        this.schedule();
      })
      .catch((e) => console.warn('[pulse] fallback render failed:', e))
      .finally(() => this.emergency.delete(key));
  }

  private plain(track: PulseTrack, k: number): boolean {
    const key = this.keyOf(track, k);
    const pr = this.printed.get(key);
    if (!pr) return false;
    return this.mixer.scheduleSlice({
      slot: this.mixer.activeDeck,
      sourceKey: key,
      buffer: pr.buffer,
      startCtx: this.timeOf(k * PHRASE_BEATS),
      rateStart: 1,
      rateEnd: 1,
    }).started;
  }

  private arm(startSliceA: number): void {
    const incoming = this.ensureNext();
    const dj = planDjTransition(this.track.bpm, incoming.track.bpm, PHRASE_BEATS);
    const startBeatA = startSliceA * PHRASE_BEATS;
    const startCtx = this.timeOf(startBeatA);
    const endCtx = startCtx + dj.durationSec;
    const totalA = Math.ceil((this.track.bars * 4) / PHRASE_BEATS);
    for (let j = startSliceA; j < totalA; j++) this.mixer.cancelSlice(this.mixer.activeDeck, this.keyOf(this.track, j));
    this.mixer.stopDeck(this.mixer.incomingDeck);
    this.mixer.resetDeck(this.mixer.incomingDeck, 0, startCtx);
    const bridge = dj.mode === 'filter-bridge';
    this.mix = {
      track: incoming.track,
      plan: incoming.plan,
      dj,
      startBeatA,
      startSliceA,
      startCtx,
      endCtx,
      deckBStartCtx: bridge ? startCtx + (dj.deckBSlices[0]?.startSec ?? 0) : endCtx,
      deckBBeat: bridge ? 0 : dj.mixBeats * dj.beatRatioB,
      enveloped: false,
    };
    for (const sl of dj.deckBSlices) this.request(incoming.track, sl.sliceOffset, true);
    for (const sl of dj.deckASlices) this.request(this.track, Math.min(totalA - 1, startSliceA + sl.sliceOffset), sl.sliceOffset === 0);
    this.request(incoming.track, bridge ? 1 : dj.deckBSlices.length);
  }

  private schedule(): void {
    const { ctx, mixer } = this;
    if (this.stopped || this.startCtx > ctx.currentTime + 10) return;

    // A finished blend: deck B becomes the channel.
    if (this.mix && ctx.currentTime >= this.mix.endCtx) {
      const done = this.mix;
      const incoming = this.next!;
      mixer.promoteIncomingDeck(done.endCtx);
      this.plan = done.plan;
      this.track = done.track;
      this.set = incoming.set;
      this.setHourMs = incoming.hourMs;
      this.next = null;
      this.mix = null;
      this.startBeat = done.deckBBeat;
      this.startCtx = done.deckBStartCtx;
      this.onTrack?.(this.track, this.set);
    }

    const totalBeats = this.track.bars * 4;
    const total = Math.ceil(totalBeats / PHRASE_BEATS);
    const cur = this.beatAt(ctx.currentTime);
    const slice = Math.floor(Math.max(0, cur) / PHRASE_BEATS);

    if (!this.mix) {
      const preview = planDjTransition(this.track.bpm, this.ensureNext().track.bpm, PHRASE_BEATS);
      const mixAt = Math.max(PHRASE_BEATS, totalBeats - preview.mixBeats);
      // Joining inside the outro leaves no room for the planned slice, so blend at the next one.
      if (cur >= mixAt - PHRASE_BEATS * 2) this.arm(Math.max(Math.floor(mixAt / PHRASE_BEATS), slice + 1));
    }

    const limit = this.mix ? Math.min(total - 1, this.mix.startSliceA - 1) : total - 1;
    const ahead = this.budget.spec.lookaheadSlices;
    for (let j = slice; j <= Math.min(limit, slice + ahead); j++) this.request(this.track, j, j === slice);
    if (slice <= limit && !this.plain(this.track, slice)) this.renderFallback(this.track, slice);
    for (let j = slice + 1; j <= Math.min(limit, slice + ahead); j++) {
      if (!this.plain(this.track, j) && j === slice + 1 && this.timeOf(j * PHRASE_BEATS) - ctx.currentTime < 1.5) {
        this.renderFallback(this.track, j);
      }
    }

    const m = this.mix;
    if (!m) return;
    const { dj } = m;
    if (!m.enveloped) {
      mixer.scheduleTransition(dj, m.startCtx);
      m.enveloped = true;
    }
    const blend = (track: PulseTrack, k: number, slot: 'A' | 'B', key: string, sl: DjTransitionPlan['deckASlices'][number]) => {
      const pr = this.printed.get(this.keyOf(track, k));
      const at = m.startCtx + sl.startSec;
      if (pr) {
        mixer.scheduleSlice({ slot, sourceKey: key, buffer: pr.buffer, startCtx: at, rateStart: sl.rateStart, rateEnd: sl.rateEnd, rampDurSec: sl.durSec });
      } else {
        this.request(track, k, true);
        if (at - ctx.currentTime < 1.6) this.renderFallback(track, k);
      }
    };
    for (const sl of dj.deckASlices) {
      const k = Math.min(total - 1, m.startSliceA + sl.sliceOffset);
      blend(this.track, k, mixer.activeDeck, `mixA:${m.startSliceA}:${sl.sliceOffset}`, sl);
    }
    for (const sl of dj.deckBSlices) {
      blend(m.track, sl.sliceOffset, mixer.incomingDeck, `mixB:${m.track.seed}:${sl.sliceOffset}`, sl);
    }

    const bridge = dj.mode === 'filter-bridge';
    const postK = bridge ? 1 : dj.deckBSlices.length;
    const postAt = bridge ? m.deckBStartCtx + (PHRASE_BEATS * 60) / m.track.bpm : m.endCtx;
    const post = this.printed.get(this.keyOf(m.track, postK));
    if (post) {
      mixer.scheduleSlice({ slot: mixer.incomingDeck, sourceKey: this.keyOf(m.track, postK), buffer: post.buffer, startCtx: postAt, rateStart: 1, rateEnd: 1 });
    } else if (postAt - ctx.currentTime < 6) {
      this.request(m.track, postK, postAt - ctx.currentTime < 2.5);
      if (postAt - ctx.currentTime < 1.6) this.renderFallback(m.track, postK);
    }
  }
}

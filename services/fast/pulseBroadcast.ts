// Channel 8.3 playout: the live clock, two decks and the phrase print queue.
//
// The engine is services/pulse. This is only the transport that Live TV+ needs, ported from the
// live-mode path of labs/pulse/main.ts. No style forks, seeking by the viewer or on-demand mixes:
// a television channel is joined where the clock says it is and left running.

import { deviceSeed } from './deviceSignature';
import { getPerfTier } from '../tvPerformance';
import {
  PulseAudioBudget,
  canBufferStudio,
  detectDeviceAudioEnv,
  startingPulseTier,
  writeStoredPulseTier,
  type PulseAudioTier,
} from '../pulse/audioBudget';
import type { TrackRole } from '../pulse/djCouncil';
import { DjDeckMixer } from '../pulse/djDeckMixer';
import { bpmAtRampSec, planDjTransition, secToRampBeat, type DjTransitionPlan } from '../pulse/djSync';
import { PHRASE_BEATS, renderPulsePhrase, type RenderedPhrase } from '../pulse/phraseRenderer';
import { planSet, positionAt, type PlannedSet, type TrackPlan } from '../pulse/schedule';
import { allRecords, pickRecord, recordAirSec, recordHostLine, RECORD_FADE_SEC, type PulseRecord } from '../pulse/repertoire';
import { generatePulseTrack, type PulseTrack } from '../pulse/trackGenerator';
import { mintEphemeralSalt } from '../pulse/uniqueMoment';
import type { PulseRemixTicket } from '../pulse/remix';
import { primePulseTaste, pulseTasteForHour } from '../pulse/tasteClient';
import { primePulseSamples } from '../pulse/samples';
import { dayStartMs, type PulseTaste } from '../pulse/taste';

const HOUR_MS = 3_600_000;
/** Printed phrases kept: the render-ahead buffer (about 90 s) plus the phrases a DJ blend reads. */
const MAX_PRINTED = 28;
/** A computer that prints whole songs during records keeps a whole song plus a blend. */
const MAX_PRINTED_WINDOWED = 44;
/** A generative song due with less than this printed from its first phrase gets a breather record. */
const BREATHER_NEED_SEC = 20;
/** Breather records in a row at most (Kenne: "up to two"), then the song plays as it can. */
const MAX_BREATHERS = 2;
/** Studio print speed assumed before one has been measured (render s per audio s). */
const STUDIO_RATIO_GUESS = 1.25;
/** On a computer that can buffer Studio, print this far ahead of the playhead (into the next song). */
const STUDIO_LOOKAHEAD_SEC = 90;
/** A song is printed at Studio only if at least this much is already printed ahead when it starts
 *  printing; otherwise it plays at Hybrid, which renders about twice real time and refills the buffer. */
const STUDIO_MIN_LEAD_SEC = 30;
/** Studio renders at about real time, so its buffer only drains. Below this much printed ahead, a
 *  Studio song's next phrases print at Hybrid (about twice real time) until the buffer recovers:
 *  a phrase that sounds a little lighter beats a phrase that arrives late and plays in pieces. */
const STUDIO_FLOOR_SEC = 15;
/** Studio print speed (render seconds per audio second) at which this computer stops starting
 *  new Studio songs for the session: it can't keep a buffer at that rate. */
const STUDIO_TOO_SLOW = 0.9;
/** The same, in hours with records: a record before each song lets Studio run this much slower. */
const STUDIO_TOO_SLOW_WINDOWED = 2.2;
/** Less than this much printed ahead of the playhead counts as running dry (imminent underrun). */
const STARVED_SEC = 3.5;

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

/** A record on air (a real song between generative songs, or a breather). */
interface RecordOnAir {
  record: PulseRecord;
  plan: TrackPlan | null;
  startCtx: number;
  endCtx: number;
  offsetSec: number;
  breather: boolean;
  el: HTMLAudioElement | null;
  src: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  playing: boolean;
}

/** The step after the current generative song: the next generative song, and the record before it. */
interface NextUp {
  plan: TrackPlan;
  track: PulseTrack;
  set: PlannedSet;
  hourMs: number;
  record?: { plan: TrackPlan | null; record: PulseRecord; set: PlannedSet; hourMs: number; breather: boolean };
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
  private next: NextUp | null = null;
  /** The record on air (or cued: its startCtx may be ahead). */
  private rec: RecordOnAir | null = null;
  /** Records still sounding (the one on air, and one fading out under a breather). */
  private airing: RecordOnAir[] = [];
  /** Records loaded ahead of their slot, by URL. */
  private cued = new Map<string, HTMLAudioElement>();
  /** Breather records in a row (reset when a song starts on time). */
  private breathersInRow = 0;
  /** Seconds this screen is behind the channel clock after breathers; later records play shorter to catch up. */
  private lagSec = 0;
  /** Recent breathers, so the same one doesn't come back. */
  private recentBreathers: string[] = [];
  /** The current song has been announced to the screen (onTrack). A song after a record is announced when it starts. */
  private announced = true;
  private startCtx = Number.MAX_SAFE_INTEGER;
  private startBeat = 0;
  private timer = 0;
  private stopped = false;

  private printed = new Map<string, RenderedPhrase>();
  private loggedPhrases = new WeakSet<RenderedPhrase>();
  private pending = new Set<string>();
  private queue: Job[] = [];
  private busy = false;
  private emergency = new Set<string>();
  private waiting = new Map<string, () => void>();
  /** This computer plays Studio songs from a render-ahead buffer (audioBudget.canBufferStudio). */
  private readonly studioBuffered: boolean;
  /** Each song's tier, set when its first phrase is printed. It never drops midway (a slow moment
   *  is covered by fallback phrases), but it climbs as soon as the computer has room again: a song
   *  that started on the cheap engine used to stay there for its whole five minutes. */
  private readonly songTier = new WeakMap<PulseTrack, PulseAudioTier>();
  /** The song the viewer joined: nothing is printed ahead yet, so it never starts at Studio. */
  private joinedTrack: PulseTrack | null = null;
  /** Smoothed Studio print speed (render s / audio s). Studio prints are kept out of the speed
   *  budget, so without this a computer that can't keep up stayed on Studio and played in pieces. */
  private studioRatio = 0;
  private studioOff = false;

  /** Tier for a phrase: Studio when this computer can buffer it and enough is printed ahead. */
  private tierFor(track: PulseTrack, urgent = false): PulseAudioTier {
    const set = this.songTier.get(track);
    const base = this.budget.tier;
    // Running dry: the viewer is hearing phrases that arrive late and play from partway in, with
    // silence between. Print the cheap native engine (a fraction of real time) until a cushion is
    // back, then the song's own tier resumes. Not stored: the song's mark stays as it was.
    if (this.startCtx !== Number.MAX_SAFE_INTEGER && this.bufferedAheadSec() < STARVED_SEC) return 'tv-fast';
    // A Studio song whose buffer ran low (or a phrase that is already due) prints at Hybrid for
    // now. The song keeps its Studio mark, so it goes back to Studio once the buffer recovers.
    if (set === 'studio' && (this.studioOff || urgent || this.bufferedAheadSec() < STUDIO_FLOOR_SEC)) {
      return base === 'tv-fast' ? 'tv-fast' : 'tv-hybrid';
    }
    // Studio is decided once, when the song starts printing: it needs the buffer, and a Studio song
    // that started at Hybrid would change character too much halfway. Hybrid ↔ fast can climb.
    const tier: PulseAudioTier = set
      ? (base === 'studio' ? 'tv-hybrid' : base)
      : this.studioBuffered && !this.studioOff && !urgent && base !== 'tv-fast' && track !== this.joinedTrack && this.bufferedAheadSec() >= this.studioLeadNeeded(track)
        ? 'studio'
        : base === 'studio' ? 'tv-hybrid' : base;
    const rank = (t: PulseAudioTier) => (t === 'studio' ? 2 : t === 'tv-hybrid' ? 1 : 0);
    // The speed budget stepped below this song's tier: it printed slower than real time, so
    // follow it down now (not stored). Holding a Hybrid song on Hybrid after that was the stop-start
    // bug: the buffer ran dry, one cheap phrase refilled 3.5 s, then Hybrid drained it again.
    if (set && set !== 'studio' && rank(base) < rank(set)) return base;
    if (set && rank(tier) <= rank(set)) return set;
    this.songTier.set(track, tier);
    return tier;
  }

  /** Lead needed to print this whole song at Studio before the playhead catches up: Studio runs
   *  slower than real time, so the song needs (ratio − 1) × its length in hand, plus a margin. A record
   *  before the song is what provides it. */
  private studioLeadNeeded(track: PulseTrack): number {
    const ratio = this.studioRatio || STUDIO_RATIO_GUESS;
    const songSec = (track.bars * 4 * 60) / track.bpm;
    return Math.max(STUDIO_MIN_LEAD_SEC, (ratio - 1) * songSec + 20);
  }

  /** Seconds of audio printed ahead of the playhead, without gaps, running into the next song. */
  private bufferedAheadSec(): number {
    if (this.startCtx === Number.MAX_SAFE_INTEGER) return 0;
    const phraseSec = (t: PulseTrack) => (PHRASE_BEATS * 60) / t.bpm;
    // A record is on air: it is audio already, so its time left counts, then the song after it.
    const now = this.ctx.currentTime;
    if (now < this.startCtx) return Math.max(0, this.startCtx - now) + this.printedFromStart(this.track);
    const total = Math.ceil((this.track.bars * 4) / PHRASE_BEATS);
    const slice = Math.floor(Math.max(0, this.beatAt(this.ctx.currentTime)) / PHRASE_BEATS);
    let sec = 0;
    for (let j = slice + 1; j < total; j++) {
      if (!this.printed.has(this.keyOf(this.track, j))) return sec;
      sec += phraseSec(this.track);
    }
    const nxt = this.next?.track;
    if (!nxt) return sec;
    // The record before the next song plays while it prints.
    if (this.next?.record) sec += recordAirSec(this.next.record.record);
    const nTotal = Math.ceil((nxt.bars * 4) / PHRASE_BEATS);
    for (let k = 0; k < nTotal; k++) {
      if (!this.printed.has(this.keyOf(nxt, k))) return sec;
      sec += phraseSec(nxt);
    }
    return sec;
  }

  onTrack?: (track: PulseTrack, set: PlannedSet) => void;
  /** Fired right when one generative song hands over to the next (used by the Audio File Deck interleave mode). */
  onTrackBoundary?: (nextTrack: PulseTrack, set: PlannedSet) => void;
  onError?: (message: string) => void;
  /** A record starts (or null when it ends): show its credit. */
  onRecord?: (record: PulseRecord | null, info: { breather: boolean }) => void;
  /** A host line for the caption (fact-only: title, game, "Plajah Chora exclusive"). */
  onHostLine?: (line: string) => void;

  /** The record on air right now, if any. */
  get currentRecord(): PulseRecord | null {
    const r = this.rec;
    const now = this.ctx.currentTime;
    return r && now >= r.startCtx && now < r.endCtx ? r.record : null;
  }

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.mixer = new DjDeckMixer(ctx);
    const env = detectDeviceAudioEnv(getPerfTier());
    this.budget = new PulseAudioBudget(startingPulseTier(env), {
      onPersist: writeStoredPulseTier,
    });
    this.studioBuffered = canBufferStudio(env);
    const pos = positionAt(Date.now());
    const hourMs = Math.floor(pos.nowMs / HOUR_MS) * HOUR_MS;
    if (pos.track.record) {
      // Joined during a record: it plays from where the clock is, and the song after it is the
      // current song, cued to start when the record ends (start() sets the times).
      const after = this.stepPlan(pos.track, pos.set, hourMs);
      this.set = after.set;
      this.setHourMs = after.hourMs;
      this.plan = after.plan;
      this.track = this.build(after.plan, after.hourMs);
      this.startBeat = 0;
      this.joinCue = { record: pos.track.record, plan: pos.track, offsetSec: pos.secIntoTrack, airSec: pos.track.durationSec };
      this.announced = false;
      return;
    }
    this.set = pos.set;
    this.setHourMs = hourMs;
    this.plan = pos.track;
    this.track = this.build(pos.track, this.setHourMs);
    this.joinedTrack = this.track;
    const lastSlice = Math.max(0, Math.ceil((this.track.bars * 4) / PHRASE_BEATS) - 1);
    this.startBeat = Math.min(lastSlice, Math.floor(pos.beatInTrack / PHRASE_BEATS)) * PHRASE_BEATS;
  }

  /** Joined inside a record slot: which record, and how far in. */
  private joinCue: { record: PulseRecord; plan: TrackPlan; offsetSec: number; airSec: number } | null = null;

  /** The slot after `plan` in the schedule, rolling into the next hour. */
  private stepPlan(plan: TrackPlan, set: PlannedSet, hourMs: number): { plan: TrackPlan; set: PlannedSet; hourMs: number } {
    let p: TrackPlan | undefined = set.tracks[plan.index + 1];
    if (!p) {
      hourMs += HOUR_MS;
      set = planSet(hourMs);
      p = set.tracks[0];
    }
    return { plan: p, set, hourMs };
  }

  get gpuScale(): number { return this.budget.spec.gpuScale; }
  get targetFps(): number { return this.budget.spec.targetFps; }
  /** The sound tier right now (the picture goes all NoteField on 'tv-fast'). */
  get audioTier(): PulseAudioTier { return this.budget.tier; }
  /** The taste snapshot a song composed with (the gallery uses the same one, as the server does). */
  tasteFor(track: PulseTrack): PulseTaste | null { return track.tasteDay ? pulseTasteForHour(dayStartMs(track.tasteDay)) : null; }
  /** Shared dual-deck + file-deck Web Audio mixer (drives both live Pulse and optional local audio files). */
  get audioMixer(): DjDeckMixer { return this.mixer; }
  /** This song's job in the DJ council's journey for the hour. */
  get role(): TrackRole | undefined { return this.plan.role; }

  setMuted(muted: boolean): void {
    this.mixer.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.15);
  }

  /** Prints the phrase the clock is inside and the one after, then starts the audio. One phrase of
   *  head start is not enough: the second print can take as long as the first one plays. */
  async start(): Promise<void> {
    if (this.joinCue) {
      const j = this.joinCue;
      this.joinCue = null;
      const now = this.ctx.currentTime + 0.05;
      this.beginRecord({ record: j.record, plan: j.plan, atCtx: now, offsetSec: j.offsetSec, airSec: j.airSec, breather: false });
      this.startCtx = this.rec!.endCtx;
      this.schedule();
      this.timer = window.setInterval(() => this.schedule(), 80);
      return;
    }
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
    this.endRecord();
  }

  clock(): PulseClock {
    const now = this.ctx.currentTime;
    if (this.startCtx === Number.MAX_SAFE_INTEGER) return { beat: this.startBeat, bpm: this.track.bpm, inMix: false };
    const r = this.rec;
    if (r && now >= r.startCtx && now < r.endCtx) return { beat: ((now - r.startCtx + r.offsetSec) * r.record.bpm) / 60, bpm: r.record.bpm, inMix: false };
    if (now < this.startCtx) return { beat: 0, bpm: this.track.bpm, inMix: false };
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

  private build(plan: TrackPlan, hourMs: number): PulseTrack {
    const ephemeralSalt = mintEphemeralSalt();
    const recentMoments = { forms: [...this.recent.forms], voices: [...this.recent.voices] };
    const track = generatePulseTrack(plan, {
      taste: pulseTasteForHour(hourMs),
      deviceSeed: this.seed,
      enableUniqueSection: true,
      ephemeralSalt,
      unrepeatable: true,
      recentMoments,
    });
    this.salts.set(track, { ephemeralSalt, recentMoments });
    const m = track.uniqueMoment;
    if (m) {
      this.recent.forms = [m.form, ...this.recent.forms].slice(0, RECENT_KEEP);
      this.recent.voices = [m.soloist.credit, ...this.recent.voices].slice(0, RECENT_KEEP);
      saveRecentMoments(this.recent);
    }
    return track;
  }

  /** Salts live only in memory, beside the song they made, so "Remix this song yourself" can
   *  rebuild this exact song (services/pulse/remix.ts). Gone when the song is. */
  private readonly salts = new WeakMap<PulseTrack, { ephemeralSalt: number; recentMoments: { forms: string[]; voices: string[] } }>();
  /** The moments this screen heard lately, so the next one is something else (device only). */
  private readonly recent = loadRecentMoments();

  /** Which song is on air, for "Remix this song yourself". */
  remixTicket(): PulseRemixTicket {
    return {
      hourMs: this.setHourMs, index: this.plan.index, deviceSeed: this.seed, ephemeralSalt: this.salts.get(this.track)?.ephemeralSalt,
      ...(this.salts.get(this.track) ? { recentMoments: this.salts.get(this.track)!.recentMoments } : {}),
      ...(this.track.tasteDay ? { tasteDay: this.track.tasteDay } : {}),
    };
  }

  /** The track after this one, rolling into the next hour's set when this set runs out. */
  private ensureNext(): NextUp {
    if (this.next) return this.next;
    let step = this.stepPlan(this.plan, this.set, this.setHourMs);
    let record: NextUp['record'];
    if (step.plan.record) {
      // A record airs between this song and the next: the next song prints while it plays.
      record = { plan: step.plan, record: step.plan.record, set: step.set, hourMs: step.hourMs, breather: false };
      step = this.stepPlan(step.plan, step.set, step.hourMs);
    }
    if (step.hourMs !== this.setHourMs) void primePulseTaste(step.hourMs);
    void primePulseSamples();
    this.next = { plan: step.plan, track: this.build(step.plan, step.hourMs), set: step.set, hourMs: step.hourMs, ...(record ? { record } : {}) };
    return this.next;
  }

  /** A breather for the song about to start: a record that fits its tempo and energy. */
  private pickBreather(near: TrackPlan, set: PlannedSet): PulseRecord | null {
    const avoid = new Set<string>([...this.recentBreathers, ...set.tracks.flatMap((t) => (t.record ? [t.record.id, t.record.family] : []))]);
    return pickRecord({
      pool: allRecords(),
      dateKey: set.dateKey,
      daySlot: Math.floor(Date.now() / 60_000),
      bpmBand: [near.bpm * 0.92, near.bpm * 1.08],
      targetEnergy: near.targetEnergy,
      avoid,
      maxSec: 300,
    });
  }

  /** Seconds printed from the first phrase of a song, without gaps. */
  private printedFromStart(track: PulseTrack): number {
    const total = Math.ceil((track.bars * 4) / PHRASE_BEATS);
    let k = 0;
    while (k < total && this.printed.has(this.keyOf(track, k))) k++;
    return (k * PHRASE_BEATS * 60) / track.bpm;
  }

  private store(key: string, phrase: RenderedPhrase): void {
    this.printed.set(key, phrase);
    if (this.printed.size > (this.studioBuffered ? MAX_PRINTED_WINDOWED : MAX_PRINTED)) this.printed.delete(this.printed.keys().next().value!);
    this.waiting.get(key)?.();
    this.waiting.delete(key);
  }

  private request(track: PulseTrack, k: number, urgent = false): void {
    const key = this.keyOf(track, k);
    if (this.stopped || this.printed.has(key)) return;
    if (this.pending.has(key)) {
      // Queued earlier as print-ahead and now due: let it jump the queue (and print at the
      // urgent tier) instead of waiting its turn behind later phrases.
      if (urgent) { const j = this.queue.find((q) => q.key === key); if (j) j.urgent = true; }
      return;
    }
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
        const tier = this.tierFor(job.track, job.urgent);
        const res = await renderPulsePhrase(job.track, job.k, { tier, lightPad: true });
        if (this.stopped) break;
        // The one-off drum cache warm-up is not representative of synth load. Studio songs are
        // guarded by the buffer, not the speed budget (they render near real time by design).
        if (tier !== 'studio') this.budget.recordRender(Math.max(120, res.stats.ms - res.stats.drumWarmupMs), res.stats.audioSec);
        else this.recordStudio((res.stats.ms - res.stats.drumWarmupMs) / 1000, res.stats.audioSec);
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

  /** Studio may run near real time while the buffer is full, but a computer that prints it
   *  slower than STUDIO_TOO_SLOW can't hold a buffer: no new Studio songs this session. */
  private recordStudio(renderSec: number, audioSec: number): void {
    if (!(audioSec > 0)) return;
    const r = Math.max(0, renderSec) / audioSec;
    this.studioRatio = this.studioRatio ? this.studioRatio * 0.6 + r * 0.4 : r;
    // With records in the hour, a song has a window to print in, so Studio only goes off when it is
    // far too slow for any window; without them it must keep up with real time.
    const tooSlow = this.set.tracks.some((t) => t.record) ? STUDIO_TOO_SLOW_WINDOWED : STUDIO_TOO_SLOW;
    if (this.studioRatio >= tooSlow && !this.studioOff) {
      this.studioOff = true;
      console.info(`[pulse] Studio prints at ${this.studioRatio.toFixed(2)}x real time here; staying on Hybrid this session.`);
    }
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
    const started = this.mixer.scheduleSlice({
      slot: this.mixer.activeDeck,
      sourceKey: key,
      buffer: pr.buffer,
      startCtx: this.timeOf(k * PHRASE_BEATS),
      rateStart: 1,
      rateEnd: 1,
    }).started;
    if (started && import.meta.env?.DEV && !this.loggedPhrases.has(pr)) {
      this.loggedPhrases.add(pr);
      console.info('[pulse] scheduled', key, pr.stats.tier, pr.stats.enginesUsed.join(', '));
    }
    return started;
  }

  // ── records: real songs between generative songs, played as a stream through the mixer ──

  /** Load a record ahead of its slot so it starts on time. */
  private preloadRecord(record: PulseRecord): void {
    if (this.cued.has(record.url) || typeof Audio === 'undefined') return;
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.src = record.url;
    el.load();
    this.cued.set(record.url, el);
  }

  /** Put a record on air at `atCtx` (from `offsetSec` into it), for `airSec` of the slot. */
  private beginRecord(o: { record: PulseRecord; plan: TrackPlan | null; atCtx: number; offsetSec: number; airSec: number; breather: boolean }): void {
    // A screen behind the channel clock (after breathers) plays a scheduled record shorter to catch up.
    let air = Math.max(0, o.airSec - o.offsetSec);
    if (!o.breather && this.lagSec > 0) {
      const cut = Math.min(this.lagSec, Math.max(0, air - 90));
      air -= cut;
      this.lagSec -= cut;
    }
    const r: RecordOnAir = {
      record: o.record, plan: o.plan, startCtx: o.atCtx, endCtx: o.atCtx + air, offsetSec: o.offsetSec,
      breather: o.breather, el: null, src: null, gain: null, playing: false,
    };
    this.preloadRecord(o.record);
    const gain = this.ctx.createGain();
    const fade = Math.min(RECORD_FADE_SEC, air / 3);
    gain.gain.setValueAtTime(0, Math.max(this.ctx.currentTime, o.atCtx));
    gain.gain.linearRampToValueAtTime(1, o.atCtx + (o.offsetSec > 0 ? 1.5 : 0.4));
    gain.gain.setValueAtTime(1, Math.max(o.atCtx + 1.5, r.endCtx - fade));
    gain.gain.linearRampToValueAtTime(0, r.endCtx);
    gain.connect(this.mixer.master);
    r.gain = gain;
    this.rec = r;
    this.airing.push(r);
    this.tickRecords();
  }

  /** Start records when their time comes, retire them when they end. Runs every scheduler tick. */
  private tickRecords(): void {
    const now = this.ctx.currentTime;
    for (const r of [...this.airing]) {
      if (!r.playing && now >= r.startCtx - 0.03 && now < r.endCtx) {
        const el = this.cued.get(r.record.url) ?? (this.preloadRecord(r.record), this.cued.get(r.record.url)!);
        this.cued.delete(r.record.url);
        try {
          r.src = this.ctx.createMediaElementSource(el);
          r.src.connect(r.gain!);
          el.currentTime = r.offsetSec + Math.max(0, now - r.startCtx);
          void el.play().catch((e) => console.warn('[pulse] record would not play:', e));
        } catch (e) {
          console.warn('[pulse] record failed:', e);
        }
        r.el = el;
        r.playing = true;
        this.onRecord?.(r.record, { breather: r.breather });
        if (r.record.exclusive || !r.breather) this.onHostLine?.(recordHostLine(r.record, 'up-next', this.hostName()));
      }
      if (now >= r.endCtx + 0.3) {
        try { r.el?.pause(); } catch { /* */ }
        try { r.src?.disconnect(); r.gain?.disconnect(); } catch { /* */ }
        this.airing.splice(this.airing.indexOf(r), 1);
        if (r === this.rec) {
          this.rec = null;
          this.onRecord?.(null, { breather: r.breather });
          if (r.record.exclusive) this.onHostLine?.(recordHostLine(r.record, 'just-heard', this.hostName()));
        }
      }
    }
  }

  private endRecord(): void {
    for (const r of this.airing) {
      try { r.el?.pause(); } catch { /* */ }
      try { r.src?.disconnect(); r.gain?.disconnect(); } catch { /* */ }
    }
    this.airing = [];
    this.rec = null;
    this.cued.forEach((el) => { try { el.removeAttribute('src'); el.load(); } catch { /* */ } });
    this.cued.clear();
  }

  /** Pulse's hosts (spec §8.1a): VYRA leads 9 a.m. to midnight station time (US Eastern), Nova overnight. */
  private hostName(): string {
    const et = new Date(Date.now() - 5 * HOUR_MS).getUTCHours();
    return et >= 9 ? 'VYRA' : 'Nova Sinclair';
  }

  /** The song about to start is not printed enough: air a breather first (at most MAX_BREATHERS in a row).
   *  This screen falls behind the channel clock by the breather's length and catches up on later records. */
  private breatherBefore(atCtx: number): boolean {
    if (this.breathersInRow >= MAX_BREATHERS) return false;
    const rec = this.pickBreather(this.plan, this.set);
    if (!rec) return false;
    const air = recordAirSec(rec);
    this.beginRecord({ record: rec, plan: null, atCtx, offsetSec: 0, airSec: air, breather: true });
    this.recentBreathers = [rec.id, ...this.recentBreathers].slice(0, 12);
    this.breathersInRow++;
    this.lagSec += air;
    console.info(`[pulse] breather "${rec.title}" while the next song prints (${this.breathersInRow} in a row)`);
    return true;
  }

  /** Switch locally without waiting for the vote server. */
  changeComposition(hourMs: number, index: number): boolean {
    if (this.stopped || !this.track || hourMs !== this.setHourMs || index !== this.plan.index) return false;
    if (this.mix) return true;
    // Records are scheduled around this song; it plays out as planned.
    if (this.rec || this.ensureNext().record || this.ctx.currentTime < this.startCtx) return false;
    const incoming = this.ensureNext().track;
    const now = this.ctx.currentTime;
    const slice = Math.max(1, Math.ceil(this.beatAt(now + 2) / PHRASE_BEATS));
    const wait = this.timeOf(slice * PHRASE_BEATS) - now;
    const normal = planDjTransition(this.track.bpm, incoming.bpm, PHRASE_BEATS);
    this.arm(slice, wait + normal.durationSec > 29.5 || slice * PHRASE_BEATS + normal.mixBeats > this.track.bars * 4);
    this.schedule();
    return true;
  }

  private arm(startSliceA: number, forceBridge = false): void {
    const incoming = this.ensureNext();
    const dj = planDjTransition(this.track.bpm, incoming.track.bpm, PHRASE_BEATS, forceBridge);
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

  /** Queue phrases up to STUDIO_LOOKAHEAD_SEC ahead, running on into the next song (low priority,
   *  in order, so the buffer grows without gaps). */
  private printAhead(slice: number, total: number): void {
    let sec = 0;
    const phraseSec = (t: PulseTrack) => (PHRASE_BEATS * 60) / t.bpm;
    for (let j = slice + 1; j < total && sec < STUDIO_LOOKAHEAD_SEC; j++) {
      this.request(this.track, j);
      sec += phraseSec(this.track);
    }
    if (sec >= STUDIO_LOOKAHEAD_SEC) return;
    const nx = this.ensureNext();
    const nxt = nx.track;
    const nTotal = Math.ceil((nxt.bars * 4) / PHRASE_BEATS);
    // A record before the next song is its print window: the whole song goes in the queue.
    const reach = nx.record ? Number.POSITIVE_INFINITY : STUDIO_LOOKAHEAD_SEC;
    for (let k = 0; k < nTotal && sec < reach; k++) {
      this.request(nxt, k);
      sec += phraseSec(nxt);
    }
  }

  private schedule(): void {
    const { ctx, mixer } = this;
    if (this.stopped) return;
    this.tickRecords();
    const now0 = ctx.currentTime;
    if (now0 < this.startCtx) {
      // A record is on air before this song: print the song from its first phrase meanwhile.
      if (this.startCtx - now0 < 3 && this.printedFromStart(this.track) < BREATHER_NEED_SEC && this.breatherBefore(this.startCtx)) {
        this.startCtx = this.rec!.endCtx;
      }
      if (this.startCtx > now0 + 10) {
        const totalK = Math.ceil((this.track.bars * 4) / PHRASE_BEATS);
        const firstK = Math.min(totalK, this.studioBuffered ? totalK : this.budget.spec.lookaheadSlices + 1);
        for (let k = 0; k < firstK; k++) this.request(this.track, k, false);
        return;
      }
    } else if (!this.announced) {
      // The song after a record starts now.
      this.announced = true;
      this.breathersInRow = this.rec?.breather ? this.breathersInRow : 0;
      this.onTrack?.(this.track, this.set);
      this.onTrackBoundary?.(this.track, this.set);
    }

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
      this.onTrackBoundary?.(this.track, this.set);
    }

    const totalBeats = this.track.bars * 4;
    const total = Math.ceil(totalBeats / PHRASE_BEATS);
    const cur = this.beatAt(ctx.currentTime);
    const slice = Math.floor(Math.max(0, cur) / PHRASE_BEATS);

    const nx = this.ensureNext();
    // Where the blend will take this song over: phrases from there on belong to the blend only.
    let blendFrom = total;
    if (!this.mix && !nx.record) {
      const preview = planDjTransition(this.track.bpm, nx.track.bpm, PHRASE_BEATS);
      const mixAt = Math.max(PHRASE_BEATS, totalBeats - preview.mixBeats);
      blendFrom = Math.max(slice + 1, Math.floor(mixAt / PHRASE_BEATS));
      // Joining inside the outro leaves no room for the planned slice, so blend at the next one.
      if (cur >= mixAt - PHRASE_BEATS * 2) {
        // Already running dry and the next song barely started printing: a breather between them
        // instead of a blend that would play in pieces.
        const dry = this.bufferedAheadSec() < STARVED_SEC && this.printedFromStart(nx.track) < BREATHER_NEED_SEC;
        const breather = dry && this.breathersInRow < MAX_BREATHERS ? this.pickBreather(nx.plan, nx.set) : null;
        if (breather) nx.record = { plan: null, record: breather, set: nx.set, hourMs: nx.hourMs, breather: true };
        else this.arm(Math.max(Math.floor(mixAt / PHRASE_BEATS), slice + 1));
      }
    }
    if (!this.mix && nx.record) {
      // This song plays out whole, then the record, then the next song (printing meanwhile).
      const endAt = this.timeOf(totalBeats);
      if (endAt - ctx.currentTime < 30) this.preloadRecord(nx.record.record);
      if (ctx.currentTime >= endAt - 1) {
        const r = nx.record;
        if (r.breather) {
          this.recentBreathers = [r.record.id, ...this.recentBreathers].slice(0, 12);
          this.breathersInRow++;
          this.lagSec += recordAirSec(r.record);
        }
        this.beginRecord({ record: r.record, plan: r.plan, atCtx: endAt, offsetSec: 0, airSec: r.plan?.durationSec ?? recordAirSec(r.record), breather: r.breather });
        this.plan = nx.plan;
        this.track = nx.track;
        this.set = nx.set;
        this.setHourMs = nx.hourMs;
        this.next = null;
        this.startBeat = 0;
        this.startCtx = this.rec!.endCtx;
        this.announced = false;
        return;
      }
    }

    // Before the blend is armed, stop short of its first phrase too: scheduling that phrase here
    // as well played it twice at the start of every blend (once plain, once in the blend's ramp).
    const limit = this.mix ? Math.min(total - 1, this.mix.startSliceA - 1) : nx.record ? total - 1 : Math.min(total - 1, blendFrom - 1);
    const ahead = this.budget.spec.lookaheadSlices;
    // The phrase after the current one is urgent too: urgent jobs jump the queue and print at
    // Hybrid, so a long Studio print can't hold the next phrase until it is already due.
    // Print the blend's own phrases ahead as before; only the plain scheduling stops at `limit`.
    const printTo = this.mix ? limit : total - 1;
    for (let j = slice; j <= Math.min(printTo, slice + ahead); j++) this.request(this.track, j, j <= slice + 1);
    if (this.studioBuffered) this.printAhead(slice, total);
    if (slice <= limit && !this.plain(this.track, slice)) this.renderFallback(this.track, slice);
    for (let j = slice + 1; j <= Math.min(limit, slice + ahead); j++) {
      if (!this.plain(this.track, j) && j === slice + 1 && this.timeOf(j * PHRASE_BEATS) - ctx.currentTime < 3) {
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
      // Already played and gone: scheduling it again (every tick until the blend ends) replayed the
      // last moment of its tail.
      if (pr && ctx.currentTime > at + pr.buffer.duration - 0.5) return;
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

// ── the moments this screen heard lately (device only, never sent anywhere but a remix claim) ──
const RECENT_KEEP = 6;
const RECENT_KEY = 'plajah:pulse:recentMoments';
function loadRecentMoments(): { forms: string[]; voices: string[] } {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_KEY) : null;
    const v = raw ? JSON.parse(raw) : null;
    const ok = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');
    if (v && ok(v.forms) && ok(v.voices)) return { forms: v.forms.slice(0, RECENT_KEEP), voices: v.voices.slice(0, RECENT_KEEP) };
  } catch { /* private mode / no storage */ }
  return { forms: [], voices: [] };
}
function saveRecentMoments(v: { forms: string[]; voices: string[] }): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(RECENT_KEY, JSON.stringify(v)); } catch { /* full or blocked */ }
}

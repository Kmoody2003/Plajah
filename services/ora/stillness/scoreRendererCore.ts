// ScoreRendererCore — continuous-state chunked WASM renderer for EndlessScore.
//
// Runs identically inside:
//   1. Browser Web Worker (`scoreRender.worker.ts`) — zero main-thread, zero audio-thread load!
//   2. Node.js offline verification & WAV auditioning (`scripts/` / tests).
//
// Because each WASM instrument instance and AetherHall persist across consecutive `renderChunk()`
// calls, bowed strings, piano sustain, harp tails, gated synth envelopes, and the 4-second hall
// reverb flow continuously across chunk boundaries with ZERO clicks and ZERO crossfade seams.

import { AetherHall } from './aetherHall';
import { SanctuaryBowlEngine, type SanctuaryVoiceKind } from './sanctuaryBowls';
import { CHANNEL_RIGS, type ChannelRigId, type ChannelRigSpec } from './channelInstruments';

/**
 * Extra instrument rigs registered by another score (e.g. the Kith Quest game score) so it can render
 * on this engine with its own chairs. The FAST channels never register any, so they only see CHANNEL_RIGS.
 */
const EXTRA_RIGS = new Map<string, ChannelRigSpec>();
export function registerScoreRigs(specs: Record<string, ChannelRigSpec>): void {
  for (const [id, spec] of Object.entries(specs)) EXTRA_RIGS.set(id, spec);
}
const rigSpec = (id: ChannelRigId): ChannelRigSpec => EXTRA_RIGS.get(id) ?? CHANNEL_RIGS[id];
import type { EndlessScore, ScoreEvent, ScoreMovement } from './scoreComposer';
import { DEFAULT_TUNING, type SoundTuning } from './soundTuning';

const SANCTUARY_KINDS = new Set<string>(['crystalBowl', 'tibetanBowl', 'breathDrone', 'softPulse']);
function isSanctuaryRig(id: ChannelRigId): id is SanctuaryVoiceKind {
  return SANCTUARY_KINDS.has(id);
}

/** Tail release window per WASM engine family before we can safely skip silent `pa_render` calls. */
function tailWindowSec(engine: string): number {
  if (engine === 'lyra' || engine === 'aura' || engine === 'arco') return 4.8;
  if (engine === 'onda' || engine === 'volta') return 2.8;
  return 2.0;
}

export interface SerializedEndlessScore {
  seed: number;
  daypart: EndlessScore['daypart'];
  durationSec: number;
  tonicPc: number;
  baseMode: EndlessScore['baseMode'];
  movements: ScoreMovement[];
  events: ScoreEvent[];
}

export interface RenderedChunk {
  left: Float32Array;
  right: Float32Array;
  startSec: number;
  durationSec: number;
  frames: number;
  sampleRate: number;
  activeRigs: ChannelRigId[];
  movementLabel: string | null;
  renderMs: number;
  rtf: number;
}

type WasmExports = Record<string, (...args: number[]) => number> & { memory: WebAssembly.Memory };

interface ActiveRig {
  id: ChannelRigId;
  x: WasmExports;
  eng: number;
  lastMovementIdx: number;
  lastNoteEndSec: number;
  /** Transport frame where this WASM instance's internal clock currently sits. */
  syncedFrame: number;
  nextVoiceId: number;
}

/** A decoded vocal stem (vocalStems.ts), mono PCM at its own rate. */
export interface StemBuffer { id: string; sampleRate: number; data: Float32Array }

interface StemVoice {
  data: Float32Array;
  pos: number;
  step: number;
  startFrame: number;
  fadeStart: number;
  fadeLen: number;
  gL: number;
  gR: number;
  rev: number;
}

/** LAME's encoder + decoder delay at 24 kHz, which decodeAudioData keeps. */
const STEM_MP3_DELAY_SEC = 0.048;
const STEM_FADE_SEC = 1.5;

/** Fold a note into a rig's range by octaves (fallback voices have their own ranges). */
function foldToRig(note: number, id: ChannelRigId): number {
  const spec = rigSpec(id);
  let n = note;
  while (n > spec.ceiling) n -= 12;
  while (n < spec.floor) n += 12;
  return n;
}

const BLOCK = 256;
/** Retire idle WASM instances after 10 s of silence so memory stays lean. */
const IDLE_RETIRE_SEC = 10;

/** Constant-power stereo pan gains for pan in [-1, 1]. */
function panGains(pan: number): [number, number] {
  const clamped = Math.max(-1, Math.min(1, pan));
  const ang = (clamped + 1) * 0.25 * Math.PI;
  return [Math.cos(ang), Math.sin(ang)];
}

export class ScoreRendererCore {
  readonly sampleRate: number;
  private readonly mod: WebAssembly.Module;
  private readonly score: SerializedEndlessScore;
  private readonly hall: AetherHall;
  private readonly bowls: SanctuaryBowlEngine;
  private readonly rigs = new Map<ChannelRigId, ActiveRig>();
  private readonly sanctuaryUsed = new Set<SanctuaryVoiceKind>();
  private readonly stems = new Map<string, StemBuffer>();
  private stemVoices: StemVoice[] = [];
  private tuning: SoundTuning;

  /** Global sample clock from t = 0 of the score (monotonically advances per chunk). */
  private cursorFrame: number;
  /** Index into `score.events` of the next unscheduled event. */
  private nextEventIdx = 0;
  private currentMovIdx = -1;
  private disposed = false;

  // Reusable per-block scratch buffers (zero GC churn inside render loop!)
  private readonly dryL = new Float32Array(BLOCK);
  private readonly dryR = new Float32Array(BLOCK);
  private readonly wetL = new Float32Array(BLOCK);
  private readonly wetR = new Float32Array(BLOCK);
  private readonly echL = new Float32Array(BLOCK);
  private readonly echR = new Float32Array(BLOCK);
  private readonly mixOutL = new Float32Array(BLOCK);
  private readonly mixOutR = new Float32Array(BLOCK);

  constructor(
    wasmModule: WebAssembly.Module,
    score: SerializedEndlessScore,
    sampleRate: number,
    startSec = 0,
    tuning: Partial<SoundTuning> = DEFAULT_TUNING,
  ) {
    this.mod = wasmModule;
    this.score = score;
    this.sampleRate = sampleRate;
    this.tuning = { ...DEFAULT_TUNING, ...tuning };

    const initMov = this.movementAt(startSec);
    this.hall = new AetherHall({
      sampleRate,
      rt60: initMov?.reverbRt60 ?? 4.6,
      echoTimeSec: initMov ? (60 / initMov.bpm) * 0.75 : 0.72,
      masterGain: 1.44, // empirically calibrated to land all dayparts cleanly at -19.5 .. -16.5 LUFS
      reverbLevel: 0.48 + this.tuning.reverb * 0.46,
      echoLevel: 0.14 + this.tuning.delay * 0.28,
      warmth: this.tuning.warmth,
      brightness: this.tuning.brightness,
    });

    // Mid-arc join: silently pre-roll 2.0 s so held pads, bowls, drones, and AetherHall reverb
    // are already blooming smoothly when chunk 0 starts playing!
    const clampedStart = Math.max(0, Math.min(score.durationSec, startSec));
    const preRollSec = clampedStart >= 2.2 ? 2.0 : 0;
    const renderOriginSec = clampedStart - preRollSec;
    this.cursorFrame = Math.round(renderOriginSec * sampleRate);
    this.bowls = new SanctuaryBowlEngine(sampleRate, this.cursorFrame);
    this.bowls.setParams({ brightness: initMov?.brightness ?? 0.38, breathPeriodSec: 10.0 });

    // Position event cursor right at renderOriginSec (and pick up any long held notes already sounding)
    this.nextEventIdx = score.events.findIndex((e) => e.at >= renderOriginSec - 1e-6);
    if (this.nextEventIdx < 0) this.nextEventIdx = score.events.length;

    if (preRollSec > 0) {
      // Seed any sustained pad/drone/bowl/bass notes that began before renderOriginSec and are still held
      for (const e0 of score.events) {
        if (e0.at >= renderOriginSec) break;
        const left = e0.at + e0.holdSec - renderOriginSec;
        if (left < 1.0) continue;
        // a stem already under way when we join: its CANTUS fallback carries the rest of the breath
        if (e0.rig === 'vocalStem' && !e0.fallback) continue;
        const e = e0.rig === 'vocalStem' ? { ...e0, rig: e0.fallback!, note: foldToRig(e0.note, e0.fallback!) } : e0;
        if (isSanctuaryRig(e.rig)) {
          this.bowls.scheduleNote(
            e.rig, e.note, e.velocity * 0.85, e.pan,
            this.cursorFrame, Math.round((e.at + e.holdSec) * sampleRate),
          );
          this.sanctuaryUsed.add(e.rig);
          continue;
        }
        const rig = this.ensureRig(e.rig, initMov, renderOriginSec);
        const vid = rig.nextVoiceId++;
        rig.x.pa_schedule_note_on(rig.eng, e.note, e.velocity * 0.85, vid, this.cursorFrame);
        rig.x.pa_schedule_note_off(rig.eng, vid, Math.round((e.at + e.holdSec) * sampleRate));
        rig.lastNoteEndSec = Math.max(rig.lastNoteEndSec, e.at + e.holdSec);
      }
      // Run the silent pre-roll to warm WASM state, bowls, and hall reverb tail
      this.renderChunk(preRollSec);
    }
  }

  /** Hand over decoded vocal stems; events reaching a stem that isn't here use their fallback. */
  setStems(list: StemBuffer[]): void {
    for (const b of list) if (b && b.data?.length) this.stems.set(b.id, b);
  }

  get stemCount(): number {
    return this.stems.size;
  }

  /** Start a vocal stem voice for this event; false when the stem isn't loaded. */
  private scheduleStem(e: ScoreEvent, onFrame: number, offFrame: number, knob: number): boolean {
    const buf = e.stem ? this.stems.get(e.stem) : undefined;
    if (!buf) return false;
    const spec = CHANNEL_RIGS.vocalStem;
    const sr = this.sampleRate;
    const g = spec.gain * knob * Math.min(1.4, e.velocity / 0.45) * 1.18;
    const [pL, pR] = panGains(e.pan * 0.45);
    this.stemVoices.push({
      data: buf.data,
      pos: STEM_MP3_DELAY_SEC * buf.sampleRate,
      step: (buf.sampleRate / sr) * Math.pow(2, (e.stemSemis ?? 0) / 12),
      startFrame: onFrame,
      fadeStart: offFrame,
      fadeLen: Math.round(STEM_FADE_SEC * sr),
      gL: g * pL,
      gR: g * pR,
      rev: spec.reverbSend,
    });
    return true;
  }

  /** Mix the active stem voices into the dry/wet buses for one block starting at `frame0`. */
  private renderStemBlock(frame0: number, n: number): void {
    if (!this.stemVoices.length) return;
    let alive = 0;
    for (let v = 0; v < this.stemVoices.length; v++) {
      const sv = this.stemVoices[v];
      const d = sv.data;
      let ended = false;
      for (let i = 0; i < n; i++) {
        const f = frame0 + i;
        if (f < sv.startFrame) continue;
        const i0 = sv.pos | 0;
        if (i0 + 1 >= d.length) { ended = true; break; }
        let s = d[i0] + (d[i0 + 1] - d[i0]) * (sv.pos - i0);
        if (f >= sv.fadeStart) {
          const k = 1 - (f - sv.fadeStart) / sv.fadeLen;
          if (k <= 0) { ended = true; break; }
          s *= k * k;
        }
        sv.pos += sv.step;
        const sL = s * sv.gL, sR = s * sv.gR;
        this.dryL[i] += sL; this.dryR[i] += sR;
        this.wetL[i] += sL * sv.rev; this.wetR[i] += sR * sv.rev;
      }
      if (!ended) this.stemVoices[alive++] = sv;
    }
    this.stemVoices.length = alive;
  }

  get currentTimeSec(): number {
    return this.cursorFrame / this.sampleRate;
  }

  get isFinished(): boolean {
    return this.currentTimeSec >= this.score.durationSec;
  }

  updateTuning(patch: Partial<SoundTuning>): void {
    this.tuning = { ...this.tuning, ...patch };
    this.hall.setLevels({
      reverbLevel: 0.42 + this.tuning.reverb * 0.48,
      echoLevel: 0.10 + this.tuning.delay * 0.30,
    });
    this.hall.setTone(this.tuning.warmth, this.tuning.brightness);
  }

  private movementAt(sec: number): ScoreMovement | null {
    const movs = this.score.movements;
    for (let i = 0; i < movs.length; i++) {
      if (sec >= movs[i].at - 0.5 && sec < movs[i].end + 1.0) return movs[i];
    }
    return movs[movs.length - 1] ?? null;
  }

  private ensureRig(id: ChannelRigId, mov: ScoreMovement | null, nowSec: number): ActiveRig {
    let rig = this.rigs.get(id);
    const spec = rigSpec(id);
    if (!rig) {
      const inst = new WebAssembly.Instance(this.mod, {});
      const x = inst.exports as unknown as WasmExports;
      const eng = x.pa_create(this.sampleRate);
      x.pa_set_layout(eng, 0); // stereo
      x.pa_set_position(eng, spec.pan, 0.12, -1.0);
      const params = spec.buildParams({
        brightness: mov?.brightness ?? 0.38,
        gateDepth: mov?.gateDepth ?? 0.58,
        gateRate: mov?.gateRate ?? 0.5,
      });
      for (let i = 0; i < params.length; i++) x.pa_set_param(eng, params[i][0], params[i][1]);
      if (mov) x.pa_set_tempo(eng, mov.bpm / 60);
      x.pa_reset_transport(eng, this.cursorFrame);
      x.pa_clear_schedule(eng);
      rig = {
        id, x, eng,
        lastMovementIdx: mov?.index ?? -1,
        lastNoteEndSec: nowSec - 99,
        syncedFrame: this.cursorFrame,
        nextVoiceId: 1,
      };
      this.rigs.set(id, rig);
    } else if (mov && rig.lastMovementIdx !== mov.index) {
      // Smoothly update tempo, gate depth/rate, and filter brightness for the new movement
      rig.lastMovementIdx = mov.index;
      rig.x.pa_set_tempo(rig.eng, mov.bpm / 60);
      if (id === 'gatedPad' || id === 'velvetPad' || id === 'solinaStrings' || id === 'crystalArp' || id === 'voltaSeq') {
        const params = spec.buildParams({
          brightness: mov.brightness,
          gateDepth: mov.gateDepth,
          gateRate: mov.gateRate,
        });
        for (let i = 0; i < params.length; i++) rig.x.pa_set_param(rig.eng, params[i][0], params[i][1]);
      }
    }
    return rig;
  }

  private knobScale(id: ChannelRigId): number {
    const spec = rigSpec(id);
    const v = this.tuning[spec.knob];
    const val = typeof v === 'number' && Number.isFinite(v) ? v : 0.75;
    // Normalize relative to DEFAULT_TUNING so defaults sit at 1.0× calibrated orchestral balance
    const def = DEFAULT_TUNING[spec.knob];
    const ref = typeof def === 'number' && def > 0.05 ? def : 0.75;
    if (val <= 0.01) return 0;
    return Math.min(1.6, val / ref);
  }

  /**
   * Render the next `durationSec` seconds of continuous stereo audio from `this.cursorFrame`.
   */
  renderChunk(durationSec: number, tuningPatch?: Partial<SoundTuning>): RenderedChunk {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (tuningPatch) this.updateTuning(tuningPatch);

    const sr = this.sampleRate;
    const startFrame = this.cursorFrame;
    const startSec = startFrame / sr;
    const clampedDur = Math.max(0.25, Math.min(durationSec, Math.max(0.25, this.score.durationSec - startSec + 2.0)));
    const frames = Math.round(clampedDur * sr);
    const endFrame = startFrame + frames;
    const endSec = endFrame / sr;

    const left = new Float32Array(frames);
    const right = new Float32Array(frames);

    if (this.disposed) {
      return { left, right, startSec, durationSec: frames / sr, frames, sampleRate: sr, activeRigs: [], movementLabel: null, renderMs: 0, rtf: 999 };
    }

    // Update movement acoustics (hall RT60 + tempo-synced silk echo + singing bowl brightness)
    const mov = this.movementAt(startSec + clampedDur * 0.25);
    if (mov && mov.index !== this.currentMovIdx) {
      this.currentMovIdx = mov.index;
      this.hall.setLevels({ rt60: mov.reverbRt60 });
      this.hall.setEchoTime((60 / mov.bpm) * 0.75); // dotted-eighth silk echo synced to movement BPM!
      this.bowls.setParams({ brightness: mov.brightness, breathPeriodSec: 10.0 });
    }

    // Track which WASM rigs receive a fresh event inside this chunk
    const chunkActiveWasm = new Set<ChannelRigId>();
    let stemStarted = false;
    this.sanctuaryUsed.clear();

    // Schedule all score events landing in [startSec, endSec)
    const events = this.score.events;
    while (this.nextEventIdx < events.length) {
      const e = events[this.nextEventIdx];
      if (e.at >= endSec) break;
      this.nextEventIdx++;
      if (e.at < startSec - 0.05) continue;

      const knob = this.knobScale(e.rig);
      if (knob <= 0.01) continue; // muted via Admin sound knob

      const onFrame = Math.max(startFrame, Math.round(e.at * sr));
      const offFrame = Math.max(onFrame + 64, Math.round((e.at + e.holdSec) * sr));

      // Vocal stems: the sung sample if it's loaded, else the CANTUS fallback (runs just rest).
      if (e.rig === 'vocalStem') {
        if (this.scheduleStem(e, onFrame, offFrame, knob)) { stemStarted = true; continue; }
        if (!e.fallback) continue;
        this.scheduleWasm({ ...e, rig: e.fallback, note: foldToRig(e.note, e.fallback) }, mov, startSec, startFrame, onFrame, offFrame, chunkActiveWasm);
        continue;
      }

      // Pure-DSP Sanctuary Sound-Healing voices (crystalBowl, tibetanBowl, breathDrone, softPulse)
      if (isSanctuaryRig(e.rig)) {
        const spec = rigSpec(e.rig);
        this.bowls.scheduleNote(
          e.rig,
          e.note,
          Math.min(1, e.velocity * spec.gain * knob),
          e.pan,
          onFrame,
          offFrame,
        );
        this.sanctuaryUsed.add(e.rig);
        continue;
      }

      this.scheduleWasm(e, mov, startSec, startFrame, onFrame, offFrame, chunkActiveWasm);
    }

    // Snapshot ONLY WASM rigs that actually have active sound or ringing tails in [startSec, endSec)!
    // Skipping silent WASM engines saves 50-75% Worker CPU with ZERO audible difference.
    const activeList: Array<{ rig: ActiveRig; gainL: number; gainR: number; revSend: number; echSend: number }> = [];
    for (const rig of this.rigs.values()) {
      const spec = rigSpec(rig.id);
      const tailEnd = rig.lastNoteEndSec + tailWindowSec(spec.engine);
      if (!chunkActiveWasm.has(rig.id) && startSec > tailEnd) continue;
      if (rig.syncedFrame < startFrame) {
        rig.x.pa_reset_transport(rig.eng, startFrame);
        rig.syncedFrame = startFrame;
      }
      const g = spec.gain * this.knobScale(rig.id);
      if (g <= 1e-4) continue;
      const [pL, pR] = panGains(spec.pan * 0.45);
      activeList.push({
        rig,
        gainL: g * pL * 1.18,
        gainR: g * pR * 1.18,
        revSend: spec.reverbSend,
        echSend: spec.echoSend,
      });
    }

    // Block-by-block render & sum through continuous AetherHall
    let done = 0;
    while (done < frames) {
      const n = Math.min(BLOCK, frames - done);
      this.dryL.fill(0, 0, n);
      this.dryR.fill(0, 0, n);
      this.wetL.fill(0, 0, n);
      this.wetR.fill(0, 0, n);
      this.echL.fill(0, 0, n);
      this.echR.fill(0, 0, n);

      // 1. Sanctuary Singing Bowls, Breath-Paced Drone & Organic Felt Pulse (>20,000× RT!)
      this.bowls.renderBlock(this.dryL, this.dryR, this.wetL, this.wetR, n, 1.0, 0.76);

      // 1b. Vocal stems (sung samples, resampled + repitched)
      this.renderStemBlock(startFrame + done, n);

      // 2. Active Chora WASM instruments (AURA, ONDA, VOLTA, LYRA, ARCO, BAJO, SOMA)
      for (let rIdx = 0; rIdx < activeList.length; rIdx++) {
        const item = activeList[rIdx];
        const { x, eng } = item.rig;
        x.pa_render(eng, n);
        item.rig.syncedFrame += n;
        const pL = x.pa_out_ptr(eng, 0);
        const pR = x.pa_out_ptr(eng, 1);
        const mem = x.memory.buffer;
        const vL = new Float32Array(mem, pL, n);
        const vR = new Float32Array(mem, pR, n);

        const gL = item.gainL;
        const gR = item.gainR;
        const rs = item.revSend;
        const es = item.echSend;

        for (let i = 0; i < n; i++) {
          const sL = vL[i] * gL;
          const sR = vR[i] * gR;
          this.dryL[i] += sL;
          this.dryR[i] += sR;
          this.wetL[i] += sL * rs;
          this.wetR[i] += sR * rs;
          if (es > 0) {
            this.echL[i] += sL * es;
            this.echR[i] += sR * es;
          }
        }
      }

      this.hall.processBlock(
        this.dryL, this.dryR,
        this.wetL, this.wetR,
        this.echL, this.echR,
        this.mixOutL, this.mixOutR,
        n,
      );

      left.set(this.mixOutL.subarray(0, n), done);
      right.set(this.mixOutR.subarray(0, n), done);
      done += n;
    }

    this.cursorFrame = endFrame;

    // Retire idle rigs whose notes ended long ago and aren't needed soon
    const soonMov = this.movementAt(endSec + 8);
    const soonRigs = new Set<ChannelRigId>(soonMov?.rigs ?? []);
    for (const [id, rig] of this.rigs.entries()) {
      if (soonRigs.has(id)) continue;
      if (endSec - rig.lastNoteEndSec > IDLE_RETIRE_SEC) {
        try { rig.x.pa_destroy(rig.eng); } catch { /* gone */ }
        this.rigs.delete(id);
      }
    }

    const renderMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const chunkSec = frames / sr;
    const rtf = renderMs > 0.1 ? (chunkSec * 1000) / renderMs : 999;

    const activeIds: ChannelRigId[] = [
      ...this.sanctuaryUsed.values(),
      ...activeList.map((a) => a.rig.id),
      ...(stemStarted || this.stemVoices.length ? (['vocalStem'] as ChannelRigId[]) : []),
    ];

    return {
      left,
      right,
      startSec,
      durationSec: chunkSec,
      frames,
      sampleRate: sr,
      activeRigs: activeIds,
      movementLabel: mov?.label ?? null,
      renderMs,
      rtf,
    };
  }

  /** Schedule one note on its WASM rig (creating / fast-forwarding the instance as needed). */
  private scheduleWasm(
    e: ScoreEvent, mov: ScoreMovement | null, startSec: number, startFrame: number,
    onFrame: number, offFrame: number, active: Set<ChannelRigId>,
  ): void {
    const evMov = this.movementAt(e.at) ?? mov;
    const rig = this.ensureRig(e.rig, evMov, startSec);
    // If this WASM rig was skipped during prior silent chunks, fast-forward its transport cleanly!
    if (rig.syncedFrame < startFrame) {
      rig.x.pa_reset_transport(rig.eng, startFrame);
      rig.syncedFrame = startFrame;
    }
    const vid = rig.nextVoiceId++;
    rig.x.pa_schedule_note_on(rig.eng, e.note, e.velocity, vid, onFrame);
    rig.x.pa_schedule_note_off(rig.eng, vid, offFrame);
    rig.lastNoteEndSec = Math.max(rig.lastNoteEndSec, e.at + e.holdSec);
    active.add(e.rig);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bowls.clear();
    this.stemVoices = [];
    this.stems.clear();
    for (const rig of this.rigs.values()) {
      try { rig.x.pa_destroy(rig.eng); } catch { /* gone */ }
    }
    this.rigs.clear();
  }
}

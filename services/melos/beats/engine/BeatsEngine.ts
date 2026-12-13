// Melos Beats — the engine singleton. ZERO React imports, ZERO Firebase imports (hard rule:
// the UI observes this through useEngineBridge's rAF loop; persistence lives in grooveStore).
// Context: 48kHz + 'interactive' latency hint, created lazily on the first user gesture and
// resumed on every gesture + visibilitychange (recipe: services/fabula/audioGraph.ts:40-104).

import clockUrl from './clockProcessor.worklet.js?url';
import { liveBus, now as liveNow } from '../band/live/events';
import { platformAudio } from '../../../mediaEngine/audioRuntime';
import loudnessUrl from './loudnessProcessor.worklet.js?url';
import type { ArrangeTrack, GrooveDoc, PadConfig, TimelineClip } from '../grooveDoc';
import { newGrooveDoc, evaluateNoteMpeAtProgress } from '../grooveDoc';
import { buildGraph, type BeatsGraph } from './graph';
import { VoiceBank, type StepMods } from './voices';
import { openNativeTrack, nativeEngineEnabled } from './nativeStream';
import { openWorkerTrack, poolFor } from './renderPool';
import { StepScheduler, type PlayMode, LOOKAHEAD_SEC } from './scheduler';
import { startAudioClipSource } from './clips';
import { MeterMap, TempoMap } from '../tempoMap';
import { AutomationPlayer, applyMessage } from './automationPlayer';
import { Instrument, getModule, DSP_ABI_VERSION } from './InstrumentHost';
import { InstrumentLoader, prepareUnmutedTracks } from './instrumentLoader';
import type { ArrangeTrack as ATrack, NoteEvent } from '../grooveDoc';
import { ModulationPlayer } from './modulationPlayer';
import { LiveNoteFx } from './liveNoteFx';
import { padBaseNote, padChain, seedOf, trackChain, type FxNote, type PadNoteData } from '../noteFx';
import { orchestraNoteExpressionParams } from '../../instruments/orchestra/params';
import { assistKeys, identifyPlayedChord, type PlayedChord } from '../chordAssist';
import { docKey } from '../songKey';
import { modTargetKey, overlayPadHit } from '../modulators';
import type { ParamLock } from '../../arp';
import type { KeraProgram } from '../../instruments/kera/zones';
import { deserializeKeraProgram, type SerializedKeraProgram } from '../../instruments/kera/persist';
import { SpectraEQ, defaultSpectra, type SpectraState } from '../fx/spectraEq';
import { MasteringChain, defaultMastering, type MasteringState } from '../fx/mastering';
import { FxChainHost, type FxInstance } from '../fx/devices';
import { inModelMicEntries } from '../fx/inModelMic';

/** BS.1770 snapshot from the loudness worklet. LUFS fields are -Infinity until signal flows. */
export interface LoudnessSnapshot {
  m: number;     // momentary (400 ms) LUFS
  s: number;     // short-term (3 s) LUFS
  i: number;     // integrated (gated) LUFS
  lra: number;   // loudness range, LU
  tp: number;    // true peak, dBTP (max-hold; reset on play)
  corr: number;  // stereo correlation -1..1
  xy?: number[]; // goniometer feed: interleaved L,R pairs, ~64:1 decimated
}

export interface EngineDiagnostics {
  sampleRate: number;
  baseLatencyMs: number;
  outputLatencyMs: number;
  state: string;
  tickJitterMs: number;   // worst |arrival - expected| over the last ~2s of worklet ticks
  activeVoices: number;
  lookaheadMs: number;
  running: boolean;
}

interface LiveClipSource { src: AudioBufferSourceNode; gain: GainNode; }

/** Members of the meditation suite share VELA's patch shape and loading path. */
const isSuiteType = (t?: string): boolean =>
  t === 'vela' || t === 'cantus' || t === 'ison' || t === 'pneuma';

/** A live pad hit, as the recorder sees it: `beat` is the transport beat heard at that moment
 *  (null when stopped); `repeat` marks note-repeat retriggers (already grid-exact). */
export interface PadHit {
  padIdx: number; vel: number; time: number; beat: number | null; mode: PlayMode; repeat: boolean;
  /** Keyboard / chord pad modes: the note played, in semitones from the pad's tuning. */
  semi?: number;
}

export class BeatsEngine {
  private static _inst: BeatsEngine | null = null;
  static get(): BeatsEngine {
    if (!this._inst) this._inst = new BeatsEngine();
    return this._inst;
  }

  private ctx: AudioContext | null = null;
  private graph: BeatsGraph | null = null;
  private voices: VoiceBank | null = null;
  private scheduler: StepScheduler | null = null;
  private clock: AudioWorkletNode | null = null;
  private clockSink: GainNode | null = null;
  private initTask: Promise<void> | null = null;
  private doc: GrooveDoc = newGrooveDoc('');
  private liveClipSources: LiveClipSource[] = [];
  /** VOX clips rendered whole (voxClips.ts), loaded only when a song has a VOX track. */
  private voxClips: import('../../instruments/voice/voxClips').VoxClipCache | null = null;
  private voxClipsLoading: Promise<typeof import('../../instruments/voice/voxClips')> | null = null;
  private voxPrepTimer: ReturnType<typeof setTimeout> | null = null;
  private fulgurClips: import('../../instruments/fulgur/fulgurClips').FulgurClipCache | null = null;
  private fulgurClipsMod: typeof import('../../instruments/fulgur/fulgurClips') | null = null;
  private fulgurClipsLoading: Promise<typeof import('../../instruments/fulgur/fulgurClips')> | null = null;

  // One Instrument (worklet node + Rust engine) per instrument track, connected into the same
  // track strips audio clips use — the bus architecture doesn't change for instruments.
  private instruments = new InstrumentLoader<Instrument>();
  /** Notes started live from the keyboard/MIDI, so a key-up can find its voice. */
  private liveNotes = new Map<string, number>();
  /** Live-held instrument-pad notes (padIdx → the voice sounding), so a pad release finds it. */
  // Live notes an instrument pad is holding — several when it's played as a keyboard (Keys /
  // Chords mode, a MIDI keyboard), so a chord on a pad holds every note, not just the last one.
  private padLiveNotes = new Map<number, { trackId: string; note: number; voiceId: number; kera: boolean }[]>();
  /** Played notes through their note FX (the same chain drawn notes use) + its clock. */
  private liveFx = new LiveNoteFx({
    now: () => this.ctx?.currentTime ?? 0,
    running: () => this.running,
    beatAt: (t) => this.beatAt(t),
    timeAt: (b) => this.toTime(b),
    bpm: () => this.tempo.bpmAt(0),
    songKey: () => docKey(this.doc),
    play: (ch, n, when, dur) => this.playLiveFx(ch, n, when, dur),
  });
  private liveFxTimer: ReturnType<typeof setInterval> | null = null;
  /** Auto-chord: the keys a press expanded to, so its release finds them even if settings moved. */
  private assistHeld = new Map<string, number[]>();
  /** The chords played lately (newest last), for next-chord suggestions while playing. */
  private recentChords: PlayedChord[] = [];
  private chordGather: { keys: number[]; at: number } | null = null;

  // Transport: beats↔time anchoring through the doc's tempo map. A live tempo edit re-anchors at
  // the current position, so posBeats is continuous and only events beyond the lookahead window
  // feel the new tempo. `prevAnchor` covers the lookahead gap after a loop wrap: the wrap is
  // re-anchored AHEAD of the audio clock (at the exact loop-end time), and until the clock gets
  // there the playhead still reads from the outgoing pass.
  private running = false;
  private mode: PlayMode = 'pattern';
  private currentPatternIds: string[] = [];
  private anchorBeats = 0;
  private anchorTime = 0;
  private prevAnchor: { beats: number; time: number } | null = null;
  private tempo: TempoMap = TempoMap.constant(120);
  private lastInstrumentBpm = 120;
  // Track automation + clip CC lanes (automationPlayer.ts): AudioParams scheduled ahead, instrument
  // messages sent per tick.
  private automation = new AutomationPlayer();

  // Diagnostics: worklet ticks should arrive every postEvery/sampleRate seconds of audio time;
  // jitter is how late the MESSAGE was relative to audio progress (main-thread health metric).
  private lastTickAudio = 0;
  private lastTickPerf = 0;
  private jitterWindow: number[] = [];

  // Pad-light feed for the UI bridge (written in the trigger path — plain array, no React).
  readonly lastHit: number[] = new Array(16).fill(0);

  isInitialized() { return !!this.ctx; }
  isRunning() { return this.running; }
  getDoc() { return this.doc; }
  getContext() { return this.ctx; }
  /** Master-bus node + context for the shared Meter Bridge to tap (post-limiter). */
  masterMeterTap(): { ctx: BaseAudioContext; node: AudioNode } | null {
    return this.ctx && this.graph ? { ctx: this.ctx, node: this.graph.master.analyser } : null;
  }

  /** Gesture-gated: call from a pointer/key handler. Idempotent. */
  async init(): Promise<void> {
    if (this.initTask) return this.initTask;
    this.initTask = this.initialize().catch(error => { if (this.ctx) this.dispose(); throw error; }).finally(() => { this.initTask = null; });
    return this.initTask;
  }
  private async initialize(): Promise<void> {
    if (this.ctx) { this.resume(); return; }
    const ctx = platformAudio.getContext();
    this.ctx = ctx;
    this.installResumeOnGesture(ctx);

    await ctx.audioWorklet.addModule(clockUrl);
    if (this.ctx !== ctx) return;
    const clock = new AudioWorkletNode(ctx, 'beats-clock', { numberOfInputs: 0, numberOfOutputs: 1 });
    // The node must be in the graph or process() never runs — a zero-gain sink keeps it silent.
    const sink = ctx.createGain(); sink.gain.value = 0;
    this.clockSink = sink;
    clock.connect(sink).connect(platformAudio.output('melos'));
    clock.port.onmessage = (e) => this.onTick(e.data as { t: number; f: number });
    this.clock = clock;

    this.graph = buildGraph(ctx, 16, platformAudio.output('melos'));

    // Loudness meter (BS.1770) tapped off the very end of the master chain — it measures what
    // actually leaves the app, limiter and all. Same keep-alive sink trick as the clock.
    try {
      await ctx.audioWorklet.addModule(loudnessUrl);
      if (this.ctx !== ctx) return;
      const loud = new AudioWorkletNode(ctx, 'beats-loudness', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2 });
      this.graph.master.makeup.connect(loud);
      loud.connect(sink);
      loud.port.onmessage = (e) => { this.loudnessSnap = e.data as LoudnessSnapshot; };
      this.loudnessNode = loud;
    } catch (e) {
      console.warn('[beats] loudness meter unavailable', e);
    }
    this.voices = new VoiceBank(this.graph);
    this.scheduler = new StepScheduler({
      doc: () => this.doc,
      toTime: (beats) => this.toTime(beats),
      secBetween: (a, b) => this.tempo.secBetween(a, b),
      rng: Math.random, // offline renders inject a seeded rng in render.ts instead
      // Forward pan + stepFx too — the scheduler passes step.pan/step.fx, and dropping them here
      // is why per-step Step Effects (and per-step pan) applied on Audition but were dry on playback.
      trigger: (padIdx, vel, when, gateSec, semiOffset, pan, stepFx, skipChoke, mods) => this.trigger(padIdx, vel, when, gateSec, semiOffset, pan, stepFx, skipChoke, mods),
      startAudioClip: (track, clip, when, offset) => (track.kind === 'instrument' ? this.startVoxClip(track, clip, when, offset) : this.startAudioClip(track, clip, when, offset)),
      startInstrumentNote: (track, note, when, durSec) => this.startInstrumentNote(track, note, when, durSec),
      playRenderedClip: (track, clip, when, offset) => this.startFulgurClip(track, clip, when, offset),
      paramLocks: (trackId, when, until, locks) => this.lockParams(trackId, when, until, locks),
      loop: () => this.doc.loop ?? null,
      metronome: () => this.metronomeOn,
      click: (when, accent) => this.clickAt(when, accent),
    });
    this.automation.refresh(this.doc);
    this.syncModulators();
    this.graph.applyDoc(this.doc, this.automation.automated);
    this.syncMixerFx();
    this.syncInstruments();
  }

  // ── Mixer insert + send FX (fx/devices.ts chains on EVERY channel) ──────────
  private groupInserts: (FxChainHost | null)[] = [null, null, null, null];
  private sendInserts: (FxChainHost | null)[] = [null, null];
  private padInserts = new Map<number, FxChainHost>();
  private trackInserts = new Map<string, FxChainHost>();

  /** Reconcile every channel's insert chain, send level and return from the doc (source of truth). */
  private syncMixerFx(): void {
    if (!this.ctx || !this.graph) return;
    const g = this.graph;
    const mixer = this.doc.mixer;

    // Per-pad inserts + sends (Bitwig/S1 parity: every channel).
    this.doc.kit.forEach((pad, i) => {
      const inserts = pad.inserts ?? [];
      if (inserts.some((f) => f.on)) {
        let host = this.padInserts.get(i);
        if (!host) { host = new FxChainHost(this.ctx!); this.padInserts.set(i, host); g.setPadInsert(i, host.input, host.output); }
        host.setChain(inserts);
      } else if (this.padInserts.has(i)) {
        g.clearPadInsert(i); this.padInserts.get(i)!.dispose(); this.padInserts.delete(i);
      }
      const sends = pad.sends ?? [];
      for (let s = 0; s < 2; s++) g.setPadSend(i, s, sends[s] ?? 0);
    });

    // Per-track inserts + sends. Instrument tracks share the same track strips as
    // audio clips (ensureInstrument connects the ONDA voice into trackDestination),
    // so their mixer-channel inserts must be reconciled here too — otherwise an FX
    // added to an instrument channel is stored but never wired, and it plays dry.
    const insertableTrack = (t: ATrack) => t.kind === 'audio' || t.kind === 'instrument';
    const liveTrackIds = new Set(this.doc.arrangement.filter(insertableTrack).map((t) => t.id));
    for (const [id, host] of [...this.trackInserts]) {
      if (!liveTrackIds.has(id)) { g.clearTrackInsert(id); host.dispose(); this.trackInserts.delete(id); }
    }
    for (const t of this.doc.arrangement) {
      if (!insertableTrack(t)) continue;
      const inserts = t.inserts ?? [];
      if (inserts.some((f) => f.on)) {
        let host = this.trackInserts.get(t.id);
        if (!host) { host = new FxChainHost(this.ctx!); this.trackInserts.set(t.id, host); g.setTrackInsert(t.id, host.input, host.output); }
        host.setChain(inserts);
      } else if (this.trackInserts.has(t.id)) {
        g.clearTrackInsert(t.id); this.trackInserts.get(t.id)!.dispose(); this.trackInserts.delete(t.id);
      }
      const sends = t.sends ?? [];
      for (let s = 0; s < 2; s++) g.setTrackSend(t.id, s, sends[s] ?? 0);
      // In-model mics follow the strip's Mic & Placement (fx/inModelMic.ts).
      if (t.kind === 'instrument') {
        const live = this.instruments.get(t.id);
        if (live) live.setParams(inModelMicEntries(inserts, t.instrument));
      }
    }

    this.syncStepFx();
    // Transport tempo → every chain host, so synced devices (Gater, Beatmasher) follow the song.
    const bpm = this.doc.bpm || 120;
    for (const host of this.padInserts.values()) host.setTempo(bpm);
    for (const host of this.trackInserts.values()) host.setTempo(bpm);
    for (const host of this.groupInserts) host?.setTempo(bpm);
    for (const host of this.sendInserts) host?.setTempo(bpm);
    for (const host of this.stepFxHosts.values()) host.setTempo(bpm);
    this.masterSuite?.setTempo(bpm);
    // Group inserts + sends.
    mixer.groups.forEach((ch, i) => {
      const inserts = ch.inserts ?? [];
      if (inserts.some((f) => f.on)) {
        let host = this.groupInserts[i];
        if (!host) { host = new FxChainHost(this.ctx!); this.groupInserts[i] = host; this.graph!.setGroupInsert(i, host.input, host.output); }
        host.setChain(inserts);
      } else if (this.groupInserts[i]) {
        this.graph!.clearGroupInsert(i);
        this.groupInserts[i]!.dispose();
        this.groupInserts[i] = null;
      }
      const sends = ch.sends ?? [];
      for (let s = 0; s < 2; s++) this.graph!.setGroupSend(i, s, sends[s] ?? 0);
    });
    // Send-bus returns + their inserts.
    const buses = mixer.sendBuses ?? [];
    for (let s = 0; s < 2; s++) {
      this.graph!.setSendReturnGain(s, buses[s]?.gainDb ?? 0);
      const inserts = buses[s]?.inserts ?? [];
      if (inserts.some((f) => f.on)) {
        let host = this.sendInserts[s];
        if (!host) { host = new FxChainHost(this.ctx!); this.sendInserts[s] = host; this.graph!.setSendInsert(s, host.input, host.output); }
        host.setChain(inserts);
      } else if (this.sendInserts[s]) {
        this.graph!.clearSendInsert(s);
        this.sendInserts[s]!.dispose();
        this.sendInserts[s] = null;
      }
    }
  }

  /** Live send-bus peak meters, for the mixer UI. */
  sendMeters(): number[] { return this.graph?.sendMeters() ?? [0, 0]; }
  padMeter(padIdx: number): number { return this.graph?.padMeter(padIdx) ?? 0; }
  trackMeter(trackId: string): number { return this.graph?.trackMeter(trackId) ?? 0; }
  /** Immersive (3D) mix: on, and whether its room tail runs on the GPU or the CPU. */
  immersiveInfo(): { on: boolean; roomPath: 'gpu' | 'cpu' | 'off' } { return this.graph?.immersiveInfo() ?? { on: false, roomPath: 'off' }; }
  /** A live insert device on a group bus (for its scope). */
  groupInsertNode(groupIdx: number, id: string) { return this.groupInserts[groupIdx]?.nodeOf(id); }
  groupInsertReduction(groupIdx: number, id: string): number { return this.groupInserts[groupIdx]?.reductionOf(id) ?? 0; }
  /** A live insert device on a send bus. */
  sendInsertNode(sendIdx: number, id: string) { return this.sendInserts[sendIdx]?.nodeOf(id); }
  sendInsertReduction(sendIdx: number, id: string): number { return this.sendInserts[sendIdx]?.reductionOf(id) ?? 0; }
  /** Live insert devices on pad / track channels. */
  padInsertNode(padIdx: number, id: string) { return this.padInserts.get(padIdx)?.nodeOf(id); }
  padInsertReduction(padIdx: number, id: string): number { return this.padInserts.get(padIdx)?.reductionOf(id) ?? 0; }
  trackInsertNode(trackId: string, id: string) { return this.trackInserts.get(trackId)?.nodeOf(id); }
  trackInsertReduction(trackId: string, id: string): number { return this.trackInserts.get(trackId)?.reductionOf(id) ?? 0; }
  /** Live device on a pad's step-FX slot chain (for its scope). */
  stepFxNode(padIdx: number, slotId: string, id: string) { return this.stepFxHosts.get(`${padIdx}:${slotId}`)?.nodeOf(id); }

  loadDoc(doc: GrooveDoc): void {
    this.doc = doc;
    this.tempo = TempoMap.fromDoc(doc);
    this.automation.refresh(doc);
    this.syncModulators();
    this.graph?.applyDoc(doc, this.automation.automated);
    if (this.graph && this.ctx) this.automation.parkParams(doc, this.graph, this.anchorBeats, this.ctx.currentTime);
    if (this.ctx) { this.syncInstruments(); this.syncMasterEq(); this.syncMastering(); }
    this.prepareVoxClips();
    this.prepareFulgurClips();
  }

  /**
   * Re-apply live edits (mixer moves, pad tweaks, bpm/swing) without stopping playback.
   * The UI mutates the shared doc object in place and calls this with {} — so BPM change is
   * detected by comparing the doc's tempo map against the compiled one, not against the patch.
   */
  applyDocPatch(patch: Partial<GrooveDoc>): void {
    Object.assign(this.doc, patch);
    // an edited VOX clip re-renders in the background shortly after the edit settles
    if (this.voxPrepTimer) clearTimeout(this.voxPrepTimer);
    this.voxPrepTimer = setTimeout(() => { this.voxPrepTimer = null; this.prepareVoxClips(); this.prepareFulgurClips(); }, 600);
    const next = TempoMap.fromDoc(this.doc);
    if (next.signature !== this.tempo.signature) {
      // Re-anchor at the current position (read through the OLD map) so the playhead is
      // continuous across a tempo edit.
      if (this.running && this.ctx) {
        this.anchorBeats = this.posBeats(); this.anchorTime = this.ctx.currentTime; this.prevAnchor = null;
      }
      this.tempo = next;
      this.syncInstrumentTempo(true);
      this.resyncAudioClips();
    }
    const lanesBefore = this.automation.snapshot();
    this.automation.refresh(this.doc);
    this.syncModulators();
    this.graph?.applyDoc(this.doc, this.automation.automated);
    if (this.graph && this.ctx) {
      this.automation.releaseParams(this.doc, this.graph, this.ctx.currentTime, lanesBefore);
      this.rescheduleAutomation();
    }
    if (this.ctx) { this.syncInstruments(); this.syncMixerFx(); }
  }

  /**
   * Live jam: monitor a MediaStream (a collaborator's streamed input, or this device's own input)
   * through a track's channel strip — fader, pan, inserts, sends and meter all apply. Returns the
   * disconnect, or null before the engine is up / for an unknown track.
   * Desktop (WinUI native engine): capture + monitoring should move into the native engine there
   * (ASIO/WASAPI input → native strip), with only the Opus collab copy crossing into WebRTC.
   */
  connectLiveInput(trackId: string, stream: MediaStream): (() => void) | null {
    if (!this.ctx || !this.graph) return null;
    const track = this.doc.arrangement.find((t) => t.id === trackId);
    if (!track) return null;
    const src = this.ctx.createMediaStreamSource(stream);
    src.connect(this.graph.trackDestination(track));
    return () => { try { src.disconnect(); } catch { /* already gone */ } };
  }

  setSampleBuffer(key: string, buf: AudioBuffer): void { this.voices?.setBuffer(key, buf); }
  hasSampleBuffer(key: string): boolean { return !!this.voices?.hasBuffer(key); }
  getSampleEntries(): [string, AudioBuffer][] { return this.voices?.bufferEntries() ?? []; }

  /**
   * The live hit path — synchronous, no allocation beyond the voice itself, no React.
   * MIDI handlers and pad pointerdown call this directly. A live hit on a sustaining pad
   * (env.sustain > 0) HOLDS until release(padIdx); sequenced notes pass gateSec instead.
   */
  trigger(padIdx: number, vel127: number, when?: number, gateSec?: number, semiOffset?: number, pan?: number, stepFx?: number, skipChoke?: boolean, mods?: StepMods): void {
    if (!this.voices || !this.ctx) return;
    // A LIVE hit (no scheduled time) is a performance — tell the recorder.
    if (when === undefined) this.emitPadHit(padIdx, vel127, this.ctx.currentTime, false);
    const pad = this.doc.kit[padIdx];
    if (pad?.empty) return; // greyed placeholder pad — no sound
    // Channel mute covers instrument pads too (VoiceBank checks it for one-shots, but instrument
    // pads never reach VoiceBank — a muted ONDA pad used to keep playing).
    if (pad?.mute) return;
    // A live hit on a pad with note FX runs the chain; what it plays comes back here with a time.
    if (when === undefined) {
      const chain = padChain(this.doc, padIdx);
      if (chain) {
        const data: PadNoteData = { pan, fx: stepFx, mods, isStep: false };
        this.startLiveFxTimer();
        this.liveFx.noteOn(`p:${padIdx}`, chain, padBaseNote(this.doc, padIdx) + (semiOffset ?? 0), vel127, seedOf(`pad:${padIdx}`), data);
        this.lastHit[padIdx] = performance.now();
        return;
      }
    }
    // An instrument pad plays a full ONDA/KERA voice at its base note instead of a one-shot.
    if (pad?.source === 'instrument' && pad.instrumentTrackId) {
      this.triggerPadInstrument(pad, padIdx, vel127, when, gateSec, semiOffset ?? 0);
      this.lastHit[padIdx] = performance.now();
      return;
    }
    // Step Effects: route this hit through the referenced per-pad slot's chain (feature 2).
    const dest = this.stepFxDestFor(padIdx, stepFx);
    // Per-hit modulators (drum-synth tune, envelope…) take their value at the moment of the strike.
    const hitBeat = this.doc.modulators?.length ? this.modClockAt(when ?? this.ctx.currentTime) : null;
    const undoHit = hitBeat ? overlayPadHit(this.doc, padIdx, hitBeat.beat, hitBeat.sec) : null;
    this.voices.trigger(this.doc, padIdx, vel127, when, gateSec, semiOffset, pan, dest, skipChoke, mods);
    undoHit?.();
    this.lastHit[padIdx] = performance.now();
    if (when === undefined) {
      const pname = (pad?.name ?? '').toLowerCase();
      const pos = /kick|sub|808|bass|bd/.test(pname) ? 0.1 : /snare|clap|rim|sd/.test(pname) ? 0.55 : /hat|cym|crash|ride|hh|oh|ch|perc|shaker/.test(pname) ? 0.85 : 0.55;
      liveBus.emit({ kind: 'strike', instrument: 'kit', trackId: 'kit', at: liveNow(), note: 36 + padIdx, velocity: vel127 / 127, pos, striker: 0 });
    }
  }

  // ── Step Effects (per-pad "step FX" slots — a bounded set of device chains) ──
  private stepFxHosts = new Map<string, FxChainHost>(); // `${padIdx}:${slotId}` → host

  /** The chain input a step should route to, or undefined for dry. Reconciled in syncStepFx. */
  private stepFxDestFor(padIdx: number, slotIdx: number | undefined): AudioNode | undefined {
    if (slotIdx === undefined) return undefined;
    const pad = this.doc.kit[padIdx];
    if (!pad || pad.stepFxOn === false) return undefined;
    const slot = pad.stepFx?.[slotIdx];
    if (!slot) return undefined;
    return this.stepFxHosts.get(`${padIdx}:${slot.id}`)?.input;
  }

  /** Build/refresh each pad's step-FX slot chains and their routing. */
  /** Where each step-FX slot's output is wired, so a sync only rewires what moved. */
  private stepFxRoutes = new Map<string, { dest: AudioNode; sendBus?: number; send?: GainNode }>();

  private syncStepFx(): void {
    if (!this.ctx || !this.graph) return;
    const want = new Set<string>();
    this.doc.kit.forEach((pad, padIdx) => {
      const isInstrument = pad.source === 'instrument' && !!pad.instrumentTrackId;
      const instTrack = isInstrument ? this.doc.arrangement.find((t) => t.id === pad.instrumentTrackId && t.kind === 'instrument') : undefined;
      // Where a slot's DRY output returns: an instrument pad routes back through its OWN track strip
      // (a padOwned instrument never used the pad channel), a one-shot pad through the pad bus so
      // its fader/mute still apply.
      const dryDest: AudioNode = isInstrument && instTrack ? this.graph!.trackDestination(instTrack) : this.graph!.padDestination(padIdx);
      (pad.stepFx ?? []).forEach((slot) => {
        const key = `${padIdx}:${slot.id}`;
        want.add(key);
        let host = this.stepFxHosts.get(key);
        if (!host) { host = new FxChainHost(this.ctx!); this.stepFxHosts.set(key, host); }
        host.setChain(slot.chain ?? []);
        // Rewire the chain output → dry dest (+ optional send) EACH sync, so a pad that became an
        // instrument — or an instrument track that was created after the host — re-targets correctly.
        // Only when the target actually changed — reconnecting on every edit clicked mid-play.
        const level = Math.max(0, Math.min(1.5, slot.sendLevel ?? 0.5));
        const route = this.stepFxRoutes.get(key);
        const sendBus = slot.sendBus !== undefined && this.graph!.sendBuses[slot.sendBus] ? slot.sendBus : undefined;
        if (!route || route.dest !== dryDest || route.sendBus !== sendBus) {
          try { host.output.disconnect(); } catch { /* */ }
          try { route?.send?.disconnect(); } catch { /* */ }
          host.output.connect(dryDest);
          let send: GainNode | undefined;
          if (sendBus !== undefined) {
            send = this.ctx!.createGain();
            send.gain.value = level;
            host.output.connect(send);
            send.connect(this.graph!.sendBuses[sendBus].input);
          }
          this.stepFxRoutes.set(key, { dest: dryDest, sendBus, send });
        } else if (route.send) {
          route.send.gain.value = level;
        }
      });
      // An instrument pad can't be per-step routed (it's one continuous voice engine), so its whole
      // output runs through the active slot's chain — an insert gated by the pad's Step-FX switch.
      if (isInstrument && instTrack) this.routeInstrumentStepFx(padIdx, pad, instTrack, dryDest);
    });
    // Drop slots that no longer exist.
    for (const [key, host] of [...this.stepFxHosts]) {
      if (!want.has(key)) { host.dispose(); this.stepFxHosts.delete(key); try { this.stepFxRoutes.get(key)?.send?.disconnect(); } catch { /* */ } this.stepFxRoutes.delete(key); }
    }
  }

  /** (Re)route an instrument pad's output through its active Step-FX slot, or back to dry. Called
   *  from syncStepFx and again once the (async) instrument finishes creating. */
  private routeInstrumentStepFx(padIdx: number, pad: PadConfig, instTrack: ATrack, dryDest: AudioNode): void {
    const inst = this.instruments.get(instTrack.id);
    if (!inst) return; // not created yet — ensureInstrument re-runs syncStepFx when it lands
    const slot = pad.stepFx?.find((s) => (s.chain ?? []).some((d) => d.on));
    const on = pad.stepFxOn !== false && !!slot;
    try { inst.output.disconnect(); } catch { /* */ }
    if (on && slot) {
      const host = this.stepFxHosts.get(`${padIdx}:${slot.id}`);
      if (host) { inst.output.connect(host.input); return; }
    }
    inst.output.connect(dryDest);
  }

  /**
   * Route a pad hit to its instrument track's voice. Gated hits (sequencer / drawn notes) fire and
   * schedule their own note-off; a live hit HOLDS until release(padIdx), exactly like a sustaining
   * sample pad — so an instrument pad feels the same under a finger.
   */
  private triggerPadInstrument(pad: PadConfig, padIdx: number, vel127: number, when: number | undefined, gateSec: number | undefined, semiOffset: number): void {
    const track = this.doc.arrangement.find((t) => t.id === pad.instrumentTrackId && t.kind === 'instrument');
    if (!track || !this.ctx) return;
    const inst = this.instruments.get(track.id);
    if (!inst) { void this.ensureInstrument(track); return; } // first hit on a fresh instrument is silent; the rest aren't
    const note = Math.max(0, Math.min(127, (pad.instrumentNote ?? 60) + (pad.pitchSemis || 0) + semiOffset));
    const t = Math.max(when ?? this.ctx.currentTime, this.ctx.currentTime);
    const vel01 = Math.max(0.05, vel127 / 127);
    const kera = inst.hasKeraProgram();

    if (gateSec !== undefined) {
      if (kera) {
        inst.keraNoteOn(note, vel127, t);
        inst.keraNoteOffAt(note, t + gateSec);
      } else {
        const voiceId = inst.noteOn(note, vel01, t, this.ctx.currentTime, this.ctx.sampleRate);
        inst.noteOffAt(voiceId, t + gateSec);
      }
      return;
    }

    // Live hit. A plain pad hit retriggers cleanly (release whatever the pad held); a pitched hit
    // (the pad played as a keyboard) only retriggers the same key and leaves the others ringing.
    if (this.pitchedHit === undefined) this.releasePadInstrument(padIdx);
    else this.releasePadInstrument(padIdx, note);
    const held = this.padLiveNotes.get(padIdx) ?? [];
    if (kera) {
      inst.keraNoteOn(note, vel127);
      held.push({ trackId: track.id, note, voiceId: -1, kera: true });
    } else {
      const voiceId = inst.noteOn(note, vel01, t, this.ctx.currentTime, this.ctx.sampleRate);
      held.push({ trackId: track.id, note, voiceId, kera: false });
    }
    this.padLiveNotes.set(padIdx, held);
  }

  /** Release an instrument pad's live notes — all of them, or just `note`. */
  private releasePadInstrument(padIdx: number, note?: number): void {
    const held = this.padLiveNotes.get(padIdx);
    if (!held?.length) return;
    const keep = note === undefined ? [] : held.filter((n) => n.note !== note);
    for (const live of held) {
      if (note !== undefined && live.note !== note) continue;
      const inst = this.instruments.get(live.trackId);
      if (!inst) continue;
      if (live.kera) inst.keraNoteOff(live.note);
      else inst.noteOff(live.voiceId, true);
    }
    if (keep.length) this.padLiveNotes.set(padIdx, keep); else this.padLiveNotes.delete(padIdx);
  }

  /** Key-up for ONE pitched note on a pad (a keyboard key or a Keys-mode cell), leaving the
   *  pad's other held notes sounding. One-shot pads have nothing to hold — a no-op. */
  padNoteUp(padIdx: number, semi: number): void {
    const pad = this.doc.kit[padIdx];
    const base = padBaseNote(this.doc, padIdx);
    const k = `p:${padIdx}:${semi}`;
    const keys = this.assistHeld.get(k) ?? [base + semi];
    this.assistHeld.delete(k);
    for (const key of keys) {
      this.liveFx.noteOff(`p:${padIdx}`, key);
      if (pad?.source === 'instrument') this.releasePadInstrument(padIdx, Math.max(0, Math.min(127, key)));
    }
  }

  // ── Live pad performance: hit feed (recording) + engine-scheduled Note Repeat ──────────

  private padHitListeners = new Set<(hit: PadHit) => void>();
  /** Subscribe to live pad hits (and note-repeat hits) — the pad recorder listens here. */
  onPadHit(fn: (hit: PadHit) => void): () => void {
    this.padHitListeners.add(fn);
    return () => { this.padHitListeners.delete(fn); };
  }
  private emitPadHit(padIdx: number, vel: number, time: number, repeat: boolean, exact = false): void {
    if (!this.padHitListeners.size) return;
    // What the performer HEARD when they hit: the audio clock minus the output latency. Repeats
    // and voice hits arrive already stamped with their true time.
    const lat = repeat || exact ? 0 : Math.max(0, ((this.ctx as unknown as { outputLatency?: number })?.outputLatency || this.ctx?.baseLatency || 0));
    const hit: PadHit = { padIdx, vel, time, beat: this.running ? this.beatAt(time - lat) : null, mode: this.mode, repeat };
    if (this.pitchedHit !== undefined) hit.semi = this.pitchedHit;
    for (const fn of this.padHitListeners) fn(hit);
  }

  /**
   * A pad hit performed by something with its own timing (beatbox → MEKA): it sounds NOW, but the
   * recorder hears it at `onsetTime` — when the sound actually started at the mic.
   */
  performPadHit(padIdx: number, vel127: number, onsetTime: number): void {
    if (!this.ctx) return;
    this.trigger(padIdx, vel127, this.ctx.currentTime);
    this.emitPadHit(padIdx, vel127, onsetTime, false, true);
  }

  /** Transport beat heard at an audio-context time (reads through a pending loop wrap). */
  beatAt(time: number): number {
    const a = this.prevAnchor && time < this.anchorTime ? this.prevAnchor : { beats: this.anchorBeats, time: this.anchorTime };
    return this.tempo.secToBeat(this.tempo.beatToSec(a.beats) + (time - a.time));
  }

  // Note Repeat (Maschine / MPC): hold a pad and it retriggers on the beat grid at the rate, with
  // swing on every other hit. Scheduled ahead on the audio clock (not a UI timer), locked to the
  // transport when it runs and to a free clock at the song tempo when it doesn't.
  private repeat = { on: false, rateBeats: 0.25, swing: 0 };
  private repeatHeld = new Map<number, { vel: number; next: number }>(); // pad → next grid index
  private repeatTimer: ReturnType<typeof setInterval> | null = null;
  private repeatFree = { time: 0, bpm: 120 };

  setNoteRepeat(cfg: Partial<{ on: boolean; rateBeats: number; swing: number }>): void {
    Object.assign(this.repeat, cfg);
    if (!this.repeat.on) for (const pad of [...this.repeatHeld.keys()]) this.noteRepeatRelease(pad);
  }
  noteRepeatState(): { on: boolean; rateBeats: number; swing: number } { return { ...this.repeat }; }

  // Keyboard / Chords pad modes (Maschine): the grid plays ONE pad at different pitches. The hit
  // is reported with its pitch so the recorder writes a pitch-roll note, not a plain drum hit.
  private pitchedHit: number | undefined;
  /** A live hit at a pitch. `chord` = one of several notes struck together (no mono retrigger);
   *  auto-chord stands aside for those unless `assist` says this is one key of a keyboard. */
  padDownPitched(padIdx: number, vel127: number, semi: number, chord = false, assist = !chord): void {
    if (!this.ctx) return;
    const base = padBaseNote(this.doc, padIdx);
    const keys = assist && this.padTakesChords(padIdx) ? assistKeys(this.doc, base + semi) : [base + semi];
    if (keys.length > 1) this.assistHeld.set(`p:${padIdx}:${semi}`, keys);
    this.noteChordIn(keys);
    try {
      for (const key of keys) {
        this.pitchedHit = key - base;
        this.trigger(padIdx, vel127, undefined, undefined, key - base, undefined, undefined, chord || keys.length > 1);
      }
    } finally { this.pitchedHit = undefined; }
  }

  /** Auto-chord is for pitched sounds: instrument pads, minus SOMA's hand drums. */
  private padTakesChords(padIdx: number): boolean {
    const pad = this.doc.kit[padIdx];
    if (pad?.source !== 'instrument') return false;
    return this.doc.arrangement.find((t) => t.id === pad.instrumentTrackId)?.instrument?.type !== 'soma';
  }

  /** Live pad press: a plain hit, or — with Note Repeat on — a hit that keeps repeating. */
  padDown(padIdx: number, vel127: number): void {
    if (!this.ctx) return;
    if (!this.repeat.on && this.doc.chordAssist?.on && this.padTakesChords(padIdx)) { this.padDownPitched(padIdx, vel127, 0, false, true); return; }
    if (!this.repeat.on) { this.trigger(padIdx, vel127); return; }
    // The first hit sounds now; repeats follow on the grid.
    this.trigger(padIdx, vel127);
    if (!this.running && !this.repeatHeld.size) this.repeatFree = { time: this.ctx.currentTime, bpm: this.tempo.bpmAt(0) };
    const nowBeat = this.repeatBeatAt(this.ctx.currentTime);
    this.repeatHeld.set(padIdx, { vel: vel127, next: Math.floor(nowBeat / this.repeat.rateBeats + 1e-6) + 1 });
    if (!this.repeatTimer) this.repeatTimer = setInterval(() => this.repeatTick(), 20);
    this.repeatTick();
  }
  padUp(padIdx: number): void {
    if (this.repeatHeld.has(padIdx)) { this.noteRepeatRelease(padIdx); return; }
    this.release(padIdx);
  }
  private noteRepeatRelease(padIdx: number): void {
    this.repeatHeld.delete(padIdx);
    this.release(padIdx);
    if (!this.repeatHeld.size && this.repeatTimer) { clearInterval(this.repeatTimer); this.repeatTimer = null; }
  }
  private repeatBeatAt(time: number): number {
    if (this.running) return this.beatAt(time);
    return (time - this.repeatFree.time) * this.repeatFree.bpm / 60;
  }
  private repeatTimeAt(beat: number): number {
    if (this.running) return this.toTime(beat);
    return this.repeatFree.time + beat * 60 / this.repeatFree.bpm;
  }
  private repeatTick(): void {
    if (!this.ctx) return;
    const horizon = this.ctx.currentTime + 0.08;
    const rate = Math.max(1 / 64, this.repeat.rateBeats);
    for (const [padIdx, h] of this.repeatHeld) {
      for (let guard = 0; guard < 64; guard++) {
        let beat = h.next * rate;
        if (h.next % 2 === 1) beat += this.repeat.swing * rate * 0.5; // swing every other hit
        const t = this.repeatTimeAt(beat);
        if (t >= horizon) break;
        h.next++;
        if (t < this.ctx.currentTime - 0.01) continue; // fell behind (tab hidden) — skip, never burst
        const gate = (rate * 60 / this.tempo.bpmAt(Math.max(0, beat))) * 0.9;
        this.trigger(padIdx, h.vel, Math.max(t, this.ctx.currentTime), gate);
        this.emitPadHit(padIdx, h.vel, t, true);
      }
    }
  }

  /** Note-off for held pads (pointer up / key up / MIDI note-off). */
  release(padIdx: number, when?: number): void {
    this.liveFx.channelOff(`p:${padIdx}`);
    if (this.doc.kit[padIdx]?.source === 'instrument') { this.releasePadInstrument(padIdx); return; }
    this.voices?.release(padIdx, when);
  }

  // ── Instruments ─────────────────────────────────────────────────────────────

  /**
   * Ensure a track's instrument exists and is connected. Idempotent and safe to call concurrently:
   * callers arriving while the worklet/WASM is still loading await the same in-flight promise so
   * chords and rapid controls never drop silently.
   */
  async ensureInstrument(track: ATrack): Promise<Instrument | null> {
    if (track.kind !== 'instrument') return null;
    return this.instruments.ensure(track.id, () => this.createInstrument(track));
  }

  /** Pre-load instrument worklets/patches so scheduled playback never drops opening notes. */
  async prepareInstruments(trackIds?: Iterable<string>): Promise<void> {
    await this.init();
    await prepareUnmutedTracks(this.doc.arrangement, (t) => this.ensureInstrument(t), trackIds);
  }

  private async createInstrument(track: ATrack): Promise<Instrument | null> {
    try {
      // VOX renders whole phrases offline (VoxPanel plays them through its own worker pool); it has
      // no voice in the realtime synth engine yet, so a VOX track must not fall back to an ONDA patch.
      if (track.instrument?.type === 'vox') return null;
      await this.init();
      if (!this.ctx || !this.graph) return null;
      // AURA may go to the Windows app's native engine; every other instrument renders its
      // sequenced notes on the render pool (renderPool.ts), off the shared audio thread, and its
      // worklet engine sleeps until something is played live.
      const native = track.instrument?.type === 'aura' && nativeEngineEnabled();
      const pooled = !native && poolFor(this.ctx);
      const inst = await Instrument.create(this.ctx, {
        onError: (m) => console.warn('[beats] instrument error', track.name, m),
        lazy: pooled,
      });
      if (!this.doc.arrangement.some((t) => t.id === track.id && t.kind === 'instrument') || !this.ctx || !this.graph) {
        inst.dispose();
        return null;
      }
      inst.output.connect(this.graph.trackDestination(track));
      inst.trackId = track.id;
      if (native) {
        const nt = await openNativeTrack(this.ctx);
        if (nt) inst.attachNative(nt);
      } else if (pooled) {
        const wt = await openWorkerTrack(this.ctx, await getModule(), DSP_ABI_VERSION);
        if (wt) inst.attachNative(wt);
        else inst.wake();
      }
      inst.setTempo(this.tempo.bpmAt(this.running ? this.posBeats() : 0) / 60);
      if (track.position) inst.setSpatial({ position: track.position });
      // Load the track's saved patch. Imported lazily so the ONDA preset bank and its wavetable
      // generators aren't pulled into the engine chunk for users who never open an instrument.
      if (track.instrument?.type === 'modular' && track.instrument?.patch) {
        // Chora Modular: the ensemble compiles to one graph inside this engine.
        const { deserializeModularPatch, applyModularPatch } = await import('../../instruments/modular/host');
        const patch = deserializeModularPatch(track.instrument.patch);
        if (patch) applyModularPatch(inst, patch);
      } else if (isSuiteType(track.instrument?.type) && track.instrument?.patch) {
        // VELA carries its own patch shape. Its macros expand to several engine parameters
        // each, so the expansion happens on this side rather than being sent as macro values —
        // the engine has no idea what "Air" means and should not have to.
        const { deserializeVelaPatch, applyVelaPatch } =
          await import('../../instruments/vela/patch');
        const patch = deserializeVelaPatch(track.instrument.patch);
        if (patch) {
          applyVelaPatch(inst, patch);
        }
      } else if (track.instrument?.type === 'bajo' && track.instrument?.patch) {
        // BAJO carries its own shape too: the wobble rate lane and the gate grid are arrays, and
        // its four macros expand to several engine parameters each. Both are flattened into
        // plain param ids on this side — which is why neither needed a bespoke ABI call.
        const { deserializeBajoPatch, applyBajoPatch } =
          await import('../../instruments/bajo/patch');
        const patch = deserializeBajoPatch(track.instrument.patch);
        if (patch) applyBajoPatch(inst, patch);
      } else if (track.instrument?.type === 'aura' && track.instrument?.patch) {
        const { deserializeAuraPatch, applyAuraPatch } =
          await import('../../instruments/aura/patch');
        const patch = deserializeAuraPatch(track.instrument.patch);
        if (patch) applyAuraPatch(inst, patch);
      } else if (track.instrument?.type === 'volta' && track.instrument?.patch) {
        const { deserializeVoltaPatch, applyVoltaPatch } =
          await import('../../instruments/volta/patch');
        const patch = deserializeVoltaPatch(track.instrument.patch);
        if (patch) applyVoltaPatch(inst, patch);
      } else if (track.instrument?.type === 'clavis' && track.instrument?.patch) {
        const { deserializeClavisPatch, applyClavisPatch } =
          await import('../../instruments/clavis/patch');
        const patch = deserializeClavisPatch(track.instrument.patch);
        if (patch) applyClavisPatch(inst, patch);
      } else if (track.instrument?.type === 'klasma' && track.instrument?.patch) {
        const { deserializeKlasmaPatch, applyKlasmaPatch } =
          await import('../../instruments/klasma/patch');
        applyKlasmaPatch(inst, deserializeKlasmaPatch(track.instrument.patch));
      } else if (track.instrument?.type === 'elektra' && track.instrument?.patch) {
        const { deserializeElektraPatch, applyElektraPatch } =
          await import('../../instruments/elektra/patch');
        const patch = deserializeElektraPatch(track.instrument.patch);
        if (patch) applyElektraPatch(inst, patch);
      } else if (track.instrument?.type === 'fulgur' && track.instrument?.patch) {
        const { deserializeFulgurPatch, applyFulgurPatch } =
          await import('../../instruments/fulgur/patch');
        const patch = deserializeFulgurPatch(track.instrument.patch);
        if (patch) applyFulgurPatch(inst, patch);
      } else if (track.instrument?.type === 'gravis' && track.instrument?.patch) {
        const { deserializeGravisPatch, applyGravisPatch } =
          await import('../../instruments/gravis/patch');
        const patch = deserializeGravisPatch(track.instrument.patch);
        if (patch) applyGravisPatch(inst, patch);
      } else if (track.instrument?.type === 'soma' && track.instrument?.patch) {
        const { deserializeSomaPatch, applySomaPatch } =
          await import('../../instruments/soma/patch');
        const patch = deserializeSomaPatch(track.instrument.patch);
        if (patch) applySomaPatch(inst, patch);
      } else if (track.instrument?.type === 'lyra' && track.instrument?.patch) {
        const { deserializeLyraPatch, applyLyraPatch } =
          await import('../../instruments/lyra/patch');
        const patch = deserializeLyraPatch(track.instrument.patch);
        if (patch) applyLyraPatch(inst, patch);
      } else if (track.instrument?.type === 'tonos' && track.instrument?.patch) {
        const { deserializeTonosPatch, applyTonosPatch } =
          await import('../../instruments/tonos/patch');
        const patch = deserializeTonosPatch(track.instrument.patch);
        if (patch) applyTonosPatch(inst, patch);
      } else if ((track.instrument?.type === 'arco' || track.instrument?.type === 'cornu' || track.instrument?.type === 'aulos') && track.instrument?.patch) {
        const { deserializeOrchestraPatch, applyOrchestraPatch } =
          await import('../../instruments/orchestra/patch');
        const patch = deserializeOrchestraPatch(track.instrument.type, track.instrument.patch);
        if (patch) applyOrchestraPatch(inst, patch);
      } else if (track.instrument?.patch) {
        const [{ deserializePatch, applyPatch }] = await Promise.all([
          import('../../instruments/onda/patch'),
        ]);
        const patch = deserializePatch(track.instrument.patch);
        if (patch) applyPatch(inst, patch);
      }
      // Re-hydrate a saved KERA program: sample PCM comes back from the owner's OPFS/locker, zones
      // from the doc. Without this, a KERA track opened from a saved groove would be silent.
      if (track.instrument?.type === 'kera' && track.instrument.kera) {
        const prog = await deserializeKeraProgram(track.instrument.kera as unknown as SerializedKeraProgram);
        if (prog) inst.loadKeraProgram(prog);
      }
      if (!this.doc.arrangement.some((t) => t.id === track.id && t.kind === 'instrument') || !this.ctx || !this.graph) {
        inst.dispose();
        return null;
      }
      inst.setParams(inModelMicEntries(track.inserts, track.instrument));
      this.instruments.set(track.id, inst);
      // If a Step-FX pad owns this instrument, route its output through the slot chain now that the
      // node exists (at connect time above it didn't, so the first sync skipped it).
      const ownerPad = this.doc.kit.findIndex((pp) => pp.instrumentTrackId === track.id);
      if (ownerPad >= 0 && (this.doc.kit[ownerPad].stepFx?.length ?? 0) > 0) this.syncStepFx();
      return inst;
    } catch (e) {
      console.warn('[beats] instrument create failed', e);
      return null;
    }
  }

  getInstrument(trackId: string): Instrument | null {
    return this.instruments.get(trackId) ?? null;
  }

  // ── Spectra EQ (mix bus) ─────────────────────────────────────────────────────
  private masterEq: SpectraEQ | null = null;

  /** The live mix-bus EQ, created + inserted on first use, seeded from the saved doc state. */
  masterEqDevice(): SpectraEQ | null {
    if (!this.ctx || !this.graph) return null;
    if (!this.masterEq) {
      this.masterEq = new SpectraEQ(this.ctx);
      this.graph.setMasterEq(this.masterEq.input, this.masterEq.output);
      const saved = this.doc.mixer.master.eq as unknown as SpectraState | undefined;
      this.masterEq.setState(saved?.bands ? saved : defaultSpectra());
    }
    return this.masterEq;
  }

  /** Push EQ state to the live device (the panel persists it to the doc separately). */
  updateMasterEq(state: SpectraState): void {
    this.masterEqDevice()?.setState(state);
  }

  /** Apply a saved EQ on doc load, if one is present and on. */
  private syncMasterEq(): void {
    const saved = this.doc.mixer.master.eq as unknown as SpectraState | undefined;
    if (saved?.on && saved.bands?.length) this.masterEqDevice()?.setState(saved);
    else if (this.masterEq) this.masterEq.setState({ on: false, mode: (saved?.mode ?? 5) as 5 | 30, bands: saved?.bands ?? [] });
  }

  // ── The Pressing (mastering chain) ──────────────────────────────────────────
  private mastering: MasteringChain | null = null;
  private loudnessNode: AudioWorkletNode | null = null;
  private loudnessSnap: LoudnessSnapshot | null = null;

  /** The live mastering insert, created + patched in on first use, seeded from the saved doc. */
  masteringDevice(): MasteringChain | null {
    if (!this.ctx || !this.graph) return null;
    if (!this.mastering) {
      this.mastering = new MasteringChain(this.ctx);
      this.graph.setMasterChain(this.mastering.input, this.mastering.output);
      const saved = this.doc.mixer.master.mastering as unknown as MasteringState | undefined;
      const state = saved && typeof saved.on === 'boolean' ? saved : defaultMastering();
      this.mastering.setState(state);
      this.graph.setGlueOn(!!state.glue && state.on);
    }
    return this.mastering;
  }

  /** Push mastering state to the live device (the Project view persists it to the doc separately). */
  updateMastering(state: MasteringState): void {
    this.masteringDevice()?.setState(state);
    this.graph?.setGlueOn(!!state.glue && state.on);
  }

  /** Apply saved mastering on doc load. Only instantiates the chain when the doc actually uses it. */
  private syncMastering(): void {
    const saved = this.doc.mixer.master.mastering as unknown as MasteringState | undefined;
    if (saved?.on) this.updateMastering(saved);
    else if (this.mastering) this.updateMastering(saved ?? defaultMastering());
  }

  // ── The unified FX Suite (master rack) ──────────────────────────────────────
  private masterSuite: FxChainHost | null = null;

  /** The live Suite host, created + inserted on first use. */
  masterSuiteDevice(): FxChainHost | null {
    if (!this.ctx || !this.graph) return null;
    if (!this.masterSuite) {
      this.masterSuite = new FxChainHost(this.ctx);
      this.graph.setMasterSuite(this.masterSuite.input, this.masterSuite.output);
    }
    return this.masterSuite;
  }

  /** Push the Suite's device list to the live rack. */
  updateMasterSuite(instances: FxInstance[]): void {
    this.masterSuiteDevice()?.setChain(instances);
  }

  /** Live gain reduction of a Suite compressor, for the rack meter. */
  suiteReduction(id: string): number { return this.masterSuite?.reductionOf(id) ?? 0; }

  /** Latest BS.1770 snapshot from the meter worklet, or null before audio has flowed. */
  loudness(): LoudnessSnapshot | null { return this.loudnessSnap; }

  /** Clear integrated/LRA/true-peak history — a fresh measurement per performance. */
  resetLoudness(): void {
    this.loudnessNode?.port.postMessage({ cmd: 'reset' });
  }

  // ── Audition — play an album track through the live pressing ────────────────
  private auditionState: { src: AudioBufferSourceNode; gain: GainNode; fx: FxChainHost | null; prior: MasteringState; id: string; startedAt: number } | null = null;

  /**
   * Play a decoded buffer straight into the master bus, optionally under a per-track pressing
   * override (the album pressing is restored when it ends or is stopped). This is how the
   * Project view's proof sheet lets you HEAR each track through its own decade.
   */
  async playAudition(
    id: string,
    buffer: AudioBuffer,
    pressing: MasteringState | null,
    trackFx?: FxInstance[],
    /**
     * Where to play from. `fileOffsetSec` is the track's in-point in the file, `offsetSec` how far
     * into the PLAYED region to start (a seek), `durationSec` the played length (the out-point).
     * auditionPosSec() then reads in played-region time, which is what lyric stamps and the
     * album clock both use. `onEnded` fires only on a natural end, never on stop.
     */
    opts: { fileOffsetSec?: number; offsetSec?: number; durationSec?: number; onEnded?: () => void } = {},
  ): Promise<void> {
    await this.init();
    if (!this.ctx || !this.graph) return;
    this.stopAudition();
    const prior = ((this.doc.mixer.master.mastering as unknown as MasteringState | undefined) ?? defaultMastering());
    if (pressing) this.updateMastering(pressing);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    // Per-track insert FX run BEFORE the master input, so signal is trackFX → pressing → Suite.
    let fx: FxChainHost | null = null;
    if (trackFx && trackFx.some((f) => f.on)) {
      fx = new FxChainHost(this.ctx);
      fx.setChain(trackFx);
      src.connect(gain); gain.connect(fx.input); fx.output.connect(this.graph.master.input);
    } else {
      src.connect(gain); gain.connect(this.graph.master.input);
    }
    src.onended = () => {
      if (this.auditionState?.src !== src) return;
      this.auditionState = null;
      if (pressing) this.updateMastering(prior);
      try { src.disconnect(); gain.disconnect(); fx?.dispose(); } catch { /* */ }
      opts.onEnded?.();
    };
    const fileOffset = Math.max(0, opts.fileOffsetSec ?? 0);
    const seek = Math.max(0, opts.offsetSec ?? 0);
    const played = opts.durationSec ?? Math.max(0, buffer.duration - fileOffset);
    const remaining = Math.max(0.01, played - seek);
    src.start(0, Math.min(buffer.duration, fileOffset + seek), remaining);
    this.auditionState = { src, gain, fx, prior, id, startedAt: this.ctx.currentTime - seek };
    this.resetLoudness(); // the meters should measure THIS track
  }

  /** Rebuild the auditioning track's FX chain live (editing a device while it plays). */
  setAuditionFx(instances: FxInstance[]): void {
    this.auditionState?.fx?.setChain(instances);
  }

  /** The live per-track FX device for an instance — so its scope can read real audio. */
  auditionFxNode(instanceId: string) { return this.auditionState?.fx?.nodeOf(instanceId); }
  /** Live gain reduction of a per-track insert device. */
  auditionFxReduction(instanceId: string): number { return this.auditionState?.fx?.reductionOf(instanceId) ?? 0; }
  /** The live Suite device for an instance — for the master rack scopes. */
  suiteNode(instanceId: string) { return this.masterSuite?.nodeOf(instanceId); }

  stopAudition(): void {
    const a = this.auditionState;
    if (!a) return;
    this.auditionState = null;
    try { a.src.onended = null; a.src.stop(); a.src.disconnect(); a.gain.disconnect(); a.fx?.dispose(); } catch { /* */ }
    this.updateMastering(a.prior);
  }

  /** The album track currently auditioning, or null. The UI polls this via the bridge. */
  auditionId(): string | null { return this.auditionState?.id ?? null; }

  /** Seconds elapsed in the current audition — the Project view's strip playhead. */
  auditionPosSec(): number {
    const a = this.auditionState;
    if (!a || !this.ctx) return 0;
    return Math.max(0, this.ctx.currentTime - a.startedAt);
  }

  /** The track your keyboard plays. Exactly one, or none. */
  /** The armed Timeline instrument. A pad's own (hidden) track never counts, even if an older
   *  doc has it flagged — a pad instrument is played through its pad. */
  armedTrack(): ATrack | null {
    return this.doc.arrangement.find((t) => t.kind === 'instrument' && t.armed && !t.padOwned) ?? null;
  }

  /** Reload a track's patch into its live instrument (preset change, macro edit).
   *  Dispatches per instrument TYPE — BAJO and KERA carry their own patch shapes, and running
   *  them through ONDA's deserializer was exactly why their preset changes never took. */
  async reloadPatch(track: ATrack): Promise<void> {
    const inst = this.instruments.get(track.id) ?? await this.ensureInstrument(track);
    if (!inst || !track.instrument?.patch) return;
    if (track.instrument.type === 'modular') {
      // A knob or macro move is a parameter write; only a rewire recompiles the graph.
      const { deserializeModularPatch, applyModularPatch } = await import('../../instruments/modular/host');
      const patch = deserializeModularPatch(track.instrument.patch);
      if (patch) applyModularPatch(inst, patch);
      return;
    }
    if (isSuiteType(track.instrument.type)) {
      const { deserializeVelaPatch, applyVelaPatch } = await import('../../instruments/vela/patch');
      const patch = deserializeVelaPatch(track.instrument.patch);
      if (patch) applyVelaPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'bajo') {
      const { deserializeBajoPatch, applyBajoPatch } = await import('../../instruments/bajo/patch');
      const patch = deserializeBajoPatch(track.instrument.patch);
      if (patch) applyBajoPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'aura') {
      const { deserializeAuraPatch, applyAuraPatch } = await import('../../instruments/aura/patch');
      const patch = deserializeAuraPatch(track.instrument.patch);
      if (patch) applyAuraPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'volta') {
      const { deserializeVoltaPatch, applyVoltaPatch } = await import('../../instruments/volta/patch');
      const patch = deserializeVoltaPatch(track.instrument.patch);
      if (patch) applyVoltaPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'clavis') {
      const { deserializeClavisPatch, applyClavisPatch } = await import('../../instruments/clavis/patch');
      const patch = deserializeClavisPatch(track.instrument.patch);
      if (patch) applyClavisPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'klasma') {
      const { deserializeKlasmaPatch, applyKlasmaPatch } = await import('../../instruments/klasma/patch');
      applyKlasmaPatch(inst, deserializeKlasmaPatch(track.instrument.patch));
      return;
    }
    if (track.instrument.type === 'elektra') {
      const { deserializeElektraPatch, applyElektraPatch } = await import('../../instruments/elektra/patch');
      const patch = deserializeElektraPatch(track.instrument.patch);
      if (patch) applyElektraPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'fulgur') {
      const { deserializeFulgurPatch, applyFulgurPatch } = await import('../../instruments/fulgur/patch');
      const patch = deserializeFulgurPatch(track.instrument.patch);
      if (patch) applyFulgurPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'gravis') {
      const { deserializeGravisPatch, applyGravisPatch } = await import('../../instruments/gravis/patch');
      const patch = deserializeGravisPatch(track.instrument.patch);
      if (patch) applyGravisPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'soma') {
      const { deserializeSomaPatch, applySomaPatch } = await import('../../instruments/soma/patch');
      const patch = deserializeSomaPatch(track.instrument.patch);
      if (patch) applySomaPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'lyra') {
      const { deserializeLyraPatch, applyLyraPatch } = await import('../../instruments/lyra/patch');
      const patch = deserializeLyraPatch(track.instrument.patch);
      if (patch) applyLyraPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'tonos') {
      const { deserializeTonosPatch, applyTonosPatch } = await import('../../instruments/tonos/patch');
      const patch = deserializeTonosPatch(track.instrument.patch);
      if (patch) applyTonosPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'arco' || track.instrument.type === 'cornu' || track.instrument.type === 'aulos') {
      const { deserializeOrchestraPatch, applyOrchestraPatch } = await import('../../instruments/orchestra/patch');
      const patch = deserializeOrchestraPatch(track.instrument.type, track.instrument.patch);
      if (patch) applyOrchestraPatch(inst, patch);
      return;
    }
    if (track.instrument.type === 'kera') {
      if (track.instrument.kera) {
        const prog = await deserializeKeraProgram(track.instrument.kera as unknown as SerializedKeraProgram);
        if (prog) inst.loadKeraProgram(prog);
      }
      return;
    }
    const { deserializePatch, applyPatch } = await import('../../instruments/onda/patch');
    const patch = deserializePatch(track.instrument.patch);
    if (patch) applyPatch(inst, patch);
  }

  /** Drop instruments whose track no longer exists — called after doc edits. */
  syncInstruments(): void {
    const live = new Set(this.doc.arrangement.filter((t) => t.kind === 'instrument').map((t) => t.id));
    for (const [id, inst] of this.instruments) {
      if (!live.has(id)) {
        inst.dispose();
        this.instruments.delete(id);
      }
    }
    for (const t of this.doc.arrangement) {
      if (t.kind === 'instrument' && !this.instruments.has(t.id)) void this.ensureInstrument(t);
    }
  }

  /** Live keyboard/MIDI note on an instrument track. Returns the voice id for the matching off. */
  instrumentNoteOn(track: ATrack, key: number, vel127: number): void {
    this.resume();
    // Live playing is what the band's players listen to (band/live).
    liveBus.emit({ kind: 'note', instrument: track.instrument?.type ?? 'instrument', trackId: track.id, at: liveNow(), key, velocity: vel127 / 127, on: true });
    const keys = track.instrument?.type === 'soma' ? [key] : assistKeys(this.doc, key);
    if (keys.length > 1) this.assistHeld.set(`t:${track.id}:${key}`, keys);
    this.noteChordIn(keys);
    for (const k of keys) this.instrumentKeyOn(track, k, vel127);
  }

  /** The notes one press plays — what a take should record (auto-chord makes it several). */
  liveKeysFor(track: ATrack, key: number): number[] {
    return track.instrument?.type === 'soma' ? [key] : assistKeys(this.doc, key);
  }

  private instrumentKeyOn(track: ATrack, key: number, vel127: number): void {
    // With note FX the keyboard FEEDS the chain rather than sounding directly. The chain runs on
    // the transport, or its own clock when stopped, so holding a key always makes sound.
    const chain = trackChain(track);
    if (chain) {
      // The chain plays through the instrument worklet, so make sure it exists — otherwise the
      // first held note before the instrument was ever touched arps into silence.
      if (!this.instruments.has(track.id)) void this.ensureInstrument(track);
      this.startLiveFxTimer();
      this.liveFx.noteOn(`t:${track.id}`, chain, key, vel127, seedOf(track.id));
      return;
    }
    const inst = this.instruments.get(track.id);
    if (!inst || !this.ctx) { void this.ensureInstrument(track); return; }
    // KERA (sample) instruments select zones and fire sampled voices; ONDA plays synth voices.
    if (inst.hasKeraProgram()) {
      inst.keraNoteOn(key, vel127);
      this.liveNotes.set(`${track.id}:${key}`, -1); // sentinel: KERA tracks its own voices by note
      return;
    }
    const id = inst.noteOn(key, Math.max(0.05, vel127 / 127), this.ctx.currentTime, this.ctx.currentTime, this.ctx.sampleRate);
    this.liveNotes.set(`${track.id}:${key}`, id);
  }

  /** Load a KERA program onto a track (from a dropped file / SF2). Ensures the instrument first. */
  async loadKeraProgram(track: ATrack, program: KeraProgram): Promise<void> {
    const inst = await this.ensureInstrument(track);
    inst?.loadKeraProgram(program);
  }

  instrumentNoteOff(track: ATrack, key: number): void {
    liveBus.emit({ kind: 'note', instrument: track.instrument?.type ?? 'instrument', trackId: track.id, at: liveNow(), key, velocity: 0, on: false });
    const k = `t:${track.id}:${key}`;
    const keys = this.assistHeld.get(k) ?? [key];
    this.assistHeld.delete(k);
    for (const one of keys) this.instrumentKeyOff(track, one);
  }

  private instrumentKeyOff(track: ATrack, key: number): void {
    this.liveFx.noteOff(`t:${track.id}`, key);
    const inst = this.instruments.get(track.id);
    if (!inst) return;
    if (inst.hasKeraProgram()) { inst.keraNoteOff(key); this.liveNotes.delete(`${track.id}:${key}`); return; }
    const k = `${track.id}:${key}`;
    const id = this.liveNotes.get(k);
    if (id === undefined) return;
    this.liveNotes.delete(k);
    inst.noteOff(id, true);
  }

  // ── Live note FX ────────────────────────────────────────────────────────────

  private startLiveFxTimer(): void {
    if (this.liveFxTimer) return;
    this.liveFxTimer = setInterval(() => {
      this.liveFx.tick();
      if (!this.liveFx.active() && this.liveFxTimer) { clearInterval(this.liveFxTimer); this.liveFxTimer = null; }
    }, 20);
  }

  /** One note out of a live chain. `ch` is `t:<trackId>` or `p:<padIdx>`. */
  private playLiveFx(ch: string, n: FxNote, when: number, durSec: number | null): (() => void) | void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (ch.startsWith('p:')) {
      const padIdx = Number(ch.slice(2));
      const pad = this.doc.kit[padIdx];
      const data = n.data as PadNoteData | undefined;
      const semi = n.key - padBaseNote(this.doc, padIdx);
      this.pitchedHit = semi;
      try { this.trigger(padIdx, n.vel, when, durSec ?? undefined, semi, data?.pan, data?.fx, true, data?.mods); }
      finally { this.pitchedHit = undefined; }
      if (n.locks?.length && pad?.instrumentTrackId) this.lockParams(pad.instrumentTrackId, when, when + (durSec ?? 0.25), n.locks);
      if (durSec !== null) return;
      return () => {
        if (pad?.source === 'instrument') this.releasePadInstrument(padIdx, Math.max(0, Math.min(127, n.key)));
        else this.voices?.release(padIdx);
      };
    }
    const trackId = ch.slice(2);
    const inst = this.instruments.get(trackId);
    if (!inst) return;
    if (n.locks?.length) this.lockParams(trackId, when, when + (durSec ?? 0.25), n.locks);
    const key = Math.max(0, Math.min(127, n.key));
    if (inst.hasKeraProgram()) {
      setTimeout(() => inst.keraNoteOn(key, n.vel), Math.max(0, when - ctx.currentTime) * 1000);
      if (durSec !== null) { setTimeout(() => inst.keraNoteOff(key), Math.max(0, when - ctx.currentTime + durSec) * 1000); return; }
      return () => inst.keraNoteOff(key);
    }
    const id = inst.noteOn(key, Math.max(0.05, n.vel / 127), when, ctx.currentTime, ctx.sampleRate);
    if (durSec !== null) { inst.noteOffAt(id, when + durSec); return; }
    return () => inst.noteOff(id, true);
  }

  /** An arp step's parameter locks: frame-stamped on, frame-stamped back to the patch's value. */
  private lockParams(trackId: string, when: number, until: number, locks: ParamLock[]): void {
    const inst = this.instruments.get(trackId);
    if (!inst || !this.ctx) return;
    const sr = this.ctx.sampleRate;
    const params = (this.doc.arrangement.find((t) => t.id === trackId)?.instrument?.patch as { params?: Record<number, number> } | undefined)?.params;
    inst.paramsAt(Math.round(when * sr), locks.map((l) => [l.paramId, l.value]));
    inst.paramsAt(Math.round(until * sr), locks.map((l) => [l.paramId, params?.[l.paramId] ?? 0]));
  }

  // ── Played chords (progression assist while playing) ────────────────────────

  /** Notes pressed within a moment of each other are one chord. */
  private noteChordIn(keys: number[]): void {
    const now = performance.now();
    const g = this.chordGather;
    if (g && now - g.at < 70) { g.keys.push(...keys); g.at = now; this.recentChords.pop(); }
    else this.chordGather = { keys: [...keys], at: now };
    const chord = identifyPlayedChord(this.chordGather!.keys, docKey(this.doc));
    if (!chord) return;
    this.chordsAt = now;
    const last = this.recentChords[this.recentChords.length - 1];
    if (last && last.rootPc === chord.rootPc && last.chordId === chord.chordId) return;
    this.recentChords.push(chord);
    if (this.recentChords.length > 16) this.recentChords.shift();
  }
  private chordsAt = 0;
  /** What's been played lately. After a pause it's old news: the page's notes say where we are. */
  playedChords(): PlayedChord[] {
    return performance.now() - this.chordsAt < 20_000 ? this.recentChords : [];
  }
  clearPlayedChords(): void { this.recentChords = []; }

  // ── Modulators (parameter animation) ────────────────────────────────────────

  private modulation = new ModulationPlayer();
  private modTimer: ReturnType<typeof setInterval> | null = null;
  private modFree = 0;

  /** Called on every doc change: start/stop the timer, hand dropped targets back to their base. */
  private syncModulators(): void {
    const live = (this.doc.modulators ?? []).filter((m) => m.on);
    const keys = new Set(live.map((m) => modTargetKey(m.target)));
    if (this.ctx) {
      const now = this.ctx.currentTime;
      const dropped = (this.docModBefore ?? []).filter((m) => !keys.has(modTargetKey(m.target)));
      for (const m of dropped) {
        const t = m.target;
        if (t.kind === 'track') {
          const strip = this.graph?.tracks.get(t.trackId);
          const param = t.target.kind === 'volume' ? strip?.gain.gain : t.target.kind === 'pan' ? strip?.pan.pan : t.target.kind === 'send' ? strip?.sends[t.target.index]?.gain : t.target.kind === 'expression' ? strip?.input.gain : undefined;
          try { param?.cancelScheduledValues(now); } catch { /* */ }
          if (t.target.kind === 'expression') param?.setValueAtTime(1, now);
          if (t.target.kind === 'macro' || t.target.kind === 'mod-wheel' || t.target.kind === 'pitch-bend') {
            const tr = this.doc.arrangement.find((x) => x.id === t.trackId);
            if (tr) void this.reloadPatch(tr);
          }
        } else if (t.kind === 'param') {
          const tr = this.doc.arrangement.find((x) => x.id === t.trackId);
          if (tr) void this.reloadPatch(tr);
        } else if (t.kind === 'pad') {
          const s = this.graph?.pads[t.padIdx];
          const param = t.field === 'gainDb' ? s?.gain.gain : s?.pan.pan;
          try { param?.cancelScheduledValues(now); } catch { /* */ }
        }
      }
    }
    this.docModBefore = live;
    this.modulation.reset();
    if (live.length && !this.modTimer) {
      this.modFree = this.ctx?.currentTime ?? 0;
      // Off the audio thread on purpose: a value write per ~30 ms, however many voices are playing.
      this.modTimer = setInterval(() => this.modTick(), 30);
    } else if (!live.length && this.modTimer) {
      clearInterval(this.modTimer);
      this.modTimer = null;
    }
  }
  private docModBefore: GrooveDoc['modulators'] = [];

  /** While playing, the same beat + second the bounce reads. Stopped, a free clock: they still move. */
  private modClockAt(time: number): { beat: number; sec: number } {
    if (this.running) {
      const beat = Math.max(0, this.beatAt(time));
      return { beat, sec: this.tempo.beatToSec(beat) };
    }
    return { beat: (time - this.modFree) * this.tempo.bpmAt(0) / 60, sec: time - this.modFree };
  }

  private modTick(): void {
    if (!this.ctx || !this.graph) return;
    const now = this.ctx.currentTime;
    const { beat, sec } = this.modClockAt(now);
    this.modulation.tick(this.doc, beat, sec, now, {
      graph: this.graph,
      inst: (id) => this.instruments.get(id) ?? null,
      fxNode: (t) => (t.scope === 'track' ? this.trackInserts.get(t.owner)
        : t.scope === 'pad' ? this.padInserts.get(Number(t.owner))
          : t.scope === 'group' ? this.groupInserts[Number(t.owner)]
            : this.sendInserts[Number(t.owner)])?.nodeOf(t.fxId),
    });
  }

  /**
   * PANIC — cut every sounding voice immediately. The safety net for a synth note whose note-off
   * got lost (a dropped MIDI message, a held key on a focus change, a sustained patch left
   * ringing). Stops the transport, silences pads, hard-kills every instrument voice and clears
   * the held-key and arp state so nothing re-triggers.
   */
  panic(): void {
    this.stop();
    this.stopAudition();
    this.voices?.stopAll(this.ctx?.currentTime);
    for (const inst of this.instruments.values()) inst.allNotesOff(true);
    for (const host of this.padInserts.values()) host.flush();
    for (const host of this.trackInserts.values()) host.flush();
    for (const host of this.groupInserts) host?.flush();
    for (const host of this.sendInserts) host?.flush();
    for (const host of this.stepFxHosts.values()) host.flush();
    this.masterSuite?.flush();
    this.liveFx.clear();
    this.assistHeld.clear();
    this.liveNotes.clear();
  }

  /** Per-note expression from an MPE controller. */
  instrumentExpression(track: ATrack, key: number, bend: number, pressure: number, timbre: number): void {
    const inst = this.instruments.get(track.id);
    const id = this.liveNotes.get(`${track.id}:${key}`);
    if (inst && id !== undefined) inst.setExpression(id, bend, pressure, timbre);
  }

  /** Channel-wide Mod Wheel (CC #1 / Channel Pressure, 0..1) on an instrument track. */
  setInstrumentModWheel(track: ATrack, value: number): void {
    const inst = this.instruments.get(track.id);
    if (inst) { inst.setModWheel(value); return; }
    void this.ensureInstrument(track).then((i) => i?.setModWheel(value));
  }

  /** Channel-wide 14-bit Pitch Bend (-1..1) on an instrument track. */
  setInstrumentPitchBend(track: ATrack, value: number): void {
    const inst = this.instruments.get(track.id);
    if (inst) { inst.setPitchBend(value); return; }
    void this.ensureInstrument(track).then((i) => i?.setPitchBend(value));
  }

  // ── Session band (band/session.ts): players that schedule their own notes on the song clock ──
  /** Audio time of a song beat; `previous` reads the segment before a pending loop wrap. */
  timeAtBeat(beat: number, previous = false): number {
    if (previous && this.prevAnchor) return this.prevAnchor.time + this.tempo.secBetween(this.prevAnchor.beats, beat);
    return this.toTime(beat);
  }
  /** A loop wrap that is scheduled but not reached yet: the clock jumps from `from` back to `to`. */
  pendingWrap(): { from: number; to: number } | null {
    if (!this.ctx || !this.running || !this.prevAnchor || this.ctx.currentTime >= this.anchorTime) return null;
    const from = this.tempo.secToBeat(this.tempo.beatToSec(this.prevAnchor.beats) + (this.anchorTime - this.prevAnchor.time));
    return { from, to: this.anchorBeats };
  }
  audioNow(): number { return this.ctx?.currentTime ?? 0; }
  /** Play a note on an instrument track at an audio time, through the clip-note path (articulation, MPE). */
  playTrackNote(track: ATrack, note: NoteEvent, when: number, durSec: number): void {
    if (!this.ctx || !this.running) return;
    if (!this.instruments.has(track.id)) { void this.ensureInstrument(track); return; }
    this.startInstrumentNote(track, note, Math.max(when, this.ctx.currentTime), durSec);
  }

  private startInstrumentNote(track: ATrack, note: NoteEvent, when: number, durSec: number): void {
    const inst = this.instruments.get(track.id);
    if (!inst || !this.ctx) return;
    // KERA tracks pick zones per note and fire sampled voices; a synth note-on would play nothing.
    if (inst.hasKeraProgram()) {
      inst.keraNoteOn(note.key, note.vel, when);
      inst.keraNoteOffAt(note.key, when + Math.max(0.04, durSec));
      return;
    }

    const art = note.articulation ?? 'legato';
    const gateScale =
      art === 'spiccato' || art === 'staccato'
        ? 0.42
        : art === 'pizzicato'
          ? 0.35
          : art === 'marcato'
            ? 0.85
            : art === 'legato' || art === 'portamento'
              ? 1.04
              : 0.96;
    const effectiveDurSec = Math.max(0.04, durSec * gateScale);
    const velBoost = art === 'marcato' || art === 'sfz-hairpin' ? 1.12 : art === 'con-sordino' || art === 'sul-tasto' ? 0.82 : 1.0;

    const instType = track.instrument?.type;
    if ((instType === 'arco' || instType === 'cornu' || instType === 'aulos') && note.articulation) {
      const artParams = orchestraNoteExpressionParams(instType, note.articulation);
      if (artParams.length) inst.setParams(artParams);
    }

    const voiceId = inst.noteOn(
      note.key,
      Math.max(0.05, Math.min(1, (note.vel / 127) * velBoost)),
      when,
      this.ctx.currentTime,
      this.ctx.sampleRate,
    );

    const initMpe = evaluateNoteMpeAtProgress(note, 0, 0);
    inst.setExpression(voiceId, initMpe.bend, initMpe.pressure, initMpe.timbre);

    // Schedule continuous MPE curve ticks (hairpin swells, vibrato buildup, portamento glide, timbre breath)
    if (note.expr || (note.articulation && note.articulation !== 'staccato' && note.articulation !== 'pizzicato') || effectiveDurSec >= 0.35) {
      const steps = Math.min(18, Math.max(4, Math.round(effectiveDurSec / 0.065)));
      const startDelayMs = Math.max(0, (when - this.ctx.currentTime) * 1000);
      for (let s = 1; s <= steps; s++) {
        const progress01 = s / steps;
        const elapsedSec = progress01 * effectiveDurSec;
        const mpe = evaluateNoteMpeAtProgress(note, progress01, elapsedSec);
        setTimeout(() => {
          if (!this.running) return;
          inst.setExpression(voiceId, mpe.bend, mpe.pressure, mpe.timbre);
        }, startDelayMs + elapsedSec * 1000);
      }
    }

    // Schedule the note-off. The engine's own release stage shapes the tail; this just gates it.
    inst.noteOffAt(voiceId, when + effectiveDurSec);
  }

  // ── Metronome + count-in ────────────────────────────────────────────────────
  private metronomeOn = false;
  setMetronome(on: boolean): void { this.metronomeOn = on; }
  metronome(): boolean { return this.metronomeOn; }

  /** One click, straight to the output (outside the master chain so the pressing never colors it). */
  private clickAt(when: number, accent: boolean): void {
    if (!this.ctx) return;
    const t = Math.max(when, this.ctx.currentTime);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.value = accent ? 1568 : 1046.5;
    g.gain.setValueAtTime(accent ? 0.4 : 0.24, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.05);
    osc.connect(g).connect(platformAudio.output('melos'));
    osc.start(t);
    osc.stop(t + 0.06);
  }

  /** Launch a pattern quantized to the next bar (clip-launcher gesture). Starts pattern-mode
   *  playback immediately when the transport is stopped. */
  queuePattern(patternId: string): void {
    if (!this.running || this.mode !== 'pattern') {
      void this.prepareInstruments().then(() => this.play('pattern', { patternId }));
      return;
    }
    this.scheduler?.queuePattern(patternId);
  }

  /** The pattern the scheduler is actually playing right now (pattern mode). */
  playingPatternId(): string | null { return this.scheduler?.currentPatternId() ?? this.currentPatternIds[0] ?? null; }
  /** Every pattern playing in pattern mode (one per MEKA Group). */
  playingPatternIds(): string[] { return this.running && this.mode === 'pattern' ? (this.scheduler?.currentPatternIds() ?? []) : []; }
  /** Patterns queued for the next bar. */
  queuedPatternIds(): string[] { return this.scheduler?.queuedIds() ?? []; }

  /** Launch a whole set (a MEKA scene) at the next bar; starts pattern playback when stopped. */
  queuePatternSet(patternIds: string[]): void {
    if (!patternIds.length) return;
    if (!this.running || this.mode !== 'pattern') {
      void this.prepareInstruments().then(() => this.play('pattern', { patternIds }));
      return;
    }
    this.scheduler?.queueSet(patternIds);
  }
  /** A pattern waiting for the next bar boundary, or null. */
  queuedPatternId(): string | null { return this.scheduler?.queuedId() ?? null; }

  play(mode: PlayMode, opts: { patternId?: string; patternIds?: string[]; fromBeats?: number; countInBeats?: number } = {}): void {
    if (!this.ctx || !this.scheduler || !this.clock) return;
    this.stopAudition(); // the transport and an album audition never fight over the bus
    this.resume();
    const from = opts.fromBeats ?? 0;
    this.mode = mode;
    this.tempo = TempoMap.fromDoc(this.doc);
    this.prevAnchor = null;
    // Anchor slightly ahead so the first step is scheduled inside the lookahead, never late.
    // A count-in (pre-roll) pushes the anchor further out and fills the gap with clicks — at the
    // tempo and in the meter where playback starts (a 6/8 count-in clicks eighths, accents bars).
    const countIn = Math.max(0, opts.countInBeats ?? 0);
    const spb = 60 / this.tempo.bpmAt(from);
    this.anchorBeats = from;
    this.anchorTime = this.ctx.currentTime + 0.1 + countIn * spb;
    if (countIn > 0) {
      const bar = MeterMap.fromDoc(this.doc).at(from);
      const unitsPerBar = Math.max(1, bar.num);
      const units = Math.round(countIn / bar.unitBeats);
      for (let u = 0; u < units; u++) {
        this.clickAt(this.ctx.currentTime + 0.1 + u * bar.unitBeats * spb, u % unitsPerBar === 0);
      }
    }
    this.syncInstrumentTempo(true);
    this.running = true;
    this.jitterWindow.length = 0;
    this.lastTickAudio = 0;
    this.resetLoudness(); // integrated/LRA/TP measure THIS pass, not everything since page load
    this.currentPatternIds = opts.patternIds ?? (opts.patternId ? [opts.patternId] : []);
    this.prepareVoxClips();
    this.prepareFulgurClips();
    this.scheduler.start(mode, from, this.currentPatternIds);
    this.automation.resetMessages();
    this.rescheduleAutomation();
    this.clock.port.postMessage({ cmd: 'start' });
    // First window immediately — don't wait ~21ms for the first worklet tick.
    this.scheduler.onTick(this.ctx.currentTime);
  }

  stop(): void {
    // Held note repeats were locked to the transport clock — stop them with it.
    for (const pad of [...this.repeatHeld.keys()]) this.noteRepeatRelease(pad);
    const parkedAt = this.posBeatsDisplay();
    this.running = false;
    this.modFree = (this.ctx?.currentTime ?? 0) - this.tempo.beatToSec(parkedAt);
    if (this.graph && this.ctx) this.automation.parkParams(this.doc, this.graph, this.mode === 'song' ? parkedAt : 0, this.ctx.currentTime);
    this.clock?.port.postMessage({ cmd: 'stop' });
    this.scheduler?.stop();
    for (const inst of this.instruments.values()) inst.allNotesOff();
    this.liveNotes.clear();
    this.padLiveNotes.clear();
    const t = this.ctx?.currentTime;
    this.voices?.stopAll(t);
    for (const c of this.liveClipSources) {
      try { c.gain.gain.setValueAtTime(c.gain.gain.value, t || 0); c.gain.gain.linearRampToValueAtTime(0.0001, (t || 0) + 0.01); c.src.stop((t || 0) + 0.03); } catch { /* */ }
    }
    this.liveClipSources = [];
  }

  posBeats(): number {
    if (!this.ctx || !this.running) return this.anchorBeats;
    const now = this.ctx.currentTime;
    // Between a loop wrap being scheduled and the clock reaching it, read the outgoing pass.
    const a = this.prevAnchor && now < this.anchorTime ? this.prevAnchor : { beats: this.anchorBeats, time: this.anchorTime };
    return this.tempo.secToBeat(this.tempo.beatToSec(a.beats) + (now - a.time));
  }

  meters() { return this.graph ? this.graph.meters() : { groups: [0, 0, 0, 0], master: 0, sends: [0, 0] }; }
  limiterReduction() { return this.graph?.limiterReduction() ?? 0; }

  diagnostics(): EngineDiagnostics {
    const c = this.ctx;
    let jitter = 0;
    for (const j of this.jitterWindow) if (j > jitter) jitter = j;
    return {
      sampleRate: c?.sampleRate ?? 0,
      baseLatencyMs: Math.round(((c as unknown as { baseLatency?: number })?.baseLatency || 0) * 100000) / 100,
      outputLatencyMs: Math.round(((c as unknown as { outputLatency?: number })?.outputLatency || 0) * 100000) / 100,
      state: c?.state ?? 'none',
      tickJitterMs: Math.round(jitter * 100) / 100,
      activeVoices: this.voices?.activeCount() ?? 0,
      lookaheadMs: LOOKAHEAD_SEC * 1000,
      running: this.running,
    };
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { /* */ });
  }

  dispose(): void {
    this.stop();
    if (this.repeatTimer) { clearInterval(this.repeatTimer); this.repeatTimer = null; }
    this.padHitListeners.clear();
    this.liveFx.clear();
    if (this.liveFxTimer) { clearInterval(this.liveFxTimer); this.liveFxTimer = null; }
    if (this.modTimer) { clearInterval(this.modTimer); this.modTimer = null; }
    for (const inst of this.instruments.values()) inst.dispose();
    this.instruments.clear();
    this.liveNotes.clear();
    this.voxClips?.dispose(); this.voxClips = null;
    this.fulgurClips?.dispose(); this.fulgurClips = null;
    try { this.clock?.disconnect(); } catch { /* */ }
    try { this.loudnessNode?.disconnect(); } catch { /* */ }
    this.loudnessNode = null; this.loudnessSnap = null;
    this.mastering?.dispose(); this.mastering = null;
    this.masterSuite?.dispose(); this.masterSuite = null;
    this.groupInserts.forEach((h) => h?.dispose()); this.groupInserts = [null, null, null, null];
    this.sendInserts.forEach((h) => h?.dispose()); this.sendInserts = [null, null];
    this.padInserts.forEach((h) => h.dispose()); this.padInserts.clear();
    this.trackInserts.forEach((h) => h.dispose()); this.trackInserts.clear();
    this.stepFxHosts.forEach((h) => h.dispose()); this.stepFxHosts.clear(); this.stepFxRoutes.clear();
    this.graph?.dispose();
    this.voices?.clearBuffers();
    try { this.clockSink?.disconnect(); } catch { /* */ }
    this.clockSink = null;
    if (this.ctx) platformAudio.releaseOutput('melos');
    this.ctx = null; this.graph = null; this.voices = null; this.scheduler = null; this.clock = null;
    if (BeatsEngine._inst === this) BeatsEngine._inst = null;
  }

  // ---- internals ----

  private toTime(beats: number): number {
    return this.anchorTime + this.tempo.secBetween(this.anchorBeats, beats);
  }

  /** Keep tempo-synced instrument LFOs/arps on the tempo at the playhead (tempo track). */
  private syncInstrumentTempo(force = false): void {
    const bpm = this.tempo.bpmAt(this.running ? Math.max(0, this.posBeats()) : 0);
    if (!force && Math.abs(bpm - this.lastInstrumentBpm) < 0.05) return;
    this.lastInstrumentBpm = bpm;
    for (const inst of this.instruments.values()) inst.setTempo(bpm / 60);
  }

  private onTick(tick: { t: number; f: number }): void {
    if (!this.running) return;
    const perfNow = performance.now();
    if (this.lastTickAudio > 0) {
      const audioDeltaMs = (tick.t - this.lastTickAudio) * 1000;
      const perfDeltaMs = perfNow - this.lastTickPerf;
      this.jitterWindow.push(Math.abs(perfDeltaMs - audioDeltaMs));
      if (this.jitterWindow.length > 96) this.jitterWindow.shift(); // ~2s @ 21ms ticks
    }
    this.lastTickAudio = tick.t;
    this.lastTickPerf = perfNow;

    // Song-mode cycle. The scheduler never queues past loopEnd; as soon as the loop end enters the
    // lookahead window we re-anchor so loopStart lands EXACTLY on loopEnd's audio time — the
    // seam is sample-accurate instead of "whenever the next tick noticed" (up to a tick late).
    const loop = this.doc.loop;
    if (this.mode === 'song' && loop?.on && loop.endBeats > loop.startBeats && this.ctx && this.scheduler) {
      const anchorBeats = this.prevAnchor && this.ctx.currentTime < this.anchorTime ? null : this.anchorBeats;
      // Only wrap from the live pass (not while a wrap is still pending) and only once the pass
      // is inside the loop — a playhead parked after the loop end plays straight on.
      if (anchorBeats !== null && this.posBeats() < loop.endBeats - 1e-6) {
        const wrapAt = this.toTime(loop.endBeats);
        if (wrapAt < tick.t + LOOKAHEAD_SEC) {
          this.scheduler.onTick(tick.t); // flush everything up to the loop end first
          this.wrapAt(loop.startBeats, Math.max(wrapAt, this.ctx.currentTime));
          return;
        }
      }
    }
    this.scheduler?.onTick(tick.t);
    if (!this.tempo.isConstant) this.syncInstrumentTempo();
    if (this.mode === 'song') {
      this.automation.sendMessages(this.posBeatsDisplay(), (_t, trackId, target, v) => {
        const inst = this.instruments.get(trackId);
        if (!inst) return false;
        applyMessage(inst, target, v);
        return true;
      }, this.doc);
    }
  }

  /** Loop wrap: restart scheduling at `beats`, anchored at the future audio time `atTime`. */
  private wrapAt(beats: number, atTime: number): void {
    if (!this.ctx || !this.scheduler) return;
    this.prevAnchor = { beats: this.anchorBeats, time: this.anchorTime };
    this.anchorBeats = beats;
    this.anchorTime = atTime;
    // Audio clips that ring across the loop end are cut AT the seam, not left doubling the restart.
    for (const c of this.liveClipSources) {
      try {
        c.gain.gain.setValueAtTime(c.gain.gain.value, atTime);
        c.gain.gain.linearRampToValueAtTime(0.0001, atTime + 0.004);
        c.src.stop(atTime + 0.01);
      } catch { /* already stopped */ }
    }
    this.liveClipSources = [];
    // A queued launcher switch may have landed since play() — keep playing what's actually playing.
    this.scheduler.start(this.mode, beats, this.scheduler.currentPatternIds().length ? this.scheduler.currentPatternIds() : this.currentPatternIds);
    this.scheduler.onTick(this.ctx.currentTime);
    if (this.graph) this.automation.scheduleParams(this.doc, this.graph, beats, atTime, this.automationHorizon(), (b) => this.toTime(b));
    this.automation.resetMessages();
  }

  /** Song-mode automation runs to the loop end (re-armed at each wrap) or the end of the song. */
  private automationHorizon(): number {
    const loop = this.doc.loop;
    return loop?.on && loop.endBeats > loop.startBeats ? loop.endBeats : Number.POSITIVE_INFINITY;
  }

  /** (Re)schedule automation for the current transport state. */
  private rescheduleAutomation(): void {
    if (!this.graph || !this.ctx) return;
    if (!this.running) { this.automation.parkParams(this.doc, this.graph, this.anchorBeats, this.ctx.currentTime); return; }
    if (this.mode !== 'song') { this.automation.parkParams(this.doc, this.graph, 0, this.ctx.currentTime); return; }
    // Before playback has reached the anchor (count-in, a pending wrap), schedule from the anchor.
    const now = this.ctx.currentTime;
    const fromTime = Math.max(now, this.anchorTime);
    const fromBeat = now < this.anchorTime ? this.anchorBeats : this.posBeats();
    this.automation.scheduleParams(this.doc, this.graph, fromBeat, fromTime, this.automationHorizon(), (b) => this.toTime(b));
  }

  /** Playhead position mapped into the loop for display — the cursor visibly jumps back.
   *  Pattern mode LOOPS the pattern, so the readout wraps to the pattern's length instead of
   *  counting up forever like a timeline (the transport is auditioning one pattern on repeat). */
  posBeatsDisplay(): number {
    const p = this.posBeats();
    if (this.mode === 'pattern') {
      // Several Groups may play patterns of different lengths: the readout wraps on the longest.
      const ids = this.scheduler?.currentPatternIds().length ? this.scheduler.currentPatternIds() : this.currentPatternIds;
      const lens = ids.map((id) => this.doc.patterns.find((x) => x.id === id)?.length ?? 0).filter((x) => x > 0);
      const lenBeats = Math.max(1, lens.length ? Math.max(...lens) : (this.doc.patterns[0]?.length ?? 16)) * 0.25;
      return ((p % lenBeats) + lenBeats) % lenBeats;
    }
    const loop = this.doc.loop;
    if (this.mode === 'song' && loop?.on && loop.endBeats > loop.startBeats && p >= loop.startBeats) {
      return loop.startBeats + ((p - loop.startBeats) % (loop.endBeats - loop.startBeats));
    }
    return p;
  }

  /** After a live tempo edit: fade the sounding audio clips out and restart them on the new map a
   *  hair ahead (20 ms), so recordings stay locked to the grid and the playhead. */
  private resyncAudioClips(): void {
    if (!this.running || !this.ctx || !this.scheduler || this.mode !== 'song') return;
    const at = this.ctx.currentTime + 0.02;
    for (const c of this.liveClipSources) {
      try {
        c.gain.gain.cancelScheduledValues(at);
        c.gain.gain.setValueAtTime(c.gain.gain.value, at);
        c.gain.gain.linearRampToValueAtTime(0.0001, at + 0.004);
        c.src.stop(at + 0.01);
      } catch { /* already stopped */ }
    }
    this.liveClipSources = [];
    // During a count-in the song hasn't reached the anchor yet — restart from the anchor itself.
    const from = at <= this.anchorTime ? this.anchorBeats : this.tempo.secToBeat(this.tempo.beatToSec(this.anchorBeats) + (at - this.anchorTime));
    this.scheduler.resyncAudio(from);
  }

  private startAudioClip(track: ArrangeTrack, clip: TimelineClip, when: number, offsetIntoClipSec: number): void {
    if (!this.ctx || !this.graph || !this.voices) return;
    const started = startAudioClipSource(
      this.ctx, this.graph, (k) => this.voices!.getBuffer(k), track, clip, when, offsetIntoClipSec,
      this.tempo.secBetween(clip.startBeats, clip.startBeats + clip.lengthBeats),
    );
    if (!started) return;
    this.liveClipSources.push(started);
    if (this.liveClipSources.length > 64) {
      this.liveClipSources = this.liveClipSources.filter((c) => { try { return c.gain.gain.value > 0; } catch { return false; } });
    }
  }

  // ── VOX clips: a singer's phrase is rendered whole in the background, then played like audio ──
  private loadVoxClips() {
    return (this.voxClipsLoading ??= import('../../instruments/voice/voxClips'));
  }

  /** Render the song's VOX clips ahead of playback (only what changed since the last render). */
  prepareVoxClips(): void {
    const ctx = this.ctx;
    if (!ctx || !this.doc.arrangement.some((t) => t.kind === 'instrument' && t.instrument?.type === 'vox' && t.clips.some((c) => c.notes?.length))) return;
    void this.loadVoxClips().then((m) => {
      this.voxClips ??= new m.VoxClipCache();
      return this.voxClips.prepare(ctx, this.doc, (b) => this.tempo.beatToSec(b));
    }).catch((e) => console.warn('[beats] VOX clips unavailable', e));
  }

  private startVoxClip(track: ArrangeTrack, clip: TimelineClip, when: number, offsetIntoClipSec: number): void {
    const ctx = this.ctx, graph = this.graph;
    if (!ctx || !graph) return;
    const clipSec = this.tempo.secBetween(clip.startBeats, clip.startBeats + clip.lengthBeats);
    const secOf = (b: number) => this.tempo.beatToSec(b);
    void this.loadVoxClips().then((m) => {
      const cache = (this.voxClips ??= new m.VoxClipCache());
      const play = (a: import('../../instruments/voice/voxClips').VoxClipAudio, at: number, off: number) => {
        const started = m.startVoxClipSource(ctx, graph.trackDestination(track), a, at, off, clipSec);
        if (started) this.liveClipSources.push(started);
      };
      if (!this.running) return; // stopped before the module loaded
      const ready = cache.get(ctx, track, clip, secOf);
      if (ready) { play(ready, when, offsetIntoClipSec); return; }
      // not rendered yet (just edited, or the first play): join the clip where the song is when it lands
      void cache.ensure(ctx, track, clip, secOf).then((a) => {
        if (!a || !this.running || this.mode !== 'song') return;
        const at = ctx.currentTime + 0.05;
        const into = this.tempo.secBetween(clip.startBeats, this.beatAtTime(at));
        if (into > 0 && into < clipSec) play(a, at, into);
      });
    });
  }

  // ── FULGUR clips: a written guitar part is rendered ahead on the stem workers, then played like
  // audio — the heavy tube-amp solve stays off the real-time thread (fulgurClips.ts) ──
  private loadFulgurClips() {
    return (this.fulgurClipsLoading ??= import('../../instruments/fulgur/fulgurClips').then((m) => (this.fulgurClipsMod = m)));
  }

  /** Render the song's FULGUR clips ahead of playback (only what changed since the last render). */
  prepareFulgurClips(): void {
    const ctx = this.ctx;
    if (!ctx || !this.doc.arrangement.some((t) => t.kind === 'instrument' && t.instrument?.type === 'fulgur' && t.clips.some((c) => c.notes?.length))) return;
    void this.loadFulgurClips().then((m) => {
      this.fulgurClips ??= new m.FulgurClipCache();
      return this.fulgurClips.prepare(ctx, this.doc, (b) => this.tempo.beatToSec(b));
    }).catch((e) => console.warn('[beats] FULGUR clips unavailable', e));
  }

  /** The scheduler's per-pass choice: start this clip's rendered buffer if it is ready. */
  private startFulgurClip(track: ArrangeTrack, clip: TimelineClip, when: number, offsetIntoClipSec: number): boolean {
    const ctx = this.ctx, graph = this.graph, m = this.fulgurClipsMod;
    if (!ctx || !graph || track.instrument?.type !== 'fulgur') return false;
    if (!m) { this.prepareFulgurClips(); return false; }
    const cache = (this.fulgurClips ??= new m.FulgurClipCache());
    const a = cache.get(ctx, this.doc, track, clip, (b) => this.tempo.beatToSec(b));
    if (!a) return false;
    const clipSec = this.tempo.secBetween(clip.startBeats, clip.startBeats + clip.lengthBeats);
    const started = m.startFulgurClipSource(ctx, graph.trackDestination(track), a, when, offsetIntoClipSec, clipSec);
    if (!started) return false;
    this.liveClipSources.push(started);
    return true;
  }

  /** The song beat sounding at an absolute context time (follows the current anchor). */
  private beatAtTime(t: number): number {
    return this.tempo.secToBeat(this.tempo.beatToSec(this.anchorBeats) + (t - this.anchorTime));
  }

  private installResumeOnGesture(ctx: AudioContext): void {
    const evs = ['pointerdown', 'mousedown', 'keydown', 'touchstart'];
    const resume = () => {
      if (ctx.state === 'suspended') ctx.resume().catch(() => { /* */ });
      if (ctx.state === 'running') evs.forEach((e) => window.removeEventListener(e, resume, true));
    };
    evs.forEach((e) => window.addEventListener(e, resume, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && ctx.state === 'suspended') ctx.resume().catch(() => { /* */ });
    });
  }
}

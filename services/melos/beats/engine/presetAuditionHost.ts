// Dedicated zero-pollution live audition engine for the Chora Preset Audition Gallery.
// Runs a single WASM Instrument worklet + LiveNoteFx (Arp & Gate) + Sustain + Chord Stamp +
// looping MIDI progression previewer without ever touching or dirtying the user's GrooveDoc.

import { platformAudio } from '../../../mediaEngine/audioRuntime';
import { BeatsEngine } from './BeatsEngine';
import { Instrument } from './InstrumentHost';
import { LiveNoteFx } from './liveNoteFx';
import type { ArrangeTrack, InstrumentType, NoteEvent } from '../grooveDoc';
import { isOrchestra, isSuite } from '../instrumentFactory';
import { trackChain, type FxNote } from '../noteFx';
import { renderMidiPresetNotes } from '../../midiPresets';
import { buildAuditionTrack, expandAuditionChord, type AuditionPresetItem } from '../presetAuditionCatalog';

export { buildAuditionTrack, expandAuditionChord };

async function pushPatchToInstrument(inst: Instrument, track: ArrangeTrack): Promise<void> {
  if (!track.instrument?.patch) return;
  const type = track.instrument.type;
  if (isSuite(type)) {
    const { deserializeVelaPatch, applyVelaPatch } = await import('../../instruments/vela/patch');
    const p = deserializeVelaPatch(track.instrument.patch);
    if (p) applyVelaPatch(inst, p);
    return;
  }
  if (type === 'bajo') {
    const { deserializeBajoPatch, applyBajoPatch } = await import('../../instruments/bajo/patch');
    const p = deserializeBajoPatch(track.instrument.patch);
    if (p) applyBajoPatch(inst, p);
    return;
  }
  if (type === 'aura') {
    const { deserializeAuraPatch, applyAuraPatch } = await import('../../instruments/aura/patch');
    const p = deserializeAuraPatch(track.instrument.patch);
    if (p) applyAuraPatch(inst, p);
    return;
  }
  if (type === 'volta') {
    const { deserializeVoltaPatch, applyVoltaPatch } = await import('../../instruments/volta/patch');
    const p = deserializeVoltaPatch(track.instrument.patch);
    if (p) applyVoltaPatch(inst, p);
    return;
  }
  if (type === 'clavis') {
    const { deserializeClavisPatch, applyClavisPatch } = await import('../../instruments/clavis/patch');
    const p = deserializeClavisPatch(track.instrument.patch);
    if (p) applyClavisPatch(inst, p);
    return;
  }
  if (type === 'klasma') {
    const { deserializeKlasmaPatch, applyKlasmaPatch } = await import('../../instruments/klasma/patch');
    applyKlasmaPatch(inst, deserializeKlasmaPatch(track.instrument.patch));
    return;
  }
  if (type === 'elektra') {
    const { deserializeElektraPatch, applyElektraPatch } = await import('../../instruments/elektra/patch');
    const p = deserializeElektraPatch(track.instrument.patch);
    if (p) applyElektraPatch(inst, p);
    return;
  }
  if (type === 'fulgur') {
    const { deserializeFulgurPatch, applyFulgurPatch } = await import('../../instruments/fulgur/patch');
    const p = deserializeFulgurPatch(track.instrument.patch);
    if (p) applyFulgurPatch(inst, p);
    return;
  }
  if (type === 'gravis') {
    const { deserializeGravisPatch, applyGravisPatch } = await import('../../instruments/gravis/patch');
    const p = deserializeGravisPatch(track.instrument.patch);
    if (p) applyGravisPatch(inst, p);
    return;
  }
  if (type === 'soma') {
    const { deserializeSomaPatch, applySomaPatch } = await import('../../instruments/soma/patch');
    const p = deserializeSomaPatch(track.instrument.patch);
    if (p) applySomaPatch(inst, p);
    return;
  }
  if (type === 'lyra') {
    const { deserializeLyraPatch, applyLyraPatch } = await import('../../instruments/lyra/patch');
    const p = deserializeLyraPatch(track.instrument.patch);
    if (p) applyLyraPatch(inst, p);
    return;
  }
  if (type === 'tonos') {
    const { deserializeTonosPatch, applyTonosPatch } = await import('../../instruments/tonos/patch');
    const p = deserializeTonosPatch(track.instrument.patch);
    if (p) applyTonosPatch(inst, p);
    return;
  }
  if (isOrchestra(type)) {
    const { deserializeOrchestraPatch, applyOrchestraPatch } = await import('../../instruments/orchestra/patch');
    const p = deserializeOrchestraPatch(type, track.instrument.patch);
    if (p) applyOrchestraPatch(inst, p);
    return;
  }
  const { deserializePatch, applyPatch } = await import('../../instruments/onda/patch');
  const p = deserializePatch(track.instrument.patch);
  if (p) applyPatch(inst, p);
}

export class PresetAuditionHost {
  private ctx: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private inst: Instrument | null = null;
  private loadedEngine: InstrumentType | null = null;
  private track: ArrangeTrack | null = null;
  private currentItem: AuditionPresetItem | null = null;
  private loadToken = 0;

  private bpm = 124;
  private chordStampId: string | null = null;
  private gainLevel = 0.88;
  private modWheel = 0;
  private pitchBend = 0;
  private sustainDown = false;
  private sustainedSources = new Set<number>();
  private expandedBySource = new Map<number, number[]>();
  private liveVoices = new Map<number, number>();
  private previewTimers: ReturnType<typeof setTimeout>[] = [];

  // Looping MIDI progression audition state
  private loopNotes: NoteEvent[] = [];
  private loopLenBeats = 0;
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private loopBeatCursor = 0;
  private loopLastWall = 0;
  private loopActive = false;

  private liveFx: LiveNoteFx;
  private liveFxTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor() {
    this.liveFx = new LiveNoteFx({
      now: () => this.ctx?.currentTime ?? 0,
      running: () => false,
      beatAt: () => 0,
      timeAt: () => 0,
      bpm: () => this.bpm,
      songKey: () => null,
      play: (_ch, n, when, durSec) => this.playFxNote(n, when, durSec),
    });
  }

  private async ensureContext(): Promise<AudioContext | null> {
    if (this.disposed) return null;
    const engine = BeatsEngine.get();
    await engine.init();
    const ctx = engine.getContext() ?? platformAudio.getContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* will resume on next user gesture */ }
    }
    this.ctx = ctx;
    if (!this.outGain || !this.limiter) {
      const gain = ctx.createGain();
      gain.gain.value = this.gainLevel;
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -3;
      lim.knee.value = 6;
      lim.ratio.value = 12;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      gain.connect(lim);
      lim.connect(platformAudio.output('melos'));
      this.outGain = gain;
      this.limiter = lim;
    }
    return ctx;
  }

  /** Load any of the 1,013+ presets across all 14 engines into the audition slot. */
  async selectPreset(item: AuditionPresetItem): Promise<boolean> {
    const token = ++this.loadToken;
    this.currentItem = item;
    this.clearQuickPreviews();
    this.stopLiveSounds(true);

    const track = buildAuditionTrack(item);
    this.track = track;

    const ctx = await this.ensureContext();
    if (!ctx || this.disposed || token !== this.loadToken) return false;

    // Switching engines creates a pristine Instrument worklet so zero stray DSP state leaks across engines.
    if (!this.inst || this.loadedEngine !== item.engine) {
      if (this.inst) {
        try { this.inst.allNotesOff(true); this.inst.dispose(); } catch { /* */ }
        this.inst = null;
        this.loadedEngine = null;
      }
      const next = await Instrument.create(ctx, {
        onError: (msg) => console.warn('[audition] instrument error', item.engine, msg),
      });
      if (this.disposed || token !== this.loadToken) {
        next.dispose();
        return false;
      }
      if (this.outGain) next.output.connect(this.outGain);
      this.inst = next;
      this.loadedEngine = item.engine;
    } else {
      this.inst.allNotesOff(true);
    }

    this.inst.setTempo(this.bpm / 60);
    await pushPatchToInstrument(this.inst, track);
    if (this.disposed || token !== this.loadToken) return false;
    this.inst.setModWheel(this.modWheel);
    this.inst.setPitchBend(this.pitchBend);
    await this.inst.flush();
    return token === this.loadToken && !this.disposed;
  }

  setBpm(bpm: number): void {
    this.bpm = Math.max(40, Math.min(240, bpm));
    this.inst?.setTempo(this.bpm / 60);
  }

  getBpm(): number { return this.bpm; }

  setVolume(level01: number): void {
    this.gainLevel = Math.max(0, Math.min(1.2, level01));
    if (this.outGain && this.ctx) {
      this.outGain.gain.setTargetAtTime(this.gainLevel, this.ctx.currentTime, 0.015);
    }
  }

  setChordStamp(chordId: string | null): void {
    this.chordStampId = chordId;
  }

  setModWheel(value01: number): void {
    this.modWheel = Math.max(0, Math.min(1, value01));
    this.inst?.setModWheel(this.modWheel);
  }

  setPitchBend(bendMinus1To1: number): void {
    this.pitchBend = Math.max(-1, Math.min(1, bendMinus1To1));
    this.inst?.setPitchBend(this.pitchBend);
  }

  setSustain(down: boolean): void {
    this.sustainDown = down;
    if (!down && this.sustainedSources.size > 0) {
      const toRelease = [...this.sustainedSources];
      this.sustainedSources.clear();
      for (const k of toRelease) this.releaseExpandedSource(k);
    }
  }

  /** Trigger a live note (from hardware MIDI controller, QWERTY, or on-screen keyboard). */
  noteOn(midiNote: number, vel127 = 104): void {
    const key = Math.max(0, Math.min(127, Math.round(midiNote)));
    this.sustainedSources.delete(key);

    if (!this.inst || !this.ctx) {
      // Lazy-boot audio & current preset if a hardware MIDI hit arrives before first click
      if (this.currentItem) {
        const item = this.currentItem;
        void this.selectPreset(item).then((ok) => {
          if (ok && this.currentItem?.uid === item.uid) this.noteOn(key, vel127);
        });
      }
      return;
    }
    if (this.ctx.state === 'suspended') { void this.ctx.resume(); }

    // If re-triggering the same key, close previous expanded voices cleanly first
    if (this.expandedBySource.has(key)) this.releaseExpandedSource(key);

    const expanded = expandAuditionChord(key, this.chordStampId, this.currentItem?.engine);
    this.expandedBySource.set(key, expanded);

    const chain = this.track ? trackChain(this.track) : null;
    if (chain) {
      this.startLiveFxTimer();
      for (const k of expanded) {
        this.liveFx.noteOn('audition', chain, k, vel127, 1337);
      }
      return;
    }

    const vel01 = Math.max(0.05, Math.min(1, vel127 / 127));
    for (const k of expanded) {
      const prev = this.liveVoices.get(k);
      if (prev !== undefined) this.inst.noteOff(prev, true);
      const vid = this.inst.noteOn(k, vel01, this.ctx.currentTime, this.ctx.currentTime, this.ctx.sampleRate);
      this.liveVoices.set(k, vid);
    }
  }

  noteOff(midiNote: number): void {
    const key = Math.max(0, Math.min(127, Math.round(midiNote)));
    if (this.sustainDown) {
      if (this.expandedBySource.has(key)) this.sustainedSources.add(key);
      return;
    }
    this.releaseExpandedSource(key);
  }

  private releaseExpandedSource(sourceKey: number): void {
    const expanded = this.expandedBySource.get(sourceKey);
    this.expandedBySource.delete(sourceKey);
    const keys = expanded ?? [sourceKey];
    for (const k of keys) {
      this.liveFx.noteOff('audition', k);
      const vid = this.liveVoices.get(k);
      if (vid !== undefined) {
        this.liveVoices.delete(k);
        this.inst?.noteOff(vid, true);
      }
    }
  }

  private startLiveFxTimer(): void {
    if (this.liveFxTimer) return;
    this.liveFxTimer = setInterval(() => {
      this.liveFx.tick();
      if (!this.liveFx.active() && this.liveFxTimer) {
        clearInterval(this.liveFxTimer);
        this.liveFxTimer = null;
      }
    }, 20);
  }

  private playFxNote(n: FxNote, when: number, durSec: number | null): (() => void) | void {
    if (!this.inst || !this.ctx) return;
    const key = Math.max(0, Math.min(127, Math.round(n.key)));
    const sr = this.ctx.sampleRate;
    if (n.locks?.length) {
      const baseParams = (this.track?.instrument?.patch as { params?: Record<number, number> } | undefined)?.params;
      this.inst.paramsAt(Math.round(when * sr), n.locks.map((l) => [l.paramId, l.value]));
      this.inst.paramsAt(Math.round((when + (durSec ?? 0.22)) * sr), n.locks.map((l) => [l.paramId, baseParams?.[l.paramId] ?? 0]));
    }
    const id = this.inst.noteOn(key, Math.max(0.05, Math.min(1, n.vel / 127)), when, this.ctx.currentTime, sr);
    if (durSec !== null) {
      this.inst.noteOffAt(id, when + durSec);
      return;
    }
    return () => this.inst?.noteOff(id, true);
  }

  /** Play a smart short musical audition phrase tailored to the preset's engine & Arp/Gate type. */
  playQuickPreview(item: AuditionPresetItem): void {
    this.clearQuickPreviews();
    if (!this.inst || !this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();

    const beatMs = (60 / this.bpm) * 1000;
    const root = item.defaultNote;

    if (item.hasArp || item.hasGate) {
      // Hold a lush minor 7th / power triad for 4 beats so the Arp or Gate shines immediately
      const notes = root <= 44 ? [root, root + 7, root + 12] : [root, root + 3, root + 7, root + 10];
      for (const n of notes) this.noteOn(n, 106);
      this.previewTimers.push(setTimeout(() => {
        for (const n of notes) this.noteOff(n);
      }, Math.min(2800, beatMs * 4)));
      return;
    }

    if (item.engine === 'soma') {
      // 4-hit expressive velocity pattern (soft, accent, ghost, strong)
      const hits: Array<[number, number, number]> = [
        [0, root, 108],
        [beatMs * 0.5, root + 2, 74],
        [beatMs * 1.0, root, 118],
        [beatMs * 1.5, root - 2, 92],
      ];
      for (const [delay, note, vel] of hits) {
        this.previewTimers.push(setTimeout(() => {
          this.noteOn(note, vel);
          this.previewTimers.push(setTimeout(() => this.noteOff(note), 180));
        }, delay));
      }
      return;
    }

    if (item.engine === 'bajo' || root <= 42) {
      // Punchy 3-note bass groove
      const seq: Array<[number, number, number, number]> = [
        [0, root, 112, beatMs * 0.85],
        [beatMs, root + 3, 98, beatMs * 0.45],
        [beatMs * 1.5, root + 7, 106, beatMs * 0.9],
      ];
      for (const [delay, note, vel, dur] of seq) {
        this.previewTimers.push(setTimeout(() => {
          this.noteOn(note, vel);
          this.previewTimers.push(setTimeout(() => this.noteOff(note), dur));
        }, delay));
      }
      return;
    }

    // Melodic / polyphonic chord stab or warm swell
    const chord = [root, root + 3, root + 7, root + 12];
    chord.forEach((n, idx) => {
      this.previewTimers.push(setTimeout(() => this.noteOn(n, idx === 0 ? 104 : 94), idx * 28));
    });
    this.previewTimers.push(setTimeout(() => {
      for (const n of chord) this.noteOff(n);
    }, Math.min(2200, beatMs * 2.5)));
  }

  /** Start looping any of the 138 MIDI Scoring / Rock / Metal / Nu-Metal presets through the active audition synth. */
  startMidiProgressionLoop(midiPresetId: string, rootPc: number, blockMode = false): boolean {
    this.stopPreviewLoop();
    const rendered = renderMidiPresetNotes(midiPresetId, rootPc, { blockMode });
    if (!rendered || !rendered.notes.length || rendered.lengthBeats <= 0) return false;
    this.loopNotes = rendered.notes;
    this.loopLenBeats = rendered.lengthBeats;
    this.loopBeatCursor = 0;
    this.loopLastWall = performance.now();
    this.loopActive = true;

    const stepMs = 25;
    const scheduleWindow = (fromBeat: number, toBeat: number) => {
      if (!this.inst || !this.ctx || !this.loopActive) return;
      const nowAudio = this.ctx.currentTime;
      const sr = this.ctx.sampleRate;
      const secPerBeat = 60 / this.bpm;
      const useChain = this.track ? trackChain(this.track) : null;
      const isBass = this.currentItem?.engine === 'bajo' || (this.currentItem?.defaultNote ?? 60) <= 42;

      for (const n of this.loopNotes) {
        if (n.startBeats >= fromBeat && n.startBeats < toBeat) {
          const offsetBeats = n.startBeats - fromBeat;
          const when = nowAudio + offsetBeats * secPerBeat;
          const durSec = Math.max(0.05, n.lengthBeats * secPerBeat);
          const key = isBass && n.key > 52 ? Math.max(28, n.key - 12) : n.key;

          if (useChain) {
            // Feed sustained loop chords through the preset's Arp or Gate NoteFX!
            this.startLiveFxTimer();
            const delayMs = Math.max(0, offsetBeats * secPerBeat * 1000);
            this.previewTimers.push(setTimeout(() => {
              if (!this.loopActive || !this.track) return;
              const liveChain = trackChain(this.track);
              if (!liveChain) return;
              this.liveFx.noteOn('audition', liveChain, key, n.vel, 1337);
              this.previewTimers.push(setTimeout(() => this.liveFx.noteOff('audition', key), durSec * 1000));
            }, delayMs));
          } else {
            const vid = this.inst.noteOn(key, Math.max(0.08, Math.min(1, n.vel / 127)), when, nowAudio, sr);
            this.inst.noteOffAt(vid, when + durSec);
          }
        }
      }
    };

    // Trigger beat 0 immediately
    scheduleWindow(0, 0.08);
    this.loopBeatCursor = 0.08;

    this.loopTimer = setInterval(() => {
      if (!this.loopActive) return;
      const now = performance.now();
      const dtSec = Math.min(0.15, (now - this.loopLastWall) / 1000);
      this.loopLastWall = now;
      const dtBeats = dtSec * (this.bpm / 60);
      const start = this.loopBeatCursor;
      const end = start + dtBeats;
      if (end < this.loopLenBeats) {
        scheduleWindow(start, end);
        this.loopBeatCursor = end;
      } else {
        scheduleWindow(start, this.loopLenBeats);
        const rem = end - this.loopLenBeats;
        scheduleWindow(0, rem);
        this.loopBeatCursor = rem;
      }
    }, stepMs);

    return true;
  }

  stopPreviewLoop(): void {
    this.loopActive = false;
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this.clearQuickPreviews();
    this.stopLiveSounds(false);
  }

  isLoopPlaying(): boolean { return this.loopActive; }

  private clearQuickPreviews(): void {
    for (const t of this.previewTimers) clearTimeout(t);
    this.previewTimers = [];
  }

  /** Silence held voices + LiveNoteFx cleanly (hard = true immediately cuts reverb/release tails). */
  stopLiveSounds(hard = true): void {
    this.liveFx.clear();
    if (this.liveFxTimer) {
      clearInterval(this.liveFxTimer);
      this.liveFxTimer = null;
    }
    this.sustainedSources.clear();
    this.expandedBySource.clear();
    this.liveVoices.clear();
    this.inst?.allNotesOff(hard);
  }

  panic(): void {
    this.stopPreviewLoop();
    this.stopLiveSounds(true);
  }

  readWaveform(dest: Float32Array): number {
    return this.inst ? this.inst.readWaveform(dest) : 0;
  }

  readSpectrum(dest: Float32Array): number {
    return this.inst ? this.inst.readSpectrum(dest) : 0;
  }

  dispose(): void {
    this.disposed = true;
    this.stopPreviewLoop();
    this.stopLiveSounds(true);
    try { this.inst?.dispose(); } catch { /* */ }
    try { this.outGain?.disconnect(); this.limiter?.disconnect(); } catch { /* */ }
    this.inst = null;
    this.outGain = null;
    this.limiter = null;
    this.loadedEngine = null;
  }
}

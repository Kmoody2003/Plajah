/**
 * services/sfx/realtimeMorphAudio.ts — Real-Time Polyphonic Hold-to-Evolve Web Audio Engine.
 *
 * Uses Plajah's native 3rd-Order Ambisonics + HRIR Binaural Decoder + WebGPU 3D Room
 * (`services/audio/immersive/ImmersiveBus.ts`) AS THE DEFAULT spatial output, so every held
 * note, morph swarm, and Doppler whip orbits naturally in 3D space over headphones.
 *
 * Plays and mutates ANY loaded source clip (`[Float32Array, Float32Array]`) simultaneously
 * with an evolving harmonic/inharmonic modal + West-Coast wavefolder carrier engine that
 * continuously responds to hold duration, Music Theory Gravity (`OBEY ↔ BEND ↔ DISOBEY`),
 * 3D Spatial Behavior Physics, and auto-mapped MIDI expression (Mod Wheel, Aftertouch,
 * Pitch Bend, Sustain Latch, 8 Hardware Encoders).
 */

import { ImmersiveBus, SpatialSource, type ImmersiveRoom } from '../audio/immersive/ImmersiveBus';
import {
  computeResonatorPartials,
  evaluateSpatialTrajectory,
  quantizePitchWithGravity,
  type MorphWarpConfig,
} from './morphWarpEngine';

interface LiveVoice {
  id: string;
  midiNote: number;
  baseHz: number;
  voiceIndex: number;
  startedAtSec: number;
  spatial: SpatialSource | null;
  fallbackPanner: PannerNode | null;
  masterGain: GainNode;
  filter: BiquadFilterNode;
  shaper: WaveShaperNode;
  clipSource: AudioBufferSourceNode | null;
  clipGain: GainNode | null;
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  osc3: OscillatorNode;
  modOsc: OscillatorNode;
  modGain: GainNode;
  carrierGain: GainNode;
}

export interface RealtimeMorphTelemetry {
  activeNotes: number[];
  evolveProgress: number;
  azDeg: number;
  elDeg: number;
  distM: number;
  immersivePath: 'hoa3-gpu' | 'hoa3-cpu' | 'hrtf-fallback' | 'stereo';
}

function buildWavefoldCurve(driveAmount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const gain = 1 + Math.max(0, Math.min(1, driveAmount)) * 5.8;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.sin(x * gain * Math.PI * 0.65) * 0.72 + Math.tanh(x * gain) * 0.28;
  }
  return curve;
}

export class RealtimeMorphAudioEngine {
  private ctx: AudioContext | null = null;
  private bus: ImmersiveBus | null = null;
  private stereoOut: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private sourceAudioBuffer: AudioBuffer | null = null;
  private voices = new Map<string, LiveVoice>();
  private config: MorphWarpConfig;
  private pitchBendSemis = 0;
  private evolveProgress = 0;
  private phaseSec = 0;
  private lastTickMs = 0;
  private rafId: number | null = null;
  private voiceCounter = 0;
  private lastSpatial = { azDeg: 0, elDeg: 18, distM: 1.8 };
  private onTelemetry?: (t: RealtimeMorphTelemetry) => void;

  constructor(initialConfig: MorphWarpConfig, onTelemetry?: (t: RealtimeMorphTelemetry) => void) {
    this.config = initialConfig;
    this.onTelemetry = onTelemetry;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3.0;
      this.limiter.knee.value = 6.0;
      this.limiter.ratio.value = 12.0;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.09;
      this.limiter.connect(this.ctx.destination);

      this.stereoOut = this.ctx.createGain();
      this.stereoOut.gain.value = 0.88;
      this.stereoOut.connect(this.limiter);

      try {
        this.bus = new ImmersiveBus(this.ctx, 3);
        this.bus.output.connect(this.limiter);
        void this.bus.setRoom(this.config.spatial.room as ImmersiveRoom, this.config.spatial.roomWet);
      } catch {
        this.bus = null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.rafId === null && typeof requestAnimationFrame !== 'undefined') {
      this.lastTickMs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
    return this.ctx;
  }

  /** Load any stereo PCM clip so Hold-to-Evolve mutates your real audio live! */
  setSourceClip(channels: [Float32Array, Float32Array], sampleRate: number): void {
    const ctx = this.ensureContext();
    const len = Math.max(1, Math.min(channels[0].length, channels[1].length));
    const buf = ctx.createBuffer(2, len, sampleRate);
    buf.getChannelData(0).set(channels[0].subarray(0, len));
    buf.getChannelData(1).set(channels[1].subarray(0, len));
    this.sourceAudioBuffer = buf;
  }

  updateConfig(next: MorphWarpConfig): void {
    const prevRoom = this.config.spatial.room;
    const prevWet = this.config.spatial.roomWet;
    this.config = next;
    if (this.bus && (prevRoom !== next.spatial.room || Math.abs(prevWet - next.spatial.roomWet) > 0.01)) {
      void this.bus.setRoom(next.spatial.room as ImmersiveRoom, next.spatial.roomWet);
    }
    const curve = buildWavefoldCurve(next.engines.wavefold_formant * (0.35 + next.evolution.wildness * 0.65));
    for (const v of this.voices.values()) {
      v.shaper.curve = curve;
    }
  }

  setPitchBend(normMinus1To1: number): void {
    this.pitchBendSemis = Math.max(-1, Math.min(1, normMinus1To1)) * 4;
  }

  setExpressionSurge(norm0To1: number): void {
    const clamped = Math.max(0, Math.min(1, norm0To1));
    this.config = {
      ...this.config,
      evolution: { ...this.config.evolution, expressionSurge: clamped },
    };
    this.evolveProgress = Math.max(this.evolveProgress, clamped);
  }

  noteOn(voiceId: string, midiNote: number, velocity = 0.85): void {
    if (this.voices.has(voiceId)) return;
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const q = quantizePitchWithGravity(
      midiNote,
      this.config.theory.keyPc,
      this.config.theory.scaleId,
      this.config.theory.disobey,
    );
    const baseHz = q.hz;
    const voiceIndex = this.voiceCounter++;

    // Spatial output: Plajah 3rd-Order Ambisonics ImmersiveBus by default!
    let spatial: SpatialSource | null = null;
    let fallbackPanner: PannerNode | null = null;
    let spatialInput: AudioNode;

    if (this.config.spatial.immersiveDefault && this.bus) {
      spatial = new SpatialSource(ctx, this.bus, {
        az: -this.config.spatial.azDeg,
        el: this.config.spatial.elDeg,
        dist: this.config.spatial.distM,
        width: this.config.spatial.widthDeg,
        room: this.config.spatial.roomWet,
      });
      spatialInput = spatial.input;
    } else if (this.config.spatial.immersiveDefault) {
      fallbackPanner = ctx.createPanner();
      fallbackPanner.panningModel = 'HRTF';
      fallbackPanner.distanceModel = 'inverse';
      fallbackPanner.refDistance = 1.2;
      fallbackPanner.connect(this.limiter!);
      spatialInput = fallbackPanner;
    } else {
      spatialInput = this.stereoOut!;
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(0.24 * Math.max(0.15, velocity), now + 0.045);
    masterGain.connect(spatialInput);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(Math.min(8000, baseHz * 2.4), now);
    filter.Q.setValueAtTime(1.6, now);
    filter.connect(masterGain);

    const shaper = ctx.createWaveShaper();
    shaper.curve = buildWavefoldCurve(
      this.config.engines.wavefold_formant * (0.35 + this.config.evolution.wildness * 0.65),
    );
    shaper.connect(filter);

    // 1. Live Looping/Mutating Source Clip Player (if a source clip is loaded)
    let clipSource: AudioBufferSourceNode | null = null;
    let clipGain: GainNode | null = null;
    if (this.sourceAudioBuffer) {
      clipSource = ctx.createBufferSource();
      clipSource.buffer = this.sourceAudioBuffer;
      clipSource.loop = true;
      const semitoneOffset = q.midi - (48 + this.config.theory.keyPc);
      clipSource.playbackRate.setValueAtTime(Math.pow(2, semitoneOffset / 12), now);
      clipGain = ctx.createGain();
      clipGain.gain.value = 0.72;
      clipSource.connect(clipGain);
      clipGain.connect(shaper);
      clipSource.start(now);
    }

    // 2. Real-Time Evolving Modal/Spectral Carrier Bank (obeys or disobeys theory.ts!)
    const partials = computeResonatorPartials(
      baseHz,
      this.config.theory.keyPc,
      this.config.theory.scaleId,
      this.config.theory.disobey,
      this.evolveProgress,
      4,
    );
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const modOsc = ctx.createOscillator();
    const modGain = ctx.createGain();
    const carrierGain = ctx.createGain();

    osc1.type = this.config.engines.wavefold_formant > 0.55 ? 'sawtooth' : 'triangle';
    osc2.type = 'sine';
    osc3.type = this.config.engines.granular_3d > 0.55 ? 'sawtooth' : 'sine';
    modOsc.type = 'sine';

    osc1.frequency.setValueAtTime(partials[0] || baseHz, now);
    osc2.frequency.setValueAtTime(partials[1] || baseHz * 1.5, now);
    osc3.frequency.setValueAtTime(partials[2] || baseHz * 2.0, now);
    modOsc.frequency.setValueAtTime((partials[3] || baseHz * 2.0), now);
    modGain.gain.setValueAtTime(baseHz * 0.08, now);

    modOsc.connect(modGain);
    modGain.connect(osc1.frequency);
    modGain.connect(osc2.frequency);

    carrierGain.gain.value = this.sourceAudioBuffer ? 0.42 : 0.75;
    osc1.connect(carrierGain);
    osc2.connect(carrierGain);
    osc3.connect(carrierGain);
    carrierGain.connect(shaper);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    modOsc.start(now);

    this.voices.set(voiceId, {
      id: voiceId,
      midiNote,
      baseHz,
      voiceIndex,
      startedAtSec: now,
      spatial,
      fallbackPanner,
      masterGain,
      filter,
      shaper,
      clipSource,
      clipGain,
      osc1,
      osc2,
      osc3,
      modOsc,
      modGain,
      carrierGain,
    });
  }

  noteOff(voiceId: string, force = false): void {
    if (this.config.evolution.latch && !force) return;
    const v = this.voices.get(voiceId);
    if (!v || !this.ctx) return;
    const now = this.ctx.currentTime;
    v.masterGain.gain.cancelScheduledValues(now);
    v.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
    this.voices.delete(voiceId);
    setTimeout(() => {
      try {
        v.clipSource?.stop();
        v.osc1.stop();
        v.osc2.stop();
        v.osc3.stop();
        v.modOsc.stop();
        v.spatial?.dispose();
        v.fallbackPanner?.disconnect();
        v.masterGain.disconnect();
      } catch {
        // already stopped
      }
    }, 480);
  }

  releaseAll(): void {
    for (const id of [...this.voices.keys()]) {
      this.noteOff(id, true);
    }
  }

  getActiveNotes(): number[] {
    return [...this.voices.values()].map((v) => v.midiNote);
  }

  private tick = (nowMs: number): void => {
    const dt = Math.min(0.05, Math.max(0.004, (nowMs - this.lastTickMs) / 1000));
    this.lastTickMs = nowMs;
    this.phaseSec += dt;

    if (this.voices.size > 0) {
      const rate = 0.08 + this.config.evolution.evolveRate * 0.36;
      this.evolveProgress = Math.min(1, this.evolveProgress + dt * rate);
    } else {
      this.evolveProgress = Math.max(0, this.evolveProgress - dt * 0.55);
    }

    const evo = Math.min(1, Math.max(this.evolveProgress, this.config.evolution.expressionSurge));
    const headFrame = evaluateSpatialTrajectory(this.config.spatial, this.phaseSec, evo, 0);
    this.lastSpatial = { azDeg: headFrame.azDeg, elDeg: headFrame.elDeg, distM: headFrame.distM };

    if (this.ctx && this.voices.size > 0) {
      const t = this.ctx.currentTime;
      const d = this.config.theory.disobey;
      const depth = this.config.evolution.morphDepth;
      const bendMult = Math.pow(2, this.pitchBendSemis / 12);

      for (const v of this.voices.values()) {
        const sp = evaluateSpatialTrajectory(this.config.spatial, this.phaseSec, evo, v.voiceIndex);
        if (v.spatial) {
          // ImmersiveBus uses counter-clockwise positive azimuth (+90 = left), so invert sign
          v.spatial.set({
            az: -sp.azDeg,
            el: sp.elDeg,
            dist: sp.distM,
            width: sp.widthDeg,
            room: this.config.spatial.roomWet,
          });
        } else if (v.fallbackPanner) {
          const azRad = (sp.azDeg * Math.PI) / 180;
          const elRad = (sp.elDeg * Math.PI) / 180;
          v.fallbackPanner.positionX.setTargetAtTime(Math.sin(azRad) * Math.cos(elRad) * sp.distM, t, 0.025);
          v.fallbackPanner.positionY.setTargetAtTime(Math.sin(elRad) * sp.distM, t, 0.025);
          v.fallbackPanner.positionZ.setTargetAtTime(-Math.cos(azRad) * Math.cos(elRad) * sp.distM, t, 0.025);
        }

        const partials = computeResonatorPartials(
          v.baseHz * sp.dopplerRatio * bendMult,
          this.config.theory.keyPc,
          this.config.theory.scaleId,
          d,
          evo,
          4,
        );
        v.osc1.frequency.setTargetAtTime(partials[0], t, 0.03);
        v.osc2.frequency.setTargetAtTime(partials[1], t, 0.04);
        v.osc3.frequency.setTargetAtTime(partials[2], t, 0.04);
        v.modOsc.frequency.setTargetAtTime(partials[3], t, 0.04);

        const fmDepth = d <= 0.33
          ? 0.04 + evo * 0.22 * depth
          : d <= 0.66
            ? 0.16 + evo * 0.72 * depth
            : 0.42 + evo * 2.6 * ((d - 0.66) / 0.34) * depth;
        v.modGain.gain.setTargetAtTime(v.baseHz * fmDepth, t, 0.04);

        if (v.clipSource) {
          const semitoneOffset = v.midiNote - (48 + this.config.theory.keyPc) + this.pitchBendSemis;
          const wildRate = d > 0.66 ? 1 + Math.sin(this.phaseSec * 4.5 + v.voiceIndex) * 0.12 * evo : 1;
          v.clipSource.playbackRate.setTargetAtTime(
            Math.max(0.25, Math.min(4, Math.pow(2, semitoneOffset / 12) * sp.dopplerRatio * wildRate)),
            t,
            0.03,
          );
        }

        const cutoff = Math.max(
          140,
          Math.min(12500, v.baseHz * (1.4 + evo * 12 * depth + Math.sin(this.phaseSec * 2.8) * 1.1)),
        );
        v.filter.frequency.setTargetAtTime(cutoff, t, 0.04);
        v.filter.Q.setTargetAtTime(1.2 + evo * 5.8 * Math.max(0.3, this.config.engines.modal_resonator), t, 0.05);
      }
    }

    if (this.onTelemetry) {
      const immersivePath: RealtimeMorphTelemetry['immersivePath'] = !this.config.spatial.immersiveDefault
        ? 'stereo'
        : this.bus
          ? (this.bus.roomPath === 'gpu' ? 'hoa3-gpu' : 'hoa3-cpu')
          : 'hrtf-fallback';
      this.onTelemetry({
        activeNotes: this.getActiveNotes(),
        evolveProgress: evo,
        azDeg: this.lastSpatial.azDeg,
        elDeg: this.lastSpatial.elDeg,
        distM: this.lastSpatial.distM,
        immersivePath,
      });
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  dispose(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.releaseAll();
    this.bus?.dispose();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

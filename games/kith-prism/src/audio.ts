// games/kith-prism/src/audio.ts
//
// Energetic procedural Web Audio soundtrack (124 BPM crystalline synth pulse) + tactile SFX.
// Zero external audio assets required; muteable at any instant.

import type { PrismEvent } from '../../../playkit/physics/kithPrism';

// Lydian-pentatonic crystalline notes (Hz) across 2 octaves (F# / D major luminous harmony)
const ARP_CHORDS: readonly (readonly number[])[] = [
  [293.66, 369.99, 440.0, 554.37, 659.25, 880.0], // Dmaj9
  [246.94, 369.99, 440.0, 493.88, 587.33, 739.99], // Bm9
  [196.0, 293.66, 369.99, 440.0, 587.33, 739.99], // Gmaj9
  [220.0, 329.63, 440.0, 493.88, 659.25, 880.0], // A6/9
];

const WARN_CHORD = [293.66, 349.23, 440.0, 523.25, 659.25, 880.0]; // Dm9 tension during Warden warning

export class PrismAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private muted = false;
  private musicEnabled = true;
  private warningActive = false;

  private stepIdx = 0;
  private nextStepTime = 0;
  private schedulerId = 0;
  private readonly bpm = 124;

  constructor(initialMuted = false, initialMusic = true) {
    this.muted = initialMuted;
    this.musicEnabled = initialMusic;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  wake(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.applyGains();
      this.startMusicLoop();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGains();
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.applyGains();
  }

  setWarning(active: boolean): void {
    this.warningActive = active;
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.025);
    this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.24 : 0, now, 0.06);
    this.sfxGain.gain.setTargetAtTime(0.85, now, 0.02);
  }

  private startMusicLoop(): void {
    if (!this.ctx || this.schedulerId) return;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    const stepDur = 60 / this.bpm / 4; // 16th note at 124 BPM (~0.121s)
    this.schedulerId = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      while (this.nextStepTime < this.ctx.currentTime + 0.16) {
        this.scheduleMusicStep(this.stepIdx, this.nextStepTime);
        this.nextStepTime += stepDur;
        this.stepIdx = (this.stepIdx + 1) % 64;
      }
    }, 55);
  }

  private scheduleMusicStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain || this.muted || !this.musicEnabled) return;
    const bar = Math.floor(step / 16) % ARP_CHORDS.length;
    const beatStep = step % 16;
    const chord = this.warningActive ? WARN_CHORD : ARP_CHORDS[bar];

    // Sparkling crystalline 16th arpeggio
    const arpPattern = [0, 2, 4, 5, 3, 2, 4, 1, 0, 3, 5, 4, 2, 4, 5, 3];
    const freq = chord[arpPattern[beatStep] % chord.length];
    const accent = beatStep % 4 === 0 ? 0.16 : 0.095;
    this.tone(freq, time, 0.15, 'triangle', accent, this.musicGain, 2600);

    // Subtle shimmering octave bell on beats 1 and 3
    if (beatStep === 0 || beatStep === 8) {
      this.tone(chord[4] * 2, time, 0.26, 'sine', 0.055, this.musicGain);
    }

    // Warm sub-bass pulse on quarter notes
    if (beatStep % 4 === 0) {
      const bassFreq = chord[0] * 0.5;
      this.tone(bassFreq, time, 0.24, 'sine', 0.24, this.musicGain);
    }

    // Soft glass percussive tick on offbeat 8ths
    if (beatStep % 4 === 2) {
      this.noiseBurst(time, 0.025, 0.032, 6500, this.musicGain);
    }
  }

  private tone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    dest: AudioNode,
    lowpassHz?: number,
    endFreq?: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.009);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (lowpassHz) {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(lowpassHz, startTime);
      osc.connect(filt);
      filt.connect(env);
    } else {
      osc.connect(env);
    }
    env.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseBurst(startTime: number, duration: number, peak: number, highpassHz: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.setValueAtTime(highpassHz, startTime);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(peak, startTime);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filt);
    filt.connect(env);
    env.connect(dest);
    src.start(startTime);
  }

  // ── Tactile Gameplay SFX ──────────────────────────────────────────────

  private readySfx(): { t: number; out: AudioNode } | null {
    if (!this.ctx || !this.sfxGain || this.muted || this.ctx.state !== 'running') return null;
    return { t: this.ctx.currentTime, out: this.sfxGain };
  }

  playTick(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(740, s.t, 0.055, 'sine', 0.14, s.out, undefined, 880);
  }

  playRotate(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(520, s.t, 0.08, 'triangle', 0.15, s.out, undefined, 780);
  }

  playTowerTurn(dir: -1 | 1): void {
    const s = this.readySfx();
    if (!s) return;
    const f0 = dir > 0 ? 310 : 420;
    const f1 = dir > 0 ? 480 : 280;
    this.tone(f0, s.t, 0.14, 'sine', 0.16, s.out, undefined, f1);
    this.tone(f1 * 1.5, s.t + 0.03, 0.14, 'triangle', 0.08, s.out);
  }

  playHardDrop(): void {
    const s = this.readySfx();
    if (!s) return;
    // Deep bass thump + crisp glass snap
    this.tone(155, s.t, 0.18, 'sine', 0.34, s.out, undefined, 46);
    this.tone(920, s.t, 0.06, 'triangle', 0.16, s.out, undefined, 420);
    this.noiseBurst(s.t, 0.04, 0.08, 2200, s.out);
  }

  playLineClear(lines: number, combo: number): void {
    const s = this.readySfx();
    if (!s) return;
    const base = 440 * Math.pow(1.06, Math.min(10, combo));
    const ratios = [1, 1.25, 1.5, 1.875, 2.0];
    const count = Math.min(ratios.length, lines + 2);
    for (let i = 0; i < count; i++) {
      this.tone(base * ratios[i], s.t + i * 0.055, 0.28, 'triangle', 0.18, s.out);
      this.tone(base * ratios[i] * 2, s.t + i * 0.055, 0.18, 'sine', 0.07, s.out);
    }
  }

  playPrismRing(): void {
    const s = this.readySfx();
    if (!s) return;
    const notes = [293.66, 369.99, 440, 554.37, 659.25, 880, 1174.66];
    notes.forEach((f, i) => {
      this.tone(f, s.t + i * 0.055, 0.55, 'triangle', 0.2, s.out);
      this.tone(f * 2, s.t + i * 0.055, 0.35, 'sine', 0.08, s.out);
    });
  }

  playCageHit(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(360, s.t, 0.12, 'sawtooth', 0.14, s.out, 1600, 180);
    this.noiseBurst(s.t, 0.07, 0.12, 3200, s.out);
  }

  playCageBreak(): void {
    const s = this.readySfx();
    if (!s) return;
    // Glass shatter + cheerful Kith chirp!
    this.noiseBurst(s.t, 0.14, 0.18, 3600, s.out);
    this.tone(1180, s.t, 0.12, 'triangle', 0.16, s.out, undefined, 1760);
    this.tone(587.33, s.t + 0.09, 0.14, 'sine', 0.22, s.out, undefined, 880);
    this.tone(880, s.t + 0.19, 0.22, 'sine', 0.22, s.out, undefined, 1174.66);
  }

  playForcefieldArmed(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(330, s.t, 0.26, 'sine', 0.2, s.out, undefined, 990);
    this.tone(660, s.t + 0.06, 0.24, 'triangle', 0.15, s.out, undefined, 1320);
  }

  playShieldBlock(): void {
    const s = this.readySfx();
    if (!s) return;
    // Booming electric deflection zap + heroic harmonic chime
    this.tone(120, s.t, 0.25, 'sawtooth', 0.26, s.out, 900, 55);
    this.tone(1320, s.t + 0.02, 0.22, 'square', 0.11, s.out, 2800, 440);
    this.tone(587.33, s.t + 0.08, 0.36, 'triangle', 0.22, s.out);
    this.tone(880, s.t + 0.14, 0.42, 'sine', 0.22, s.out);
  }

  playPhasePulse(): void {
    const s = this.readySfx();
    if (!s) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.tone(f, s.t + i * 0.045, 0.42, 'sine', 0.17, s.out);
    });
  }

  playWardenWarning(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(196, s.t, 0.18, 'sawtooth', 0.14, s.out, 750, 146);
    this.tone(196, s.t + 0.22, 0.18, 'sawtooth', 0.14, s.out, 750, 146);
  }

  playWardenSweep(): void {
    const s = this.readySfx();
    if (!s) return;
    this.tone(240, s.t, 0.48, 'sawtooth', 0.24, s.out, 1100, 62);
    this.noiseBurst(s.t, 0.35, 0.12, 900, s.out);
  }

  playKithEscaped(): void {
    const s = this.readySfx();
    if (!s) return;
    // Triumphant Sanctuary harp & bell chord!
    const harp = [440, 554.37, 659.25, 880, 1108.73, 1318.51];
    harp.forEach((f, i) => {
      this.tone(f, s.t + i * 0.055, 0.52, 'triangle', 0.19, s.out);
      this.tone(f * 2, s.t + i * 0.055, 0.3, 'sine', 0.07, s.out);
    });
  }

  playStageClear(): void {
    const s = this.readySfx();
    if (!s) return;
    const fanfare = [392, 493.88, 587.33, 783.99, 987.77, 1174.66];
    fanfare.forEach((f, i) => {
      this.tone(f, s.t + i * 0.08, 0.65, 'triangle', 0.22, s.out);
    });
  }

  consumeEvents(events: PrismEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'move':
          this.playTick();
          break;
        case 'rotate':
        case 'hold':
          this.playRotate();
          break;
        case 'rotateTower':
          this.playTowerTurn(ev.dir);
          break;
        case 'hardDrop':
          this.playHardDrop();
          break;
        case 'faceClear':
          this.playLineClear(ev.rows.length, ev.combo);
          break;
        case 'prismRing':
          this.playPrismRing();
          break;
        case 'cageHit':
          this.playCageHit();
          break;
        case 'cageBreak':
          this.playCageBreak();
          break;
        case 'forcefieldArmed':
        case 'forcefieldPlaced':
          this.playForcefieldArmed();
          break;
        case 'shieldBlock':
          this.playShieldBlock();
          break;
        case 'phasePulse':
          this.playPhasePulse();
          break;
        case 'wardenWarning':
          this.playWardenWarning();
          break;
        case 'wardenSweep':
          this.playWardenSweep();
          break;
        case 'kithEscaped':
          this.playKithEscaped();
          break;
        case 'stageClear':
        case 'waveClear':
          this.playStageClear();
          break;
        default:
          break;
      }
    }
  }

  dispose(): void {
    if (this.schedulerId) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = 0;
    }
    void this.ctx?.close();
    this.ctx = null;
  }
}

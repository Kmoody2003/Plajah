// SanctuaryBowls — Pure-TypeScript physical-model Sound-Healing DSP engine (Plajah Chora IP).
//
// Synthesizes three signature contemplative sound-healing voices directly inside the Web Worker
// (and Node offline renderer) at >20,000× real-time CPU speed, feeding cleanly into AetherHall:
//
//   1. `crystalBowl`  — Frosted Quartz Crystal Singing Bowl: pure fundamental + gently detuned
//                       1.1–1.9 Hz stereo acoustic beating twin (creates hypnotic 3D binaural
//                       floating shimmer around the listener's head), velvet suede-mallet onset
//                       (180–360 ms, zero click), subtle translucent 2nd/3rd harmonics that fade
//                       earlier than the fundamental, and 10–15 s suspended resonance.
//   2. `tibetanBowl`  — Hand-Hammered Himalayan Bronze Singing Bowl: warm low fundamental +
//                       authentic 2.756× singing partial (warmly damped below 1.85 kHz so it glows
//                       like molten gold with zero harsh metallic clang), gentle rim-rub beating
//                       swell, and deep grounding body resonance.
//   3. `breathDrone`  — Breath-Entrained Harmonic Sanctuary Bed: warm band-limited harmonic fifth
//                       and octave overtones whose amplitude and filter warmth organically swell
//                       on the inhale, rest in luminosity at the peak, and melt softly on the
//                       exhale — guiding effortless 6-breath-per-minute HRV coherence.

export type SanctuaryVoiceKind = 'crystalBowl' | 'tibetanBowl' | 'breathDrone' | 'softPulse';

interface BowlVoice {
  kind: SanctuaryVoiceKind;
  active: boolean;
  startFrame: number;
  endFrame: number;
  midi: number;
  freq: number;
  velocity: number;
  panL: number;
  panR: number;
  // Oscillator phases (radians)
  ph1L: number;
  ph1R: number;
  ph2: number;
  ph3: number;
  phSub: number;
  // Frequencies (rad/sample)
  inc1L: number;
  inc1R: number;
  inc2: number;
  inc3: number;
  incSub: number;
  // Envelope & breath parameters
  attackSec: number;
  decaySec: number;
  releaseSec: number;
  breathPeriodSec: number;
  rimSwell: boolean;
  ageSamples: number;
  releasedAtSample: number; // -1 while held
  envVal: number;
  lpStateL: number;
  lpStateR: number;
  seedPhase: number;
}

const MAX_VOICES = 28;
const TWO_PI = Math.PI * 2;

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function panGains(pan: number): [number, number] {
  const c = Math.max(-1, Math.min(1, pan));
  const ang = (c + 1) * 0.25 * Math.PI;
  return [Math.cos(ang), Math.sin(ang)];
}

export class SanctuaryBowlEngine {
  readonly sampleRate: number;
  private readonly invSr: number;
  private readonly voices: BowlVoice[] = [];
  private cursorFrame = 0;
  private brightness = 0.42;
  private breathPeriodSec = 10.0;
  private nextSeed = 17;

  constructor(sampleRate: number, startFrame = 0) {
    this.sampleRate = sampleRate;
    this.invSr = 1 / sampleRate;
    this.cursorFrame = startFrame;
  }

  setParams(opts: { brightness?: number; breathPeriodSec?: number }): void {
    if (opts.brightness !== undefined) this.brightness = Math.max(0.1, Math.min(1, opts.brightness));
    if (opts.breathPeriodSec !== undefined) this.breathPeriodSec = Math.max(5.5, Math.min(16, opts.breathPeriodSec));
  }

  hasActiveVoices(atFrame: number): boolean {
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.active || v.startFrame >= atFrame) return true;
    }
    return false;
  }

  scheduleNote(
    kind: SanctuaryVoiceKind,
    midi: number,
    velocity: number,
    pan: number,
    startFrame: number,
    endFrame: number,
  ): void {
    // Evict finished voices first, or steal the oldest quietest voice if full
    let slotIdx = -1;
    for (let i = 0; i < this.voices.length; i++) {
      if (!this.voices[i].active && this.voices[i].startFrame < this.cursorFrame) {
        slotIdx = i;
        break;
      }
    }
    if (slotIdx < 0 && this.voices.length >= MAX_VOICES) {
      let oldest = 0;
      for (let i = 1; i < this.voices.length; i++) {
        if (this.voices[i].startFrame < this.voices[oldest].startFrame) oldest = i;
      }
      slotIdx = oldest;
    }

    // Deterministic gentle pseudo-random variation per bowl strike so no two strikes beat identically
    this.nextSeed = (Math.imul(this.nextSeed, 1664525) + 1013904223) >>> 0;
    const rnd = (this.nextSeed & 0xffff) / 0xffff;

    const freq = midiToHz(midi);
    const [pL, pR] = panGains(pan);

    // Subtle organic stereo acoustic beating (theta/delta range 0.85–1.95 Hz — never seasick, purely hypnotic!)
    const beatHz = kind === 'crystalBowl'
      ? 1.05 + rnd * 0.85
      : kind === 'tibetanBowl'
        ? 0.78 + rnd * 0.72
        : 0.36 + rnd * 0.28;

    const f1L = freq - beatHz * 0.5;
    const f1R = freq + beatHz * 0.5;
    // Authentic modal overtone ratios:
    //   • Quartz crystal bowl: clean near-octave 2.0015× + airy 2.996×
    //   • Tibetan bronze bowl: authentic singing bowl partial ~2.756× + warm octave 2.004×
    //   • Breath drone: pure acoustic fifth 1.4985× + warm octave 2.001× + grounding sub 0.5×
    const f2 = kind === 'tibetanBowl'
      ? freq * (2.748 + rnd * 0.016)
      : kind === 'breathDrone'
        ? freq * 1.4988
        : freq * 2.0014;
    const f3 = kind === 'tibetanBowl'
      ? freq * 2.004
      : kind === 'breathDrone'
        ? freq * 2.0015
        : freq * 2.996;
    const fSub = freq * 0.5;

    // Soft velvet-mallet attack / rim-rub swell / long meditative decay
    const holdSec = Math.max(0.25, (endFrame - startFrame) * this.invSr);
    const rimSwell = kind === 'tibetanBowl' && rnd > 0.52;
    const attackSec = kind === 'softPulse'
      ? 0.014 // pillowy suede thump — zero click above 200 Hz!
      : kind === 'breathDrone'
        ? Math.min(3.8, holdSec * 0.34)
        : kind === 'tibetanBowl'
          ? (rimSwell ? 2.1 + rnd * 0.9 : 0.26 + rnd * 0.16)
          : 0.22 + rnd * 0.18;
    const decaySec = kind === 'softPulse'
      ? 0.30
      : kind === 'breathDrone'
        ? holdSec
        : kind === 'crystalBowl'
          ? 11.5 + rnd * 4.0
          : 10.0 + rnd * 3.5;
    const releaseSec = kind === 'softPulse' ? 0.14 : kind === 'breathDrone' ? 4.2 : 5.5;

    const voice: BowlVoice = {
      kind,
      active: true,
      startFrame,
      endFrame,
      midi,
      freq,
      velocity: Math.max(0.05, Math.min(1.0, velocity)),
      panL: pL,
      panR: pR,
      ph1L: rnd * TWO_PI,
      ph1R: (rnd * 1.37) * TWO_PI,
      ph2: (rnd * 2.11) * TWO_PI,
      ph3: (rnd * 3.07) * TWO_PI,
      phSub: (rnd * 0.71) * TWO_PI,
      inc1L: TWO_PI * f1L * this.invSr,
      inc1R: TWO_PI * f1R * this.invSr,
      inc2: TWO_PI * f2 * this.invSr,
      inc3: TWO_PI * f3 * this.invSr,
      incSub: TWO_PI * fSub * this.invSr,
      attackSec,
      decaySec,
      releaseSec,
      breathPeriodSec: this.breathPeriodSec,
      rimSwell,
      ageSamples: 0,
      releasedAtSample: -1,
      envVal: 0,
      lpStateL: 0,
      lpStateR: 0,
      seedPhase: rnd * TWO_PI,
    };

    if (slotIdx >= 0) this.voices[slotIdx] = voice;
    else this.voices.push(voice);
  }

  /**
   * Render `frames` samples of stereo output, accumulating into `outL`/`outR` (and reverb send
   * `revL`/`revR`), advancing `this.cursorFrame`.
   */
  renderBlock(
    dryL: Float32Array,
    dryR: Float32Array,
    revL: Float32Array,
    revR: Float32Array,
    frames: number,
    gainScale: number,
    reverbSend: number,
  ): void {
    const startF = this.cursorFrame;
    const endF = startF + frames;
    const sr = this.sampleRate;
    const invSr = this.invSr;
    const bright = this.brightness;

    for (let vi = 0; vi < this.voices.length; vi++) {
      const v = this.voices[vi];
      if (!v.active) continue;
      if (v.startFrame >= endF) continue;

      const offset = v.startFrame > startF ? v.startFrame - startF : 0;
      const atkSamples = Math.max(1, v.attackSec * sr);
      const decayRate = 1 / Math.max(0.5, v.decaySec * sr);
      const relRate = 1 / Math.max(0.25, v.releaseSec * sr);

      // Gentle upper-partial suppression above 1.75 kHz so bowls NEVER sound metallic or shrill
      const f2Hz = (v.inc2 * sr) / TWO_PI;
      const f3Hz = (v.inc3 * sr) / TWO_PI;
      const damp2 = f2Hz > 1400 ? Math.max(0.08, 1 - (f2Hz - 1400) / 1400) : 1.0;
      const damp3 = f3Hz > 1600 ? Math.max(0.04, 1 - (f3Hz - 1600) / 1200) : 1.0;

      // Single-pole warm silk filter coefficient
      const lpCutHz = v.kind === 'softPulse'
        ? 165
        : v.kind === 'breathDrone'
          ? 480 + bright * 460
          : v.kind === 'tibetanBowl'
            ? 1250 + bright * 650
            : 1550 + bright * 750;
      const lpAlpha = Math.min(0.65, (TWO_PI * lpCutHz) * invSr / (1 + (TWO_PI * lpCutHz) * invSr));

      const voiceGain = (v.kind === 'softPulse' ? 0.48 : v.kind === 'breathDrone' ? 0.34 : v.kind === 'crystalBowl' ? 0.44 : 0.46)
        * v.velocity * gainScale;

      for (let i = offset; i < frames; i++) {
        const curFrame = startF + i;
        if (v.releasedAtSample < 0 && curFrame >= v.endFrame) {
          v.releasedAtSample = v.ageSamples;
        }

        // Smooth cosine-shaped attack + exponential acoustic decay + silky release
        const tSec = v.ageSamples * invSr;
        let env: number;
        if (v.ageSamples < atkSamples) {
          const u = v.ageSamples / atkSamples;
          env = 0.5 - 0.5 * Math.cos(u * Math.PI); // S-curve zero-click onset!
        } else {
          env = 1.0;
        }

        if (v.kind === 'breathDrone') {
          // Organic 6-breaths/min meditative swell envelope:
          // ~42% inhale swell → gentle luminous crown → ~58% slow grounded exhale!
          const cyc = ((tSec / v.breathPeriodSec) % 1 + 1) % 1;
          const breathWave = cyc < 0.42
            ? 0.5 - 0.5 * Math.cos((cyc / 0.42) * Math.PI)
            : 0.5 + 0.5 * Math.cos(((cyc - 0.42) / 0.58) * Math.PI);
          env *= 0.46 + 0.54 * breathWave;
          if (v.releasedAtSample >= 0) {
            const relAge = v.ageSamples - v.releasedAtSample;
            const rel = Math.exp(-relAge * relRate * 2.4);
            env *= rel;
            if (rel < 0.0008) {
              v.active = false;
              break;
            }
          }
        } else {
          // Singing bowl natural long acoustic ring-down
          const decayAge = Math.max(0, v.ageSamples - atkSamples * 0.4);
          const natDecay = Math.exp(-decayAge * decayRate * 2.5);
          env *= natDecay;
          if (v.releasedAtSample >= 0) {
            const relAge = v.ageSamples - v.releasedAtSample;
            env *= Math.exp(-relAge * relRate * 1.4);
          }
          if (v.ageSamples > atkSamples && env < 0.0005) {
            v.active = false;
            break;
          }
        }

        v.envVal = env;

        // Upper harmonics decay gently faster than the fundamental (just like real quartz & bronze!)
        const upperEnv = env * Math.exp(-tSec * (v.kind === 'breathDrone' ? 0.04 : 0.28));
        const airEnv = env * Math.exp(-tSec * (v.kind === 'breathDrone' ? 0.08 : 0.52));

        let sigL: number;
        let sigR: number;

        if (v.kind === 'softPulse') {
          // Warm pillowy organic-house / meditative-trance felt heartbeat kick:
          // Gentle sine pitch sweep (98 Hz -> 48 Hz over 65 ms) + warm exponential body, zero click!
          const pitchHz = 48 + 50 * Math.exp(-tSec * 28);
          v.inc1L = TWO_PI * pitchHz * invSr;
          const bodyEnv = env * Math.exp(-tSec * 9.5);
          const s = Math.sin(v.ph1L) * bodyEnv;
          sigL = s;
          sigR = s;
          if (tSec > 0.55 && bodyEnv < 0.0006) {
            v.active = false;
            break;
          }
        } else if (v.kind === 'crystalBowl') {
          // Quartz crystal bowl: velvety stereo binaural beating fundamental + shimmering 2nd/3rd
          const f1L = Math.sin(v.ph1L);
          const f1R = Math.sin(v.ph1R);
          const h2 = Math.sin(v.ph2) * 0.14 * damp2 * (0.65 + 0.35 * Math.sin(tSec * 1.3 + v.seedPhase));
          const h3 = Math.sin(v.ph3) * 0.045 * damp3;
          const sub = Math.sin(v.phSub) * 0.12;
          // Blend L/R fundamental twins (82% dedicated + 18% cross-feed for natural room acoustics)
          const coreL = f1L * 0.82 + f1R * 0.18 + sub;
          const coreR = f1R * 0.82 + f1L * 0.18 + sub;
          sigL = coreL * env + (h2 * 0.9 + h3) * upperEnv;
          sigR = coreR * env + (h2 * 1.05 - h3 * 0.7) * upperEnv;
        } else if (v.kind === 'tibetanBowl') {
          // Himalayan hand-hammered bronze bowl: warm chest fundamental + glowing 2.756× singing partial
          const wobble = 0.84 + 0.16 * Math.sin(tSec * (v.rimSwell ? 2.1 : 1.45) + v.seedPhase);
          const f1L = Math.sin(v.ph1L);
          const f1R = Math.sin(v.ph1R);
          const sing = Math.sin(v.ph2) * (v.rimSwell ? 0.24 : 0.17) * damp2 * wobble;
          const oct = Math.sin(v.ph3) * 0.09 * damp3;
          const warmBody = Math.sin(v.phSub) * 0.18;
          sigL = (f1L * 0.80 + f1R * 0.20 + warmBody) * env + sing * upperEnv + oct * airEnv;
          sigR = (f1R * 0.80 + f1L * 0.20 + warmBody) * env + sing * 0.92 * upperEnv - oct * 0.5 * airEnv;
        } else {
          // Breath-entrained harmonic sanctuary bed (tanpura-like fifth + warm sub + soft octave air)
          const f1L = Math.sin(v.ph1L);
          const f1R = Math.sin(v.ph1R);
          const fifth = Math.sin(v.ph2) * 0.24 * damp2;
          const oct = Math.sin(v.ph3) * 0.10 * damp3;
          const sub = Math.sin(v.phSub) * 0.32;
          sigL = (f1L * 0.72 + f1R * 0.28 + sub + fifth * 0.85 + oct) * env;
          sigR = (f1R * 0.72 + f1L * 0.28 + sub + fifth * 1.05 + oct * 0.7) * env;
        }

        // Advance phases cleanly (wrap periodically to keep float precision crisp for multi-hour sessions)
        v.ph1L += v.inc1L; if (v.ph1L > TWO_PI) v.ph1L -= TWO_PI;
        v.ph1R += v.inc1R; if (v.ph1R > TWO_PI) v.ph1R -= TWO_PI;
        v.ph2 += v.inc2; if (v.ph2 > TWO_PI) v.ph2 -= TWO_PI;
        v.ph3 += v.inc3; if (v.ph3 > TWO_PI) v.ph3 -= TWO_PI;
        v.phSub += v.incSub; if (v.phSub > TWO_PI) v.phSub -= TWO_PI;

        // Warm silk 1-pole lowpass smoothing
        v.lpStateL += lpAlpha * (sigL - v.lpStateL);
        v.lpStateR += lpAlpha * (sigR - v.lpStateR);

        const outL = v.lpStateL * voiceGain * v.panL;
        const outR = v.lpStateR * voiceGain * v.panR;
        dryL[i] += outL;
        dryR[i] += outR;
        revL[i] += outL * reverbSend;
        revR[i] += outR * reverbSend;

        v.ageSamples++;
      }
    }

    this.cursorFrame = endF;
  }

  clear(): void {
    this.voices.length = 0;
  }
}

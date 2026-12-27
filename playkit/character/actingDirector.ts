/**
 * actingDirector.ts — Real-Time MetaHuman Acting & Emotional Performance Engine.
 *
 * Elevates `playkit/character/emotionEngine.ts` into a stateful, cinema-grade real-time acting
 * director designed to run smoothly at 60–120 FPS in-game and at maximum fidelity in cutscenes:
 *
 *   1. Continuous 3D VAD Momentum — critically-damped emotional inertia (no robotic snapping)
 *   2. Subtext & Emotional Suppression — polite social masking (e.g. non-Duchenne smile hiding
 *      anger or grief) with authentic involuntary `< 180 ms` micro-expression leakage bursts
 *   3. Natural Bilateral Facial Asymmetry — human hemispheric dominance bias complementing
 *      `FaceMuscles` (`playkit/head/faceMuscles.ts`) temporal onset/release dynamics
 *   4. Autonomic Pupillary Dilation (`0.74..1.38`) — driven by arousal, awe, fear, warmth, and
 *      micro-expression adrenaline spikes (wires straight into `eyeMaterial.ts` `uPupilScale`)
 *   5. Social Gaze Behavior State Machine — `camera_lock`, `conversational` (natural 65% lock /
 *      35% cognitive gaze aversion), `thoughtful_avert`, `dominant_hold`, `guarded_dart`
 *   6. Pre-Phonation Breath Intake — realistic chest/nostril/jaw anticipation right before speech
 *   7. 6 Curated Dramatic Acting Reels (`DRAMATIC_ACTING_SCENES`) with beat-level subtext,
 *      suppression, gaze shifts, and pre-phonation breaths
 */

import {
  EMOTION_PRESETS,
  blendEmotions,
  type EmotionId,
  type EmotionVad,
  type EmotionWeight,
  type EmotionalAudioProsody,
  type BodyActingPose,
} from './emotionEngine';

export type GazeBehavior =
  | 'camera_lock'
  | 'conversational'
  | 'thoughtful_avert'
  | 'dominant_hold'
  | 'guarded_dart';

export interface GazeBehaviorInfo {
  id: GazeBehavior;
  label: string;
  desc: string;
}

export const GAZE_BEHAVIORS: readonly GazeBehaviorInfo[] = [
  { id: 'camera_lock', label: 'Camera Lock', desc: 'Broadcast anchor direct-to-lens steady focus' },
  { id: 'conversational', label: 'Conversational', desc: '65% eye lock + natural thoughtful aversions' },
  { id: 'thoughtful_avert', label: 'Thoughtful', desc: 'Reflective upper-lateral look-aways & returns' },
  { id: 'dominant_hold', label: 'Dominant Hold', desc: 'Unblinking steady gaze with low blink rate' },
  { id: 'guarded_dart', label: 'Guarded / Alert', desc: 'Quick peripheral glances & heightened vigilance' },
];

export interface DramaticActingBeat {
  timeSec: number;
  surface: EmotionId;
  subtext?: EmotionId | null;
  suppression?: number;
  intensity?: number;
  gaze?: GazeBehavior;
  triggerMicro?: boolean;
  preBreath?: boolean;
  cue: string;
}

export interface DramaticActingScene {
  id: string;
  name: string;
  shortDesc: string;
  durationSec: number;
  loop: boolean;
  beats: DramaticActingBeat[];
}

export const DRAMATIC_ACTING_SCENES: readonly DramaticActingScene[] = [
  {
    id: 'broadcast_live',
    name: 'Apex Live Broadcast',
    shortDesc: 'Poised anchor → sudden overtake awe → radiant joy → steady sign-off',
    durationSec: 10.0,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'confident', subtext: 'focused_determined', suppression: 0.15, intensity: 0.95, gaze: 'camera_lock', preBreath: true, cue: 'Opening on-air poise & lens lock' },
      { timeSec: 2.5, surface: 'surprised_awe', subtext: 'urgent_tense', suppression: 0.10, intensity: 1.10, gaze: 'camera_lock', triggerMicro: true, cue: 'Last-corner overtake shock!' },
      { timeSec: 5.2, surface: 'joyful', subtext: 'confident', suppression: 0.0, intensity: 1.05, gaze: 'conversational', cue: 'Checkered-flag celebratory smile' },
      { timeSec: 7.8, surface: 'confident', subtext: 'warm_empathy', suppression: 0.20, intensity: 0.92, gaze: 'camera_lock', cue: 'Composed anchor sign-off' },
    ],
  },
  {
    id: 'suppressed_fury',
    name: 'Polite Mask (Suppressed Fury)',
    shortDesc: 'Controlled polite smile masking fierce anger with <180ms micro-expression leaks',
    durationSec: 9.2,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'confident', subtext: 'angry_intense', suppression: 0.84, intensity: 1.0, gaze: 'dominant_hold', cue: 'Tight polite composure hiding anger' },
      { timeSec: 2.4, surface: 'warm_empathy', subtext: 'angry_intense', suppression: 0.78, intensity: 1.05, gaze: 'dominant_hold', triggerMicro: true, cue: 'Forced smile — involuntary brow/sneer micro-flash!' },
      { timeSec: 5.0, surface: 'focused_determined', subtext: 'angry_intense', suppression: 0.45, intensity: 1.12, gaze: 'dominant_hold', preBreath: true, cue: 'Mask cracking under pressure' },
      { timeSec: 7.2, surface: 'angry_intense', subtext: 'urgent_tense', suppression: 0.12, intensity: 1.08, gaze: 'dominant_hold', cue: 'Sharp controlled confrontation' },
    ],
  },
  {
    id: 'vulnerable_confession',
    name: 'Vulnerable Confession',
    shortDesc: 'Guarded hesitation → pre-breath honesty → emotional dip → quiet resolve',
    durationSec: 10.5,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'neutral', subtext: 'vulnerable_sad', suppression: 0.72, intensity: 0.90, gaze: 'thoughtful_avert', preBreath: true, cue: 'Holding back emotion — looking away' },
      { timeSec: 2.8, surface: 'vulnerable_sad', subtext: 'warm_empathy', suppression: 0.25, intensity: 1.05, gaze: 'thoughtful_avert', triggerMicro: true, cue: 'Quiet confession & inner-brow lift' },
      { timeSec: 6.0, surface: 'warm_empathy', subtext: 'vulnerable_sad', suppression: 0.35, intensity: 0.96, gaze: 'conversational', cue: 'Reaching out with fragile warmth' },
      { timeSec: 8.2, surface: 'focused_determined', subtext: 'confident', suppression: 0.20, intensity: 0.94, gaze: 'camera_lock', preBreath: true, cue: 'Steeling breath & quiet resolve' },
    ],
  },
  {
    id: 'tactical_command',
    name: 'Hero Tactical Command',
    shortDesc: 'Scanning threats → urgent callout → commanding battle directive',
    durationSec: 8.6,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'focused_determined', subtext: 'urgent_tense', suppression: 0.30, intensity: 0.98, gaze: 'guarded_dart', cue: 'Reading perimeter movement' },
      { timeSec: 2.2, surface: 'urgent_tense', subtext: 'focused_determined', suppression: 0.10, intensity: 1.12, gaze: 'guarded_dart', preBreath: true, triggerMicro: true, cue: 'Incoming flank alert!' },
      { timeSec: 4.8, surface: 'angry_intense', subtext: 'confident', suppression: 0.15, intensity: 1.10, gaze: 'dominant_hold', cue: 'Decisive squad command' },
      { timeSec: 6.8, surface: 'confident', subtext: 'focused_determined', suppression: 0.20, intensity: 0.96, gaze: 'dominant_hold', cue: 'Steadfast leadership lock' },
    ],
  },
  {
    id: 'playful_banter',
    name: 'Wry Banter & Spark',
    shortDesc: 'Asymmetric smirk → teasing double-take → genuine Duchenne laugh',
    durationSec: 8.0,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'playful_amused', subtext: 'confident', suppression: 0.20, intensity: 0.96, gaze: 'conversational', cue: 'Sly asymmetric smirk & tilted brow' },
      { timeSec: 2.2, surface: 'surprised_awe', subtext: 'playful_amused', suppression: 0.15, intensity: 0.95, gaze: 'conversational', triggerMicro: true, cue: 'Playful double-take' },
      { timeSec: 4.4, surface: 'joyful', subtext: 'playful_amused', suppression: 0.0, intensity: 1.04, gaze: 'conversational', preBreath: true, cue: 'Warm genuine Duchenne laugh' },
      { timeSec: 6.4, surface: 'confident', subtext: 'playful_amused', suppression: 0.30, intensity: 0.94, gaze: 'camera_lock', cue: 'Knowing calm recovery' },
    ],
  },
  {
    id: 'awe_discovery',
    name: 'Moment of Awe',
    shortDesc: 'Quiet curiosity → dilated-pupil wonder → warm breathless amazement',
    durationSec: 8.8,
    loop: true,
    beats: [
      { timeSec: 0.0, surface: 'neutral', subtext: 'focused_determined', suppression: 0.10, intensity: 0.85, gaze: 'thoughtful_avert', cue: 'Noticing something unexpected' },
      { timeSec: 2.2, surface: 'surprised_awe', subtext: 'joyful', suppression: 0.0, intensity: 1.15, gaze: 'camera_lock', preBreath: true, triggerMicro: true, cue: 'Breathless wonder & pupil dilation' },
      { timeSec: 5.2, surface: 'warm_empathy', subtext: 'surprised_awe', suppression: 0.05, intensity: 1.0, gaze: 'conversational', cue: 'Soft reverent smile' },
      { timeSec: 7.2, surface: 'joyful', subtext: 'warm_empathy', suppression: 0.0, intensity: 0.95, gaze: 'camera_lock', cue: 'Radiant realization' },
    ],
  },
];

export interface ActingDirectorConfig {
  surfaceEmotion: EmotionId;
  subtextEmotion: EmotionId | null;
  /** `0` = open blend, `0.5..0.95` = controlled social mask with involuntary <180ms leakage. */
  suppression: number;
  intensity: number;
  gazeBehavior: GazeBehavior;
  /** Hemispheric facial dominance asymmetry (`-0.25..+0.25`, default `+0.075`). */
  asymmetryBias: number;
  /** Emotional momentum responsiveness in Hz (`2..12`, default `5.5`). */
  emotionalResponsiveness: number;
  /** Enable periodic involuntary micro-expressions when suppressing subtext. */
  autoMicroExpressions: boolean;
}

export interface ActingStepOptions {
  /** Live acoustic speech envelope (`0..1`). */
  voiceEnergy?: number;
  /** Gate micro-expressions from `CharacterQualityGovernor` (skip on distant crowd). */
  allowMicroExpressions?: boolean;
  /** Gate pupillary dilation updates from `CharacterQualityGovernor`. */
  allowPupilDilation?: boolean;
}

export interface ActingDirectorFrame {
  timeSec: number;
  dominantEmotion: EmotionId;
  subtextEmotion: EmotionId | null;
  suppression: number;
  vad: EmotionVad;
  arkit: Record<string, number>;
  headPose: { yaw: number; pitch: number; roll: number };
  gazeOffset: { yaw: number; pitch: number };
  /** Autonomic pupil radius scale (`0.74..1.38`, `1.0` neutral). */
  pupilScale: number;
  blinkRateHz: number;
  microLeakActive: boolean;
  microLeakIntensity: number;
  microLeakEmotion: EmotionId | null;
  preBreathAmount: number;
  flushBias: number;
  sweatBias: number;
  bodyActing: BodyActingPose;
  audioProsody: EmotionalAudioProsody;
  activeCue: string;
  activeSceneId: string | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function expApproach(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

/** Upper-face involuntary leakage channels that betray suppressed emotions first (Ekman FACS). */
const UPPER_FACE_LEAK_CHANNELS = new Set([
  'browInnerUp',
  'browDownLeft',
  'browDownRight',
  'browOuterUpLeft',
  'browOuterUpRight',
  'eyeWideLeft',
  'eyeWideRight',
  'eyeSquintLeft',
  'eyeSquintRight',
  'noseSneerLeft',
  'noseSneerRight',
  'mouthPressLeft',
  'mouthPressRight',
]);

/** Asymmetric L/R channel pairs for organic human hemispheric expressiveness. */
const ASYMMETRIC_PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ['mouthSmileLeft', 'mouthSmileRight', 0.14],
  ['browOuterUpLeft', 'browOuterUpRight', 0.16],
  ['cheekSquintLeft', 'cheekSquintRight', 0.10],
  ['mouthFrownLeft', 'mouthFrownRight', 0.12],
  ['noseSneerLeft', 'noseSneerRight', 0.18],
  ['browDownLeft', 'browDownRight', 0.08],
];

export class MetaHumanActingDirector {
  config: ActingDirectorConfig = {
    surfaceEmotion: 'confident',
    subtextEmotion: null,
    suppression: 0.0,
    intensity: 1.0,
    gazeBehavior: 'conversational',
    asymmetryBias: 0.075,
    emotionalResponsiveness: 5.5,
    autoMicroExpressions: true,
  };

  private clockSec = 0;
  private activeScene: DramaticActingScene | null = null;
  private sceneTimeSec = 0;
  private lastSceneBeatIdx = -1;

  // Smoothed continuous emotional momentum state
  private curVad: EmotionVad = { valence: 0.45, arousal: 0.42, dominance: 0.80 };
  private smoothedArkit: Record<string, number> = {};
  private smoothedHead = { yaw: 0, pitch: 0, roll: 0 };
  private curGaze = { yaw: 0, pitch: 0 };
  private targetGaze = { yaw: 0, pitch: 0 };
  private nextGazeShiftSec = 1.6;
  private gazeAverted = false;
  private curPupilScale = 1.0;

  // Involuntary micro-expression pulse state (< 180 ms flashes)
  private microEmotion: EmotionId | null = null;
  private microRemainingSec = 0;
  private microTotalSec = 0.16;
  private microStrength = 0.85;
  private nextAutoMicroSec = 2.6;

  // Pre-phonation breath anticipation pulse
  private preBreathRemainingSec = 0;
  private preBreathTotalSec = 0.30;
  private prevVoiceEnergy = 0;

  // Deterministic lightweight PRNG so tests and replays stay clean
  private rngState = 0x5f3759df;
  private rand(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 10000) / 10000;
  }

  setTarget(partial: Partial<ActingDirectorConfig>): void {
    Object.assign(this.config, partial);
    this.config.suppression = clamp(this.config.suppression, 0, 1);
    this.config.intensity = clamp(this.config.intensity, 0.1, 1.4);
    this.config.asymmetryBias = clamp(this.config.asymmetryBias, -0.25, 0.25);
  }

  startScene(sceneId: string): DramaticActingScene | null {
    const found = DRAMATIC_ACTING_SCENES.find((s) => s.id === sceneId) ?? null;
    this.activeScene = found;
    this.sceneTimeSec = 0;
    this.lastSceneBeatIdx = -1;
    if (found && found.beats.length) {
      this.applyBeatDirective(found.beats[0]);
      this.lastSceneBeatIdx = 0;
    }
    return found;
  }

  stopScene(): void {
    this.activeScene = null;
    this.lastSceneBeatIdx = -1;
  }

  getActiveSceneId(): string | null {
    return this.activeScene?.id ?? null;
  }

  /**
   * Fire an authentic involuntary micro-expression pulse (`100–200 ms`, default `160 ms`).
   * Defaults to the hidden `subtextEmotion` if active, otherwise contrasts the current surface emotion.
   */
  triggerMicroExpression(emotion?: EmotionId, durationSec = 0.16, strength = 0.88): void {
    const fallback: EmotionId =
      this.config.subtextEmotion
      ?? (this.config.surfaceEmotion === 'angry_intense' ? 'urgent_tense'
        : this.config.surfaceEmotion === 'vulnerable_sad' ? 'angry_intense'
          : 'surprised_awe');
    this.microEmotion = emotion ?? fallback;
    this.microTotalSec = clamp(durationSec, 0.09, 0.22);
    this.microRemainingSec = this.microTotalSec;
    this.microStrength = clamp(strength, 0.25, 1.0);
  }

  /** Trigger a brief realistic pre-phonation inhale anticipation (`260–340 ms`) before a spoken line. */
  triggerPrePhonationBreath(durationSec = 0.30): void {
    this.preBreathTotalSec = clamp(durationSec, 0.18, 0.45);
    this.preBreathRemainingSec = this.preBreathTotalSec;
  }

  private applyBeatDirective(beat: DramaticActingBeat): void {
    this.config.surfaceEmotion = beat.surface;
    this.config.subtextEmotion = beat.subtext ?? null;
    if (beat.suppression !== undefined) this.config.suppression = clamp(beat.suppression, 0, 1);
    if (beat.intensity !== undefined) this.config.intensity = clamp(beat.intensity, 0.1, 1.4);
    if (beat.gaze) this.config.gazeBehavior = beat.gaze;
    if (beat.preBreath) this.triggerPrePhonationBreath(0.30);
    if (beat.triggerMicro) {
      this.triggerMicroExpression(beat.subtext ?? beat.surface, 0.165, 0.90);
    }
  }

  private stepGaze(dt: number, voiceEnergy: number, arousal: number): void {
    this.nextGazeShiftSec -= dt;
    const mode = this.config.gazeBehavior;

    if (this.nextGazeShiftSec <= 0) {
      if (mode === 'camera_lock') {
        this.gazeAverted = false;
        this.targetGaze.yaw = (this.rand() - 0.5) * 0.035;
        this.targetGaze.pitch = (this.rand() - 0.5) * 0.024;
        this.nextGazeShiftSec = 1.4 + this.rand() * 1.8;
      } else if (mode === 'dominant_hold') {
        this.gazeAverted = false;
        this.targetGaze.yaw = (this.rand() - 0.5) * 0.018;
        this.targetGaze.pitch = -0.02 + (this.rand() - 0.5) * 0.014;
        this.nextGazeShiftSec = 2.4 + this.rand() * 2.2;
      } else if (mode === 'conversational') {
        // Real human conversation: ~65% eye lock, ~35% brief upper-lateral cognitive aversions while thinking/speaking
        const avertProb = voiceEnergy > 0.15 ? 0.42 : 0.28;
        this.gazeAverted = !this.gazeAverted && this.rand() < avertProb;
        if (this.gazeAverted) {
          const dir = this.rand() < 0.5 ? -1 : 1;
          this.targetGaze.yaw = dir * (0.14 + this.rand() * 0.14);
          this.targetGaze.pitch = 0.04 + this.rand() * 0.09;
          this.nextGazeShiftSec = 0.65 + this.rand() * 0.85;
        } else {
          this.targetGaze.yaw = (this.rand() - 0.5) * 0.04;
          this.targetGaze.pitch = (this.rand() - 0.5) * 0.025;
          this.nextGazeShiftSec = 1.6 + this.rand() * 2.0;
        }
      } else if (mode === 'thoughtful_avert') {
        this.gazeAverted = this.rand() < 0.72;
        if (this.gazeAverted) {
          const dir = this.rand() < 0.5 ? -1 : 1;
          this.targetGaze.yaw = dir * (0.18 + this.rand() * 0.16);
          this.targetGaze.pitch = -0.05 + this.rand() * 0.18;
          this.nextGazeShiftSec = 1.3 + this.rand() * 1.6;
        } else {
          this.targetGaze.yaw = (this.rand() - 0.5) * 0.05;
          this.targetGaze.pitch = 0.01;
          this.nextGazeShiftSec = 0.9 + this.rand() * 1.0;
        }
      } else {
        // guarded_dart: rapid peripheral checks modulated by arousal
        const dir = this.rand() < 0.5 ? -1 : 1;
        this.gazeAverted = this.rand() < 0.65;
        this.targetGaze.yaw = this.gazeAverted ? dir * (0.18 + this.rand() * 0.20) : 0;
        this.targetGaze.pitch = (this.rand() - 0.5) * 0.08;
        this.nextGazeShiftSec = Math.max(0.32, (0.95 - arousal * 0.45) + this.rand() * 0.65);
      }
    }

    // Saccadic eye movement speed (fast ~18 Hz)
    this.curGaze.yaw = expApproach(this.curGaze.yaw, this.targetGaze.yaw, 16, dt);
    this.curGaze.pitch = expApproach(this.curGaze.pitch, this.targetGaze.pitch, 16, dt);
  }

  step(dtRaw: number, opts: ActingStepOptions = {}): ActingDirectorFrame {
    const dt = clamp(Number.isFinite(dtRaw) ? dtRaw : 1 / 60, 1 / 240, 0.1);
    this.clockSec += dt;
    const voiceEnergy = clamp(opts.voiceEnergy ?? 0, 0, 1);
    const allowMicro = opts.allowMicroExpressions ?? true;
    const allowPupil = opts.allowPupilDilation ?? true;

    // Auto pre-phonation breath when speech onset rises cleanly from silence
    if (this.prevVoiceEnergy < 0.04 && voiceEnergy >= 0.14 && this.preBreathRemainingSec <= 0) {
      this.triggerPrePhonationBreath(0.24);
    }
    this.prevVoiceEnergy = voiceEnergy;

    // 1. Advance active dramatic scene reel if running
    let activeCue = `${EMOTION_PRESETS[this.config.surfaceEmotion].label}${
      this.config.subtextEmotion
        ? ` (subtext: ${EMOTION_PRESETS[this.config.subtextEmotion].label} · ${Math.round(this.config.suppression * 100)}% masked)`
        : ''
    }`;
    if (this.activeScene && this.activeScene.beats.length) {
      this.sceneTimeSec += dt;
      const dur = Math.max(0.5, this.activeScene.durationSec);
      if (this.activeScene.loop) {
        this.sceneTimeSec = ((this.sceneTimeSec % dur) + dur) % dur;
      } else {
        this.sceneTimeSec = Math.min(dur, this.sceneTimeSec);
      }
      let idx = 0;
      for (let i = 0; i < this.activeScene.beats.length; i++) {
        if (this.activeScene.beats[i].timeSec <= this.sceneTimeSec) idx = i;
      }
      if (idx !== this.lastSceneBeatIdx) {
        this.lastSceneBeatIdx = idx;
        this.applyBeatDirective(this.activeScene.beats[idx]);
      }
      activeCue = this.activeScene.beats[idx].cue;
    }

    // 2. Compose surface + subtext weights with authentic emotional suppression masking
    const sup = clamp(this.config.suppression, 0, 1);
    const sub = this.config.subtextEmotion && this.config.subtextEmotion !== this.config.surfaceEmotion
      ? this.config.subtextEmotion
      : null;

    const weights: EmotionWeight[] = sub
      ? [
          { emotion: this.config.surfaceEmotion, weight: 0.62 + sup * 0.30 },
          { emotion: sub, weight: (1 - sup) * 0.55 + 0.08 },
        ]
      : [{ emotion: this.config.surfaceEmotion, weight: 1 }];

    const baseFrame = blendEmotions(weights, {
      timeSec: this.clockSec,
      intensity: this.config.intensity,
      voiceEnergy,
      cue: activeCue,
    });

    const targetCh: Record<string, number> = { ...baseFrame.faceChannels };

    // 2b. Emotional suppression masking signature:
    // High suppression trims genuine Duchenne orbicularis (eye/cheek squint) on a polite smile
    // while keeping subtle suppressed lip press & tension underneath!
    if (sub && sup > 0.35) {
      const maskAmt = (sup - 0.35) / 0.65;
      const subArch = EMOTION_PRESETS[sub];
      if ((targetCh.mouthSmileLeft ?? 0) > 0.25 && subArch.vad.valence < 0) {
        targetCh.cheekSquintLeft = (targetCh.cheekSquintLeft ?? 0) * (1 - 0.62 * maskAmt);
        targetCh.cheekSquintRight = (targetCh.cheekSquintRight ?? 0) * (1 - 0.62 * maskAmt);
        targetCh.mouthPressLeft = clamp((targetCh.mouthPressLeft ?? 0) + 0.24 * maskAmt, 0, 1);
        targetCh.mouthPressRight = clamp((targetCh.mouthPressRight ?? 0) + 0.24 * maskAmt, 0, 1);
      }
      // Subtle continuous subtext leakage into upper face / tension channels
      for (const [k, v] of Object.entries(subArch.arkit)) {
        if (UPPER_FACE_LEAK_CHANNELS.has(k)) {
          targetCh[k] = clamp((targetCh[k] ?? 0) + v * 0.14 * (1 - maskAmt * 0.45), 0, 1);
        }
      }
    }

    // 3. Involuntary < 180 ms micro-expression leakage bursts
    if (allowMicro && this.config.autoMicroExpressions && sub && sup >= 0.40 && this.microRemainingSec <= 0) {
      this.nextAutoMicroSec -= dt;
      if (this.nextAutoMicroSec <= 0) {
        this.triggerMicroExpression(sub, 0.14 + this.rand() * 0.04, 0.68 + sup * 0.28);
        this.nextAutoMicroSec = 2.4 + this.rand() * 2.8;
      }
    }

    let microEnv = 0;
    let microActive = false;
    let microEm: EmotionId | null = null;
    if (allowMicro && this.microRemainingSec > 0 && this.microEmotion) {
      this.microRemainingSec = Math.max(0, this.microRemainingSec - dt);
      const u = 1 - this.microRemainingSec / Math.max(0.01, this.microTotalSec);
      // Fast physiological flash envelope: rapid attack (0..0.32), crisp peak, swift conscious re-suppression
      microEnv = (u < 0.32 ? u / 0.32 : (1 - u) / 0.68) * this.microStrength;
      microActive = microEnv > 0.04;
      microEm = this.microEmotion;
      const mArch = EMOTION_PRESETS[this.microEmotion];
      if (mArch && microActive) {
        for (const [k, v] of Object.entries(mArch.arkit)) {
          const boost = UPPER_FACE_LEAK_CHANNELS.has(k) ? 0.92 : 0.45;
          targetCh[k] = clamp(Math.max(targetCh[k] ?? 0, v * microEnv * boost), 0, 1);
        }
      }
    }

    // 4. Pre-phonation breath intake anticipation
    let preBreathAmt = 0;
    if (this.preBreathRemainingSec > 0) {
      this.preBreathRemainingSec = Math.max(0, this.preBreathRemainingSec - dt);
      const u = 1 - this.preBreathRemainingSec / Math.max(0.01, this.preBreathTotalSec);
      preBreathAmt = Math.sin(u * Math.PI);
      targetCh.jawOpen = clamp(Math.max(targetCh.jawOpen ?? 0, preBreathAmt * 0.09), 0, 1);
      targetCh.browInnerUp = clamp((targetCh.browInnerUp ?? 0) + preBreathAmt * 0.08, 0, 1);
    }

    // 5. Natural bilateral asymmetry (individual hemispheric expression bias)
    const asym = this.config.asymmetryBias;
    if (Math.abs(asym) > 0.005) {
      for (const [leftK, rightK, scale] of ASYMMETRIC_PAIRS) {
        const l = targetCh[leftK] ?? 0;
        const r = targetCh[rightK] ?? 0;
        if (l > 0.02 || r > 0.02) {
          const delta = asym * scale * 4.0;
          targetCh[leftK] = clamp(l * (1 + delta), 0, 1);
          targetCh[rightK] = clamp(r * (1 - delta), 0, 1);
        }
      }
    }

    // 6. Smooth emotional momentum (VAD + ARKit channels + head pose)
    // Micro-expression spikes bypass slow smoothing so they stay authentically crisp (< 180 ms)!
    const rate = microActive ? 28.0 : clamp(this.config.emotionalResponsiveness, 2.0, 14.0);
    const targetVad = sub && sup > 0.35
      ? {
          valence: baseFrame.vad.valence * 0.7 + EMOTION_PRESETS[sub].vad.valence * 0.3,
          arousal: Math.max(baseFrame.vad.arousal, EMOTION_PRESETS[sub].vad.arousal * (0.65 + sup * 0.35)),
          dominance: baseFrame.vad.dominance,
        }
      : baseFrame.vad;

    this.curVad.valence = expApproach(this.curVad.valence, targetVad.valence, rate * 0.7, dt);
    this.curVad.arousal = expApproach(this.curVad.arousal, targetVad.arousal, rate * 0.75, dt);
    this.curVad.dominance = expApproach(this.curVad.dominance, targetVad.dominance, rate * 0.7, dt);

    const outArkit: Record<string, number> = {};
    const allKeys = new Set([...Object.keys(this.smoothedArkit), ...Object.keys(targetCh)]);
    for (const k of allKeys) {
      const tgt = clamp(targetCh[k] ?? 0, 0, 1);
      const prev = this.smoothedArkit[k] ?? 0;
      const next = expApproach(prev, tgt, rate, dt);
      if (next > 0.002) {
        this.smoothedArkit[k] = next;
        outArkit[k] = next;
      } else {
        delete this.smoothedArkit[k];
      }
    }

    // 7. Social Gaze state machine & head-eye coupling
    this.stepGaze(dt, voiceEnergy, this.curVad.arousal);
    const headPitchBoost = -preBreathAmt * 0.032;
    this.smoothedHead.yaw = expApproach(this.smoothedHead.yaw, baseFrame.headPose.yaw + this.curGaze.yaw * 0.28, 4.5, dt);
    this.smoothedHead.pitch = expApproach(this.smoothedHead.pitch, baseFrame.headPose.pitch + headPitchBoost + this.curGaze.pitch * 0.22, 4.5, dt);
    this.smoothedHead.roll = expApproach(this.smoothedHead.roll, baseFrame.headPose.roll, 4.5, dt);

    // 8. Autonomic pupillary dilation (0.74 constricted .. 1.38 dilated)
    // Dilates with high arousal, awe/surprise, fear, positive warmth, and micro-expression adrenaline spikes!
    if (allowPupil) {
      const aweBoost = this.config.surfaceEmotion === 'surprised_awe' ? 0.20 : 0;
      const warmBoost = Math.max(0, this.curVad.valence) * 0.10;
      const threatBoost = this.curVad.valence < -0.45 && this.curVad.arousal > 0.7 ? 0.14 : 0;
      const arousalTerm = (this.curVad.arousal - 0.35) * 0.34;
      const microSpike = microActive ? microEnv * 0.12 : 0;
      const targetPupil = clamp(1.0 + arousalTerm + aweBoost + warmBoost + threatBoost + microSpike, 0.74, 1.38);
      // Human pupillary response latency (~300-450 ms time constant -> ~3.2 Hz exponential)
      this.curPupilScale = expApproach(this.curPupilScale, targetPupil, 3.4, dt);
    }

    // 9. Autonomic capillary blush/pallor & adrenaline sweat bias
    const flushBias = clamp(
      (this.config.surfaceEmotion === 'angry_intense' || sub === 'angry_intense' ? 0.55 : 0)
        + (this.config.surfaceEmotion === 'joyful' || this.config.surfaceEmotion === 'playful_amused' ? 0.22 : 0)
        + (this.config.surfaceEmotion === 'vulnerable_sad' ? -0.32 : 0)
        + (sup > 0.55 && sub ? 0.18 * sup : 0),
      -1,
      1,
    );
    const sweatBias = clamp(Math.max(0, this.curVad.arousal - 0.55) * 0.85 + (sup > 0.6 && sub ? 0.16 : 0), 0, 1);

    // Dominant gaze suppresses blink frequency; guarded/anxious raises it
    const gazeBlinkScale =
      this.config.gazeBehavior === 'dominant_hold' ? 0.62
        : this.config.gazeBehavior === 'guarded_dart' ? 1.38 : 1.0;

    return {
      timeSec: this.clockSec,
      dominantEmotion: baseFrame.dominantEmotion,
      subtextEmotion: sub,
      suppression: sup,
      vad: {
        valence: Math.round(this.curVad.valence * 100) / 100,
        arousal: Math.round(this.curVad.arousal * 100) / 100,
        dominance: Math.round(this.curVad.dominance * 100) / 100,
      },
      arkit: outArkit,
      headPose: { ...this.smoothedHead },
      gazeOffset: { ...this.curGaze },
      pupilScale: Math.round(this.curPupilScale * 1000) / 1000,
      blinkRateHz: Math.round(baseFrame.blinkRateHz * gazeBlinkScale * 100) / 100,
      microLeakActive: microActive,
      microLeakIntensity: Math.round(microEnv * 100) / 100,
      microLeakEmotion: microActive ? microEm : null,
      preBreathAmount: Math.round(preBreathAmt * 100) / 100,
      flushBias: Math.round(flushBias * 100) / 100,
      sweatBias: Math.round(sweatBias * 100) / 100,
      bodyActing: {
        ...baseFrame.bodyActing,
        breathDepth: clamp(baseFrame.bodyActing.breathDepth + preBreathAmt * 0.28, 0.2, 1),
        shoulderTension: clamp(baseFrame.bodyActing.shoulderTension + (sub && sup > 0.4 ? sup * 0.28 : 0), 0, 1),
      },
      audioProsody: baseFrame.audioProsody,
      activeCue,
      activeSceneId: this.activeScene?.id ?? null,
    };
  }
}

/**
 * emotionEngine.ts — Plajah Emotional Performance Engine.
 *
 * A universal, zero-DOM, composable acting & emotional performance synthesizer shared across Character Rigger,
 * Apex Motorsport broadcast anchors, Era Clash 3D cinematics, Fabula 2D/3D, and VTuber / Live Duplex voice.
 *
 * Given an emotion blend (or multi-beat `PerformanceTimeline`) plus live voice energy, it outputs synchronized:
 *   1. `faceChannels`   — ARKit 52 blendshapes with FACS action-unit coupling, living micro-expressions,
 *                         natural asymmetry, and arousal-modulated blink cadence.
 *   2. `headPose`       — Expressive head yaw / pitch / roll acting posture and speech-accent nods.
 *   3. `bodyActing`     — Breathing rate/depth, shoulder tension, torso lean, and upper-body gesture style
 *                         ready for `ContractPoser.blendUpperBody(...)`.
 *   4. `audioProsody`   — Synchronized vocal delivery parameters (pitch shift, speaking rate, breathiness,
 *                         warmth, energy gain, pause cadence, TTS/voice-clone style directive) so audio
 *                         synthesis and voice cloning always match the character's emotional performance.
 */

export type EmotionId =
  | 'neutral'
  | 'confident'
  | 'joyful'
  | 'warm_empathy'
  | 'focused_determined'
  | 'urgent_tense'
  | 'vulnerable_sad'
  | 'surprised_awe'
  | 'playful_amused'
  | 'angry_intense';

export type ActingGestureStyle =
  | 'calm_poised'
  | 'open_expansive'
  | 'emphatic_drive'
  | 'guarded_inward'
  | 'playful_rhythmic'
  | 'sharp_command';

export interface EmotionVad {
  /** -1 (unpleasant/distressed) .. +1 (warm/joyful) */
  valence: number;
  /** 0 (calm/still) .. 1 (high energy/activated) */
  arousal: number;
  /** 0 (vulnerable/yielding) .. 1 (assured/commanding) */
  dominance: number;
}

export interface EmotionalAudioProsody {
  /** Semitone shift relative to speaker baseline (-4..+4). */
  pitchShiftSemitones: number;
  /** Speaking rate multiplier (0.75..1.30). */
  speakingRate: number;
  /** Vocal amplitude / projection gain (0.70..1.35). */
  energyGain: number;
  /** Vocal fold breathiness / softness (0..1). */
  breathiness: number;
  /** Low-mid resonance / tonal warmth (0..1). */
  warmth: number;
  /** Mean inter-clause pause duration in ms (120..560). */
  pauseCadenceMs: number;
  /** Emotion exaggeration factor for Chatterbox / Qwen3-TTS / Audio2Face (0..1). */
  emotionExaggeration: number;
  /** Natural-language delivery prompt for zero-shot voice cloning / TTS style conditioning. */
  stylePrompt: string;
}

export interface BodyActingPose {
  breathRateHz: number;
  breathDepth: number;
  shoulderTension: number;
  leanForwardRad: number;
  gestureStyle: ActingGestureStyle;
  gestureIntensity: number;
}

export interface EmotionArchetype {
  id: EmotionId;
  label: string;
  shortDesc: string;
  color: string;
  vad: EmotionVad;
  /** Target ARKit 52 blendshape profile at intensity 1.0. */
  arkit: Record<string, number>;
  /** Micro-expression modulation amplitudes (layered softly over time). */
  micro: Record<string, number>;
  headBase: { yaw: number; pitch: number; roll: number };
  blinkRateHz: number;
  body: BodyActingPose;
  prosody: EmotionalAudioProsody;
}

export interface EmotionWeight {
  emotion: EmotionId;
  weight: number;
}

export interface PerformanceBeat {
  /** Start time in seconds. */
  timeSec: number;
  /** Emotion recipe active at this beat (blends smoothly from previous beat). */
  emotions: EmotionWeight[];
  /** Overall acting intensity multiplier (0..1.4). */
  intensity: number;
  /** Optional stage direction or spoken cue line for creators. */
  cue?: string;
}

export interface PerformanceTimeline {
  id: string;
  name: string;
  description: string;
  durationSec: number;
  loop: boolean;
  beats: PerformanceBeat[];
}

export interface EmotionalPerformanceFrame {
  timeSec: number;
  dominantEmotion: EmotionId;
  vad: EmotionVad;
  faceChannels: Record<string, number>;
  headPose: { yaw: number; pitch: number; roll: number };
  bodyActing: BodyActingPose;
  audioProsody: EmotionalAudioProsody;
  blinkRateHz: number;
  activeCue?: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const EMOTION_PRESETS: Record<EmotionId, EmotionArchetype> = {
  neutral: {
    id: 'neutral',
    label: 'Neutral',
    shortDesc: 'Calm, attentive resting poise',
    color: '#94a3b8',
    vad: { valence: 0.05, arousal: 0.22, dominance: 0.52 },
    arkit: { mouthSmileLeft: 0.06, mouthSmileRight: 0.06 },
    micro: { browInnerUp: 0.04, eyeSquintLeft: 0.03, eyeSquintRight: 0.03 },
    headBase: { yaw: 0, pitch: 0.01, roll: 0 },
    blinkRateHz: 0.26,
    body: { breathRateHz: 0.24, breathDepth: 0.45, shoulderTension: 0.12, leanForwardRad: 0.0, gestureStyle: 'calm_poised', gestureIntensity: 0.25 },
    prosody: { pitchShiftSemitones: 0, speakingRate: 1.0, energyGain: 1.0, breathiness: 0.18, warmth: 0.55, pauseCadenceMs: 280, emotionExaggeration: 0.35, stylePrompt: 'Natural, clear, relaxed conversational studio delivery.' },
  },
  confident: {
    id: 'confident',
    label: 'Confident',
    shortDesc: 'Poised broadcast & hero assurance',
    color: '#00daf3',
    vad: { valence: 0.42, arousal: 0.48, dominance: 0.88 },
    arkit: {
      mouthSmileLeft: 0.28, mouthSmileRight: 0.24, cheekSquintLeft: 0.16, cheekSquintRight: 0.14,
      browOuterUpLeft: 0.14, browOuterUpRight: 0.08, jawForward: 0.06, eyeSquintLeft: 0.08, eyeSquintRight: 0.08,
    },
    micro: { browOuterUpLeft: 0.06, mouthSmileLeft: 0.05, mouthSmileRight: 0.05 },
    headBase: { yaw: 0.03, pitch: -0.04, roll: 0.02 },
    blinkRateHz: 0.22,
    body: { breathRateHz: 0.22, breathDepth: 0.55, shoulderTension: 0.20, leanForwardRad: 0.03, gestureStyle: 'open_expansive', gestureIntensity: 0.62 },
    prosody: { pitchShiftSemitones: -0.5, speakingRate: 1.02, energyGain: 1.12, breathiness: 0.12, warmth: 0.72, pauseCadenceMs: 240, emotionExaggeration: 0.52, stylePrompt: 'Assured, warm, articulate delivery with crisp authority and natural poise.' },
  },
  joyful: {
    id: 'joyful',
    label: 'Joyful',
    shortDesc: 'Genuine Duchenne warmth & bright lift',
    color: '#facc15',
    vad: { valence: 0.90, arousal: 0.76, dominance: 0.72 },
    arkit: {
      mouthSmileLeft: 0.78, mouthSmileRight: 0.76, cheekSquintLeft: 0.62, cheekSquintRight: 0.60,
      eyeSquintLeft: 0.32, eyeSquintRight: 0.30, browInnerUp: 0.16, browOuterUpLeft: 0.22, browOuterUpRight: 0.22,
      jawOpen: 0.14, mouthUpperUpLeft: 0.16, mouthUpperUpRight: 0.16,
    },
    micro: { mouthSmileLeft: 0.08, mouthSmileRight: 0.08, cheekSquintLeft: 0.06, cheekSquintRight: 0.06 },
    headBase: { yaw: 0.02, pitch: -0.05, roll: 0.06 },
    blinkRateHz: 0.30,
    body: { breathRateHz: 0.30, breathDepth: 0.65, shoulderTension: 0.15, leanForwardRad: 0.04, gestureStyle: 'open_expansive', gestureIntensity: 0.85 },
    prosody: { pitchShiftSemitones: 1.6, speakingRate: 1.12, energyGain: 1.18, breathiness: 0.22, warmth: 0.88, pauseCadenceMs: 190, emotionExaggeration: 0.78, stylePrompt: 'Bright, radiant, smiling voice with uplifted pitch contour and energetic warmth.' },
  },
  warm_empathy: {
    id: 'warm_empathy',
    label: 'Warm Empathy',
    shortDesc: 'Gentle listening, care & compassion',
    color: '#f472b6',
    vad: { valence: 0.55, arousal: 0.28, dominance: 0.42 },
    arkit: {
      browInnerUp: 0.36, mouthSmileLeft: 0.26, mouthSmileRight: 0.26, cheekSquintLeft: 0.18, cheekSquintRight: 0.18,
      eyeSquintLeft: 0.12, eyeSquintRight: 0.12, mouthPressLeft: 0.08, mouthPressRight: 0.08,
    },
    micro: { browInnerUp: 0.07, mouthSmileLeft: 0.04, mouthSmileRight: 0.04 },
    headBase: { yaw: 0.02, pitch: 0.05, roll: 0.11 },
    blinkRateHz: 0.24,
    body: { breathRateHz: 0.20, breathDepth: 0.58, shoulderTension: 0.08, leanForwardRad: 0.06, gestureStyle: 'calm_poised', gestureIntensity: 0.44 },
    prosody: { pitchShiftSemitones: -0.3, speakingRate: 0.90, energyGain: 0.88, breathiness: 0.42, warmth: 0.92, pauseCadenceMs: 360, emotionExaggeration: 0.60, stylePrompt: 'Soft, tender, reassuring voice with gentle breathiness and compassionate pacing.' },
  },
  focused_determined: {
    id: 'focused_determined',
    label: 'Focused',
    shortDesc: 'Locked-in resolve & tactical clarity',
    color: '#38bdf8',
    vad: { valence: 0.12, arousal: 0.58, dominance: 0.86 },
    arkit: {
      browDownLeft: 0.36, browDownRight: 0.36, eyeSquintLeft: 0.22, eyeSquintRight: 0.22,
      mouthPressLeft: 0.24, mouthPressRight: 0.24, mouthRollLower: 0.10, jawForward: 0.10,
    },
    micro: { browDownLeft: 0.06, browDownRight: 0.06, eyeSquintLeft: 0.04, eyeSquintRight: 0.04 },
    headBase: { yaw: 0, pitch: 0.06, roll: -0.02 },
    blinkRateHz: 0.17,
    body: { breathRateHz: 0.24, breathDepth: 0.50, shoulderTension: 0.38, leanForwardRad: 0.06, gestureStyle: 'emphatic_drive', gestureIntensity: 0.65 },
    prosody: { pitchShiftSemitones: -0.9, speakingRate: 1.04, energyGain: 1.10, breathiness: 0.08, warmth: 0.48, pauseCadenceMs: 210, emotionExaggeration: 0.55, stylePrompt: 'Crisp, focused, determined delivery with tight consonant clarity and zero hesitation.' },
  },
  urgent_tense: {
    id: 'urgent_tense',
    label: 'Urgent / Tense',
    shortDesc: 'High-stakes adrenaline & alert drive',
    color: '#fb923c',
    vad: { valence: -0.32, arousal: 0.88, dominance: 0.58 },
    arkit: {
      browInnerUp: 0.46, browDownLeft: 0.24, browDownRight: 0.24, eyeWideLeft: 0.42, eyeWideRight: 0.42,
      mouthStretchLeft: 0.24, mouthStretchRight: 0.24, jawOpen: 0.14, noseSneerLeft: 0.10, noseSneerRight: 0.10,
    },
    micro: { eyeWideLeft: 0.08, eyeWideRight: 0.08, browInnerUp: 0.08 },
    headBase: { yaw: 0.04, pitch: 0.04, roll: -0.04 },
    blinkRateHz: 0.42,
    body: { breathRateHz: 0.42, breathDepth: 0.72, shoulderTension: 0.68, leanForwardRad: 0.09, gestureStyle: 'emphatic_drive', gestureIntensity: 0.92 },
    prosody: { pitchShiftSemitones: 1.4, speakingRate: 1.22, energyGain: 1.26, breathiness: 0.28, warmth: 0.32, pauseCadenceMs: 135, emotionExaggeration: 0.84, stylePrompt: 'Urgent, rapid, high-adrenaline delivery with clipped pacing and audible breath tension.' },
  },
  vulnerable_sad: {
    id: 'vulnerable_sad',
    label: 'Vulnerable',
    shortDesc: 'Heartfelt grief, doubt & quiet honesty',
    color: '#818cf8',
    vad: { valence: -0.74, arousal: 0.24, dominance: 0.18 },
    arkit: {
      browInnerUp: 0.68, mouthFrownLeft: 0.52, mouthFrownRight: 0.52, mouthShrugLower: 0.28,
      mouthPucker: 0.12, eyeSquintLeft: 0.18, eyeSquintRight: 0.18, eyeLookDownLeft: 0.22, eyeLookDownRight: 0.22,
    },
    micro: { browInnerUp: 0.09, mouthShrugLower: 0.06, mouthFrownLeft: 0.05, mouthFrownRight: 0.05 },
    headBase: { yaw: -0.05, pitch: 0.12, roll: 0.08 },
    blinkRateHz: 0.32,
    body: { breathRateHz: 0.19, breathDepth: 0.62, shoulderTension: 0.22, leanForwardRad: 0.02, gestureStyle: 'guarded_inward', gestureIntensity: 0.32 },
    prosody: { pitchShiftSemitones: -1.1, speakingRate: 0.82, energyGain: 0.76, breathiness: 0.58, warmth: 0.64, pauseCadenceMs: 480, emotionExaggeration: 0.74, stylePrompt: 'Quiet, vulnerable, slightly trembling breathy voice with heartfelt slow pauses.' },
  },
  surprised_awe: {
    id: 'surprised_awe',
    label: 'Surprised / Awe',
    shortDesc: 'Wide-eyed wonder & sudden realization',
    color: '#c084fc',
    vad: { valence: 0.38, arousal: 0.82, dominance: 0.45 },
    arkit: {
      browInnerUp: 0.72, browOuterUpLeft: 0.74, browOuterUpRight: 0.74,
      eyeWideLeft: 0.66, eyeWideRight: 0.66, jawOpen: 0.34, mouthFunnel: 0.22,
    },
    micro: { browOuterUpLeft: 0.07, browOuterUpRight: 0.07, jawOpen: 0.05 },
    headBase: { yaw: 0, pitch: -0.09, roll: 0.03 },
    blinkRateHz: 0.18,
    body: { breathRateHz: 0.34, breathDepth: 0.78, shoulderTension: 0.32, leanForwardRad: -0.04, gestureStyle: 'open_expansive', gestureIntensity: 0.76 },
    prosody: { pitchShiftSemitones: 2.2, speakingRate: 1.08, energyGain: 1.14, breathiness: 0.36, warmth: 0.68, pauseCadenceMs: 220, emotionExaggeration: 0.82, stylePrompt: 'Breathless, uplifted sense of awe and sudden discovery with raised vocal inflection.' },
  },
  playful_amused: {
    id: 'playful_amused',
    label: 'Playful / Wry',
    shortDesc: 'Charming wit, sly smirk & lively spark',
    color: '#34d399',
    vad: { valence: 0.72, arousal: 0.60, dominance: 0.74 },
    arkit: {
      mouthSmileLeft: 0.58, mouthSmileRight: 0.24, browOuterUpLeft: 0.36, browDownRight: 0.10,
      cheekSquintLeft: 0.34, cheekSquintRight: 0.16, mouthDimpleLeft: 0.26, eyeSquintLeft: 0.16, eyeSquintRight: 0.10,
    },
    micro: { browOuterUpLeft: 0.08, mouthSmileLeft: 0.06 },
    headBase: { yaw: 0.06, pitch: -0.03, roll: -0.09 },
    blinkRateHz: 0.28,
    body: { breathRateHz: 0.27, breathDepth: 0.54, shoulderTension: 0.14, leanForwardRad: 0.03, gestureStyle: 'playful_rhythmic', gestureIntensity: 0.74 },
    prosody: { pitchShiftSemitones: 0.9, speakingRate: 1.09, energyGain: 1.06, breathiness: 0.20, warmth: 0.82, pauseCadenceMs: 200, emotionExaggeration: 0.68, stylePrompt: 'Wry, teasing, charismatic voice with smiling inflection and lively rhythmic timing.' },
  },
  angry_intense: {
    id: 'angry_intense',
    label: 'Fierce / Intense',
    shortDesc: 'Commanding fury, grit & confrontation',
    color: '#ef4444',
    vad: { valence: -0.82, arousal: 0.92, dominance: 0.94 },
    arkit: {
      browDownLeft: 0.84, browDownRight: 0.84, noseSneerLeft: 0.44, noseSneerRight: 0.44,
      eyeSquintLeft: 0.34, eyeSquintRight: 0.34, mouthFrownLeft: 0.38, mouthFrownRight: 0.38,
      jawForward: 0.22, mouthPressLeft: 0.34, mouthPressRight: 0.34, mouthLowerDownLeft: 0.22, mouthLowerDownRight: 0.22,
    },
    micro: { noseSneerLeft: 0.08, noseSneerRight: 0.08, browDownLeft: 0.06, browDownRight: 0.06 },
    headBase: { yaw: 0, pitch: 0.09, roll: -0.03 },
    blinkRateHz: 0.16,
    body: { breathRateHz: 0.44, breathDepth: 0.80, shoulderTension: 0.88, leanForwardRad: 0.10, gestureStyle: 'sharp_command', gestureIntensity: 0.95 },
    prosody: { pitchShiftSemitones: -1.6, speakingRate: 1.14, energyGain: 1.35, breathiness: 0.06, warmth: 0.22, pauseCadenceMs: 160, emotionExaggeration: 0.92, stylePrompt: 'Fierce, resonant, hard-edged vocal projection with intense grit and commanding force.' },
  },
};

export const EMOTION_LIST: EmotionArchetype[] = Object.values(EMOTION_PRESETS);

/** Curated multi-beat emotional acting arcs modeled after the studio audition monologue videos. */
export const PERFORMANCE_TIMELINES: PerformanceTimeline[] = [
  {
    id: 'audition-monologue',
    name: 'Audition Monologue Arc',
    description: 'Calm opening → Vulnerable confession → Focused resolve → Confident finish (8s)',
    durationSec: 8.5,
    loop: true,
    beats: [
      { timeSec: 0.0, emotions: [{ emotion: 'neutral', weight: 0.7 }, { emotion: 'warm_empathy', weight: 0.3 }], intensity: 0.9, cue: 'Opening breath & quiet focus' },
      { timeSec: 2.0, emotions: [{ emotion: 'vulnerable_sad', weight: 0.85 }, { emotion: 'warm_empathy', weight: 0.15 }], intensity: 1.0, cue: 'Vulnerable honesty & emotional dip' },
      { timeSec: 4.5, emotions: [{ emotion: 'focused_determined', weight: 0.75 }, { emotion: 'urgent_tense', weight: 0.25 }], intensity: 1.05, cue: 'Turning point — steeling resolve' },
      { timeSec: 6.8, emotions: [{ emotion: 'confident', weight: 0.8 }, { emotion: 'joyful', weight: 0.2 }], intensity: 1.0, cue: 'Poised, assured closing beat' },
    ],
  },
  {
    id: 'broadcast-excitement',
    name: 'Broadcast Victory Call',
    description: 'Focused commentary → Surprised Awe → Radiant Joy → Confident sign-off (7s)',
    durationSec: 7.2,
    loop: true,
    beats: [
      { timeSec: 0.0, emotions: [{ emotion: 'focused_determined', weight: 0.7 }, { emotion: 'confident', weight: 0.3 }], intensity: 0.95, cue: 'Tracking final-lap battle' },
      { timeSec: 1.8, emotions: [{ emotion: 'surprised_awe', weight: 0.85 }, { emotion: 'urgent_tense', weight: 0.15 }], intensity: 1.1, cue: 'Sudden overtake shock!' },
      { timeSec: 3.8, emotions: [{ emotion: 'joyful', weight: 0.85 }, { emotion: 'confident', weight: 0.15 }], intensity: 1.05, cue: 'Checkered flag celebration' },
      { timeSec: 5.8, emotions: [{ emotion: 'confident', weight: 0.85 }, { emotion: 'warm_empathy', weight: 0.15 }], intensity: 0.95, cue: 'Camera-locked anchor sign-off' },
    ],
  },
  {
    id: 'dramatic-confrontation',
    name: 'Dramatic Confrontation',
    description: 'Warm Empathy → Urgent Tense → Fierce Intense → Controlled Focus (8s)',
    durationSec: 8.0,
    loop: true,
    beats: [
      { timeSec: 0.0, emotions: [{ emotion: 'warm_empathy', weight: 0.8 }, { emotion: 'neutral', weight: 0.2 }], intensity: 0.9, cue: 'Trying to reason calmly' },
      { timeSec: 2.2, emotions: [{ emotion: 'urgent_tense', weight: 0.8 }, { emotion: 'focused_determined', weight: 0.2 }], intensity: 1.05, cue: 'Tension escalates sharply' },
      { timeSec: 4.4, emotions: [{ emotion: 'angry_intense', weight: 0.9 }, { emotion: 'urgent_tense', weight: 0.1 }], intensity: 1.1, cue: 'Peak dramatic confrontation' },
      { timeSec: 6.5, emotions: [{ emotion: 'focused_determined', weight: 0.85 }, { emotion: 'confident', weight: 0.15 }], intensity: 0.95, cue: 'Cold, controlled composure' },
    ],
  },
  {
    id: 'playful-banter',
    name: 'Playful Banter & Spark',
    description: 'Playful Wry → Surprised Awe → Genuine Joy → Confident Smirk (6.5s)',
    durationSec: 6.5,
    loop: true,
    beats: [
      { timeSec: 0.0, emotions: [{ emotion: 'playful_amused', weight: 0.85 }, { emotion: 'confident', weight: 0.15 }], intensity: 0.95, cue: 'Teasing opening remark' },
      { timeSec: 2.0, emotions: [{ emotion: 'surprised_awe', weight: 0.6 }, { emotion: 'playful_amused', weight: 0.4 }], intensity: 0.95, cue: 'Playful double-take' },
      { timeSec: 3.8, emotions: [{ emotion: 'joyful', weight: 0.85 }, { emotion: 'playful_amused', weight: 0.15 }], intensity: 1.0, cue: 'Warm genuine laugh' },
      { timeSec: 5.4, emotions: [{ emotion: 'confident', weight: 0.65 }, { emotion: 'playful_amused', weight: 0.35 }], intensity: 0.95, cue: 'Knowing wink-free smirk' },
    ],
  },
];

/**
 * Blend one or more weighted emotions at time `timeSec` with optional vocal energy (`0..1`) into a
 * synchronized 4-channel `EmotionalPerformanceFrame` (ARKit 52 face + head pose + upper-body acting + audio prosody).
 */
export function blendEmotions(
  weights: EmotionWeight[],
  opts: { timeSec?: number; intensity?: number; voiceEnergy?: number; cue?: string } = {},
): EmotionalPerformanceFrame {
  const t = opts.timeSec ?? 0;
  const intensity = clamp(opts.intensity ?? 1.0, 0, 1.4);
  const voiceEnergy = clamp(opts.voiceEnergy ?? 0, 0, 1);

  const valid = weights.filter((w) => w.weight > 1e-4 && EMOTION_PRESETS[w.emotion]);
  const list: EmotionWeight[] = valid.length ? valid : [{ emotion: 'neutral', weight: 1 }];
  const wSum = list.reduce((s, x) => s + x.weight, 0) || 1;
  const normList = list.map((x) => ({ arch: EMOTION_PRESETS[x.emotion], w: x.weight / wSum }));
  normList.sort((a, b) => b.w - a.w);
  const dominant = normList[0].arch;

  const vad: EmotionVad = { valence: 0, arousal: 0, dominance: 0 };
  const faceChannels: Record<string, number> = {};
  const headPose = { yaw: 0, pitch: 0, roll: 0 };
  let blinkRateHz = 0;

  let breathRateHz = 0, breathDepth = 0, shoulderTension = 0, leanForwardRad = 0, gestureIntensity = 0;
  let pitchShiftSemitones = 0, speakingRate = 0, energyGain = 0, breathiness = 0, warmth = 0, pauseCadenceMs = 0, emotionExaggeration = 0;

  for (const { arch, w } of normList) {
    vad.valence += arch.vad.valence * w;
    vad.arousal += arch.vad.arousal * w;
    vad.dominance += arch.vad.dominance * w;

    for (const [ch, val] of Object.entries(arch.arkit)) {
      faceChannels[ch] = (faceChannels[ch] ?? 0) + val * w * intensity;
    }
    // Living organic micro-expressions oscillating gently at non-harmonic frequencies
    for (const [ch, amp] of Object.entries(arch.micro)) {
      const wave = 0.5 + 0.5 * Math.sin(t * (1.35 + ch.length * 0.11) + arch.vad.arousal * 4.1);
      faceChannels[ch] = (faceChannels[ch] ?? 0) + amp * wave * w * intensity;
    }

    headPose.yaw += arch.headBase.yaw * w * intensity;
    headPose.pitch += arch.headBase.pitch * w * intensity;
    headPose.roll += arch.headBase.roll * w * intensity;
    blinkRateHz += arch.blinkRateHz * w;

    breathRateHz += arch.body.breathRateHz * w;
    breathDepth += arch.body.breathDepth * w;
    shoulderTension += arch.body.shoulderTension * w;
    leanForwardRad += arch.body.leanForwardRad * w;
    gestureIntensity += arch.body.gestureIntensity * w;

    pitchShiftSemitones += arch.prosody.pitchShiftSemitones * w;
    speakingRate += arch.prosody.speakingRate * w;
    energyGain += arch.prosody.energyGain * w;
    breathiness += arch.prosody.breathiness * w;
    warmth += arch.prosody.warmth * w;
    pauseCadenceMs += arch.prosody.pauseCadenceMs * w;
    emotionExaggeration += arch.prosody.emotionExaggeration * w;
  }

  // Couple subtle expressive head accent nods & brow lifts to live voice energy!
  if (voiceEnergy > 0.04) {
    const speakPulse = Math.sin(t * (4.2 + vad.arousal * 2.2)) * voiceEnergy;
    headPose.pitch += speakPulse * (0.045 + vad.arousal * 0.035);
    headPose.yaw += Math.sin(t * 2.1) * voiceEnergy * 0.032;
    faceChannels.browInnerUp = clamp((faceChannels.browInnerUp ?? 0) + voiceEnergy * (0.10 + vad.arousal * 0.14), 0, 1);
    faceChannels.browOuterUpLeft = clamp((faceChannels.browOuterUpLeft ?? 0) + voiceEnergy * 0.08, 0, 1);
    faceChannels.browOuterUpRight = clamp((faceChannels.browOuterUpRight ?? 0) + voiceEnergy * 0.08, 0, 1);
  }
  // Gentle living head sway so a held emotion never freezes like wax
  headPose.yaw += Math.sin(t * 0.85) * (0.022 + vad.arousal * 0.018);
  headPose.roll += Math.sin(t * 0.62 + 1.1) * (0.018 + Math.abs(vad.valence) * 0.016);

  for (const k of Object.keys(faceChannels)) {
    faceChannels[k] = clamp(faceChannels[k], 0, 1);
  }

  const secondary = normList[1] && normList[1].w >= 0.22 ? ` with undertones of ${normList[1].arch.label.toLowerCase()}` : '';
  const audioProsody: EmotionalAudioProsody = {
    pitchShiftSemitones: Math.round(pitchShiftSemitones * intensity * 10) / 10,
    speakingRate: Math.round(clamp(1 + (speakingRate - 1) * intensity, 0.72, 1.35) * 100) / 100,
    energyGain: Math.round(clamp(1 + (energyGain - 1) * intensity, 0.65, 1.40) * 100) / 100,
    breathiness: Math.round(clamp(breathiness, 0, 1) * 100) / 100,
    warmth: Math.round(clamp(warmth, 0, 1) * 100) / 100,
    pauseCadenceMs: Math.round(clamp(pauseCadenceMs, 110, 620)),
    emotionExaggeration: Math.round(clamp(emotionExaggeration * intensity, 0, 1) * 100) / 100,
    stylePrompt: `${dominant.prosody.stylePrompt.replace(/\.$/, '')}${secondary}.`,
  };

  return {
    timeSec: t,
    dominantEmotion: dominant.id,
    vad: {
      valence: Math.round(vad.valence * 100) / 100,
      arousal: Math.round(vad.arousal * 100) / 100,
      dominance: Math.round(vad.dominance * 100) / 100,
    },
    faceChannels,
    headPose,
    bodyActing: {
      breathRateHz: Math.round(breathRateHz * 100) / 100,
      breathDepth: clamp(breathDepth * (0.75 + 0.25 * intensity), 0.2, 1),
      shoulderTension: clamp(shoulderTension * intensity, 0, 1),
      leanForwardRad: leanForwardRad * intensity,
      gestureStyle: dominant.body.gestureStyle,
      gestureIntensity: clamp(gestureIntensity * intensity + voiceEnergy * 0.25, 0, 1),
    },
    audioProsody,
    blinkRateHz,
    activeCue: opts.cue,
  };
}

/**
 * Evaluate a multi-beat `PerformanceTimeline` at playback time `timeSec` with smooth C1 beat interpolation.
 */
export function evaluatePerformanceTimeline(
  timeline: PerformanceTimeline,
  timeSec: number,
  opts: { intensityScale?: number; voiceEnergy?: number } = {},
): EmotionalPerformanceFrame {
  const beats = timeline.beats;
  if (!beats.length) return blendEmotions([{ emotion: 'neutral', weight: 1 }], { timeSec });

  const dur = Math.max(0.5, timeline.durationSec);
  const localT = timeline.loop ? (((timeSec % dur) + dur) % dur) : clamp(timeSec, 0, dur);

  let idx = 0;
  for (let i = 0; i < beats.length; i++) {
    if (beats[i].timeSec <= localT) idx = i;
  }
  const cur = beats[idx];
  const next = idx + 1 < beats.length ? beats[idx + 1] : (timeline.loop ? beats[0] : cur);
  const t0 = cur.timeSec;
  const t1 = idx + 1 < beats.length ? next.timeSec : dur;
  const span = Math.max(0.25, t1 - t0);
  // Hold the current emotional beat cleanly for the first 55%, then ease smoothly into the next beat!
  const blendAlpha = cur === next ? 0 : smoothstep(0.55, 1.0, (localT - t0) / span);

  const map = new Map<EmotionId, number>();
  const addW = (list: EmotionWeight[], scale: number) => {
    const s = list.reduce((acc, x) => acc + x.weight, 0) || 1;
    for (const x of list) map.set(x.emotion, (map.get(x.emotion) ?? 0) + (x.weight / s) * scale);
  };
  addW(cur.emotions, 1 - blendAlpha);
  if (blendAlpha > 1e-4) addW(next.emotions, blendAlpha);

  const combined: EmotionWeight[] = [...map.entries()].map(([emotion, weight]) => ({ emotion, weight }));
  const beatIntensity = (cur.intensity * (1 - blendAlpha) + next.intensity * blendAlpha) * (opts.intensityScale ?? 1.0);

  return blendEmotions(combined, {
    timeSec,
    intensity: beatIntensity,
    voiceEnergy: opts.voiceEnergy,
    cue: blendAlpha > 0.72 ? (next.cue ?? cur.cue) : cur.cue,
  });
}

/**
 * Derive an emotional state recipe directly from real-time acoustic speech cues (RMS energy, pitch contour,
 * zero-crossing brightness) + facial motion energy captured from studio audition videos.
 */
export function inferEmotionFromActingCues(cues: {
  rmsEnergy: number;
  pitchRatio: number;
  smileScore: number;
  browLiftScore: number;
  browFurrowScore: number;
}): EmotionWeight[] {
  const { rmsEnergy, pitchRatio, smileScore, browLiftScore, browFurrowScore } = cues;
  if (smileScore > 0.42) {
    return rmsEnergy > 0.45
      ? [{ emotion: 'joyful', weight: 0.78 }, { emotion: 'confident', weight: 0.22 }]
      : [{ emotion: 'warm_empathy', weight: 0.60 }, { emotion: 'playful_amused', weight: 0.40 }];
  }
  if (browFurrowScore > 0.42) {
    return rmsEnergy > 0.55
      ? [{ emotion: 'angry_intense', weight: 0.75 }, { emotion: 'urgent_tense', weight: 0.25 }]
      : [{ emotion: 'focused_determined', weight: 0.80 }, { emotion: 'confident', weight: 0.20 }];
  }
  if (browLiftScore > 0.45) {
    return pitchRatio > 1.08
      ? [{ emotion: 'surprised_awe', weight: 0.75 }, { emotion: 'urgent_tense', weight: 0.25 }]
      : [{ emotion: 'vulnerable_sad', weight: 0.68 }, { emotion: 'warm_empathy', weight: 0.32 }];
  }
  if (rmsEnergy > 0.52) return [{ emotion: 'confident', weight: 0.70 }, { emotion: 'focused_determined', weight: 0.30 }];
  if (rmsEnergy < 0.16) return [{ emotion: 'neutral', weight: 0.75 }, { emotion: 'warm_empathy', weight: 0.25 }];
  return [{ emotion: 'confident', weight: 0.55 }, { emotion: 'warm_empathy', weight: 0.45 }];
}

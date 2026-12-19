/**
 * performanceDataset.ts — Plajah Studio Motion Capture, Walking Gait, Voice Audition & Emotional Acting Dataset.
 *
 * Indexes all 48 studio reference videos from `D:\plajah game assets deign from promtps\Plajah Charcter Rigger Refernces`
 * (24 Emotional Acting / Speaking Voice Auditions, 12 Walking Motion-Capture Studies, 12 360° Turntables) AND defines
 * the persistent `PerformanceDatasetStore` schema (`playkit/character/performanceDataset.json`) that accumulates
 * extracted facial/body motion tracks, acoustic voice prosody profiles, and emotional beat timelines over time.
 */

import type { EmotionId, PerformanceBeat } from './emotionEngine';

export type StudioStudyCategory = 'acting_emotion' | 'walk_gait' | 'turntable_360';

export interface StudioReferenceVideo {
  id: string;
  file: string;
  title: string;
  category: StudioStudyCategory;
  /** True when the video carries live spoken dialogue suitable for voice prosody & voice-clone prep. */
  hasVoiceAudio: boolean;
  /** Primary emotion / gait tags for filtering & Emotional Engine training. */
  tags: string[];
  /** Suggested starting timeline preset or gait feel. */
  suggestedEmotion?: EmotionId;
}

export interface ExtractedGaitMetrics {
  /** Steps per second (typical natural human walk: 1.75–2.10 steps/s). */
  cadenceHz: number;
  /** Normalized vertical head/pelvis bounce amplitude (0..1). */
  verticalBounce: number;
  /** Lateral hip sway amplitude (0..1). */
  hipSway: number;
  /** Arm counter-swing energy (0..1). */
  armSwing: number;
  /** Sampled frames count. */
  sampleCount: number;
}

export interface ExtractedVoiceProsodySummary {
  /** Estimated mean speech loudness (0..1). */
  meanRms: number;
  /** Peak vocal emphasis loudness (0..1). */
  peakRms: number;
  /** Fraction of clip with active speech (0..1). */
  speechDutyCycle: number;
  /** Approximate fundamental pitch brightness indicator (0.7..1.4). */
  pitchBrightness: number;
  /** Mean pause interval in milliseconds. */
  meanPauseMs: number;
}

export interface CapturedPerformanceSample {
  t: number;
  rms: number;
  motionEnergy: number;
  headNod: number;
  headTilt: number;
  smile: number;
  browLift: number;
  browFurrow: number;
  jawOpen: number;
  emotion: EmotionId;
}

export interface CapturedPerformanceClip {
  dialogue?: {text:string;cues:import('./dialogueAlignment').MouthCue[]};
  speech?: import('./acousticTrack').SpeechTrack;
  id: string;
  sourceFile: string;
  title: string;
  category: StudioStudyCategory;
  capturedAtIso: string;
  durationSec: number;
  /** Extracted emotional performance beats ready for `evaluatePerformanceTimeline`. */
  beats: PerformanceBeat[];
  /** Optional biomechanical gait parameters extracted from walking motion studies. */
  gait?: ExtractedGaitMetrics;
  /** Optional acoustic voice prosody summary extracted from speaking auditions. */
  voiceProsody?: ExtractedVoiceProsodySummary;
  /** Compact sampled curve (up to ~60 keyframes) for playback & training dataset export. */
  samples: CapturedPerformanceSample[];
}

export interface PerformanceDatasetStore {
  version: 1;
  updatedAtIso: string;
  clips: CapturedPerformanceClip[];
}

export const STUDIO_REFERENCE_VIDEOS: StudioReferenceVideo[] = [
  // ── 24 Emotional Acting, Monologue & Speaking Voice Audition Studies ──
  { id: 'act-eafbb45d', file: 'Woman_acting_out_emotional_monol…_eafbb45d.mp4', title: 'Emotional Monologue · Full Arc', category: 'acting_emotion', hasVoiceAudio: true, tags: ['monologue', 'voice', 'arc'], suggestedEmotion: 'vulnerable_sad' },
  { id: 'act-2878a116', file: 'Woman_speaking_with_varied_emotions_2878a116.mp4', title: 'Speaking · Varied Emotions (Master)', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'voice', 'multi-emotion'], suggestedEmotion: 'confident' },
  { id: 'act-0adb2567', file: 'Woman_speaking_with_changing_emo…_0adb2567.mp4', title: 'Changing Emotions Speaking #1', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'transitions', 'voice'], suggestedEmotion: 'warm_empathy' },
  { id: 'act-82c927af', file: 'Woman_speaking_with_changing_emo…_82c927af.mp4', title: 'Changing Emotions Speaking #2', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'transitions', 'voice'], suggestedEmotion: 'confident' },
  { id: 'act-91ce6dfc', file: 'Woman_speaking_with_changing_emo…_91ce6dfc.mp4', title: 'Changing Emotions Speaking #3', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'transitions', 'voice'], suggestedEmotion: 'joyful' },
  { id: 'act-e7740bea', file: 'Woman_speaking_with_changing_emo…_e7740bea.mp4', title: 'Changing Emotions Speaking #4', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'transitions', 'voice'], suggestedEmotion: 'focused_determined' },
  { id: 'act-c0d1e238', file: 'Woman_speaking_during_audition_c0d1e238.mp4', title: 'Character Audition · Speaking', category: 'acting_emotion', hasVoiceAudio: true, tags: ['audition', 'voice', 'acting'], suggestedEmotion: 'confident' },
  { id: 'act-d40fe36c', file: 'Woman_speaking_emotional_auditio…_d40fe36c.mp4', title: 'Emotional Audition · Spoken Delivery', category: 'acting_emotion', hasVoiceAudio: true, tags: ['audition', 'voice', 'dramatic'], suggestedEmotion: 'vulnerable_sad' },
  { id: 'act-3659b789', file: 'Woman_speaking_expressing_variou…_3659b789.mp4', title: 'Expressive Speaking · Multi-Beat', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'voice', 'expressive'], suggestedEmotion: 'playful_amused' },
  { id: 'act-b90063e7', file: 'Woman_speaking_expressions_in_st…_b90063e7.mp4', title: 'Studio Speaking Expressions', category: 'acting_emotion', hasVoiceAudio: true, tags: ['speaking', 'voice', 'studio'], suggestedEmotion: 'joyful' },
  { id: 'act-13605073', file: 'Woman_performing_character_audit…_13605073.mp4', title: 'Character Audition Performance', category: 'acting_emotion', hasVoiceAudio: true, tags: ['audition', 'character', 'voice'], suggestedEmotion: 'focused_determined' },
  { id: 'act-65dc379a', file: 'Woman_performing_emotional_audit…_65dc379a.mp4', title: 'Emotional Audition Performance', category: 'acting_emotion', hasVoiceAudio: true, tags: ['audition', 'dramatic', 'voice'], suggestedEmotion: 'urgent_tense' },
  { id: 'act-c0dc1195', file: 'Woman_displaying_emotional_range_c0dc1195.mp4', title: 'Emotional Range Study #1', category: 'acting_emotion', hasVoiceAudio: true, tags: ['range', 'micro-expressions'], suggestedEmotion: 'surprised_awe' },
  { id: 'act-155c22a2', file: 'Woman_displaying_emotional_range…_155c22a2.mp4', title: 'Emotional Range Study #2', category: 'acting_emotion', hasVoiceAudio: true, tags: ['range', 'acting'], suggestedEmotion: 'confident' },
  { id: 'act-be184034', file: 'Woman_displaying_emotional_range…_be184034.mp4', title: 'Emotional Range Study #3', category: 'acting_emotion', hasVoiceAudio: true, tags: ['range', 'acting'], suggestedEmotion: 'angry_intense' },
  { id: 'act-cc6f2818', file: 'Woman_expressing_emotions_in_studio_cc6f2818.mp4', title: 'Studio Emotion Set #1', category: 'acting_emotion', hasVoiceAudio: true, tags: ['studio', 'emotions'], suggestedEmotion: 'joyful' },
  { id: 'act-a4e05a1b', file: 'Woman_expressing_range_of_emotions_a4e05a1b.mp4', title: 'Studio Emotion Set #2', category: 'acting_emotion', hasVoiceAudio: true, tags: ['studio', 'emotions'], suggestedEmotion: 'warm_empathy' },
  { id: 'act-85e62329', file: 'Woman_displaying_various_facial_…_85e62329.mp4', title: 'Facial FACS Expressions #1', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'facial-rig'], suggestedEmotion: 'surprised_awe' },
  { id: 'act-edb6a161', file: 'Woman_displaying_various_facial_…_edb6a161.mp4', title: 'Facial FACS Expressions #2', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'facial-rig'], suggestedEmotion: 'playful_amused' },
  { id: 'act-f4fafd6b', file: 'Woman_displaying_various_facial_…_f4fafd6b.mp4', title: 'Facial FACS Expressions #3', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'facial-rig'], suggestedEmotion: 'joyful' },
  { id: 'act-217dbb4b', file: 'Woman_performing_facial_expressi…_217dbb4b.mp4', title: 'FACS Performance Clip #1', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'acting'], suggestedEmotion: 'confident' },
  { id: 'act-82b660a5', file: 'Woman_performing_facial_expressi…_82b660a5.mp4', title: 'FACS Performance Clip #2', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'acting'], suggestedEmotion: 'vulnerable_sad' },
  { id: 'act-ba6a559e', file: 'Woman_performing_facial_expressi…_ba6a559e.mp4', title: 'FACS Performance Clip #3', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'acting'], suggestedEmotion: 'urgent_tense' },
  { id: 'act-be997c22', file: 'Woman_performing_facial_expressi…_be997c22.mp4', title: 'FACS Performance Clip #4', category: 'acting_emotion', hasVoiceAudio: false, tags: ['facs', 'acting'], suggestedEmotion: 'angry_intense' },

  // ── 12 Walking & Locomotion Motion Capture Studies ──
  { id: 'walk-5de4c59c', file: 'Woman_walking_in_motion_capture_5de4c59c.mp4', title: 'Walk Mocap · Athletic Stride', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'mocap', 'athletic'] },
  { id: 'walk-401948c7', file: 'Woman_walking_in_motion_studio_401948c7.mp4', title: 'Walk Motion Studio · Poised Gait', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'mocap', 'poised'] },
  { id: 'walk-2507d06a', file: 'Woman_walking_in_studio_2507d06a.mp4', title: 'Walk Study #1 · Natural Casual', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'casual'] },
  { id: 'walk-75a86fa7', file: 'Woman_walking_in_studio_75a86fa7.mp4', title: 'Walk Study #2 · Confident Hip Sway', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'confident'] },
  { id: 'walk-9fb03b98', file: 'Woman_walking_in_studio_9fb03b98.mp4', title: 'Walk Study #3 · Measured Mature', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'mature'] },
  { id: 'walk-b40f1783', file: 'Woman_walking_in_studio_b40f1783.mp4', title: 'Walk Study #4 · Steady Grounded', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'grounded'] },
  { id: 'walk-c8c64a51', file: 'Woman_walking_in_studio_c8c64a51.mp4', title: 'Walk Study #5 · Brisk Energetic', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'brisk'] },
  { id: 'walk-cc0a3b9c', file: 'Woman_walking_in_studio_cc0a3b9c.mp4', title: 'Walk Study #6 · Curvy Fluid', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'fluid'] },
  { id: 'walk-ce71b648', file: 'Woman_walking_in_studio_ce71b648.mp4', title: 'Walk Study #7 · Statuesque', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'statuesque'] },
  { id: 'walk-d0210251', file: 'Woman_walking_in_studio_d0210251.mp4', title: 'Walk Study #8 · Long Stride', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'tall'] },
  { id: 'walk-d0558e7e', file: 'Woman_walking_in_studio_d0558e7e.mp4', title: 'Walk Study #9 · Relaxed', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'relaxed'] },
  { id: 'walk-ff775646', file: 'Woman_walking_in_studio_ff775646.mp4', title: 'Walk Study #10 · Light Petite', category: 'walk_gait', hasVoiceAudio: false, tags: ['walk', 'petite'] },

  // ── 12 360° Studio Turntable Calibration Videos ──
  { id: 'turn-7ca69f33', file: 'Woman_rotating_on_studio_turntable_7ca69f33.mp4', title: '360° Turntable #1', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-ba192b76', file: 'Woman_standing_on_rotating_platform_ba192b76.mp4', title: '360° Turntable #2', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-0da2cbb6', file: 'Woman_standing_on_rotating_turnt…_0da2cbb6.mp4', title: '360° Turntable #3', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-2247b712', file: 'Woman_standing_on_rotating_turnt…_2247b712.mp4', title: '360° Turntable #4', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-5fd90b87', file: 'Woman_standing_on_rotating_turnt…_5fd90b87.mp4', title: '360° Turntable #5', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-72cbe5c0', file: 'Woman_standing_on_rotating_turnt…_72cbe5c0.mp4', title: '360° Turntable #6', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-882cf813', file: 'Woman_standing_on_rotating_turnt…_882cf813.mp4', title: '360° Turntable #7', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-8c9bd6d0', file: 'Woman_standing_on_rotating_turnt…_8c9bd6d0.mp4', title: '360° Turntable #8', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-a022a9fe', file: 'Woman_standing_on_rotating_turnt…_a022a9fe.mp4', title: '360° Turntable #9', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-a55f7f4f', file: 'Woman_standing_on_rotating_turnt…_a55f7f4f.mp4', title: '360° Turntable #10', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-cdf48281', file: 'Woman_standing_on_rotating_turnt…_cdf48281.mp4', title: '360° Turntable #11', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
  { id: 'turn-ad64dcde', file: 'Woman_standing_on_turntable_ad64dcde.mp4', title: '360° Turntable #12', category: 'turntable_360', hasVoiceAudio: false, tags: ['turntable', '360'] },
];

export function createEmptyPerformanceDataset(): PerformanceDatasetStore {
  return {
    version: 1,
    updatedAtIso: new Date().toISOString(),
    clips: [],
  };
}

/** Upsert a newly captured acting/gait clip into the dataset store (deduplicated by `sourceFile`). */
export function upsertCapturedClip(
  store: PerformanceDatasetStore,
  clip: CapturedPerformanceClip,
): PerformanceDatasetStore {
  const next = store.clips.filter((c) => c.sourceFile !== clip.sourceFile && c.id !== clip.id);
  next.push(clip);
  return {
    version: 1,
    updatedAtIso: new Date().toISOString(),
    clips: next,
  };
}

export async function loadPerformanceDataset(): Promise<PerformanceDatasetStore> {
  try {
    const r = await fetch('/__performance-dataset', { cache: 'no-store' });
    if (r.ok) {
      const parsed = await r.json();
      if (parsed && Array.isArray(parsed.clips)) return parsed as PerformanceDatasetStore;
    }
  } catch { /* fallback to empty */ }
  return createEmptyPerformanceDataset();
}

export async function savePerformanceDataset(store: PerformanceDatasetStore): Promise<boolean> {
  try {
    const r = await fetch('/__performance-dataset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(store),
    });
    return r.ok;
  } catch {
    return false;
  }
}

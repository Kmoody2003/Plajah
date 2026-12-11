// VOX voice types: singers, not just pitch ranges. Each is a body (tract), a way of using the folds
// (open quotient, closure speed, register mix), a breath habit, a nasal colour and a vibrato
// habit, drawn from how the tradition actually sings (sources in docs/endless-hour/voice-study.md §7).
// Overlay a type on a preset's params: { ...TYPES.sopranoSacred, tonicHz: 220 }.

import type { VoiceParams } from './engine';

type T = Partial<VoiceParams>;

// ── women ────────────────────────────────────────────────────────────────────────────────────
/** Western sacred soprano / nun's schola: head-mix, pure vowels, little vibrato, no "ring". */
export const SOPRANO_SACRED: T = {
  sex: 1, closure: 0.09, tract: 1, oq: 0.66, sq: 2.2, tiltHz: 4300, regBase: 0.4, aspiration: 0.16, leak: 0.03,
  jitter: 0.004, shimmer: 0.028, drift: 4, vibRate: 5.6, vibExt: 6, vibDelay: 1.2, singer: 0.05,
  nasality: 0, softBreathy: 0.6, attack: 0.12, release: 0.5, bloom: 0.2,
};
/** Full chest alto: Southern African choirs, spirituals, gospel. Warm, strong low notes. */
export const ALTO_CHEST: T = {
  sex: 1, closure: 0.09, tract: 0.96, oq: 0.58, sq: 2.8, tiltHz: 5400, regBase: 0.05, aspiration: 0.12, leak: 0.02,
  jitter: 0.005, shimmer: 0.035, drift: 5, vibRate: 5.2, vibExt: 16, vibDelay: 0.6, singer: 0.25,
  nasality: 0.04, softBreathy: 0.4, attack: 0.1, release: 0.4, bloom: 0.3,
};
/** Balkan / Georgian women's chest belt: pressed, forward, nasal edge, straight tone, ringing. */
export const BALKAN_BRIGHT: T = {
  sex: 1, closure: 0.045, tract: 1.03, oq: 0.46, sq: 3.2, tiltHz: 7600, regBase: 0, aspiration: 0.06, leak: 0.008,
  jitter: 0.005, shimmer: 0.03, drift: 4, vibRate: 5.5, vibExt: 0, vibDelay: 2, singer: 0.45, bw: 0.85,
  nasality: 0.18, softBreathy: 0.2, attack: 0.05, release: 0.25, bloom: 0.1,
};
/** Arab / Persian / Turkish tarab voice: chest-mix, nasal resonance, quick wide vibrato. */
export const TARAB: T = {
  sex: 1, closure: 0.075, tract: 0.98, oq: 0.55, sq: 2.9, tiltHz: 6800, regBase: 0.1, aspiration: 0.1, leak: 0.016,
  jitter: 0.005, shimmer: 0.035, drift: 4, vibRate: 6.0, vibExt: 24, vibDelay: 0.5, singer: 0.35,
  nasality: 0.14, softBreathy: 0.4, attack: 0.1, release: 0.4, bloom: 0.15,
};
/** Hindustani woman: bright and forward, light head-mix on top, almost no Western vibrato. */
export const HINDUSTANI_F: T = {
  sex: 1, closure: 0.085, tract: 1, oq: 0.6, sq: 2.6, tiltHz: 6000, regBase: 0.2, aspiration: 0.12, leak: 0.02,
  jitter: 0.004, shimmer: 0.03, drift: 4, vibRate: 5.6, vibExt: 4, vibDelay: 1.4, singer: 0.3,
  nasality: 0.1, softBreathy: 0.4, attack: 0.12, release: 0.45, bloom: 0.3,
};
/** Close, breathy, intimate: lullaby, Endless Hour night voice. */
export const BREATHY_INTIMATE: T = {
  sex: 1, closure: 0.12, tract: 1.02, oq: 0.78, sq: 1.8, tiltHz: 3200, regBase: 0.5, aspiration: 0.38, leak: 0.06,
  jitter: 0.006, shimmer: 0.04, drift: 6, vibRate: 5.2, vibExt: 8, vibDelay: 1, singer: 0, nasality: 0.02,
  softBreathy: 0.8, attack: 0.18, release: 0.6, bloom: 0.35,
};
/** High tense women's voice of Plains song and Inuit games: pressed, nasal, no vibrato. */
export const HIGH_TENSE_F: T = {
  sex: 1, closure: 0.045, tract: 1.02, oq: 0.46, sq: 3.2, tiltHz: 8000, regBase: 0, aspiration: 0.08, leak: 0.01,
  jitter: 0.007, shimmer: 0.05, drift: 6, vibExt: 0, singer: 0.35, bw: 0.85, nasality: 0.2, softBreathy: 0.2,
};
/** A girl or young woman: smaller tract, light, little vibrato. */
export const YOUNG_F: T = {
  sex: 1, closure: 0.07, tract: 1.1, oq: 0.64, sq: 2.3, tiltHz: 4800, regBase: 0.35, aspiration: 0.18, leak: 0.028,
  jitter: 0.005, shimmer: 0.035, drift: 5, vibExt: 3, singer: 0, softBreathy: 0.6,
};

/** Operatic (bel canto) soprano: covered, even scale, a strong ring, a full 5.8 Hz vibrato. */
export const BEL_CANTO_F: T = {
  sex: 1, closure: 0.05, tract: 0.99, oq: 0.55, sq: 2.8, tiltHz: 5600, regBase: 0.3, aspiration: 0.07, leak: 0.01,
  jitter: 0.004, shimmer: 0.025, drift: 4, vibRate: 5.8, vibExt: 45, vibDelay: 0.3, singer: 0.6,
  nasality: 0, softBreathy: 0.3, attack: 0.1, release: 0.4, bloom: 0.35,
};
/** Flamenco cante, woman: chest, pressed, a rough edge on the cries, slow wide waver, no Western vibrato. */
export const CANTE_F: T = {
  sex: 1, closure: 0.04, tract: 0.98, oq: 0.44, sq: 3.1, tiltHz: 7000, regBase: 0, aspiration: 0.1, leak: 0.01,
  jitter: 0.008, shimmer: 0.05, drift: 7, vibRate: 4.5, vibExt: 10, vibDelay: 0.6, singer: 0.35,
  nasality: 0.1, softBreathy: 0.3, attack: 0.06, release: 0.3, bloom: 0.25,
};
/** Fado: low chest, dark, intimate, a sob at the ends of lines, a wide late vibrato. */
export const FADO_F: T = {
  sex: 1, closure: 0.08, tract: 0.95, oq: 0.6, sq: 2.6, tiltHz: 4600, regBase: 0.05, aspiration: 0.18, leak: 0.025,
  jitter: 0.006, shimmer: 0.04, drift: 6, vibRate: 5.4, vibExt: 26, vibDelay: 0.7, singer: 0.2,
  nasality: 0.08, softBreathy: 0.5, attack: 0.12, release: 0.5, bloom: 0.4, fryTail: 0.2,
};

// ── men ──────────────────────────────────────────────────────────────────────────────────────
/** Monastic baritone: light, steady, small vibrato late in the note. */
export const CHANT_BARITONE: T = {
  sex: 0, tract: 1, oq: 0.58, sq: 2.4, tiltHz: 3800, aspiration: 0.12, leak: 0.01, jitter: 0.005,
  shimmer: 0.035, drift: 4, vibRate: 5.2, vibExt: 4, vibDelay: 1.5, singer: 0.15, softBreathy: 0.5,
  attack: 0.12, release: 0.5, bloom: 0.15,
};
/** Russian / Slavonic basso profundo (oktavist): huge tract, dark, a hint of creak at the bottom. */
export const ORTHODOX_BASS: T = {
  sex: 0, tract: 0.88, oq: 0.55, sq: 2.2, tiltHz: 2900, aspiration: 0.1, leak: 0.008, jitter: 0.007,
  shimmer: 0.045, drift: 4, vibRate: 4.8, vibExt: 8, vibDelay: 1, singer: 0.3, fryOnset: 0.06, fryTail: 0.35,
  softBreathy: 0.4, attack: 0.15, release: 0.55, bloom: 0.3,
};
/** Bright ringing tenor: strong singer's formant, open vibrato. */
export const TENOR_BRIGHT: T = {
  sex: 0, tract: 1.04, oq: 0.5, sq: 2.8, tiltHz: 6000, aspiration: 0.09, leak: 0.006, jitter: 0.004,
  shimmer: 0.03, drift: 4, vibRate: 5.6, vibExt: 22, vibDelay: 0.5, singer: 0.55, softBreathy: 0.4,
};
/** Maqam / Byzantine psaltis / hazzan: pressed, nasal, quick vibrato, ornament-ready. */
export const MAQAM_NASAL: T = {
  sex: 0, tract: 0.99, oq: 0.46, sq: 2.9, tiltHz: 6500, aspiration: 0.09, leak: 0.008, jitter: 0.005,
  shimmer: 0.04, drift: 4, vibRate: 5.8, vibExt: 26, vibDelay: 0.5, singer: 0.45, nasality: 0.14, softBreathy: 0.3,
};
/** Warm African chest bass-baritone: isicathamiya, gospel, spirituals. */
export const AFRICAN_CHEST: T = {
  sex: 0, tract: 0.95, oq: 0.54, sq: 2.5, tiltHz: 4000, aspiration: 0.12, leak: 0.01, jitter: 0.005,
  shimmer: 0.035, drift: 5, vibRate: 5, vibExt: 12, vibDelay: 0.6, singer: 0.2, softBreathy: 0.5, bloom: 0.45,
};
/** Hindustani man: open, forward, steady. */
export const HINDUSTANI_M: T = {
  sex: 0, tract: 1, oq: 0.52, sq: 2.5, tiltHz: 5200, aspiration: 0.1, leak: 0.008, jitter: 0.005,
  shimmer: 0.035, drift: 4, vibExt: 6, vibDelay: 1.4, singer: 0.3, nasality: 0.08, softBreathy: 0.4,
};
/** Pressed high men's voice of Plains song. */
export const HIGH_TENSE_M: T = {
  sex: 0, tract: 1, oq: 0.4, sq: 3.2, tiltHz: 8500, aspiration: 0.1, leak: 0.006, jitter: 0.008,
  shimmer: 0.06, drift: 6, vibExt: 0, singer: 0.4, bw: 0.85, nasality: 0.15, softBreathy: 0.2,
};

/** Flamenco cante, man (cante jondo): pressed, raw, rough on the peaks, ornaments over a slow waver. */
export const CANTE_M: T = {
  sex: 0, tract: 1, oq: 0.42, sq: 3.1, tiltHz: 7200, aspiration: 0.12, leak: 0.01, jitter: 0.009,
  shimmer: 0.06, drift: 7, vibRate: 4.5, vibExt: 12, vibDelay: 0.6, singer: 0.4, nasality: 0.1, softBreathy: 0.3,
};

export const VOICE_TYPES: Record<string, T> = {
  BEL_CANTO_F, CANTE_F, FADO_F, CANTE_M,
  SOPRANO_SACRED, ALTO_CHEST, BALKAN_BRIGHT, TARAB, HINDUSTANI_F, BREATHY_INTIMATE, HIGH_TENSE_F, YOUNG_F,
  CHANT_BARITONE, ORTHODOX_BASS, TENOR_BRIGHT, MAQAM_NASAL, AFRICAN_CHEST, HINDUSTANI_M, HIGH_TENSE_M,
};

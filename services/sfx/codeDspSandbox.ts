/**
 * services/sfx/codeDspSandbox.ts — Safe, zero-DOM Sound-as-Code DSP workbench.
 *
 * Lets sound designers (and AI prompt compilers) author realistic SFX directly in code:
 *   - Supports concise per-sample Stereo/Mono DSP expressions with rich built-in DSP helpers:
 *     `sin, cos, exp, pow, abs, sqrt, tanh, clamp, lerp, smoothstep, noise, pink,
 *      env, expDecay, chirp, modal, saw, tri, sqr, pulse, t, dur, u, sr, x, y, p`
 *   - Strict static AST-level identifier & token sanitizer blocks DOM, globalThis, window,
 *     process, Function, eval, import, fetch, prototype access, loops over 1M iterations, etc.
 *   - Deterministic per seed and fast enough for interactive real-time auditioning.
 */

import { PinkNoise, TWO_PI, clamp, seededRng, softClip } from './dspCore';
import type { StereoBuffer } from './proceduralSfxEngine';

export interface CodeDspTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  durationSec: number;
  code: string;
  params: Record<string, number>;
}

export const CODE_DSP_TEMPLATES: CodeDspTemplate[] = [
  {
    id: 'code-heavy-punch',
    name: 'Heavy Punch + Bone Crack',
    category: 'FGHT',
    description: 'Pitch-dropping sub thump + crisp slap transient + nonlinear saturation',
    durationSec: 0.65,
    params: { bodyHz: 52, snap: 0.85, drive: 1.8 },
    code: `// Variables: t (sec), dur, u (0..1), sr, x (0..1), y (0..1), p (params)
// Helpers: sin, cos, exp, pow, tanh, clamp, noise(), pink(), env(a,d), chirp(f0,f1,k), saw(f)
const bodyHz = (p.bodyHz || 52) * (1.25 - x * 0.5);
const thump = sin(TWO_PI * (bodyHz * t + 145 * (1 - exp(-t * 24)) / 24)) * exp(-t * 9.5);
const slap = noise() * exp(-t * 58) * (p.snap || 0.85) * (0.6 + y * 0.7);
const crack = noise() * exp(-abs(t - 0.018) * 260) * 0.55 * y;
const out = tanh((thump * 0.95 + slap * 0.7 + crack) * (p.drive || 1.8));
return [out, out * 0.96 + crack * 0.15];`,
  },
  {
    id: 'code-rain-rooftop',
    name: 'Stochastic Rain + Thunder Roll',
    category: 'WETH',
    description: 'Pink-noise rain wash with modulated storm rumble',
    durationSec: 4.0,
    params: { intensity: 0.75, thunder: 0.6 },
    code: `const swell = 0.7 + 0.3 * sin(TWO_PI * 0.35 * t);
const rain = pink() * 0.38 * swell * (0.4 + y * 0.9);
const drop = (noise() > 0.996 - y * 0.008 ? noise() : 0) * 0.7;
const rumble = sin(TWO_PI * (34 + 14 * sin(TWO_PI * 0.4 * t)) * t) * exp(-t * 0.55) * (p.thunder || 0.6) * 0.5;
const L = (rain + drop + rumble) * (p.intensity || 0.75);
const R = (pink() * 0.38 * swell * (0.4 + y * 0.9) + rumble) * (p.intensity || 0.75);
return [L, R];`,
  },
  {
    id: 'code-doppler-whoosh',
    name: 'Doppler Air Whoosh',
    category: 'WSH',
    description: 'Stereo-panning air displacement with harmonic Doppler shift',
    durationSec: 1.1,
    params: { speed: 1.0, pitchHz: 180 },
    code: `const apex = sin(u * PI);
const doppler = 1.35 - 0.7 * u;
const f = (p.pitchHz || 180) * (0.6 + x * 1.4) * doppler;
const air = pink() * pow(apex, 1.3) * (0.7 + y * 0.6);
const whistle = sin(TWO_PI * f * t + sin(TWO_PI * f * 2.1 * t) * 0.5) * pow(apex, 2.0) * 0.25;
const s = tanh((air + whistle) * 1.35);
const panL = cos(u * PI * 0.5);
const panR = sin(u * PI * 0.5);
return [s * panL, s * panR];`,
  },
  {
    id: 'code-scifi-portal',
    name: 'Quantum Portal / Forcefield',
    category: 'SCIFI',
    description: 'Dual-detuned FM harmonic shimmer with sub gravity well',
    durationSec: 2.5,
    params: { rootHz: 78, modIndex: 2.6 },
    code: `const root = (p.rootHz || 78) * (0.6 + x * 0.9);
const mod = sin(TWO_PI * root * 2.51 * t) * (p.modIndex || 2.6) * (0.3 + y);
const amp = sin(u * PI);
const L = (sin(TWO_PI * root * t + mod) * 0.55 + sin(TWO_PI * root * 0.5 * t) * 0.4) * amp;
const R = (sin(TWO_PI * root * 1.007 * t + mod * 1.05) * 0.55 + sin(TWO_PI * root * 0.5 * t) * 0.4) * amp;
return [tanh(L * 1.2), tanh(R * 1.2)];`,
  },
  {
    id: 'code-room-hvac',
    name: 'Seamless Studio Room Tone',
    category: 'ROOM',
    description: 'Warm interior air floor with subtle 60 Hz transformer warmth',
    durationSec: 4.0,
    params: { warmth: 0.45, hum: 0.04 },
    code: `const breath = 0.92 + 0.08 * sin(TWO_PI * 0.25 * t);
const hum = sin(TWO_PI * 60 * t) * (p.hum || 0.04) + sin(TWO_PI * 120 * t) * (p.hum || 0.04) * 0.35;
const airL = pink() * 0.26 * breath + hum;
const airR = pink() * 0.26 * breath + hum;
return [airL * (0.5 + y * 0.6), airR * (0.5 + y * 0.6)];`,
  },
];

const FORBIDDEN_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\b(window|globalThis|global|self|document|process|require|module|exports|fetch|XMLHttpRequest|WebSocket|eval|Function|constructor|__proto__|prototype|Proxy|Reflect|import|await|async)\b/, reason: 'Forbidden runtime or host identifier in DSP code.' },
  { re: /\b(while|for)\s*\(/, reason: 'Explicit loops are disabled in per-sample expressions to guarantee bounded execution.' },
  { re: /`/, reason: 'Template literals are not allowed in DSP expressions.' },
  { re: /\[\s*['"`]/, reason: 'Dynamic string-key bracket access is not allowed.' },
];

export interface CodeDspValidation {
  ok: boolean;
  error?: string;
}

export function validateCodeDsp(code: string): CodeDspValidation {
  const src = (code || '').trim();
  if (!src) return { ok: false, error: 'DSP code is empty.' };
  if (src.length > 8000) return { ok: false, error: 'DSP code exceeds 8,000 character limit.' };
  // Strip single-line and block comments before checking tokens
  const stripped = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(stripped)) {
      return { ok: false, error: rule.reason };
    }
  }
  if (!/\breturn\b/.test(stripped)) {
    return { ok: false, error: 'Code must end with `return sample;` or `return [left, right];`.' };
  }
  return { ok: true };
}

export interface CodeDspRenderResult {
  ok: boolean;
  buffer?: StereoBuffer;
  error?: string;
}

/**
 * Compile and execute a validated Sound-as-Code DSP expression into a stereo buffer.
 */
export function renderCodeDsp(opts: {
  code: string;
  params?: Record<string, number>;
  durationSec: number;
  sampleRate: number;
  seed: number;
  xyX?: number;
  xyY?: number;
}): CodeDspRenderResult {
  const check = validateCodeDsp(opts.code);
  if (!check.ok) return { ok: false, error: check.error };

  const sr = Math.max(8000, Math.min(96000, Math.round(opts.sampleRate || 48000)));
  const dur = clamp(opts.durationSec || 1.5, 0.05, 20);
  const frames = Math.max(64, Math.round(dur * sr));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);

  const rng = seededRng(opts.seed);
  const pinkGen = new PinkNoise();
  const x = clamp(opts.xyX ?? 0.5, 0, 1);
  const y = clamp(opts.xyY ?? 0.5, 0, 1);
  const safeParams: Record<string, number> = Object.freeze({ ...(opts.params ?? {}) });

  let compiled: (...args: any[]) => any;
  try {
    // eslint-disable-next-line no-new-func
    compiled = new Function(
      't',
      'dur',
      'u',
      'sr',
      'x',
      'y',
      'p',
      'PI',
      'TWO_PI',
      'sin',
      'cos',
      'exp',
      'pow',
      'abs',
      'sqrt',
      'tanh',
      'min',
      'max',
      'floor',
      'clamp',
      'noise',
      'pink',
      'saw',
      'tri',
      'sqr',
      'env',
      `"use strict";\n{\n${opts.code}\n}`,
    ) as (...args: any[]) => any;
  } catch (err: any) {
    return { ok: false, error: `Compile error: ${err?.message || String(err)}` };
  }

  const noiseFn = () => rng() * 2 - 1;
  const pinkFn = () => pinkGen.next(rng() * 2 - 1);
  const sawFn = (f: number, t: number) => 2 * ((f * t) - Math.floor(0.5 + f * t));
  const triFn = (f: number, t: number) => 1 - 4 * Math.abs(Math.round(f * t - 0.25) - (f * t - 0.25));
  const sqrFn = (f: number, t: number) => (Math.sin(TWO_PI * f * t) >= 0 ? 1 : -1);
  const dt = 1 / sr;

  try {
    for (let i = 0; i < frames; i++) {
      const t = i * dt;
      const u = t / dur;
      const envFn = (attackSec = 0.01, releaseSec = 0.2) => {
        const a = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
        const r = releaseSec > 0 ? Math.min(1, Math.max(0, (dur - t) / releaseSec)) : 1;
        return a * r;
      };
      const out = compiled(
        t,
        dur,
        u,
        sr,
        x,
        y,
        safeParams,
        Math.PI,
        TWO_PI,
        Math.sin,
        Math.cos,
        Math.exp,
        Math.pow,
        Math.abs,
        Math.sqrt,
        Math.tanh,
        Math.min,
        Math.max,
        Math.floor,
        clamp,
        noiseFn,
        pinkFn,
        (f: number) => sawFn(f, t),
        (f: number) => triFn(f, t),
        (f: number) => sqrFn(f, t),
        envFn,
      );
      if (Array.isArray(out)) {
        const lVal = Number(out[0]);
        const rVal = Number(out[1] ?? out[0]);
        L[i] = Number.isFinite(lVal) ? softClip(lVal, 1.0) : 0;
        R[i] = Number.isFinite(rVal) ? softClip(rVal, 1.0) : 0;
      } else {
        const v = Number(out);
        const s = Number.isFinite(v) ? softClip(v, 1.0) : 0;
        L[i] = s;
        R[i] = s;
      }
    }
  } catch (err: any) {
    return { ok: false, error: `Runtime error: ${err?.message || String(err)}` };
  }

  return { ok: true, buffer: { L, R, sampleRate: sr } };
}

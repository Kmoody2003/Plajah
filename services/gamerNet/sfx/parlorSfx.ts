// Parlor sound effects — every card, board and dice table shares these. Everything is synthesized with Web
// Audio (no files to fetch), so the first click makes sound even offline. One AudioContext for the Parlor,
// shared with the Rhythm Checkers groove engine so the beat and the clacks stay on one clock.
//
// Sound on/off and volume live per device (plajah.parlor.sfx.v1). The context starts suspended until the
// first user gesture; play() before that is a no-op rather than an error.
import { useEffect, useState } from 'react';

export type SfxName =
  | 'tick'      // select a piece / card
  | 'wood'      // chess or checker set down
  | 'capture'   // a piece taken
  | 'crown'     // checker kinged / pawn promoted
  | 'check'     // chess check
  | 'domino'    // tile laid on the felt
  | 'card'      // a card played or flipped
  | 'draw'      // a card or tile drawn to the hand
  | 'deal'      // a fresh hand dealt
  | 'shuffle'   // riffle
  | 'sweep'     // trick gathered
  | 'chips'     // chips into the pot
  | 'turn'      // your turn (online)
  | 'win' | 'lose' | 'tie'
  | 'nope';     // not allowed

const KEY = 'plajah.parlor.sfx.v1';
const EVT = 'plajah:parlor-sfx';
interface SfxPrefs { on: boolean; vol: number }
function readPrefs(): SfxPrefs {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p && typeof p.on === 'boolean') return { on: p.on, vol: clamp(Number(p.vol ?? 0.8), 0, 1) }; } catch { /* default */ }
  return { on: true, vol: 0.8 };
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
let prefs: SfxPrefs = typeof window === 'undefined' ? { on: true, vol: 0.8 } : readPrefs();

export function setSfxPrefs(next: Partial<SfxPrefs>) {
  prefs = { on: next.on ?? prefs.on, vol: clamp(next.vol ?? prefs.vol, 0, 1) };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  if (master && ctx) master.gain.setTargetAtTime(prefs.on ? prefs.vol : 0, ctx.currentTime, 0.02);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVT));
}
export function useSfxPrefs(): [SfxPrefs, (p: Partial<SfxPrefs>) => void] {
  const [p, setP] = useState(prefs);
  useEffect(() => { const h = () => setP(prefs); window.addEventListener(EVT, h); return () => window.removeEventListener(EVT, h); }, []);
  return [p, setSfxPrefs];
}

// ── context ─────────────────────────────────────────────────────────────────────
let ctx: AudioContext | null = null;
let master: GainNode | null = null;   // everything (sfx + groove) — follows the sound toggle
let sfxBus: GainNode | null = null;
let noise: AudioBuffer | null = null;

/** The Parlor's AudioContext (created on first use). Returns null where Web Audio is missing. */
export function parlorAudio(): { ctx: AudioContext; out: GainNode } | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = prefs.on ? prefs.vol : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.003; comp.release.value = 0.15;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    const len = Math.floor(ctx.sampleRate * 1.5);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Browsers keep audio locked until a gesture: unlock on the first tap anywhere.
    const unlock = () => { void ctx?.resume(); };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return { ctx, out: master! };
}

// ── voices ──────────────────────────────────────────────────────────────────────
const jit = (v: number, amt: number) => v * (1 + (Math.random() * 2 - 1) * amt);

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/** Filtered noise burst (wood knocks, card snaps, riffles). */
function burst(c: AudioContext, out: AudioNode, t: number, o: { type: BiquadFilterType; f: number; q?: number; peak: number; a?: number; d: number; f2?: number }) {
  const src = c.createBufferSource(); src.buffer = noise;
  const flt = c.createBiquadFilter(); flt.type = o.type; flt.frequency.setValueAtTime(o.f, t); flt.Q.value = o.q ?? 1;
  if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t + (o.a ?? 0.002) + o.d);
  const g = c.createGain(); env(g, t, o.peak, o.a ?? 0.002, o.d);
  src.connect(flt).connect(g).connect(out);
  src.start(t, Math.random() * 1.2); src.stop(t + (o.a ?? 0.002) + o.d + 0.05);
}

/** Pitched tone with a decay envelope (body thumps, chimes, stabs). */
function tone(c: AudioContext, out: AudioNode, t: number, o: { f: number; f2?: number; type?: OscillatorType; peak: number; a?: number; d: number; lp?: number }) {
  const osc = c.createOscillator(); osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.a ?? 0.003) + o.d);
  const g = c.createGain(); env(g, t, o.peak, o.a ?? 0.003, o.d);
  let node: AudioNode = osc;
  if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
  node.connect(g).connect(out);
  osc.start(t); osc.stop(t + (o.a ?? 0.003) + o.d + 0.05);
}

/** A bell partial set: fundamental + inharmonic overtones (crown, chips, wins). */
function bell(c: AudioContext, out: AudioNode, t: number, f: number, peak: number, d: number) {
  tone(c, out, t, { f, peak, d });
  tone(c, out, t, { f: f * 2.76, peak: peak * 0.35, d: d * 0.5 });
  tone(c, out, t, { f: f * 5.4, peak: peak * 0.12, d: d * 0.25 });
}

function woodKnock(c: AudioContext, out: AudioNode, t: number, pitch = 1, peak = 0.7) {
  burst(c, out, t, { type: 'bandpass', f: jit(1300 * pitch, 0.08), q: 7, peak: peak * 0.9, d: 0.05 });
  tone(c, out, t, { f: jit(210 * pitch, 0.05), f2: 110 * pitch, peak: peak * 0.8, d: 0.07 });
  burst(c, out, t, { type: 'highpass', f: 4500, peak: peak * 0.15, d: 0.012 });
}

const SYNTH: Record<SfxName, (c: AudioContext, o: AudioNode, t: number) => void> = {
  tick: (c, o, t) => { tone(c, o, t, { f: jit(2300, 0.03), peak: 0.12, d: 0.03 }); },
  wood: (c, o, t) => woodKnock(c, o, t, jit(1, 0.04)),
  capture: (c, o, t) => {
    woodKnock(c, o, t, 1.15, 0.75);
    woodKnock(c, o, t + 0.075, 0.9, 0.55);
    burst(c, o, t + 0.09, { type: 'bandpass', f: 900, f2: 300, q: 1.5, peak: 0.12, d: 0.18 }); // piece slid off
  },
  crown: (c, o, t) => { [880, 1108.7, 1318.5, 1760].forEach((f, i) => bell(c, o, t + i * 0.07, f, 0.22, 0.6)); },
  check: (c, o, t) => {
    tone(c, o, t, { f: 659, type: 'triangle', peak: 0.28, d: 0.16 });
    tone(c, o, t + 0.11, { f: 988, type: 'triangle', peak: 0.3, d: 0.3 });
  },
  domino: (c, o, t) => {
    burst(c, o, t, { type: 'bandpass', f: jit(3200, 0.1), q: 9, peak: 0.6, d: 0.04 });
    tone(c, o, t, { f: jit(2150, 0.05), peak: 0.18, d: 0.06 });
    burst(c, o, t + 0.035, { type: 'bandpass', f: jit(2600, 0.1), q: 9, peak: 0.3, d: 0.03 });
    tone(c, o, t, { f: 160, f2: 90, peak: 0.35, d: 0.06 });
  },
  card: (c, o, t) => {
    burst(c, o, t, { type: 'bandpass', f: 5200, f2: 1800, q: 0.9, peak: 0.45, a: 0.004, d: 0.07 });
    burst(c, o, t + 0.05, { type: 'lowpass', f: 900, peak: 0.18, d: 0.04 }); // lands on felt
  },
  draw: (c, o, t) => { burst(c, o, t, { type: 'bandpass', f: 1800, f2: 4200, q: 0.8, peak: 0.3, a: 0.03, d: 0.12 }); },
  deal: (c, o, t) => { for (let i = 0; i < 5; i++) SYNTH.card(c, o, t + i * 0.075); },
  shuffle: (c, o, t) => {
    for (let i = 0; i < 26; i++) burst(c, o, t + i * 0.022 + Math.random() * 0.006, { type: 'bandpass', f: jit(3800, 0.25), q: 2, peak: 0.16 + 0.1 * Math.sin((i / 26) * Math.PI), d: 0.018 });
    burst(c, o, t + 0.62, { type: 'lowpass', f: 700, peak: 0.3, d: 0.06 }); // squared up
  },
  sweep: (c, o, t) => { burst(c, o, t, { type: 'bandpass', f: 1200, f2: 3800, q: 0.7, peak: 0.28, a: 0.06, d: 0.22 }); },
  chips: (c, o, t) => {
    for (let i = 0; i < 4; i++) {
      const at = t + i * 0.045 + Math.random() * 0.015;
      tone(c, o, at, { f: jit(4100, 0.12), peak: 0.13, d: 0.07 });
      tone(c, o, at, { f: jit(6900, 0.1), peak: 0.06, d: 0.04 });
      burst(c, o, at, { type: 'highpass', f: 6000, peak: 0.1, d: 0.01 });
    }
  },
  turn: (c, o, t) => { bell(c, o, t, 784, 0.18, 0.35); bell(c, o, t + 0.1, 1046.5, 0.2, 0.5); },
  win: (c, o, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, o, t + i * 0.1, { f, type: 'sawtooth', lp: 2600, peak: 0.16, a: 0.01, d: i === 3 ? 0.9 : 0.22 }));
    [1046.5, 1318.5, 1568].forEach(f => bell(c, o, t + 0.42, f, 0.1, 1.1));
  },
  lose: (c, o, t) => { [392, 349.23, 293.66].forEach((f, i) => tone(c, o, t + i * 0.16, { f, type: 'triangle', peak: 0.2, a: 0.01, d: i === 2 ? 0.7 : 0.2 })); },
  tie: (c, o, t) => { tone(c, o, t, { f: 523.25, type: 'triangle', peak: 0.18, d: 0.25 }); tone(c, o, t + 0.14, { f: 523.25, type: 'triangle', peak: 0.16, d: 0.4 }); },
  nope: (c, o, t) => { tone(c, o, t, { f: 140, f2: 95, type: 'square', lp: 500, peak: 0.25, d: 0.12 }); },
};

let lastAt: Partial<Record<SfxName, number>> = {};
/** Play one Parlor sound now (or `delay` seconds from now). Cheap to call; repeats within 25 ms collapse. */
export function playSfx(name: SfxName, delay = 0) {
  if (!prefs.on) return;
  const a = parlorAudio();
  if (!a || a.ctx.state !== 'running' || !sfxBus) return;
  const t = a.ctx.currentTime + Math.max(0, delay);
  if ((lastAt[name] ?? -1) > t - 0.025) return;
  lastAt[name] = t;
  try { SYNTH[name](a.ctx, sfxBus, t + 0.005); } catch { /* a node failed to start: never break the game */ }
}

/** Play a short run of sounds, spaced out (e.g. a multi-jump). */
export function playSfxSeq(names: SfxName[], gap = 0.09) {
  names.forEach((n, i) => playSfx(n, i * Math.max(0.03, gap)));
}

/** Test hook: reset the repeat guard. */
export function _resetSfxGuard() { lastAt = {}; }

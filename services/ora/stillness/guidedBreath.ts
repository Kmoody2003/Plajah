// Guided breathing, as on-screen text that follows the music's own breath.
//
// The script is a plain markdown document (docs/endless-hour/guided-breathing.md) so it can be
// written and edited in Tela like any other doc; parseGuide() reads its `## section` / `- line`
// structure. cueAt() is a pure function of the session state: the same moment gives the same
// words on every screen, and the words can never drift from the sound because they are driven by
// the same breathPhase the producer composes to (inhale = first 40% of the breath).

import type { ArcPhase, SessionState } from './emotionalEngine';

export interface GuideScript {
  technique: string[];
  in: string[];
  out: string[];
  phases: Partial<Record<ArcPhase, string[]>>;
}

export function parseGuide(md: string): GuideScript {
  const out: GuideScript = { technique: [], in: [], out: [], phases: {} };
  let section = '';
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^##\s+(.+)$/.exec(line);
    if (h) { section = h[1].trim().toLowerCase(); continue; }
    const li = /^[-*]\s+(.+)$/.exec(line);
    if (!li || !section) continue;
    const text = li[1].trim();
    if (section === 'technique') out.technique.push(text);
    else if (section === 'in') out.in.push(text);
    else if (section === 'out') out.out.push(text);
    else if (['arrival', 'settling', 'depth', 'turn', 'return'].includes(section)) {
      (out.phases[section as ArcPhase] ??= []).push(text);
    }
  }
  return out;
}

export interface Cue {
  /** The words, or '' for nothing on screen. */
  text: string;
  /** 0..1 — already shaped (fade in, hold, fade out). */
  opacity: number;
  /** 0..1 — the breath, for the text to expand with on the inhale. */
  breath: number;
  kind: 'breath' | 'guide' | 'technique' | 'none';
}

const hash = (n: number) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0; x ^= x >>> 13; return Math.imul(x, 0xc2b2ae35) >>> 0; };
const bell = (x: number) => Math.sin(Math.PI * Math.max(0, Math.min(1, x)));

/**
 * What the screen says at this moment.
 *
 * Rhythm: a guide line every ~7 breaths, held across two; breath cues only while the session is
 * pacing and only for the first four breaths of each guide cycle — enough to lead, not nag. Depth
 * is mostly silent: a word there should be rare.
 */
export function cueAt(state: SessionState, script: GuideScript, seed = 0, settlingStartSec?: number): Cue {
  const B = Math.max(4, state.breathRate);
  const k = Math.floor(state.t / B);                  // which breath
  const p = state.breathPhase;                        // 0..1 within it
  const inhale = p < 0.4;
  const breath = inhale ? p / 0.4 : 1 - (p - 0.4) / 0.6;
  const none: Cue = { text: '', opacity: 0, breath, kind: 'none' };

  // The technique, once, across the first four breaths of Settling.
  if (settlingStartSec !== undefined && script.technique.length) {
    const since = (state.t - settlingStartSec) / B;
    if (since >= 0 && since < 4) {
      const line = script.technique[Math.min(script.technique.length - 1, Math.floor(since / 2))];
      return { text: line, opacity: bell((since % 2) / 2) * 0.9, breath, kind: 'technique' };
    }
  }

  const cycle = state.phase === 'depth' ? 14 : 7;
  const pos = k % cycle;
  const lines = script.phases[state.phase] ?? [];
  // Guide line: breaths 4–5 of the cycle, faded across both.
  if (lines.length && pos >= cycle - 3 && pos < cycle - 1) {
    const line = lines[hash(Math.floor(k / cycle) + seed) % lines.length];
    const x = (pos - (cycle - 3) + p) / 2;
    return { text: line, opacity: bell(x) * 0.85, breath, kind: 'guide' };
  }
  // Breath cues: the first four breaths of the cycle, while pacing, never in Depth.
  if (state.pacing && state.phase !== 'depth' && pos < 4) {
    const pool = inhale ? script.in : script.out;
    if (!pool.length) return none;
    const text = pool[hash(k * 2 + (inhale ? 0 : 1) + seed) % pool.length];
    const local = inhale ? p / 0.4 : (p - 0.4) / 0.6;
    return { text, opacity: bell(local) * 0.75, breath, kind: 'breath' };
  }
  return none;
}

// Guided breathing and meditation, as on-screen text that follows the music's own breath.
//
// The script is a plain markdown document (docs/endless-hour/guided-breathing.md) so it can be
// written and edited in Tela like any other doc; parseGuide() reads its `## section` / `- line`
// structure. cueAt() is a pure function of the session state: the same moment gives the same
// words on every screen, and the words can never drift from the sound because they are driven by
// the same breathPhase the producer composes to.
//
// PRACTICES (2026-12-05). The hour is no longer one technique. Each stretch of the arc carries a
// practice — a breath pattern, or an attention practice on a natural breath — chosen
// deterministically from the seed and what the music is doing:
//   Settling   resonance breathing · long exhale · box breathing · cyclic sighing (4-7-8 for sleep)
//   Depth      deep listening · body scan · counting breaths · open awareness
//   any phase  chanting with the monks (when the monk voices sing) · riding the pulse (during the
//              Velvet Groove and the Transcendence Session)
//   Turn/Return loving-kindness, then coming back
// A pattern only re-divides the music's breath (its length never changes), so the pace the score
// breathes at and the pace on screen stay one and the same.

import type { ArcPhase, SessionState } from './emotionalEngine';

/** Fractions of one breath. They sum to 1. `topUp` is a second, short inhale (the cyclic sigh). */
export interface BreathPattern { in: number; topUp?: number; holdIn?: number; out: number; holdOut?: number }

export type PracticeId =
  | 'arrive' | 'resonance' | 'extended' | 'box' | 'relax478' | 'sigh'
  | 'listening' | 'bodyscan' | 'count' | 'openAware'
  | 'chant' | 'pulse' | 'metta' | 'return';

export interface Practice {
  id: PracticeId;
  name: string;
  /** What to do, plainly. `{bpm}` is replaced with the breaths a minute. */
  pace: string;
  /** What it helps with, in a clause. */
  helps: string;
  pattern: BreathPattern;
  /** Show in/out cues and lead the breath (false = a natural breath; the words guide attention). */
  paced: boolean;
  /** Guide lines in order (a body scan walks the body) rather than at random. */
  ordered?: boolean;
  /** Words for each part of the breath when paced. */
  cue?: { in?: string[]; topUp?: string[]; holdIn?: string[]; out?: string[]; holdOut?: string[] };
}

const NATURAL: BreathPattern = { in: 0.4, out: 0.6 };

export const PRACTICES: Record<PracticeId, Practice> = {
  arrive: { id: 'arrive', name: 'Arriving', pace: 'just notice the breath — no need to change it yet', helps: 'Noticing first lets the body slow on its own', pattern: NATURAL, paced: false },
  resonance: { id: 'resonance', name: 'Resonance breathing', pace: 'about {bpm} breaths a minute · longer out than in', helps: 'Steadies the heart rhythm and settles a busy mind', pattern: { in: 0.4, out: 0.6 }, paced: true },
  extended: { id: 'extended', name: 'Long exhale', pace: 'out for twice as long as in', helps: 'A long out-breath leans the body toward rest', pattern: { in: 0.33, out: 0.67 }, paced: true,
    cue: { out: ['all the way out', 'slowly, slowly out', 'let the out-breath be long'] } },
  box: { id: 'box', name: 'Box breathing', pace: 'in · hold · out · rest — four equal sides', helps: 'Even counts give a wandering mind something steady to hold', pattern: { in: 0.25, holdIn: 0.25, out: 0.25, holdOut: 0.25 }, paced: true,
    cue: { holdIn: ['hold, softly', 'and hold'], holdOut: ['rest', 'empty, and rest'] } },
  relax478: { id: 'relax478', name: 'The 4-7-8 breath', pace: 'in for four · hold for seven · out for eight', helps: 'The long hold and longer out-breath invite sleep', pattern: { in: 0.21, holdIn: 0.37, out: 0.42 }, paced: true,
    cue: { holdIn: ['hold', 'hold, and soften'], out: ['out, slowly', 'a long, quiet out-breath'] } },
  sigh: { id: 'sigh', name: 'Cyclic sighing', pace: 'in through the nose · a little more · a long sigh out', helps: 'The double in-breath and long sigh ease stress quickly', pattern: { in: 0.27, topUp: 0.1, out: 0.63 }, paced: true,
    cue: { in: ['in through the nose'], topUp: ['a little more'], out: ['and sigh it out', 'a long, slow sigh'] } },
  listening: { id: 'listening', name: 'Deep listening', pace: 'follow one sound until it is gone', helps: 'Resting on a fading tone quiets the thinking mind', pattern: NATURAL, paced: false },
  bodyscan: { id: 'bodyscan', name: 'Body scan', pace: 'attention moves slowly through the body', helps: 'Releases tension you may not know you are holding', pattern: NATURAL, paced: false, ordered: true },
  count: { id: 'count', name: 'Counting breaths', pace: 'count each out-breath, one to ten, then begin again', helps: 'A simple anchor for a mind that likes to wander', pattern: NATURAL, paced: false },
  openAware: { id: 'openAware', name: 'Open awareness', pace: 'let everything come and go', helps: 'Spaciousness — holding experience without gripping it', pattern: NATURAL, paced: false },
  chant: { id: 'chant', name: 'Chanting with the monks', pace: 'hum softly on the out-breath, with their voices', helps: 'Humming lengthens the exhale and you feel it in the chest', pattern: { in: 0.4, out: 0.6 }, paced: true,
    cue: { in: ['breathe in'], out: ['hmm…', 'hum with them', 'let the voice hum'] } },
  pulse: { id: 'pulse', name: 'Riding the pulse', pace: 'let the breath ride the rhythm · in, and out', helps: 'Moving energy through the body, then letting it settle', pattern: { in: 0.5, out: 0.5 }, paced: true,
    cue: { in: ['in with the beat', 'rise'], out: ['out, and sway', 'let it move you'] } },
  metta: { id: 'metta', name: 'Loving-kindness', pace: 'offer the words silently — to you, then outward', helps: 'Warmth toward yourself and others', pattern: NATURAL, paced: false },
  return: { id: 'return', name: 'Coming back', pace: 'slowly, at your own pace', helps: 'Carrying the stillness into the day', pattern: NATURAL, paced: false },
};

export interface GuideScript {
  technique: string[];
  in: string[];
  out: string[];
  phases: Partial<Record<ArcPhase, string[]>>;
  /** `## practice: <id>` sections. */
  practices: Partial<Record<PracticeId, string[]>>;
  /** `## mantras` and `## mantras: <context>` — text and an optional source after `|`. */
  mantras: Record<string, Array<{ text: string; source?: string }>>;
}

export function parseGuide(md: string): GuideScript {
  const out: GuideScript = { technique: [], in: [], out: [], phases: {}, practices: {}, mantras: {} };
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
    } else if (section.startsWith('practice:')) {
      const id = section.slice(9).trim() as PracticeId;
      const known = (Object.keys(PRACTICES) as PracticeId[]).find((k) => k.toLowerCase() === id.toLowerCase());
      if (known) (out.practices[known] ??= []).push(text);
    } else if (section === 'mantras' || section.startsWith('mantras:')) {
      const ctx = section === 'mantras' ? 'all' : section.slice(8).trim();
      const [t, src] = text.split('|').map((x) => x.trim());
      (out.mantras[ctx] ??= []).push(src ? { text: t, source: src } : { text: t });
    }
  }
  return out;
}

/** What the music is doing, for the guide to follow. */
export interface GuideContext {
  /** A Velvet Groove or Transcendence Session movement is playing. */
  elevated?: boolean;
  /** The monk voices are in this movement. */
  chant?: boolean;
  intention?: string;
}

const hash = (n: number) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0; x ^= x >>> 13; return Math.imul(x, 0xc2b2ae35) >>> 0; };
const bell = (x: number) => Math.sin(Math.PI * Math.max(0, Math.min(1, x)));

const SETTLING_ROTATION: PracticeId[] = ['resonance', 'extended', 'box', 'sigh'];
const DEPTH_ROTATION: PracticeId[] = ['listening', 'bodyscan', 'count', 'openAware'];

/** The practice for this moment. Blocks are long (3.5 min settling, 5 min depth) — a practice
 *  needs time to work — and each block's choice is fixed by the seed, so every screen agrees. */
export function practiceAt(state: SessionState, seed = 0, ctx: GuideContext = {}): Practice {
  if (state.phase === 'arrival') return PRACTICES.arrive;
  if (ctx.elevated) return PRACTICES.pulse;
  if (ctx.chant && state.phase !== 'return') return PRACTICES.chant;
  if (state.phase === 'settling') {
    const block = Math.floor(state.t / 210);
    if (ctx.intention === 'sleep' && block % 2 === 1) return PRACTICES.relax478;
    return PRACTICES[SETTLING_ROTATION[(block + (seed % 4)) % SETTLING_ROTATION.length]];
  }
  if (state.phase === 'depth') {
    const block = Math.floor(state.t / 300);
    return PRACTICES[DEPTH_ROTATION[(block + (hash(seed) % 4)) % DEPTH_ROTATION.length]];
  }
  if (state.phase === 'turn') return PRACTICES.metta;
  return state.phaseProgress < 0.35 ? PRACTICES.metta : PRACTICES.return;
}

export type BreathPart = 'in' | 'topUp' | 'holdIn' | 'out' | 'holdOut';

/** Where in the pattern a breath phase (0..1) falls, how far through that part, and the breath's
 *  fullness (0 empty .. 1 full) — the curve the wave draws. */
export function breathShape(p: number, pat: BreathPattern): { part: BreathPart; local: number; fullness: number } {
  const x = ((p % 1) + 1) % 1;
  const ease = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, u)));
  const topUp = pat.topUp ?? 0, holdIn = pat.holdIn ?? 0, holdOut = pat.holdOut ?? 0;
  const firstTop = topUp ? 0.82 : 1;           // the first in-breath fills to ~82%, the top-up to full
  let a = 0;
  if (x < (a += pat.in)) { const u = x / pat.in; return { part: 'in', local: u, fullness: ease(u) * firstTop }; }
  if (topUp && x < (a += topUp)) { const u = (x - (a - topUp)) / topUp; return { part: 'topUp', local: u, fullness: firstTop + (1 - firstTop) * ease(u) }; }
  if (holdIn && x < (a += holdIn)) { const u = (x - (a - holdIn)) / holdIn; return { part: 'holdIn', local: u, fullness: 1 }; }
  if (x < (a += pat.out)) { const u = (x - (a - pat.out)) / pat.out; return { part: 'out', local: u, fullness: 1 - ease(u) }; }
  const u = holdOut ? (x - a) / holdOut : 1;
  return { part: 'holdOut', local: Math.min(1, u), fullness: 0 };
}

export interface Cue {
  /** The words, or '' for nothing on screen. */
  text: string;
  /** 0..1 — already shaped (fade in, hold, fade out). */
  opacity: number;
  /** 0..1 — the breath, for the text to expand with on the inhale. */
  breath: number;
  kind: 'breath' | 'guide' | 'technique' | 'none';
  practice: Practice;
  part: BreathPart;
}

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/**
 * What the screen says at this moment.
 *
 * Rhythm: a guide line every ~7 breaths (14 in Depth), held across two; breath cues only for paced
 * practices and only for the first four breaths of each cycle — enough to lead, not nag. A new
 * practice is named across its first two breaths. Counting shows the count on each out-breath, for
 * the first ten breaths of the block, then leaves the counting to you.
 */
export function cueAt(state: SessionState, script: GuideScript, seed = 0, settlingStartSec?: number, ctx: GuideContext = {}): Cue {
  const B = Math.max(4, state.breathRate);
  const k = Math.floor(state.t / B);                  // which breath
  const p = state.breathPhase;                        // 0..1 within it
  const practice = practiceAt(state, seed, ctx);
  const shape = breathShape(p, practice.pattern);
  const breath = shape.fullness;
  const inhale = shape.part === 'in' || shape.part === 'topUp';
  const base = { breath, practice, part: shape.part };
  const none: Cue = { text: '', opacity: 0, kind: 'none', ...base };

  // The technique, once, across the first four breaths of Settling.
  if (settlingStartSec !== undefined && script.technique.length) {
    const since = (state.t - settlingStartSec) / B;
    if (since >= 0 && since < 4) {
      const line = script.technique[Math.min(script.technique.length - 1, Math.floor(since / 2))];
      return { text: line, opacity: bell((since % 2) / 2) * 0.9, kind: 'technique', ...base };
    }
  }

  // A practice is named when it begins: the first two breaths after it changes.
  const prev = practiceAt({ ...state, t: state.t - 2 * B, breathPhase: p }, seed, ctx);
  const prev1 = practiceAt({ ...state, t: state.t - B, breathPhase: p }, seed, ctx);
  if (prev.id !== practice.id && practice.id !== 'arrive') {
    const into = prev1.id === practice.id ? 1 + p : p;
    return { text: `${practice.name} — ${practice.pace.replace('{bpm}', String(Math.round(60 / B)))}`, opacity: bell(into / 2) * 0.88, kind: 'technique', ...base };
  }

  const cycle = state.phase === 'depth' ? 14 : 7;
  const pos = k % cycle;
  const lines = script.practices[practice.id]?.length ? script.practices[practice.id]! : (script.phases[state.phase] ?? []);
  // Guide line: the last breaths of the cycle, faded across two.
  if (lines.length && pos >= cycle - 3 && pos < cycle - 1) {
    const n = Math.floor(k / cycle);
    const line = practice.ordered ? lines[n % lines.length] : lines[hash(n + seed) % lines.length];
    const x = (pos - (cycle - 3) + p) / 2;
    return { text: line, opacity: bell(x) * 0.85, kind: 'guide', ...base };
  }
  // Counting breaths: the count on each out-breath for the first ten breaths of the block.
  if (practice.id === 'count' && !inhale) {
    const blockStart = Math.floor(state.t / 300) * 300;
    const nth = Math.floor((state.t - blockStart) / B);
    if (nth < 10) return { text: NUMBERS[nth], opacity: bell(shape.local) * 0.7, kind: 'guide', ...base };
  }
  // Breath cues: the first four breaths of the cycle, paced practices only, never in Depth unless
  // the practice itself is paced (chanting, the pulse).
  if (practice.paced && (practice.id !== 'resonance' || state.pacing) && (state.phase !== 'depth' || practice.id === 'chant' || practice.id === 'pulse') && pos < 4) {
    const own = practice.cue?.[shape.part];
    const pool = own?.length ? own : shape.part === 'in' ? script.in : shape.part === 'out' ? script.out : [];
    if (!pool.length) return none;
    const text = pool[hash(k * 5 + ['in', 'topUp', 'holdIn', 'out', 'holdOut'].indexOf(shape.part) + seed) % pool.length];
    return { text, opacity: bell(shape.local) * 0.75, kind: 'breath', ...base };
  }
  return none;
}

/** A mantra for the left column: one every ~80 s, from the context's own list when there is one. */
export function mantraAt(t: number, script: GuideScript, seed = 0, ctx: GuideContext = {}): { text: string; source?: string; opacity: number; key: number } | null {
  const pool = (ctx.elevated && script.mantras.elevated?.length ? script.mantras.elevated
    : ctx.chant && script.mantras.chant?.length ? script.mantras.chant
    : script.mantras.all) ?? [];
  if (!pool.length) return null;
  const SPAN = 80;
  const n = Math.floor(t / SPAN);
  const x = (t % SPAN) / SPAN;
  // In over 8 s, held, out over 8 s, then ~6 s of nothing between mantras.
  const opacity = x < 0.1 ? x / 0.1 : x < 0.825 ? 1 : x < 0.925 ? 1 - (x - 0.825) / 0.1 : 0;
  const m = pool[hash(n * 7 + seed) % pool.length];
  return { ...m, opacity, key: n };
}

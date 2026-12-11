// The MEKA drummer — plays a written groove the way a particular drummer would, bar after bar.
// The groove (styles.ts) is the idea: which drums, on which 16ths, accented or ghosted. The drummer
// is the person: their timing (swing amount and grid, a push or lay-back for the whole kit, each
// drum's own lean — a snare that drags, hats that rush — and how loose they are), their touch
// (accents, how hard, how even, ghost notes under the groove), what their hi-hat foot and hand do
// (opening, barks, pedal, rolls and triplets), their fill vocabulary and where fills land (the end
// of every 4, 8 or 16 bars, with pickups in between), the crash on the downbeat after a fill, and
// small bar-to-bar changes so a loop never repeats verbatim.
//
// Built on what humanizeDrums.ts (Marcus's pocket on MEKA patterns) and handDrumPerformer.ts
// (Amara's hand drums) do — the same seedable rng and gaussian scatter — but in milliseconds rather
// than fractions of a step, so a drummer feels the same at 70 BPM and at 174.
// Deterministic for a seed: the same preset and seed give the same take; "another take" = new seed.
// Pure: no audio, no doc. toPatterns() writes a performance into MEKA patterns.

import type { MeloNote, Pattern, Step } from '../grooveDoc';
import type { DrumRole, RolePads } from './roles';

// ── The groove: what is written ───────────────────────────────────────────────

/**
 * One lane per drum, 16 characters a bar (spaces and | are ignored, for reading):
 *   .  rest            x  a hit          X  an accent        g  a ghost note
 *   o  open hi-hat (on a hat lane; elsewhere a hit)          f  a flam (grace + hit)
 *   r  two 32nds in the step     q  three 32nd-triplets in the step
 *   t  three 16th-triplets across this step and the next (write the next as '.')
 *   T  three 8th-triplets across the beat (write the next three as '.')
 */
export interface Groove {
  id: string;
  name: string;
  family: StyleFamilyId;
  hint: string;
  /** Default tempo and the range the style lives in. */
  bpm: number;
  tempo: [number, number];
  /** Where the backbeat is: 2 and 4, or 3 (half-time) — accents, ghosts and fills follow it. */
  backbeat: 'two-four' | 'three';
  lanes: Partial<Record<DrumRole, string>>;
  /** Era kit that suits it (eraKits.ts) and a recorded MEKA kit, when one does. */
  kit: string;
  recorded?: string;
}

export type StyleFamilyId =
  | 'breakbeat' | 'dnb' | 'hiphop' | 'rnb' | 'neosoul' | 'funk' | 'soul'
  | 'rock' | 'metal' | 'reggae' | 'latin' | 'house';

// ── The drummer: how it is played ─────────────────────────────────────────────

export type FillKind =
  | 'snare-16ths' | 'tom-run' | 'snare-tom' | 'linear' | 'triplet-toms' | 'flams'
  | 'roll-32' | 'break-chop' | 'hat-roll' | 'gallop' | 'timbale' | 'stop' | 'triplet-snare';

export interface Drummer {
  id: string;
  name: string;
  family: StyleFamilyId;
  /** One line on how they play. */
  blurb: string;
  /** Grooves (ids) this drummer is offered with in the browser. */
  grooves: string[];
  feel: {
    /** MPC-style swing, 50 = straight … 75 = hard shuffle; 66.7 is a triplet. */
    swing: number;
    swingGrid: 16 | 8;
    /** Whole-kit lean in ms: − ahead of the beat (pushing), + behind (laid back). */
    pushMs: number;
    /** Each drum's own lean on top, in ms (a lazy snare, an eager hat). */
    roleMs?: Partial<Record<DrumRole, number>>;
    /** Human scatter, ms (about one standard deviation). 0 = a machine. */
    jitterMs: number;
    /** Slow wander of the whole time feel, ms — the unquantized, leaning players. */
    driftMs?: number;
  };
  touch: {
    /** Overall velocity scale (0.6 soft … 1.1 hard). */
    level: number;
    /** 0 even … 1 strong accents. */
    range: number;
    /** Velocity scatter (± points). */
    velJitter: number;
    /** How the hat/ride hand accents. */
    hatAccent: 'quarters' | 'offbeats' | 'eighths' | 'even';
    /** 0 … 1: snare ghost notes added under the groove. */
    ghosts: number;
    ghostVel: [number, number];
  };
  hats: {
    /** 0 … 1: chance an offbeat closed hat opens (a bark). */
    openness: number;
    /** 0 … 1: pedal hat with the foot on 2 and 4 (or on 8ths when riding the ride). */
    pedal: number;
    /** 0 … 1: hat rolls — 32nds and triplets in place of 16ths (trap and drill hands). */
    rolls: number;
  };
  fills: {
    /** A full fill at the end of every N bars. */
    every: 4 | 8 | 16;
    /** 0 … 1: a short pickup at the other four-bar ends. */
    pickup: number;
    vocab: FillKind[];
    /** Length of a full fill in beats. */
    beats: 1 | 2 | 4;
    /** Crash (with the kick) on the downbeat after a full fill. */
    crash: boolean;
    /** 0 … 1: how many notes of a fill are played (airy … every note). */
    density: number;
  };
  vary: {
    /** 0 … 1: per bar, chance the kick moves or adds a note. */
    kick: number;
    /** 0 … 1: per bar, chance the hat hand changes something. */
    hats: number;
    /** 0 … 1: notes dropped off the beat now and then. */
    drop: number;
  };
}

// ── The performance ───────────────────────────────────────────────────────────

export interface PlayedHit {
  role: DrumRole;
  /** Where it was written, in 16ths from the start (straight grid). */
  grid: number;
  /** After swing. */
  swung: number;
  /** Where it was played (swing + push + lean + scatter), in 16ths. */
  pos: number;
  vel: number;
  /** Part of a fill, a pickup, a crash after a fill, a ghost, or the groove. */
  part: 'groove' | 'ghost' | 'fill' | 'pickup' | 'crash';
}

export interface BarInfo { fill: 'full' | 'pickup' | null; fillKind?: FillKind; crash: boolean }

export interface DrumPerformance { bars: number; bpm: number; hits: PlayedHit[]; barInfo: BarInfo[] }

export interface PerformDrumsOptions {
  groove: Groove;
  drummer: Drummer;
  bars: number;
  bpm?: number;
  seed: number;
  /** Override the drummer's fill spacing; 0 = no fills (feel only). */
  fillEvery?: 0 | 4 | 8 | 16;
}

/** The most a hit moves from its (swung) place for push + lean + scatter + drift, in ms. */
export const MAX_HUMAN_MS = 60;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const seedOf = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const HAT_ROLES = new Set<DrumRole>(['chat', 'ohat', 'phat', 'ride']);
const ROLE_VEL: Partial<Record<DrumRole, number>> = { chat: 0.8, phat: 0.62, ride: 0.82, ohat: 0.88, perc: 0.78, rim: 0.86, tomHi: 0.95, tomMid: 0.95, tomLow: 0.97 };

/** Written hits of one groove bar: position in 16ths (within the bar), role, kind. */
interface Written { pos: number; role: DrumRole; kind: 'n' | 'a' | 'g' }

/** Parse a lane string into its bars. */
export function laneBars(lane: string): string[] {
  const clean = lane.replace(/[\s|]/g, '');
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += 16) out.push(clean.slice(i, i + 16).padEnd(16, '.'));
  return out;
}

export function grooveBars(g: Groove): number {
  return Math.max(1, ...Object.values(g.lanes).map((l) => laneBars(l!).length));
}

function writtenBar(g: Groove, bar: number): Written[] {
  const out: Written[] = [];
  for (const [roleKey, lane] of Object.entries(g.lanes)) {
    const role = roleKey as DrumRole;
    const bars = laneBars(lane!);
    const s = bars[bar % bars.length];
    for (let i = 0; i < 16; i++) {
      const c = s[i];
      const r: DrumRole = c === 'o' && (role === 'chat' || role === 'phat') ? 'ohat' : role;
      switch (c) {
        case 'x': case 'o': out.push({ pos: i, role: r, kind: 'n' }); break;
        case 'X': out.push({ pos: i, role, kind: 'a' }); break;
        case 'g': out.push({ pos: i, role, kind: 'g' }); break;
        case 'f': out.push({ pos: i - 0.18, role, kind: 'g' }, { pos: i, role, kind: 'a' }); break;
        case 'r': out.push({ pos: i, role, kind: 'n' }, { pos: i + 0.5, role, kind: 'g' }); break;
        case 'q': for (let k = 0; k < 3; k++) out.push({ pos: i + k / 3, role, kind: k ? 'g' : 'n' }); break;
        case 't': for (let k = 0; k < 3; k++) out.push({ pos: i + (k * 2) / 3, role, kind: 'n' }); break;
        case 'T': for (let k = 0; k < 3; k++) out.push({ pos: i + (k * 4) / 3, role, kind: k ? 'n' : 'a' }); break;
      }
    }
  }
  return out;
}

/** Swing: within each swing cell, the first half is stretched to `pct` of the cell. */
export function swingPos(pos: number, pct: number, grid: 16 | 8): number {
  const cell = grid === 16 ? 2 : 4;
  const p = clamp(pct, 50, 75) / 100;
  const base = Math.floor(pos / cell) * cell;
  const x = (pos - base) / cell;
  const y = x < 0.5 ? (x / 0.5) * p : p + ((x - 0.5) / 0.5) * (1 - p);
  return base + y * cell;
}

export function performDrums(o: PerformDrumsOptions): DrumPerformance {
  const { groove: g, drummer: d } = o;
  const bpm = o.bpm ?? g.bpm;
  const stepMs = 60000 / bpm / 4;
  const rand = rng(o.seed);
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  const every = o.fillEvery ?? d.fills.every;
  const bars = Math.max(1, Math.floor(o.bars));
  const gBars = grooveBars(g);
  const backbeat = g.backbeat === 'three' ? [8] : [4, 12];
  const driftPhase = rand() * Math.PI * 2;
  const hits: PlayedHit[] = [];
  const barInfo: BarInfo[] = [];

  const fullAt = (b: number) => every > 0 && (b + 1) % every === 0;
  // The loop wraps: bar 0 follows the last bar, so it gets the crash if the last bar is a fill.
  const crashAt = (b: number) => d.fills.crash && every > 0 && (b > 0 ? fullAt(b - 1) : fullAt(bars - 1));

  const velOf = (role: DrumRole, pos: number, kind: Written['kind'], part: PlayedHit['part']): number => {
    if (kind === 'g') return Math.round(clamp(d.touch.ghostVel[0] + rand() * (d.touch.ghostVel[1] - d.touch.ghostVel[0]), 1, 127));
    const inBar = ((pos % 16) + 16) % 16;
    let metric: number;
    if (HAT_ROLES.has(role)) {
      const onQ = Math.abs(inBar % 4) < 0.01, onE = Math.abs(inBar % 2) < 0.01;
      metric = d.touch.hatAccent === 'quarters' ? (onQ ? 1 : onE ? 0.35 : 0.1)
        : d.touch.hatAccent === 'offbeats' ? (onE && !onQ ? 1 : onQ ? 0.4 : 0.15)
        : d.touch.hatAccent === 'eighths' ? (onE ? 0.9 : 0.2) : 0.6;
    } else {
      metric = inBar < 0.01 ? 1 : backbeat.some((b) => Math.abs(inBar - b) < 0.01) ? 0.95 : Math.abs(inBar % 4) < 0.01 ? 0.6 : Math.abs(inBar % 2) < 0.01 ? 0.35 : 0.2;
    }
    const kindVel = kind === 'a' ? 118 : 98;
    const shaped = kindVel * (ROLE_VEL[role] ?? 1) * d.touch.level * (1 + d.touch.range * (metric - 0.6) * 0.45);
    const v = shaped * (part === 'crash' ? 1.02 : 1) + gauss() * d.touch.velJitter;
    return Math.round(clamp(v, 8, 127));
  };

  const put = (bar: number, pos: number, role: DrumRole, vel: number, part: PlayedHit['part']) => {
    const grid = bar * 16 + pos;
    if (grid < 0 || grid >= bars * 16) return;
    const swung = bar * 16 + swingPos(pos, d.feel.swing, d.feel.swingGrid);
    const drift = d.feel.driftMs ? Math.sin(driftPhase + grid / 7) * d.feel.driftMs : 0;
    const ms = clamp(d.feel.pushMs + (d.feel.roleMs?.[role] ?? 0) + gauss() * d.feel.jitterMs + drift, -MAX_HUMAN_MS, MAX_HUMAN_MS);
    const posPlayed = Math.max(0, swung + ms / stepMs);
    hits.push({ role, grid: Math.round(grid * 1000) / 1000, swung: Math.round(swung * 1000) / 1000, pos: Math.round(posPlayed * 10000) / 10000, vel, part });
  };

  for (let bar = 0; bar < bars; bar++) {
    const full = fullAt(bar);
    const pickup = !full && every > 0 && (bar + 1) % 4 === 0 && rand() < d.fills.pickup;
    const crash = crashAt(bar);
    const fillFrom = full ? 16 - d.fills.beats * 4 : pickup ? 14 : 16;
    const fillKind = full ? d.fills.vocab[Math.floor(rand() * d.fills.vocab.length)] : undefined;
    barInfo.push({ fill: full ? 'full' : pickup ? 'pickup' : null, fillKind, crash });

    let written = writtenBar(g, bar % gBars);
    const varies = bar > 0 && !full;

    // Kick variation: move a kick off the beat a 16th, or add a soft one in a gap.
    if (varies && rand() < d.vary.kick) {
      const kicks = written.filter((w) => w.role === 'kick' && w.pos % 4 !== 0);
      const taken = new Set(written.filter((w) => w.role === 'kick').map((w) => w.pos));
      if (kicks.length && rand() < 0.5) {
        const k = kicks[Math.floor(rand() * kicks.length)];
        const to = k.pos + (rand() < 0.5 ? -1 : 1);
        if (to > 0 && to < fillFrom && to % 4 !== 0 && !taken.has(to)) k.pos = to;
      } else {
        const free = [2, 3, 6, 7, 10, 11, 14, 15].filter((p) => !taken.has(p) && p < fillFrom && !backbeat.includes(p));
        if (free.length) written.push({ pos: free[Math.floor(rand() * free.length)], role: 'kick', kind: 'n' });
      }
    }
    // Hat hand: open a hat before the backbeat (a bark), a 32nd double, or skip one.
    if (varies && rand() < d.vary.hats) {
      const hs = written.filter((w) => (w.role === 'chat' || w.role === 'ride') && Number.isInteger(w.pos) && w.pos % 4 !== 0);
      if (hs.length) {
        const h = hs[Math.floor(rand() * hs.length)];
        const r = rand();
        if (h.role === 'chat' && h.pos % 2 === 0 && r < 0.4 + d.hats.openness * 0.4) h.role = 'ohat';
        else if (r < 0.8) written.push({ pos: h.pos + (h.role === 'ride' ? 1 : 0.5), role: h.role, kind: 'g' });
        else written = written.filter((w) => w !== h);
      }
    }
    // Barks: offbeat 8th hats open on their own, more for open-handed players.
    for (const w of written) if (w.role === 'chat' && w.pos % 4 === 2 && rand() < d.hats.openness * 0.18) w.role = 'ohat';
    // Rolls: a beat of hats becomes 32nds or triplets (most often on the last beat).
    if (d.hats.rolls > 0) {
      for (let beat = 0; beat < 4; beat++) {
        const start = beat * 4;
        if (start >= fillFrom || rand() > d.hats.rolls * (beat === 3 ? 0.7 : 0.3)) continue;
        written = written.filter((w) => !(w.role === 'chat' && w.pos >= start && w.pos < start + 4));
        const kind = rand();
        const n = kind < 0.45 ? 8 : kind < 0.8 ? 6 : 12; // 32nds, 16th triplets, 32nd triplets
        for (let k = 0; k < n; k++) written.push({ pos: start + (k * 4) / n, role: 'chat', kind: k % (n / 2) === 0 ? 'n' : 'g' });
      }
    }
    // Pedal hat with the foot: on 2 and 4 under a ride, on the backbeat otherwise.
    if (d.hats.pedal > 0 && rand() < d.hats.pedal) {
      const riding = written.some((w) => w.role === 'ride');
      for (const p of riding ? [4, 12] : [4, 12].filter(() => !written.some((w) => w.role === 'chat'))) {
        if (p < fillFrom) written.push({ pos: p, role: 'phat', kind: 'n' });
      }
    }

    for (const w of written) {
      if (w.pos >= fillFrom - 0.001) continue; // the fill takes this space
      if (varies && w.pos % 4 !== 0 && w.kind !== 'a' && rand() < d.vary.drop * 0.12) continue;
      if (crash && w.pos === 0 && (w.role === 'chat' || w.role === 'ohat' || w.role === 'ride')) continue; // the crash replaces the hat on the one
      put(bar, w.pos, w.role, velOf(w.role, w.pos, w.kind, w.kind === 'g' ? 'ghost' : 'groove'), w.kind === 'g' ? 'ghost' : 'groove');
    }
    // Ghost notes on the snare, in the gaps around the backbeat.
    if (d.touch.ghosts > 0) {
      const snareAt = new Set(written.filter((w) => w.role === 'snare').map((w) => Math.round(w.pos)));
      for (let pos = 1; pos < fillFrom; pos++) {
        if (snareAt.has(pos) || pos % 4 === 0) continue;
        const nearBack = backbeat.some((b) => Math.abs(pos - b) <= 1) ? 1.4 : 0.7;
        if (rand() < d.touch.ghosts * 0.28 * nearBack) put(bar, pos, 'snare', velOf('snare', pos, 'g', 'ghost'), 'ghost');
      }
    }
    if (crash) {
      put(bar, 0, 'crash', velOf('crash', 0, 'a', 'crash'), 'crash');
      if (!written.some((w) => w.role === 'kick' && w.pos === 0)) put(bar, 0, 'kick', velOf('kick', 0, 'a', 'crash'), 'crash');
    }
    if (full && fillKind) playFill(fillKind, bar, fillFrom);
    else if (pickup) {
      const role: DrumRole = rand() < 0.5 ? 'snare' : 'tomHi';
      put(bar, 14, role, Math.round(clamp(70 * d.touch.level + rand() * 15, 1, 127)), 'pickup');
      put(bar, 15, rand() < 0.5 ? 'snare' : 'tomMid', Math.round(clamp(88 * d.touch.level + rand() * 15, 1, 127)), 'pickup');
    }
  }

  function playFill(kind: FillKind, bar: number, from: number) {
    const len = 16 - from;
    const rise = (p: number) => 0.72 + 0.38 * ((p - from) / Math.max(1, len));
    const v = (p: number, scale = 1) => Math.round(clamp(104 * d.touch.level * rise(p) * scale + gauss() * d.touch.velJitter, 20, 127));
    const keep = (p: number) => p === from || p >= 15 || rand() < 0.55 + d.fills.density * 0.45;
    const toms: DrumRole[] = ['tomHi', 'tomMid', 'tomLow'];
    // Fill notes stay inside their bar (the next bar's one belongs to the crash).
    const fput = (p: number, role: DrumRole, vel: number) => { if (p < 16) put(bar, p, role, vel, 'fill'); };
    const f = (p: number, role: DrumRole, scale = 1) => { if (keep(p)) fput(p, role, v(p, scale)); };
    switch (kind) {
      case 'snare-16ths':
        for (let p = from; p < 16; p++) f(p, 'snare', p % 4 === 0 ? 1.08 : 0.92);
        break;
      case 'tom-run':
        for (let p = from; p < 16; p++) f(p, toms[Math.min(2, Math.floor(((p - from) / len) * 3))]);
        for (let p = from; p < 16; p += 4) fput(p, 'kick', v(p, 0.9));
        break;
      case 'snare-tom':
        for (let p = from; p < 16; p++) f(p, p < from + len / 2 ? 'snare' : toms[(p - from) % 2 ? 2 : 1]);
        break;
      case 'linear': {
        const seq: DrumRole[] = ['snare', 'tomHi', 'kick', 'snare', 'tomMid', 'kick', 'tomLow', 'kick'];
        for (let p = from; p < 16; p++) fput(p, seq[(p - from) % seq.length], v(p, seq[(p - from) % seq.length] === 'kick' ? 0.85 : 1));
        break;
      }
      case 'triplet-toms':
        for (let k = 0; k < (len / 4) * 6; k++) { const p = from + (k * 2) / 3; if (keep(Math.floor(p))) fput(p, toms[Math.floor(k / 2) % 3], v(p)); }
        break;
      case 'triplet-snare':
        for (let k = 0; k < (len / 4) * 6; k++) { const p = from + (k * 2) / 3; fput(p, k === 0 ? 'snare2' : 'snare', v(p, k % 3 === 0 ? 1.05 : 0.85)); }
        break;
      case 'flams':
        for (let p = from; p < 16; p += 2) { const r: DrumRole = (p - from) % 4 ? 'tomMid' : 'snare'; fput(p - 0.18, r, v(p, 0.55)); fput(p, r, v(p, 1.05)); }
        break;
      case 'roll-32':
        for (let p = from; p < 16; p += 0.5) fput(p, 'snare', v(p, Number.isInteger(p) ? 1 : 0.8));
        fput(from, 'kick', v(from));
        break;
      case 'break-chop': {
        const shape = [0, 3, 6, 8, 10, 13, 14].map((x) => from + (x * len) / 16).filter((p) => p < 16);
        shape.forEach((p, i) => fput(Math.round(p), i % 3 === 1 ? 'kick' : 'snare', v(p, i % 3 === 1 ? 0.95 : 1.05)));
        break;
      }
      case 'hat-roll':
        for (let p = from; p < 16; p += p < from + len / 2 ? 2 / 3 : 0.5) fput(p, 'chat', v(p, 0.75));
        fput(15, 'clap', v(15, 1));
        fput(from, 'sub', v(from));
        break;
      case 'gallop':
        for (let p = from; p < 16; p++) fput(p, 'kick', v(p, 0.85));
        for (let p = from; p < 16; p += 2) f(p, (p - from) % 4 ? toms[(p >> 1) % 3] : 'snare', 1.05);
        break;
      case 'timbale':
        for (let p = from; p < 16; p++) f(p, p % 4 === 0 ? 'snare2' : p % 2 ? 'tomHi' : 'tomMid', p % 4 === 0 ? 1.1 : 0.85);
        break;
      case 'stop':
        fput(from, 'snare', v(from, 1.1));
        fput(from, 'kick', v(from, 1.05));
        if (rand() < 0.6) fput(15, 'snare', v(15, 0.8));
        break;
    }
  }

  hits.sort((a, b) => a.pos - b.pos || a.role.localeCompare(b.role));
  return { bars, bpm, hits, barInfo };
}

/**
 * Write a performance into MEKA patterns of up to four bars each (MEKA's longest pattern), the hits
 * on `pads` (roles → pad index; roles with no pad are skipped). A pad gets one step per 16th; a
 * second hit in the same 16th (flams, rolls, triplets) goes in the pad's note lane, which keeps each
 * note's own micro-timing.
 */
export function toPatterns(perf: DrumPerformance, pads: RolePads, name: string, mkId: () => string, groupIdx = 0): Pattern[] {
  const chunks = Math.ceil(perf.bars / 4);
  const total = perf.bars * 16;
  // A laid-back hit on the very last 16th lands past the end: the loop wraps it to the top.
  const placed = perf.hits.map((h) => {
    let at = h.pos;
    if (Math.round(at) >= total) at -= total;
    const step = Math.max(0, Math.round(at));
    return { h, step, micro: Math.round(clamp(at - step, -0.5, 0.5) * 1000) / 1000 };
  });
  const out: Pattern[] = [];
  for (let c = 0; c < chunks; c++) {
    const barsHere = Math.min(4, perf.bars - c * 4);
    const length = (barsHere * 16) as Pattern['length'];
    const start = c * 64;
    const steps: Pattern['steps'] = {};
    const melo: NonNullable<Pattern['melo']> = {};
    for (const { h, step: abs, micro } of placed) {
      const pad = pads[h.role];
      if (pad === undefined) continue;
      const step = abs - start;
      if (step < 0 || step >= length) continue;
      const row = (steps[pad] ||= {});
      const prev = row[step];
      if (!prev) { const s: Step = { v: h.vel }; if (micro) s.micro = micro; row[step] = s; continue; }
      // Same pad, same 16th: keep the louder one on the step, the other in the note lane.
      let lanePart: { v: number; micro: number };
      if (h.vel > prev.v) { lanePart = { v: prev.v, micro: prev.micro ?? 0 }; row[step] = { v: h.vel, ...(micro ? { micro } : {}) }; }
      else lanePart = { v: h.vel, micro };
      const n: MeloNote = { semi: 0, v: lanePart.v, len: 1 };
      if (lanePart.micro) n.micro = lanePart.micro;
      ((melo[pad] ||= {})[step] ||= []).push(n);
    }
    const p: Pattern = { id: mkId(), name: chunks > 1 ? `${name} ${c + 1}/${chunks}` : name, length, steps };
    if (Object.keys(melo).length) p.melo = melo;
    if (groupIdx > 0) p.groupIdx = groupIdx;
    out.push(p);
  }
  return out;
}

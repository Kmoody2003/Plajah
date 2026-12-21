/**
 * Rollback adapters for the Kith engines: how each one steps a 1/60 s frame, packs an input, and hashes its state for the
 * desync check. Every engine already runs on fixed 1/120 s steps with a seeded random number generator kept in its state, so a
 * frame is two steps. Sounds and effects key on event ids/times that a restore rewinds, so re-simulated frames stay quiet on their own.
 */
import { createState, step, emptyInput, type Input, type State, CIRCUIT_INTRO } from '../engine';
import { courseMorphs, setMorph } from '../course3d';
import { createKombatState, stepKombat, emptyKombatInput, type KombatInput, type KombatState } from '../kombat';
import { createTennisState, stepTennis, emptyTennisInput, type TennisInput, type TennisState, type TennisFormat, type Difficulty } from '../tennis';
import type { CourseId } from '../course3d';
import type { ChoraDifficulty } from '../choraRhythm';
import { hasher, type RollbackGame } from './rollback';

const q = (v: number) => Math.round(Math.max(-1, Math.min(1, v || 0)) * 100);
const uq = (v: unknown) => (Number(v) || 0) / 100;

/** What every player's device needs to build the same match. Sent by the room's host. */
export interface KithMatchConfig {
  game: 'circuit' | 'crystals' | 'rhythm' | 'kombat' | 'tennis';
  /** Kith per player, in game order (seat order). Bots fill the rest of the field. */
  characters: string[];
  seed: number;
  delay: number;
  course?: CourseId;
  rhythmSong?: string;
  rhythmDiff?: ChoraDifficulty;
  tennisFormat?: TennisFormat;
  tennisLevel?: Difficulty;
  doubles?: boolean;
}

/** An online match as a session sees it: the shared config, this device's place in it (`local`, index into `seats`), and the way back to the room. */
export interface NetMatch {
  cfg: KithMatchConfig; local: number; seats: number[]; host: boolean;
  /** rollback packets out / in (the room relay) */
  send(d: string): void; listen(fn: ((d: string) => void) | null): void;
  report(order: number[]): void; again(): void; leave(): void;
}

/* ---------------- Kith Racing, Crystal Scramble, Beat Garden (engine.ts) ---------------- */
export function partyState(c: KithMatchConfig): State {
  const s = createState(c.game as State['game'], c.characters, c.seed >>> 0 || 421, c.course ?? 'crestfall-gardens', c.game === 'rhythm' ? { songId: c.rhythmSong, difficulty: c.rhythmDiff } : undefined);
  /* online races skip most of the course flyover: everyone starts the 3-2-1 together */
  if (c.game === 'circuit') s.time = -3 - Math.min(CIRCUIT_INTRO, 2);
  s.vocaWords = false;
  return s;
}
export function partyGame(c: KithMatchConfig, local: number, send: (p: string) => void, state = partyState(c)): RollbackGame<State, Input> {
  return {
    players: c.characters.length, local, delay: c.delay, state, send,
    frame(s, inputs) {
      step(s, inputs, 1 / 120);
      /* arrow taps (stunt combos) belong to the first half of the frame only */
      step(s, inputs.map(i => (i.taps && i.taps.length ? { ...i, taps: [] } : i)), 1 / 120);
    },
    encode(i) {
      const bits = (i.action ? 1 : 0) | (i.item ? 2 : 0) | (i.special ? 4 : 0) | (i.lanes[0] ? 8 : 0) | (i.lanes[1] ? 16 : 0) | (i.lanes[2] ? 32 : 0) | (i.lanes[3] ? 64 : 0);
      return i.taps && i.taps.length ? [q(i.x), q(i.y), bits, i.taps.slice(0, 8)] : [q(i.x), q(i.y), bits];
    },
    decode(v) {
      const a = Array.isArray(v) ? v : [];
      const b = Number(a[2]) || 0;
      const out: Input = { x: uq(a[0]), y: uq(a[1]), action: !!(b & 1), item: !!(b & 2), special: !!(b & 4), lanes: [!!(b & 8), !!(b & 16), !!(b & 32), !!(b & 64)] };
      if (Array.isArray(a[3])) out.taps = a[3].map(Number).filter(n => n >= 0 && n < 4);
      return out;
    },
    neutral: emptyInput,
    hash(s) {
      const h = hasher();
      h.num(s.time, 600); h.str(s.phase); h.num(s.seed, 1);
      for (const p of s.players) { h.num(p.progress, 4096); h.num(p.lane, 16); h.num(p.x, 16); h.num(p.y, 16); h.num(p.score, 1); h.num(p.finish ?? -1, 600); h.num(p.mps ?? 0, 16); h.str(p.item ?? ''); }
      if (s.race) { h.num(s.race.projectiles.length, 1); h.num(s.race.nextId, 1); }
      return h.value;
    },
    afterRestore(s) {
      /* the live track-morph shapes are kept by course3d outside the state; put them back as this state has them */
      const zones = s.race?.morphs; if (!zones?.length) return;
      courseMorphs(s.course).forEach((_, i) => { const r = zones[i]; if (!r) return; const e = r.m * r.m * (3 - 2 * r.m); setMorph(s.course, i, e, r.kind, r.side); });
    },
    over: s => s.phase === 'finished',
  };
}

/* ---------------- Kart Kombat (kombat.ts) ---------------- */
export function kombatGame(c: KithMatchConfig, local: number, send: (p: string) => void, state = createKombatState(c.characters, c.seed >>> 0 || 777)): RollbackGame<KombatState, KombatInput> {
  return {
    players: c.characters.length, local, delay: c.delay, state, send,
    frame(s, inputs) { stepKombat(s, inputs, 1 / 120); stepKombat(s, inputs, 1 / 120); },
    encode: i => [q(i.x), q(i.y), (i.action ? 1 : 0) | (i.item ? 2 : 0) | (i.special ? 4 : 0)],
    decode(v) { const a = Array.isArray(v) ? v : []; const b = Number(a[2]) || 0; return { x: uq(a[0]), y: uq(a[1]), action: !!(b & 1), item: !!(b & 2), special: !!(b & 4) }; },
    neutral: emptyKombatInput,
    hash(s) {
      const h = hasher(); h.num(s.time, 600); h.str(s.phase); h.num(s.seed, 1);
      for (const k of s.karts as any[]) { h.num(k.x, 16); h.num(k.z, 16); h.num(k.hp ?? 0, 4); h.num(k.lives ?? 0, 1); h.bool(k.eliminated); }
      return h.value;
    },
    over: s => s.phase === 'finished',
  };
}

/* ---------------- Kith Tennis (tennis.ts) ---------------- */
export function tennisState(c: KithMatchConfig): TennisState {
  return createTennisState(c.characters, { venue: c.course ?? 'crestfall-gardens', doubles: !!c.doubles, format: c.tennisFormat ?? 'quick', difficulty: c.tennisLevel ?? 'pro', seed: c.seed });
}
export function tennisGame(c: KithMatchConfig, local: number, send: (p: string) => void, state = tennisState(c)): RollbackGame<TennisState, TennisInput> {
  return {
    players: c.characters.length, local, delay: c.delay, state, send,
    frame(s, inputs) { stepTennis(s, inputs, 1 / 120); stepTennis(s, inputs, 1 / 120); },
    encode: i => [q(i.x), q(i.y), (i.topspin ? 1 : 0) | (i.slice ? 2 : 0) | (i.special ? 4 : 0) | (i.lob ? 8 : 0)],
    decode(v) { const a = Array.isArray(v) ? v : []; const b = Number(a[2]) || 0; return { x: uq(a[0]), y: uq(a[1]), topspin: !!(b & 1), slice: !!(b & 2), special: !!(b & 4), lob: !!(b & 8) }; },
    neutral: emptyTennisInput,
    hash(s) {
      const h = hasher(); h.num(s.time, 600); h.str(s.phase); h.num(s.seed, 1);
      const b = s.ball as any; h.num(b.x, 16); h.num(b.y, 16); h.num(b.z, 16);
      for (const p of s.players as any[]) { h.num(p.x, 16); h.num(p.z ?? 0, 16); }
      h.str(JSON.stringify(s.match));
      return h.value;
    },
    over: s => s.phase === 'finished',
  };
}

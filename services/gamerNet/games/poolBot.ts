// The four people you can play pool against. They think by trying shots in the same physics you play with, then their hands add the small errors
// people make: a hair off line, a little too hard, the tip not quite where they meant. Skill is how small those errors are and how far they look.
// Nothing here bends a ball: once the cue is let go, their shot is a shot like yours. Runs in a worker; pure, no page.

import { cleanShot, isFree, type BallState, type Pocket } from '../../../playkit/physics/billiards';
import { TABLE as T, canPlace, onTable, picks, play, targets, type Call, type PoolMove, type PoolState, type Seat } from './pool';

export interface PoolPlayer {
  id: 'junie' | 'otis' | 'carmen' | 'deacon'; name: string; level: string; about: string;
  /** Usual error in aim (thousandths of a radian), in speed (share), and in where the tip lands (share of the ball's radius). */ aim: number; pace: number; tip: number;
  /** 0 takes the pot in front of them, 1 thinks about where the cue ball stops. */ plan: number;
  /** How many of the best ideas they weigh, and how often they picture each. */ ideas: number; tries: number;
  safety: boolean; banks: boolean; /** Worth added to going for a pot: nerve. */ nerve: number; /** Strikes harder or softer than needed. */ heavy: number; breakSpeed: number;
  /** Seconds over a shot. */ pause: [number, number];
}
export const POOL_PLAYERS: readonly PoolPlayer[] = [
  { id: 'junie', name: 'Junie Bell', level: 'Friendly', about: 'Learning, cheerful, hits it a bit hard.', aim: 7.4, pace: 0.16, tip: 0.07, plan: 0, ideas: 5, tries: 6, safety: false, banks: false, nerve: 0.25, heavy: 1.25, breakSpeed: 6.4, pause: [1.0, 1.8] },
  { id: 'otis', name: 'Otis Marsh', level: 'Steady', about: 'In no hurry. Takes the simple shot.', aim: 3.0, pace: 0.1, tip: 0.05, plan: 0.55, ideas: 10, tries: 10, safety: false, banks: false, nerve: 0.1, heavy: 0.92, breakSpeed: 7.2, pause: [2.0, 3.2] },
  { id: 'carmen', name: 'Carmen Vale', level: 'Sharp', about: 'Goes for long pots, banks and combinations.', aim: 1.45, pace: 0.06, tip: 0.03, plan: 0.9, ideas: 16, tries: 14, safety: true, banks: true, nerve: 0.09, heavy: 1.1, breakSpeed: 8.2, pause: [1.0, 1.9] },
  { id: 'deacon', name: 'Deacon Price', level: 'House pro', about: 'Plans the whole table. Hides the ball if there is no shot.', aim: 0.65, pace: 0.035, tip: 0.018, plan: 1, ideas: 24, tries: 18, safety: true, banks: true, nerve: 0, heavy: 1, breakSpeed: 8.2, pause: [1.5, 2.6] },
];
export const poolPlayer = (id: string): PoolPlayer => POOL_PLAYERS.find((p) => p.id === id) ?? POOL_PLAYERS[0];

export type Idea = 'break' | 'pot' | 'combo' | 'bank' | 'safe' | 'kick' | 'push' | 'pick';
export interface PoolPlan { move: PoolMove; idea: Idea; /** What they were going for. */ call: Call | null; /** Their own view of the chances, 0 to 1. */ chance: number }

const R = T.R, D = 2 * R, hyp = Math.hypot;
interface Spot { x: number; y: number }
/** Where to send a ball so it drops: the middle of the mouth, not the hole behind it. */
const MOUTH: Spot[] = T.pockets.map((p: Pocket) => (p.side ? { x: 0, y: Math.sign(p.y) * (T.hy + 0.012) } : { x: Math.sign(p.x) * (T.hx - 0.012), y: Math.sign(p.y) * (T.hy - 0.012) }));
const bell = (rnd: () => number): number => { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v); };
const inside = (z: number): number => { const t = 1 / (1 + 0.3275911 * z), e = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z); return 1 - e; }; // chance a normal error stays within z·√2 of the middle
/** Is the lane from a to b wide enough for a ball? */
function clear(balls: BallState[], a: Spot, b: Spot, skip: number[], gap = D * 0.995): boolean { const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy; if (l2 < 1e-9) return true; for (const o of balls) { if (!onTable(o) || skip.includes(o.id)) continue; const k = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.y - a.y) * dy) / l2)), ex = a.x + k * dx - o.x, ey = a.y + k * dy - o.y; if (ex * ex + ey * ey < gap * gap) return false; } return true; }
interface Line { ball: number; pocket: number; /** cue aim in radians */ aim: number; /** half the window that still pots, radians */ room: number; cut: number; d1: number; d2: number; kind: 'pot' | 'combo' | 'bank' }

/** How far off the cue may be and still drop `o` when it has to reach `to` within ±w. */
function lineTo(c: Spot, o: Spot, to: Spot, w: number): { aim: number; room: number; cut: number; d1: number; d2: number; g: Spot } | null {
  const d2 = hyp(to.x - o.x, to.y - o.y), ux = (to.x - o.x) / (d2 || 1), uy = (to.y - o.y) / (d2 || 1), g = { x: o.x - ux * D, y: o.y - uy * D }, d1 = hyp(g.x - c.x, g.y - c.y); if (d1 < 1e-4) return null;
  const cos = ((g.x - c.x) * ux + (g.y - c.y) * uy) / d1; if (cos < 0.17) return null; return { aim: Math.atan2(g.y - c.y, g.x - c.x), room: ((w / Math.max(d2, 0.03)) * D * cos) / Math.max(d1, 0.03), cut: Math.acos(Math.min(1, cos)), d1, d2, g };
}
/** How much of a pocket is open to a ball coming from here. */
function mouth(p: number, o: Spot): number { const k = T.pockets[p], dx = MOUTH[p].x - o.x, dy = MOUTH[p].y - o.y, l = hyp(dx, dy) || 1; if (k.side) { const c = Math.abs(dy) / l; return c < 0.42 ? 0 : 0.0645 * c - R * 0.9; } const c = (Math.abs(dx) + Math.abs(dy)) / l / Math.SQRT2; return Math.max(0, 0.058 * c - R * 0.92); }

/** Every straight pot from here, easiest first. */
export function pots(balls: BallState[], c: Spot, want: number[]): Line[] {
  const out: Line[] = []; for (const id of want) { const o = balls.find((b) => b.id === id)!; for (let p = 0; p < 6; p++) { const w = mouth(p, o); if (w <= 0.001) continue; const l = lineTo(c, o, MOUTH[p], w); if (!l || Math.abs(l.g.x) > T.hx - R * 0.6 || Math.abs(l.g.y) > T.hy - R * 0.6 || !clear(balls, o, MOUTH[p], [id, 0]) || !clear(balls, c, l.g, [id, 0])) continue; out.push({ ball: id, pocket: p, aim: l.aim, room: l.room, cut: l.cut, d1: l.d1, d2: l.d2, kind: 'pot' }); } }
  return out.sort((a, b) => b.room - a.room);
}
/** One ball into another, and one cushion for the target ball. */
function fancy(balls: BallState[], c: Spot, want: number[], s: PoolState): Line[] {
  const out: Line[] = [], add = (id: number, pocket: number, ball: number, l: ReturnType<typeof lineTo>, k: number, kind: Line['kind']): void => { if (l && clear(balls, c, l.g, [id, 0])) out.push({ ball, pocket, aim: l.aim, room: l.room * k, cut: l.cut, d1: l.d1, d2: l.d2, kind }); };
  for (const id of want) { const o = balls.find((b) => b.id === id)!;
    if (s.game === 'nine' || want.length > 1) for (const q of balls) if (q.id && q.id !== id && onTable(q) && (s.game === 'nine' || want.includes(q.id))) for (let p = 0; p < 6; p++) { const w = mouth(p, q); if (w <= 0.001 || !clear(balls, q, MOUTH[p], [q.id, id, 0])) continue; const second = lineTo(o, q, MOUTH[p], w); if (!second || second.d1 > 0.7 || !clear(balls, o, second.g, [id, q.id, 0])) continue; add(id, p, q.id, lineTo(c, o, second.g, second.room * second.d1), 1, 'combo'); }
    for (let p = 0; p < 6; p++) for (const [ax, at] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) { const m = MOUTH[p], wall = ax ? at * (T.hx - R) : at * (T.hy - R), to = ax ? { x: 2 * wall - m.x, y: m.y } : { x: m.x, y: 2 * wall - m.y }; if (ax ? Math.sign(m.x) === at : Math.sign(m.y) === at) continue; const k = ax ? (wall - o.x) / (to.x - o.x || 1e-9) : (wall - o.y) / (to.y - o.y || 1e-9), bx = o.x + (to.x - o.x) * k, by = o.y + (to.y - o.y) * k; if (k <= 0 || k >= 1 || (ax ? Math.abs(by) > T.hy - 0.12 : Math.abs(bx) > T.hx - 0.12 || Math.abs(bx) < 0.1)) continue; if (!clear(balls, o, { x: bx, y: by }, [id, 0]) || !clear(balls, { x: bx, y: by }, m, [id, 0])) continue; add(id, p, id, lineTo(c, o, to, 0.026), 0.6, 'bank'); } }
  return out.sort((a, b) => b.room - a.room);
}

/** Chance of a pot for a hand with this much error (radians). */
const odds = (room: number, err: number): number => inside(room / (err * Math.SQRT2));
/** How good the table looks to the player at it: the chance of their best pot, or below nothing when they cannot even see a ball of theirs. */
export function outlook(s: PoolState, err: number): number {
  const want = targets(s), c = s.balls[0]; if (s.hand === 'any') return 0.95; if (s.hand === 'kitchen' || !onTable(c)) return 0.7; const best = pots(s.balls, c, want); if (best.length) return Math.min(0.97, odds(best[0].room, err) + 0.12 * (best[1] ? odds(best[1].room, err) : 0));
  return want.some((id) => { const o = s.balls.find((b) => b.id === id)!; return clear(s.balls, c, o, [id, 0], D * 0.7); }) ? 0 : -0.2;
}
const RIVAL = 0.0017; // the hand they expect across the table
/** Chance of winning the rack from here, roughly. */
function worth(s: PoolState, me: Seat, p: PoolPlayer): number {
  if (s.last?.won !== undefined && s.phase !== 'shot') return s.last.won === me ? 1 : 0; const v = (e: number): number => 0.25 + 0.6 * e;
  if (s.phase === 'ask') return 0.5 - Math.abs(v(outlook({ ...s, phase: 'shot' }, RIVAL)) - 0.5);
  if (s.turn !== me) return 1 - v(outlook(s, RIVAL)); const e = outlook(s, p.aim / 1000); return v(p.plan * e + (1 - p.plan) * 0.6);
}

interface Try { aim: number; speed: number; side: number; top: number; at?: [number, number]; call: Call | null; safe?: boolean; push?: boolean; idea: Idea; room: number; v: number }
const moveOf = (t: Try, e = { a: 0, v: 1, s: 0, t: 0 }): Extract<PoolMove, { t: 'shot' }> => ({ t: 'shot', shot: cleanShot({ ax: Math.cos(t.aim + e.a) * 1e6, ay: Math.sin(t.aim + e.a) * 1e6, speed: t.speed * e.v * 1000, side: (t.side + e.s) * 1000, top: (t.top + e.t) * 1000, raise: 0 }), call: t.call, ...(t.at ? { at: t.at } : {}), ...(t.safe ? { safe: true } : {}), ...(t.push ? { push: true } : {}) });

export function planPool(s: PoolState, p: PoolPlayer, rnd: () => number = Math.random): PoolPlan {
  const me = s.turn, slip = (k = 1): { a: number; v: number; s: number; t: number } => ({ a: (bell(rnd) * p.aim * k) / 1000, v: Math.min(1.5, Math.max(0.6, 1 + bell(rnd) * p.pace)), s: bell(rnd) * p.tip, t: bell(rnd) * p.tip });
  if (s.phase === 'ask') { const list = picks(s), e = outlook({ ...s, phase: 'shot' }, p.aim / 1000), pick = s.ask === 'pushed' ? (e > 0.42 ? 'play' : 'pass') : s.ask === 'badBreak' ? (p.breakSpeed > 7 ? 'rebreak' : 'play') : s.hand !== 'none' || e > 0.35 ? 'spot' : 'rebreak'; return { move: { t: 'pick', pick: list.includes(pick) ? pick : list[0] }, idea: 'pick', call: null, chance: e }; }
  if (s.phase === 'break') { // from a little to one side, square into the front ball
    const y = (s.game === 'nine' ? 0.3 : 0.12) * (rnd() < 0.5 ? 1 : -1), x = T.headX - 0.02, one = s.balls.filter((b) => b.id && onTable(b)).sort((a, b) => a.x - b.x)[0], e = slip(0.6);
    const t: Try = { aim: Math.atan2(one.y - y, one.x - x), speed: p.breakSpeed, side: 0, top: 0.06, at: [Math.round(x * 1e6), Math.round(y * 1e6)], call: null, idea: 'break', room: 0, v: 0 }; return { move: moveOf(t, { ...e, v: Math.min(1.06, e.v) }), idea: 'break', call: null, chance: 0.5 }; }

  const want = targets(s), err = p.aim / 1000, ideas: Try[] = [], test = (t: Try): number => { const r = play(s, me, moveOf(t), true); return !r ? -1 : r.state.last?.foul ? 0 : worth(r.state, me, p); /* a foul is never an idea */ }, fair = (t: Try): boolean => { const r = play(s, me, moveOf(t), true), l = r?.state.last; return !!l && l.down.includes(t.call!.ball) && !l.foul; };
  // ── where to shoot from ──
  const from: Array<{ c: Spot; at?: [number, number]; lines: Line[] }> = [];
  if (s.hand === 'none') { const c = s.balls[0], straight = pots(s.balls, c, want); from.push({ c, lines: [...straight.slice(0, 8), ...(p.banks || !straight.length ? fancy(s.balls, c, want, s).slice(0, 5) : [])] }); }
  else {
    const angles = p.plan > 0.8 ? [0, 0.3, -0.3, 0.6, -0.6] : p.plan > 0 ? [0, 0.3, -0.3] : [0.12, -0.2], far = p.plan > 0.8 ? [0.28, 0.5] : [0.35]; const spots: typeof from = [];
    for (const id of want) { const o = s.balls.find((b) => b.id === id)!; for (let k = 0; k < 6; k++) { const w = mouth(k, o); if (w <= 0.001 || !clear(s.balls, o, MOUTH[k], [id, 0])) continue; const a = Math.atan2(MOUTH[k].y - o.y, MOUTH[k].x - o.x); for (const da of angles) for (const d of far) { const x = o.x - Math.cos(a) * D - Math.cos(a + da) * d, y = o.y - Math.sin(a) * D - Math.sin(a + da) * d; if (!canPlace(s, x, y)) continue; const at: [number, number] = [Math.round(x * 1e6), Math.round(y * 1e6)], c = { x: at[0] / 1e6, y: at[1] / 1e6 }, l = pots(s.balls, c, [id]).find((q) => q.pocket === k); if (l) spots.push({ c, at, lines: [l] }); } } }
    spots.sort((a, b) => b.lines[0].room - a.lines[0].room); from.push(...spots.slice(0, p.ideas * 2));
    if (!from.length) for (let i = 0; i < 400 && from.length < 3; i++) { const x = s.hand === 'kitchen' ? T.headX - rnd() * 0.5 : (rnd() * 2 - 1) * 1.1, y = (rnd() * 2 - 1) * 0.55; if (!canPlace(s, x, y)) continue; const at: [number, number] = [Math.round(x * 1e6), Math.round(y * 1e6)]; from.push({ c: { x: at[0] / 1e6, y: at[1] / 1e6 }, at, lines: pots(s.balls, { x, y }, want).slice(0, 4) }); }
  }
  // ── each pot, at a few speeds and heights ──
  const speeds = p.plan > 0.8 ? [0.72, 1, 1.4, 2] : p.plan > 0 ? [0.85, 1.25] : [1], tops = p.plan > 0.8 ? [0, 0.34, -0.36] : p.plan > 0 ? [0, 0.22] : [0], sides = p.plan === 1 ? [0, 0.22, -0.22] : [0];
  for (const f of from) for (const l of f.lines) {
    const base = Math.min(5.2, Math.max(0.75, (0.85 + 0.75 * l.d1 + 0.95 * l.d2 / Math.max(0.35, Math.cos(l.cut))) * (l.kind === 'bank' ? 1.5 : 1))) * p.heavy, one: Try = { aim: l.aim, speed: base, side: 0, top: 0, at: f.at, call: { ball: l.ball, pocket: l.pocket }, idea: l.kind, room: l.room, v: 0 };
    // balls push each other a little off the drawn line: look for the middle of what really drops
    const mid = (t: Try, step: number, n: number): number | null => { let lo = 0, hi = 0, on = false; for (let i = 0; i <= n && !on; i++) for (const k of i ? [i, -i] : [0]) if (fair({ ...t, aim: t.aim + k * step })) { lo = hi = k; on = true; break; } if (!on) return null; while (hi < n + 3 && fair({ ...t, aim: t.aim + (hi + 1) * step })) hi++; while (lo > -n - 3 && fair({ ...t, aim: t.aim + (lo - 1) * step })) lo--; return t.aim + ((lo + hi) / 2) * step; };
    const step = Math.max(0.00025, l.room * 0.45), a = mid(one, step, l.kind === 'pot' ? 5 : 9); if (a === null) continue;
    for (const k of speeds) for (const top of tops) for (const side of sides) { if (side && (top || from.length > 1)) continue; const t: Try = { ...one, aim: a, speed: Math.min(6.5, base * k), top, side }; if (!fair(t)) { const b = mid(t, step, 2); if (b === null) continue; t.aim = b; } t.v = test(t); ideas.push(t); }
  }
  // ── nothing to pot, or a player who knows when not to: hide the cue ball, or at least hit something ──
  const easy = Math.max(0, ...ideas.map((t) => odds(t.room, err)));
  if (!ideas.length || (p.safety && easy < 0.72)) for (const f of from.slice(0, 1)) for (const id of want.slice(0, 4)) { const o = s.balls.find((b) => b.id === id)!, d = hyp(o.x - f.c.x, o.y - f.c.y), a = Math.atan2(o.y - f.c.y, o.x - f.c.x), wide = Math.asin(Math.min(0.95, D / d)); for (let k = -4; k <= 4; k++) for (const speed of p.safety ? [0.6, 1, 1.6, 2.5] : [1.4]) { const t: Try = { aim: a + (k / 4.6) * wide, speed: speed * (0.8 + d * 0.4), side: 0, top: 0, at: f.at, call: null, safe: true, idea: 'safe', room: 0, v: 0 }; t.v = test(t); if (t.v > 0.12) ideas.push(t); } }
  if (!ideas.length) { const f = from[0], n = p.plan > 0.8 ? 240 : 120; for (let i = 0; i < n; i++) for (const speed of [1.8, 3.2]) { const t: Try = { aim: (i / n) * 6.283185307, speed, side: 0, top: 0, at: f?.at, call: { ball: want[0], pocket: 0 }, idea: 'kick', room: 0, v: 0 }; t.v = test(t); if (t.v > 0.12) ideas.push(t); } }
  if (s.canPush && p.safety && !ideas.some((t) => t.v > 0.62 && odds(t.room, err) > 0.55)) for (let i = 0; i < 60; i++) { const t: Try = { aim: rnd() * 6.283185307, speed: 0.4 + rnd() * 1.6, side: 0, top: 0, call: null, push: true, idea: 'push', room: 0, v: 0 }; t.v = test(t); if (t.v > 0.3) ideas.push(t); }
  if (!ideas.length) { const o = s.balls.find((b) => b.id === want[0])!, c = from[0]?.c ?? s.balls[0]; ideas.push({ aim: Math.atan2(o.y - c.y, o.x - c.x), speed: 2, side: 0, top: 0, at: from[0]?.at, call: { ball: o.id, pocket: 0 }, idea: 'kick', room: 0, v: 0 }); }
  // ── picture the best of them with their own unsteady hand, and take the one that turns out best on average ──
  for (const t of ideas) t.v = t.idea === 'safe' || t.idea === 'kick' || t.idea === 'push' ? t.v * 0.9 : t.v * odds(t.room, err) + 0.25 * (1 - odds(t.room, err)) + p.nerve; ideas.sort((a, b) => b.v - a.v);
  const short = ideas.slice(0, p.ideas), quiet = ideas.find((t) => t.idea === 'safe'); if (quiet && !short.includes(quiet)) short.push(quiet); const hands = Array.from({ length: p.tries }, () => slip()); let best = short[0], high = -1, chance = 0;
  for (const t of short) { let sum = 0, made = 0; for (const e of hands) { const r = play(s, me, moveOf(t, e), true); if (!r) continue; sum += worth(r.state, me, p); if (r.state.last?.again || r.state.last?.won === me) made++; } const v = sum / hands.length + (['safe', 'push', 'kick'].includes(t.idea) ? 0 : p.nerve); if (v > high) { high = v; best = t; chance = made / hands.length; } }
  return { move: moveOf(best, slip()), idea: best.idea, call: best.call, chance };
}
/** Always a move that is allowed, whatever happened above. */
export function poolMove(s: PoolState, p: PoolPlayer, rnd: () => number = Math.random): PoolPlan {
  let plan = planPool(s, p, rnd); if (play(s, s.turn, plan.move, true)) return plan;
  plan = { move: { t: 'shot', shot: cleanShot({ ax: 1, ay: 0, speed: 1500 }) }, idea: 'kick', call: null, chance: 0 }; if (s.hand === 'none') return plan;
  for (let k = 0; k < 2000; k++) { const x = T.headX - rnd() * 0.5, y = (rnd() * 2 - 1) * 0.55; if (isFree(T, s.balls, 0, x, y)) { (plan.move as { at?: [number, number] }).at = [Math.round(x * 1e6), Math.round(y * 1e6)]; break; } } return plan;
}

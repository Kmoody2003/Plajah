// The coach's eye: what went wrong with a shot, in millimetres and plain words, and what to play next. It reads the same physics the table runs on, so it never guesses. Pure.
import { pieceFor, type BallState, type SimResult, type Shot } from '../../../playkit/physics/billiards';
import { TABLE as T, newPool, onTable, type Call, type PoolState } from '../../../services/gamerNet/games/pool';
import type { PoolPlan } from '../../../services/gamerNet/games/poolBot';
import { speedToPower } from '../../../playkit/input/cueStroke';
import { mouthOf } from './school';

const D = 2 * T.R, turnOf = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), name = (p: number): string => (T.pockets[p].side ? 'side pocket' : 'corner');
export interface Miss { text: string; kind: 'air' | 'wrong' | 'thick' | 'thin' | 'left' | 'right' | 'soft' | 'blocked' | 'jaws' | 'cushion' }
/** Why the ball did not drop. Null when there is nothing useful to say. `want` is the pot that was meant, if it is known. */
export function whyMissed(from: ReadonlyArray<BallState>, r: SimResult, shot: Shot, want?: { ball?: number; pocket?: number } | null): Miss | null {
  const aim = Math.atan2(shot.ay, shot.ax), hit = r.contacts.find((k) => k.kind === 'ball' && (k.ball === 0 || k.other === 0)), cue = r.paths.find((p) => p.id === 0)?.pieces; if (!cue?.length) return null;
  if (!hit) { const o = want?.ball ? from.find((b) => b.id === want.ball) : undefined; if (!o) return { kind: 'air', text: 'The cue ball touched nothing.' }; const c = from.find((b) => b.id === 0)!, off = (o.x - c.x) * -Math.sin(aim) + (o.y - c.y) * Math.cos(aim), slow = r.balls.find((b) => b.id === 0)!, ran = Math.hypot(slow.x - c.x, slow.y - c.y); return Math.abs(off) < D * 0.98 && ran < Math.hypot(o.x - c.x, o.y - c.y) ? { kind: 'soft', text: `Too soft: it never reached the ${o.id}.` } : { kind: 'air', text: `You passed the ${o.id} on the ${off > 0 ? 'right' : 'left'} side.` }; }
  const id = hit.ball === 0 ? hit.other : hit.ball, o = from.find((b) => b.id === id)!, path = r.paths.find((p) => p.id === id)?.pieces ?? [], start = path.find((p) => p.t >= hit.t - 1e-9 && Math.hypot(p.vx, p.vy) > 1e-3); if (!start) return null;
  if (r.balls.find((b) => b.id === id)!.pocket >= 0 && (want?.pocket === undefined || r.balls.find((b) => b.id === id)!.pocket === want.pocket)) return null;
  if (r.contacts.some((k) => k.kind === 'cushion' && k.ball === 0 && k.t < hit.t)) return null; // off a cushion first there is no plain reading
  if (want?.ball && want.ball !== id) { return { kind: 'wrong', text: `You touched the ${id} before the ${want.ball}.` }; }
  const went = Math.atan2(start.vy, start.vx); let pocket = want?.pocket ?? -1; if (pocket < 0) { let best = 0.42; for (let p = 0; p < 6; p++) { const m = mouthOf(p), d = Math.abs(turnOf(Math.atan2(m.y - o.y, m.x - o.x) - went)); if (d < best) { best = d; pocket = p; } } } if (pocket < 0) return null;
  const m = mouthOf(pocket), need = Math.atan2(m.y - o.y, m.x - o.x), far = Math.hypot(m.x - o.x, m.y - o.y), wrong = turnOf(went - need), cueIn = pieceFor(cue, hit.t - 1e-7), s = hit.t - cueIn.t, vx = cueIn.vx + 2 * cueIn.ax * s, vy = cueIn.vy + 2 * cueIn.ay * s, came = Math.hypot(vx, vy) > 1e-3 ? Math.atan2(vy, vx) : aim; if (Math.abs(wrong) > 0.7) return null;
  const next = r.contacts.find((k) => k.t > hit.t + 1e-6 && (k.ball === id || (k.kind === 'ball' && k.other === id))), window = (T.pockets[pocket].side ? 0.03 : 0.028) / Math.max(far, 0.05);
  if (next?.kind === 'ball' && Math.abs(wrong) < 0.2) { const other = next.ball === id ? next.other : next.ball; if (other !== 0) return { kind: 'blocked', text: `The ${id} ran into the ${other} on its way.` }; }
  if (!next && Math.abs(wrong) < 0.12) return { kind: 'soft', text: `${Math.abs(wrong) <= window ? 'Good line, but too' : 'Too'} soft: the ${id} stopped short.` };
  if (Math.abs(wrong) <= window && next) { const near = Math.hypot(next.x - m.x, next.y - m.y); if (near < 0.16) return { kind: 'jaws', text: `The ${id} rattled in the jaws. The line was close: a softer hit would have dropped.` }; }
  // where the touch was against where it should have been: the sideways distance between the two ghost balls, seen from the cue
  const across = D * (Math.sin(went - came) - Math.sin(need - came)), mm = Math.max(1, Math.round(Math.abs(across) * 1000)), cutNeed = Math.abs(turnOf(need - came)), cutGot = Math.abs(turnOf(went - came)), to = across > 0 ? 'left' : 'right';
  const spin = Math.abs(shot.side) > 120 && Math.abs(turnOf(came - aim)) > 0.004 ? ' Side spin pushed the cue ball off its line: use less.' : '', aimWord = `Aim ${mm} mm further ${to}.`; if (Math.abs(across) < 0.0006) return { kind: 'jaws', text: `The ${id} missed by a hair. ${aimWord}` };
  if (cutNeed < 0.07) return { kind: across > 0 ? 'right' : 'left', text: `You hit the ${id} a little ${across > 0 ? 'right' : 'left'} of centre. ${aimWord}${spin}` };
  return cutGot < cutNeed || Math.sign(turnOf(went - came)) !== Math.sign(turnOf(need - came)) ? { kind: 'thick', text: `You hit the ${id} too thick for the ${name(pocket)}. ${aimWord}${spin}` } : { kind: 'thin', text: `You hit the ${id} too thin for the ${name(pocket)}. ${aimWord}${spin}` };
}

/** Practice has no rules, so lend it some: every ball is fair game. */
export function practiceState(balls: BallState[]): PoolState | null {
  const up = balls.filter((b) => b.id && onTable(b)).map((b) => b.id); if (!up.length) return null; const eight = up.length === 1 && up[0] === 8, s = newPool({ game: 'eight', calls: 'house' }); // the 8 is only played last
  return { ...s, balls: balls.map((b) => ({ ...b })), phase: up.length === 15 && balls[0].x <= T.headX + 1e-6 ? 'break' : 'shot', hand: 'none', solids: eight ? 0 : null, turn: 0 };
}
const strike = (s: Shot): string => { const v = s.top > 120 ? (s.top > 300 ? 'high' : 'a little above the middle') : s.top < -120 ? (s.top < -300 ? 'low' : 'a little below the middle') : '', h = s.side > 90 ? 'right' : s.side < -90 ? 'left' : ''; return v && h ? `strike ${v}, a touch ${h}` : v ? `strike ${v}` : h ? `strike a touch to the ${h}` : 'strike the middle'; };
/** The suggestion in words. The cue is already turned to it. */
export function advice(p: PoolPlan, called: Call | null): string {
  if (p.move.t !== 'shot') return ''; const m = p.move, c = p.call ?? called, power = `${Math.round(speedToPower(m.shot.speed / 1000) * 100)}% power, ${strike(m.shot)}`, chance = p.chance > 0.85 ? '' : p.chance > 0.55 ? ' You will make it more often than not.' : ' It is a hard one.';
  const what = p.idea === 'break' ? 'Break' : p.idea === 'push' ? 'Push out and leave them something hard' : p.idea === 'safe' ? 'Nothing good to pot. Play safe and leave them nothing' : p.idea === 'kick' ? 'You cannot see your ball. Go off a cushion to touch it' : c ? `${p.idea === 'bank' ? 'Bank' : p.idea === 'combo' ? 'Combination: pot' : 'Pot'} the ${c.ball} in the ${name(c.pocket)}` : 'Play this';
  return `${what}. ${power[0].toUpperCase()}${power.slice(1)}.${p.idea === 'pot' || p.idea === 'bank' || p.idea === 'combo' ? chance : ''}`;
}

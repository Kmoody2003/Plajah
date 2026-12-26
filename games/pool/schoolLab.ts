// Finds a sound way to do every lesson and challenge, and says how forgiving it is: node --import tsx games/pool/schoolLab.ts [seconds each] [ids...]   Writes src/schoolShots.ts.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { cleanShot, seeded, type BallState, type Shot } from '../../playkit/physics/billiards';
import { newPool, type PoolState } from '../../services/gamerNet/games/pool';
import { planPool, poolPlayer } from '../../services/gamerNet/games/poolBot';
import { ALL, clearing, facts, playTask, type Task } from './src/school';
import { SHOWN } from './src/schoolShots';
const secs = Number(process.argv[2] ?? 2), only = process.argv.slice(3), rnd = seeded(5), out: Record<string, number[][]> = { ...SHOWN }, row = (s: Shot): number[] => [s.ax, s.ay, s.speed, s.side, s.top, s.raise];
const judge = (t: Task, s: Shot): number => t.judge(facts(t.balls, playTask(t.balls, s), s)).stars;
function one(t: Task): void {
  const k = t.seek, pick = ([a, b]: [number, number]): number => a + (b - a) * rnd(), end = Date.now() + secs * 1000; let best: { s: Shot; stars: number; sure: number } | null = null, n = 0, got = 0; const make = (a: number, v: number, side: number, top: number, raise: number): Shot => cleanShot({ ax: Math.cos(a) * 1e6, ay: Math.sin(a) * 1e6, speed: v * 1000, side: side * 1000, top: top * 1000, raise: raise * 1000 });
  while (Date.now() < end) { n++; const a = t.aim + (rnd() - 0.5) * 2 * k.spread, v = pick(k.speed ?? [1, 4]), side = k.side ? pick(k.side) : 0, top = k.top ? pick(k.top) : 0, raise = k.raise ? pick(k.raise) : 0, s = make(a, v, side, top, raise), stars = judge(t, s); if (!stars || stars < (best?.stars ?? 1)) continue; got++;
    let sure = 0; for (let i = 0; i < 40; i++) if (judge(t, make(a + (rnd() - 0.5) * 0.004, v * (1 + (rnd() - 0.5) * 0.1), side + (rnd() - 0.5) * 0.04, top + (rnd() - 0.5) * 0.06, raise ? raise + (rnd() - 0.5) * 0.03 : 0)) >= stars) sure++; if (!best || stars > best.stars || sure > best.sure) best = { s, stars, sure }; }
  if (best) out[t.id] = [row(best.s)]; console.log(t.id.padEnd(10), best ? `${best.stars} stars, forgiving ${Math.round(best.sure * 2.5)}%, ${(best.s.speed / 1000).toFixed(1)} m/s top ${best.s.top} side ${best.s.side}` : 'NOT FOUND', `(${got} of ${n})`);
}
function run(t: Task): void {
  const end = Date.now() + secs * 3000; let best: Shot[] | null = null, tries = 0; while (Date.now() < end && !best) { tries++; let balls: BallState[] = t.balls.map((b) => ({ ...b })); const shots: Shot[] = []; while (shots.length < t.clear![0]) { const s: PoolState = { ...newPool({ game: 'eight' }), balls, phase: 'shot', hand: 'none' }, m = planPool(s, poolPlayer('deacon'), rnd).move; if (m.t !== 'shot') break; const shot = cleanShot(m.shot), r = playTask(balls, shot), f = facts(balls, r, shot); shots.push(shot); const v = clearing(t, f, shots.length); if (v.stars === 3) { best = shots; break; } if (v.over || !f.down.size) break; balls = r.balls.map((b) => ({ ...b })); } }
  if (best) out[t.id] = best.map(row); console.log(t.id.padEnd(10), best ? `${best.length} shots` : 'NOT FOUND', `(try ${tries})`);
}
for (const t of ALL) if (!only.length || only.includes(t.id)) (t.clear ? run : one)(t);
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'src/schoolShots.ts'), `// Written by games/pool/schoolLab.ts: one way to do each lesson and challenge. Do not edit by hand.\nexport const SHOWN: Record<string, number[][]> = ${JSON.stringify(out).replace(/\]\],/g, ']],\n  ')};\n`);

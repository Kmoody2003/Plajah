// Block diagrams, the rest: groups inside groups, sampled time, wires with several signals and live readings. Checked against answers worked out by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAGRAMS, addBlock, carries, copyDiagram, groupBlocks, holds, makeSeparate, newBlock, outs, problems, readBlocks, readCell, removeBlock, renameBlock, runBlocks, ungroup, usesOf, words, writeBlocks, writeCell, diagramCode } from '../services/compute/blocks';
import { Session } from '../services/compute/run';
import { asks } from '../services/compute/langs';

const run = (text: string, live?: any) => runBlocks(readBlocks(text), {}, undefined, undefined, live);
const matches = (text: string, name: string, want: (t: number) => number, tol = 1e-9) => { const r = run(text); assert.ok(r.t.length > 50); r.t.forEach((t, i) => assert.ok(Math.abs(r.signal[name][i] - want(t)) <= tol, `${name} at ${t} is ${r.signal[name][i]}, expected ${want(t)}`)); return r; };
const says = (text: string, re: RegExp) => { const p = problems(readBlocks(text)); assert.ok(p.some(x => re.test(x.text)), JSON.stringify(p)); };
/** Which sample we are on. A time on the edge belongs to the new sample. */
const k = (t: number, T: number) => Math.floor(t / T + 1e-7);

test('hold and delay by samples', () => {
  matches('run 10 step 0.07\nu: ramp slope 2 before 1\nh: hold every 0.5 <- u\nc: scope <- h', 'h', t => 1 + 2 * 0.5 * k(t, 0.5)); matches('run 10 step 0.07\nu: ramp slope 1 before 1\nd: samples every 0.5 by 3 start -4 <- u\nc: scope <- d', 'd', t => (k(t, 0.5) < 3 ? -4 : 1 + 0.5 * (k(t, 0.5) - 3)));
  // Two in a row are as late as their sum, and a held signal builds up in straight pieces.
  matches('run 10 step 0.05\nu: ramp slope 1\na: samples every 0.5 by 1 <- u\nb: samples every 0.5 by 2 <- a\nc: scope <- b', 'b', t => Math.max(0, 0.5 * (k(t, 0.5) - 3))); matches('run 10 step 0.05\nu: ramp slope 1\nh: hold every 1 <- u\ny: integrator start 0 <- h\nc: scope <- y', 'y', t => { const n = k(t, 1); return n * (n - 1) / 2 + n * (t - n); }, 1e-8);
  matches('run 6 step 0.05\nu: sine size 1 every 3\nh: hold every 0.3 <- u\nc: scope <- h', 'h', t => Math.sin(2 * Math.PI * 0.3 * k(t, 0.3) / 3), 1e-9);
});
test('sampled transfer functions follow their sums', () => {
  // y = 1/(z − 0.5): y[n] = 2(1 − 0.5^n). With z on top it moves one sample sooner.
  matches('run 10 step 0.05\nu: constant value 1\ny: sampledtransfer every 0.25 top 1 bottom 1 -0.5 <- u\nc: scope <- y', 'y', t => 2 * (1 - 0.5 ** k(t, 0.25))); matches('run 10 step 0.05\nu: constant value 1\ny: sampledtransfer every 0.25 top 1 0 bottom 1 -0.5 <- u\nc: scope <- y', 'y', t => 2 * (1 - 0.5 ** (k(t, 0.25) + 1)));
  // Second order, against the plain sum it stands for.
  const u = (n: number) => Math.sin(2 * Math.PI * 0.1 * n / 2), y: number[] = []; for (let n = 0; n <= 100; n++) y.push(0.2 * u(n) + 0.3 * (n > 0 ? u(n - 1) : 0) + 0.1 * (n > 1 ? u(n - 2) : 0) + 1.2 * (y[n - 1] ?? 0) - 0.5 * (y[n - 2] ?? 0)); matches('run 10 step 0.02\nu: sine size 1 every 2\ny: sampledtransfer every 0.1 top 0.4 0.6 0.2 bottom 2 -2.4 1 <- u\nc: scope <- y', 'y', t => y[k(t, 0.1)], 1e-9);
});
test('sampled control of a real tank: the exact sums, sample by sample', () => {
  // The plant 1/(s + 1) behind a hold goes from x to e^−T x + (1 − e^−T) u each sample, so the loop is a sum we can write out.
  const T = 0.2, a = Math.exp(-T), loop = (kp: number, ki: number, kd: number, cap = Infinity) => { const xs: number[] = [0], us: number[] = []; let I = 0, was = NaN; for (let n = 0; n < 60; n++) { const e = 1 - xs[n], push = ki * T * e, raw = kp * e + I + push + (Number.isNaN(was) ? 0 : kd * (e - was) / T); if (!(raw > cap && push > 0)) I += push; was = e; us.push(Math.min(cap, raw)); xs.push(a * xs[n] + (1 - a) * us[n]); } return { xs, us }; };
  for (const [p, i, d, cap] of [[2, 0, 0], [2, 3, 0], [1.5, 2, 0.1], [3, 5, 0, 1.4]] as number[][]) { const w = loop(p, i, d, cap), text = `run 10 step 0.02\nr: constant value 1\ne: sum signs +- <- r, x\nk: sampledpid every ${T} p ${p} i ${i} d ${d}${cap ? ` high ${cap}` : ''} <- e\nx: transfer top 1 bottom 1 1 <- k\nc: scope <- x`; matches(text, 'k', t => w.us[k(t, T)], 1e-7); matches(text, 'x', t => { const n = k(t, T); return Math.exp(-(t - n * T)) * w.xs[n] + (1 - Math.exp(-(t - n * T))) * w.us[n]; }, 1e-7); }
});
const MOTOR = `title Two motors
run 8 step 0.02 in seconds
goal: constant value 3 @ 20 40
fast: group of motor <- goal, load @ 220 40
slow: group of motor <- fast.speed, load @ 420 40
load: step before 0 after 0.5 at 4 @ 20 200
speeds: scope <- fast.speed, slow.speed, slow.push @ 640 40
define motor
want: input @ 20 40
drag: input @ 20 150
gap: sum signs +-- <- want, turn, drag @ 220 40
turn: transfer top 2 bottom 1 0.5 <- gap @ 420 40
speed: output <- turn @ 620 40
push: output <- gap @ 620 150
end`, FLAT = `run 8 step 0.02 in seconds
goal: constant value 3
load: step before 0 after 0.5 at 4
g1: sum signs +-- <- goal, t1, load
t1: transfer top 2 bottom 1 0.5 <- g1
g2: sum signs +-- <- t1, t2, load
t2: transfer top 2 bottom 1 0.5 <- g2
speeds: scope <- t1, t2, g2`;
test('a group gives exactly what its insides would give outside', () => {
  const a = run(MOTOR), b = run(FLAT); assert.deepEqual(a.charts[0].lines.map(l => l.y), b.charts[0].lines.map(l => l.y)); assert.deepEqual(a.charts[0].lines.map(l => l.name), ['speed of fast', 'speed of slow', 'push of slow']); assert.ok(Math.abs(a.charts[0].lines[0].y[199] - 2.4 * (1 - Math.exp(-2.5 * a.t[199]))) < 1e-9);
  assert.equal(writeBlocks(readBlocks(MOTOR)), MOTOR); const cell = diagramCode({ name: 'm', text: MOTOR }); assert.equal(writeCell(readCell(cell)!), cell); assert.equal(words('fast.top_speed'), 'top speed of fast');
  // A group inside a group, with a chart inside.
  const deep = `run 5 step 0.05\nu: constant value 1\nbig: group of outer <- u\nc: scope <- big.out\ndefine outer\nin1: input\nsmall: group of inner <- in1\ntwice: gain by 2 <- small.out\nout: output <- twice\nend\ndefine inner\nx: input\ny: integrator start 0 <- x\nout: output <- y\nlook: scope <- y\nend`; const r = run(deep); r.t.forEach((t, i) => { assert.ok(Math.abs(r.signal['big.twice'][i] - 2 * t) < 1e-9); }); assert.deepEqual(r.charts.map(c => c.name), ['c', 'big.small.look']); assert.equal(words('big.small.look'), 'look of small of big');
  const s = new Session(); assert.ok(!s.run(diagramCode({ name: 'q', text: deep })).some(o => o.kind === 'error')); assert.equal((s.run('q.big_small_look(end)').at(-1) as any).text, '5');
});
test('grouping, ungrouping and changing groups never changes the answer', () => {
  for (const e of DIAGRAMS) { const want = run(e.text), d0 = readBlocks(e.text), pick = d0.blocks.filter(b => b.kind !== 'scope').map(b => b.name); for (let m = 1; m < 2 ** pick.length; m += e.id === 'tank' || e.id === 'car' ? 1 : 7) { const d = copyDiagram(d0), names = pick.filter((_, i) => m >> i & 1), g = groupBlocks(d, '', names, 'my group'), back = readBlocks(writeBlocks(d)); assert.deepEqual(problems(back), [], `${e.id} ${names}`); if (m % 5 === 1) { const got = runBlocks(back); assert.deepEqual(got.charts.map(c => c.lines.map(l => l.y)), want.charts.map(c => c.lines.map(l => l.y)), `${e.id} ${names}`); } assert.equal(ungroup(d, '', g).length, names.length); assert.deepEqual(d.parts, {}); const plain = (x: typeof d) => x.blocks.map(b => `${b.name} ${b.kind} ${b.ins} ${JSON.stringify(b.p)} ${b.x} ${b.y}`).sort(); assert.deepEqual(plain(d), plain(d0)); } }
  const d = readBlocks(MOTOR); assert.equal(usesOf(d, 'motor'), 2); assert.ok(holds(d, 'motor', 'motor')); assert.equal(renameBlock(d, 'motor', 'speed', 'pace'), 'pace'); assert.deepEqual(d.blocks.at(-1)!.ins, ['fast.pace', 'slow.pace', 'slow.push']); renameBlock(d, '', 'fast', 'first'); assert.equal(d.blocks.find(b => b.name === 'slow')!.ins[0], 'first.pace'); assert.deepEqual(problems(d), []); assert.deepEqual(outs(d, d.blocks.find(b => b.name === 'first')!), ['first.pace', 'first.push']);
  const e = copyDiagram(d); makeSeparate(e, '', 'slow'); assert.deepEqual(Object.keys(e.parts), ['motor', 'motor2']); e.parts.motor2.find(b => b.name === 'turn')!.p.top = [9]; assert.deepEqual(e.parts.motor.find(b => b.name === 'turn')!.p.top, [2]);
  removeBlock(d, 'motor', 'want'); assert.deepEqual(d.blocks.find(b => b.name === 'slow')!.ins, ['load']); assert.equal(d.parts.motor.find(b => b.name === 'gap')!.ins[0], ''); addBlock(d, 'motor', newBlock('input', 'extra')); assert.deepEqual(d.blocks.find(b => b.name === 'slow')!.ins, ['load', '']); removeBlock(d, 'motor', 'push'); assert.equal(d.blocks.at(-1)!.ins[2], ''); removeBlock(d, '', 'first'); removeBlock(d, '', 'slow'); assert.deepEqual(d.parts, {});
  assert.throws(() => groupBlocks(readBlocks(DIAGRAMS[0].text), '', []), /Choose/); assert.throws(() => groupBlocks(readBlocks('w: table times 0 1 values 1 2\nc: scope <- w'), '', ['w'], 'g', ['w']), /stay outside/);
});
test('several signals on one wire', () => {
  const r = run('run 5 step 0.05\na: constant value 1\nb: constant value -2\nboth: join <- a, b\ny: integrator start 0 <- both\ng: gain by 3 <- y\nparts: split parts 2 <- g\nsum: sum signs ++ <- parts.1, parts.2\nshift: sum signs +- <- y, a\nc: scope <- y, sum, shift, both'); r.t.forEach((t, i) => { assert.ok(Math.abs(r.signal['y[1]'][i] - t) < 1e-9 && Math.abs(r.signal['y[2]'][i] + 2 * t) < 1e-9 && Math.abs(r.signal.sum[i] + 3 * t) < 1e-9 && Math.abs(r.signal['shift[2]'][i] + 2 * t + 1) < 1e-9); }); assert.deepEqual(r.charts[0].lines.map(l => l.name), ['y 1', 'y 2', 'sum', 'shift 1', 'shift 2', 'a', 'b']);
  const d = readBlocks('a: constant\nb: constant\nj: join <- a, b\ns: split parts 2 <- j\ng: gain <- j\nc: scope <- s.2, g'), w = carries(d); assert.deepEqual([w('', 'a'), w('', 'j'), w('', 's.2'), w('', 'g')], [1, 2, 1, 2]);
  // A loop with a wire of two signals, through a group.
  const loop = run('run 6 step 0.02\nu: constant value 1\nv: constant value 4\nr: join <- u, v\nl: group of lag <- r\nc: scope <- l.y\ndefine lag\nx: input\ne: sum signs +- <- x, i\ni: integrator start 0 <- e\ny: output <- i\nend'); loop.t.forEach((t, i) => { assert.ok(Math.abs(loop.charts[0].lines[1].y[i] - 4 * (1 - Math.exp(-t))) < 1e-7); });
  says('a: constant\nj: join <- a, a, a\ns: split parts 2 <- j\nc: scope <- s.1', /2 outputs, but its wire carries 3/); says('a: constant\nj: join <- a, a, a\nk: join <- a, a\ns: sum signs ++ <- j, k\nc: scope <- s', /same number/); says('a: join <- a, a\nc: scope <- a', /circle/); says('a: join <- b, b\nb: join <- a, a\nc: scope <- a', /circle/); says('a: constant\nj: join <- a, g\ng: gain <- j\nc: scope <- g', /64 signals|never settles/);
});
test('mistakes inside groups are named in plain words', () => {
  says('g: group of a\nc: scope <- g.out\ndefine a\ng: group of a\nx: constant\nout: output <- x\nend', /inside itself/); says('g: group of a\nc: scope <- g\ndefine a\nx: constant\nout: output <- x\nend', /which output of g to use, like g\.out/); says('g: group of a\nc: scope <- g.out\ndefine a\nx: gain\nout: output <- x\nend', /x in a: nothing is connected/); says('g: group of nothing\nx: constant\nc: scope <- x', /no group called/); says('x: input\nc: scope <- x', /only works inside a group/); says('g: group of a <- g.o\nc: scope <- g.o\ndefine a\ni: input\no: output <- i\nend', /circle/); says('g: group of a <- g.o\nc: scope <- g.o\ndefine a\ni: input\nx: gain <- i\no: output <- x\nend', /x of g feeds itself/);
  assert.throws(() => readBlocks('define a\nx: constant'), /no “end”/); assert.throws(() => readBlocks('g: group of a <- x, y\ndefine a\ni: input\nend'), /Line 1 .*takes 1 input, not 2/); says('u: constant\ns: samples every 1 by 1.5 <- u\nc: scope <- s', /whole number/); says('run 100 step 0.1\nu: constant\ns: hold every 0.001 <- u\nc: scope <- s', /20,000 samples/); says('u: constant\ns: sampledtransfer every 1 top 1 0 0 bottom 1 1 <- u\nc: scope <- s', /power of z/); says('u: constant\ne: sum signs +- <- u, h\nh: hold every 1 <- e\nc: scope <- h', /circle/); says('f: feed\nc: scope <- f', /choose which readings/);
});
test('live readings: the newest is at the end, and time is in the unit of the diagram', () => {
  const end = Date.UTC(2026, 11, 30, 12), t = Array.from({ length: 200 }, (_, i) => end - (199 - i) * 30_000), live = { 'Gauge 3': { t, v: t.map(x => (x - end) / 60_000), unit: 'kPa' }, Empty: { t: [], v: [] } }, text = 'run 60 step 0.25 in minutes\ng: feed from Gauge 3\ny: gain by 2 <- g\nc: scope <- y', r = run(text, live); r.t.forEach((x, i) => assert.ok(Math.abs(r.signal.y[i] - 2 * (x - 60)) < 1e-9)); assert.ok(r.notes.some(n => /Live readings up to/.test(n)));
  assert.throws(() => run(text), /no live readings called “Gauge 3”/); assert.throws(() => run(text.replace('Gauge 3', 'Empty'), live), /no readings yet/); assert.throws(() => run(text.replace('minutes', 'moons'), live), /not “moons”/); assert.ok(run(text.replace('run 60', 'run 300'), live).notes.some(n => /begins after the start/.test(n)));
  assert.deepEqual(asks({ text: diagramCode({ name: 'x', text: "a: feed from Ann's  gauge @ 20 40\nb: feed from Gauge 3\nc: scope <- a, b" }) }).readings, ["Ann's  gauge", 'Gauge 3']); const s = new Session({ data: live, sheets: {} } as any); assert.equal((s.run(`${diagramCode({ name: 'x', text })}\nx.c(1)`).at(-1) as any).text, '-120');
});

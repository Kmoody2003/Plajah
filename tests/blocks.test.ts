import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAGRAMS, KINDS, arrange, diagramCode, freeName, newBlock, problems, readBlocks, readCell, runBlocks, writeBlocks, writeCell } from '../services/compute/blocks';
import { Session } from '../services/compute/run';
import { EXAMPLES } from '../services/compute/block';
import { readCard } from '../services/compute/controls';

const run = (text: string, feeds?: any) => runBlocks(readBlocks(text), feeds);
/** Every recorded value of a block against the known answer. */
const matches = (text: string, name: string, want: (t: number) => number, tol = 1e-6) => { const r = run(text); assert.ok(r.t.length > 50); r.t.forEach((t, i) => assert.ok(Math.abs(r.signal[name][i] - want(t)) <= tol, `${name} at ${t} is ${r.signal[name][i]}, expected ${want(t)}`)); return r; };
const says = (text: string, re: RegExp) => { const p = problems(readBlocks(text)); assert.ok(p.some(x => re.test(x.text)), JSON.stringify(p)); };

test('first order: a step through 1/(2s + 1), with the jump between two steps of the clock', () => {
  const t0 = 1.00371; matches(`run 12 step 0.05\nu: step before 0 after 3 at ${t0}\ny: transfer top 1 bottom 2 1 <- u\nc: scope <- y`, 'y', t => (t < t0 ? 0 : 3 * (1 - Math.exp(-(t - t0) / 2))), 1e-7);
});
test('second order: under, critically and over damped', () => {
  const w = 2, at = (z: number) => `run 10 step 0.02\nu: constant value 1\ny: transfer top ${w * w} bottom 1 ${2 * z * w} ${w * w} <- u\nc: scope <- y`;
  const z = 0.3, wd = w * Math.sqrt(1 - z * z); matches(at(z), 'y', t => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z / Math.sqrt(1 - z * z) * Math.sin(wd * t))); matches(at(1), 'y', t => 1 - Math.exp(-w * t) * (1 + w * t)); const a = w * (1.5 - Math.sqrt(1.25)), b = w * (1.5 + Math.sqrt(1.25)); matches(at(1.5), 'y', t => 1 - (b * Math.exp(-a * t) - a * Math.exp(-b * t)) / (b - a));
  // The same system built from two build-ups, and a top with powers of s in it.
  matches('run 10 step 0.02\nu: constant value 1\ne: sum signs +-- <- u, x, damp\ng: gain by 4 <- e\nv: integrator start 0 <- g\nx: integrator start 0 <- v\ndamp: gain by 0.3 <- v\nc: scope <- x', 'x', t => 1 - Math.exp(-0.6 * t) * (Math.cos(wd * t) + z / Math.sqrt(1 - z * z) * Math.sin(wd * t)));
  matches('run 5 step 0.02\nu: constant value 1\ny: transfer top 2 3 bottom 1 1 <- u\nc: scope <- y', 'y', t => 3 - Math.exp(-t));
});
test('build-up: exact areas, a start value and end stops', () => {
  matches('run 10 step 0.05\nw: sine size 2 every 5 middle 0.5 shift 0\ny: integrator start 1 <- w\nc: scope <- y', 'y', t => 1 + 0.5 * t + 5 / Math.PI * (1 - Math.cos(2 * Math.PI * t / 5)), 1e-6);
  matches('run 10 step 0.01\nu: step before 1 after -1 at 6\ny: integrator start 0 low -10 high 2 <- u\nc: scope <- y', 'y', t => (t <= 6 ? Math.min(2, t) : 2 - (t - 6)), 1e-9);
});
test('PID: what is left over, what is not, and a closed form', () => {
  const loop = (pid: string, plant = 'top 1 bottom 1 1') => `run 30 step 0.02\nr: constant value 1\ne: sum signs +- <- r, y\nk: pid ${pid} <- e\ny: transfer ${plant} <- k\nc: scope <- y`;
  assert.ok(Math.abs(run(loop('p 4 i 0 d 0')).signal.y.at(-1)! - 0.8) < 1e-9); assert.ok(Math.abs(run(loop('p 2 i 1.5 d 0')).signal.y.at(-1)! - 1) < 1e-6);
  matches(loop('p 1 i 1 d 0'), 'y', t => 1 - Math.exp(-t)); // (s+1)/s × 1/(s+1) = 1/s
  // P and smoothed D together are the transfer function ((p + dN)s + pN)/(s + N), apart from the kick at the start.
  const N = 20, far = (t: string) => run(`run 8 step 0.01\nr: step before 0 after 1 at 1\ne: sum signs +- <- r, x\nk: ${t} <- e\nx: transfer top 1 bottom 1 0 0 <- k\nc: scope <- x`).signal.x, a = far(`pid p 4 i 0 d 3 filter ${N}`), b = far(`transfer top ${4 + 3 * N} ${4 * N} bottom 1 ${N}`); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-7));
  const capped = run(`run 40 step 0.02\nr: constant value 1\ne: sum signs +- <- r, y\nk: pid p 2 i 2 d 0 low 0 high 1.2 <- e\ny: transfer top 1 bottom 5 1 <- k\nc: scope <- y`).signal; assert.ok(Math.max(...capped.k) <= 1.2 && Math.max(...capped.y) < 1.2 && Math.abs(capped.y.at(-1)! - 1) < 1e-3);
});
test('delay, limit, dead zone, switch, product and formula', () => {
  matches('run 10 step 0.05\nu: step before 0 after 1 at 1.23\nd: delay by 2.111 start 0 <- u\ny: integrator start 0 <- d\nc: scope <- y', 'y', t => Math.max(0, t - 3.341), 1e-9); matches('run 10 step 0.01\nu: sine size 1 every 4\nd: delay by 1 start 7 <- u\nc: scope <- d', 'd', t => (t < 1 - 1e-9 ? 7 : Math.sin(Math.PI / 2 * (t - 1))), 1e-4);
  matches('run 10 step 0.1\nu: sine size 2 every 7\nl: limit low -1 high 1.5 <- u\nc: scope <- l', 'l', t => Math.min(1.5, Math.max(-1, 2 * Math.sin(2 * Math.PI * t / 7))), 1e-12); matches('run 10 step 0.1\nu: ramp slope 1 at 0 before -5\nz: deadzone low -1 high 2 <- u\nc: scope <- z', 'z', t => (t - 5 > 2 ? t - 7 : t - 5 < -1 ? t - 4 : 0), 1e-9);
  matches('run 10 step 0.1\nu: ramp slope 1\na: constant value 3\nb: constant value -2\ns: switch above 4.567 <- u, a, b\ny: integrator start 0 <- s\nc: scope <- y', 'y', t => (t < 4.567 ? -2 * t : -2 * 4.567 + 3 * (t - 4.567)), 1e-6);
  matches('run 5 step 0.05\nu: ramp slope 1 before 1\na: constant value 6\np: product signs */ <- a, u\nf: function rule sqrt(u) + sin(2u)^2 <- u\nc: scope <- p, f', 'p', t => 6 / (1 + t), 1e-12); matches('run 5 step 0.05\nu: ramp slope 1 before 1\nf: function rule sqrt(u) + sin(2u)^2 <- u\nc: scope <- f', 'f', t => Math.sqrt(1 + t) + Math.sin(2 * (1 + t)) ** 2, 1e-12);
  matches('run 10 step 0.1\nu: table times 0 2 6 values 0 4 0\ny: integrator start 0 <- u\nc: scope <- y', 'y', t => (t < 2 ? t * t : t < 6 ? 4 + 4 * (t - 2) - (t - 2) ** 2 / 2 : 12), 1e-9); matches('run 10 step 0.07\nu: pulse high 1 low 0 every 3 width 40 at 0.5\ny: integrator start 0 <- u\nc: scope <- y', 'y', t => { let s = 0; for (let k = 0; k < 4; k++) s += Math.max(0, Math.min(1.2, t - 0.5 - 3 * k)); return s; }, 1e-9);
});
test('a thermostat switches at the exact moment it should', () => {
  // It begins off, so it falls at 1 until 0, then climbs at 1 until 2: a triangle with a period of 4.
  matches('run 20 step 0.07\nh: relay on 0 off 2 high 1 low -1 <- x\nx: integrator start 1 <- h\nc: scope <- x', 'x', t => { const p = (t + 3) % 4; return p < 2 ? p : 4 - p; }, 1e-6);
});
test('too fast, or growing without end, is said out loud', () => {
  const stiff = run('run 2 step 0.1\nu: constant value 1\ny: transfer top 200 bottom 1 200 <- u\nc: scope <- y'); assert.ok(Math.abs(stiff.signal.y.at(-1)! - 1) < 1e-6); assert.match(stiff.notes.join(' '), /Smaller steps/);
  const wild = run('run 100 step 0.05\nx: integrator start 1 <- g\ng: gain by 2 <- x\nc: scope <- x'); assert.match(wild.notes.join(' '), /grow without end/); assert.ok(wild.signal.x.every(Number.isFinite)); assert.ok(Math.abs(wild.signal.x[40] / Math.exp(4) - 1) < 1e-3); assert.throws(() => run('run 3 step 0.1\nu: ramp slope -1 before 1\nf: function rule sqrt(u) <- u\nc: scope <- f'), /no value when u is/);
});
test('mistakes in a diagram are named in plain words', () => {
  says('a: gain by 2 <- b\nb: gain by 3 <- a\nc: scope <- a', /circle.*build-up, a delay/); says('a: gain by 2\nc: scope <- a', /a: nothing is connected to its input/); says('e: sum signs +- <- u\nu: constant value 1\nc: scope <- e', /input 2 \(-\)/); says('u: constant value 1', /Add a chart/); says('u: constant value 1\ny: transfer top 1 0 0 bottom 1 1 <- u\nc: scope <- y', /know the future/); says('u: constant value 1\nf: function rule u + x <- u\nc: scope <- f', /only use u, not x/); says('c: scope <- gone', /“gone” is not in the diagram/); says('run 10 step 0.1\nu: constant value 1\nd: delay by 0.01 <- u\nc: scope <- d', /shorter than one step/); says('u: table times 0 1 values 1\nc: scope <- u', /2 times but 1 value/); says('', /Add a block/);
  // Biproper transfer functions pass their input straight through, so they can't break a circle.
  says('y: transfer top 1 0 bottom 1 1 <- e\nu: constant value 1\ne: sum signs +- <- u, y\nc: scope <- y', /circle/); assert.throws(() => readBlocks('speed gain 2'), /Line 1 of the diagram/); assert.throws(() => readBlocks('a: rocket'), /no block called “rocket”/); assert.throws(() => readBlocks('a: gain by two'), /needs a number/); assert.throws(() => readBlocks('a: gain\na: gain'), /two blocks called/);
});
test('text in, text out: nothing is lost, and the cell around a diagram is left alone', () => {
  for (const e of DIAGRAMS) { const d = readBlocks(e.text); assert.deepEqual(readBlocks(writeBlocks(d)), d); assert.equal(writeBlocks(d), e.text); assert.deepEqual(problems(d), []); const c = diagramCode(e), k = readCell(c)!; assert.equal(k.text, e.text); assert.equal(k.name, e.name); assert.equal(writeCell(k), c); assert.equal(readCard(c), null); }
  const mixed = "w = [0 1; 5 2];\nr = diagram([\n  'title It''s windy'\n  'wind: table times 0 1 values 0 0'\n  'c: scope <- wind'\n], wind=w);\nmax(r.c)", k = readCell(mixed)!; assert.equal(k.before, 'w = [0 1; 5 2];'); assert.equal(k.name, 'r'); assert.match(k.text, /It's windy/); assert.equal(k.after, 'max(r.c)'); assert.equal(writeCell(k), mixed); assert.equal(readCell('x = 5;'), null);
  const all = readBlocks(''); for (const K of KINDS) { const b = newBlock(K.kind, freeName(all, K.name)); all.blocks.push(b); } arrange(all); assert.deepEqual(readBlocks(writeBlocks(all)).blocks.map(b => [b.name, b.kind, b.p]), all.blocks.map(b => [b.name, b.kind, b.p])); assert.equal(freeName(all, 'Step'), 'Step2');
});
test('in Compute: a diagram draws its charts and hands its numbers to the next cell', () => {
  const s = new Session(), out = s.run("r = diagram([\n  'run 8 step 0.05'\n  'u: constant value 1'\n  'y: transfer top 1 bottom 1 1 <- u'\n  'both: scope <- y, u'\n  'answer: scope <- y'\n]);"); assert.deepEqual(out.map(o => o.kind), ['plot', 'plot']); assert.equal((out[0] as any).lines[1].name, 'u');
  const v = s.run('last = r.answer(end);\nn = numel(r.t);\nsize(r.both)\nabs(last - (1 - exp(-8))) < 1e-7') as any[]; assert.equal(v[0].text, '161    2'); assert.equal(v[1].text, 'true');
  assert.equal((s.run("w = diagram([\n 'run 5 step 0.05'\n 'wind: table times 0 1 values 0 0'\n 'c: scope <- wind'\n], wind=[0 1; 5 2]);\nw.c(end)").at(-1) as any).text, '2'); assert.match((s.run("diagram('a: gain by 2')").at(-1) as any).text, /nothing is connected/); assert.match((s.run("diagram([\n 'a: rocket'\n])").at(-1) as any).text, /no block called/);
  const x = EXAMPLES.find(e => e.id === 'diagram')!, run_ = new Session(); for (const c of x.cells()) if (c.kind === 'CODE') assert.ok(!run_.run(c.text).some(o => o.kind === 'error'), JSON.stringify(run_.run(c.text)));
});

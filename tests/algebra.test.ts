import test from 'node:test';
import assert from 'node:assert/strict';
import { algebra, decimal, evaluator, preview, tidy, type Op, type Options } from '../services/compute/algebra';
import { Session } from '../services/compute/run';
import { EXAMPLES } from '../services/compute/block';

const is = (op: Op, src: string, want: string, o?: Options) => assert.equal(algebra(op, src, o).text, want, `${op} ${src}`);
/** The answer as numbers, in order. */
const roots = (src: string, want: number[], o?: Options) => { const v = [...algebra('solve', src, o).values].sort((a, b) => a - b); assert.equal(v.length, want.length, `${src}: ${v}`); want.forEach((w, i) => assert.ok(Math.abs(v[i] - w) < 1e-9, `${src}: ${v}`)); };
const refuses = (op: Op, src: string, re: RegExp, o?: Options) => assert.throws(() => algebra(op, src, o), re, `${op} ${src}`);

test('typed as you would write it by hand', () => {
  is('simplify', '2x + 3x', '5x'); is('expand', '2(x+1)(x-1)', '2x^2 - 2'); is('simplify', '1/3 + 1/6', '1/2'); is('simplify', '0.1 + 0.2', '3/10'); is('simplify', 'sqrt(12)', '2sqrt(3)'); is('simplify', '2^100', '1267650600228229401496703205376'); is('simplify', 'sin(pi/3)', 'sqrt(3)/2'); is('simplify', 'sin(x)^2 + cos(x)^2', '1'); is('simplify', '(x^2-1)/(x-1)', 'x + 1');
  assert.deepEqual(preview('x^2 = 4').vars, ['x']); assert.equal(preview('x^2 = 4').equation, true); assert.match(preview('(x+1)/2').latex, /\\frac/); assert.ok(Math.abs(evaluator('x^3/3 + C').at({ x: 3 }) - 9) < 1e-12);
  refuses('simplify', '2 +', /./); refuses('simplify', '(x', /./); refuses('simplify', '', /./);
});
test('expand and factor undo each other', () => {
  is('expand', '(x+1)^3', 'x^3 + 3x^2 + 3x + 1'); is('factor', 'x^2 - 5x + 6', '(x - 2)(x - 3)'); is('factor', '60', '2^2*3*5');
  for (const s of ['x^4 - 1', 'x^3 + 2x^2 - x - 2', '6x^2 + 5x - 6', 'x^2 - y^2', 'x^6 - 64', '2x^3 - 16', 'x^2 + 1']) { const f = algebra('factor', s).text, a = evaluator(s), b = evaluator(f), back = evaluator(algebra('expand', f).text); for (const x of [-1.7, 0.3, 2.9]) { const v = { x, y: 0.6 }; assert.ok(Math.abs(a.at(v) - b.at(v)) < 1e-9 && Math.abs(a.at(v) - back.at(v)) < 1e-9, `${s} -> ${f}`); } }
});
test('solve: exact answers, all of them, and none that do not fit', () => {
  is('solve', 'x^2 - 5x + 6 = 0', 'x = 2 or x = 3'); is('solve', 'x + y = 3, x - y = 1', 'x = 2, y = 1'); const phi = Math.sqrt(5); roots('x^2 - x - 1 = 0', [(1 - phi) / 2, (1 + phi) / 2]); roots('x^3 - 6x^2 + 11x - 6 = 0', [1, 2, 3]); roots('2x + 3 = 7', [2]); roots('e^x = 5', [Math.log(5)]); roots('|x - 1| = 3', [-2, 4]);
  roots('sqrt(x + 2) = x', [2]); roots('(x^2 - 1)/(x - 1) = 0', [-1]); assert.match(algebra('solve', 'x^2 + 1 = 0').text, /no real/i); assert.match(algebra('solve', 'sin x = 1/2').text, /pi/); assert.match(algebra('solve', 'a x + b = 0', { x: 'x' }).text, /^x = -b\/a$/); refuses('solve', 'x^2 > 4', /./);
});
test('derivatives', () => { is('derivative', 'x^3', '3x^2'); is('derivative', 'sin x', 'cos(x)'); is('derivative', 'x^4', '12x^2', { times: 2 }); for (const s of ['x^2 sin(x)', 'ln(x)/x', 'e^(x^2)', 'sqrt(1+x^2)', 'arctan(2x)', 'x^x']) { const d = evaluator(algebra('derivative', s).text), f = evaluator(s); for (const x of [0.4, 1.3]) { const h = 1e-5, want = (f.at({ x: x + h }) - f.at({ x: x - h })) / (2 * h); assert.ok(Math.abs(d.at({ x }) - want) < 1e-6, s); } } });
test('integrals: the slope of the answer is what you began with', () => {
  is('integral', 'x^2', 'x^3/3 + C'); is('integral', 'x^2', '9', { from: '0', to: '3' });
  for (const s of ['x e^x', 'x^2 sin(x)', '1/(x^2 + 1)', '1/(x^2 - 1)', 'ln(x)', 'sin(x)^2', 'x/sqrt(1+x^2)', 'e^x cos(x)']) { const F = evaluator(algebra('integral', s).text), f = evaluator(s); for (const x of [1.4, 2.2]) { const h = 1e-5; assert.ok(Math.abs((F.at({ x: x + h }) - F.at({ x: x - h })) / (2 * h) - f.at({ x })) < 1e-6, s); } }
  const area = (s: string, from: string, to: string, want: number) => { const v = evaluator(algebra('integral', s, { from, to }).text).at({}); assert.ok(Math.abs(v - want) < 1e-8, `${s}: ${v}`); }; area('sin x', '0', 'pi', 2); area('1/x', '1', 'e', 1); area('e^(-x)', '0', 'inf', 1); area('1/(1+x^2)', '-inf', 'inf', Math.PI);
  refuses('integral', 'e^(-x^2)', /./); refuses('integral', '1/x', /./, { from: '0', to: '1' }); refuses('integral', '1/x^2', /./, { from: '-1', to: '1' });
});
test('limits and Taylor series', () => {
  is('limit', 'sin(x)/x', '1', { at: '0' }); is('limit', '(1+1/x)^x', 'e', { at: 'inf' }); is('limit', '(1-cos(x))/x^2', '1/2', { at: '0' }); is('limit', '1/x', '-infinity', { at: '0', side: 'left' }); is('limit', '(x^2-1)/(x-1)', '2', { at: '1' }); assert.match((() => { try { return algebra('limit', '1/x', { at: '0' }).text; } catch (e: any) { return e.message; } })(), /side|no limit/i);
  is('taylor', 'e^x', '1 + x + x^2/2 + x^3/6', { terms: 3 }); is('taylor', 'sin x', 'x - x^3/6 + x^5/120', { terms: 5 }); assert.doesNotMatch(algebra('taylor', '1/x', { at: 'a', terms: 2 }).text, /\(-1\)/);
});
test('every answer comes with working, a typeset form and a number when it is one', () => {
  const a = algebra('integral', 'x^2 sin(x)', { from: '0', to: 'pi' }); assert.ok(a.steps.length >= 2); assert.ok(a.latex); assert.ok(Math.abs(Number(a.near) - (Math.PI ** 2 - 4)) < 1e-6); for (const s of a.steps) assert.doesNotMatch(s.say, /—/); assert.match(decimal(1 / 3), /^0\.333/); assert.equal(typeof tidy, 'function');
});
test('in Compute: quotes mean exact algebra, numbers keep their old meaning', () => {
  const v = (src: string) => { const o = new Session().run(src).at(-1) as any; assert.ok(o && o.kind !== 'error', `${src}: ${o?.text}`); return o; };
  assert.equal(v("diff('x^3')").text, '3x^2'); assert.ok(v("diff('x^3')").worked.latex); assert.deepEqual(v('diff([1 4 9])').table, [[3, 5]]); assert.equal(v('integral(@(x) x.^2, 0, 3)').text, '9'); assert.equal(v("integral('x^2', 0, 3)").text, '9'); assert.equal(v("integrate('sin x', 0, pi)").text, '2'); assert.equal(v("[t, n] = solve('x^2-5x+6=0');\nsum(n)").text, '5');
  assert.equal(v("factor(expand('(x-2)(x-3)'))").text, '(x - 2)(x - 3)'); assert.ok(v("factor(expand('(x-2)(x-3)'))").worked); assert.deepEqual(v("f = tofunction(integrate('3x^2'));\nf([1 2 3])").table, [[1, 8, 27]]); assert.equal(v("tonumber('1/4')").text, '0.25'); assert.equal(v("limit('(1+1/x)^x', inf)").text, 'e'); assert.equal(v("taylor('e^x', 0, 2)").text, '1 + x + x^2/2'); assert.equal(v("diff('a^2 x', 'a')").text, '2a*x');
  const bad = new Session().run("solve('x +')").at(-1) as any; assert.equal(bad.kind, 'error'); assert.doesNotMatch(bad.text, /undefined|NaN|TypeError/); assert.equal((new Session().run('simplify').at(-1) as any).kind, 'error');
  const s = new Session(); for (const c of EXAMPLES.find(e => e.id === 'algebra')!.cells()) if (c.kind === 'CODE') assert.ok(!s.run(c.text).some(o => o.kind === 'error'), c.text);
});

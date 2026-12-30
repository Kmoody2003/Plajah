// The harder algebra: inequalities, complex answers, letters in cubics and quartics, and systems with sines and cosines.
// Answers are also tried with numbers here, by plain JavaScript that shares nothing with the solver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { algebra, preview, type Options } from '../services/compute/algebra';
import { Session } from '../services/compute/run';
const solve = (s: string, o?: Options) => algebra('solve', s, o), is = (s: string, want: string, o?: Options) => assert.equal(solve(s, o).text, want, s), refuses = (s: string, re: RegExp, o?: Options) => assert.throws(() => solve(s, o), re, s);
const { sqrt, abs, log: ln, exp, sin, cos, tan, asin, acos, atan, PI: pi, cbrt } = Math;
/** Turns an answer such as “x < -sqrt(2) or 1 <= x < 3” into a test for one number. */
const member = (t: string) => { const js = t === 'No solution' ? 'false' : t.startsWith('True for every') ? 'true' : t.split(' or ').map(p => p.split(' and ').map(q => { const m = /^(.+?) (<=?) x (<=?) (.+)$/.exec(q); return `(${(m ? `${m[1]} ${m[2]} x && x ${m[3]} ${m[4]}` : q.replace('≠', '!==').replace(' = ', ' === ')).replace(/\be\b/g, 'Math.E').replace(/(\d)([a-z(])/g, '$1*$2')})`; }).join('&&')).join('||'); return new Function('x', 'sqrt', 'ln', 'pi', `return ${js}`) as (...a: unknown[]) => boolean; };
const same = (s: string, f: (x: number) => boolean) => { const t = solve(s).text, m = member(t); for (let x = -12; x <= 12; x += 1 / 64) assert.equal(m(x, sqrt, ln, pi), f(x), `${s} gave ${t}, wrong at ${x}`); for (let k = 0; k < 400; k++) { const x = 40 * sin(k * 7.13) * abs(sin(k)); assert.equal(m(x, sqrt, ln, pi), f(x), `${s} gave ${t}, wrong at ${x}`); } };

test('inequalities: powers, fractions, bars and several at once', () => {
  is('2x + 3 < 7', 'x < 2'); is('-2x > 4', 'x < -2'); is('x^2 > 4', 'x < -2 or x > 2'); is('x^2 - 5x + 6 ≤ 0', '2 <= x <= 3'); is('(x - 1)/(x + 2) >= 0', 'x < -2 or x >= 1'); is('x^2 < 0', 'No solution'); is('x^2 + 1 > 0', 'True for every x'); is('x^2 <= 0', 'x = 0'); is('x^2 ≠ 4', 'x ≠ -2 and x ≠ 2'); is('(x^2 - 1)/(x - 1) > 0', '-1 < x < 1 or x > 1'); is('x^2 > 2', 'x < -sqrt(2) or x > sqrt(2)'); is('ln x >= 1', 'x >= e'); is('1 < x <= 5', '1 < x <= 5'); is('x > 2, x < 1', 'No solution');
  same('x^2 > 4', x => x * x > 4); same('x^3 - x > 0', x => x ** 3 - x > 0); same('x^4 - 5x^2 + 4 < 0', x => x ** 4 - 5 * x * x + 4 < 0); same('(x - 1)^2 (x - 3) <= 0', x => (x - 1) ** 2 * (x - 3) <= 0); same('1/x < 1', x => x !== 0 && 1 / x < 1); same('(x + 1)/(x^2 - 4) <= 1/(x - 2)', x => abs(x) !== 2 && (x + 1) / (x * x - 4) <= 1 / (x - 2)); same('x/(x + 3) > 2', x => x !== -3 && x / (x + 3) > 2);
  same('|x - 1| < 3', x => abs(x - 1) < 3); same('|x - 1| + |x + 2| <= 5', x => abs(x - 1) + abs(x + 2) <= 5); same('||x| - 2| < 1', x => abs(abs(x) - 2) < 1); same('|x| > x', x => abs(x) > x); same('|2x - 1| >= |x + 4|', x => abs(2 * x - 1) >= abs(x + 4)); same('|x/(x - 1)| > 2', x => x !== 1 && abs(x / (x - 1)) > 2);
  same('x > 1, x^2 < 9', x => x > 1 && x * x < 9); same('x^2 >= 4 and x < 5', x => x * x >= 4 && x < 5); same('x < 1 or x > 3', x => x < 1 || x > 3); same('sqrt(x + 2) < x', x => x >= -2 && sqrt(x + 2) < x); same('e^x < 3', x => exp(x) < 3);
  const near = solve('x^3 - x - 1 > 0'); assert.match(near.text, /^x > 1\.3247179/); assert.ok(near.about && near.notes.some(n => /rounded/.test(n))); assert.ok(solve('x^2 > 4').steps.length > 2); assert.ok(solve('x^2 > 4').notes.some(n => n.includes('(-infinity, -2) or (2, infinity)'))); assert.match(preview('x^2 <= 4').latex, /le/);
  refuses('a x > 1', /needs numbers/); refuses('sin x > 0', /repeats for ever/); refuses('x + y > 1', /needs numbers/); assert.throws(() => algebra('simplify', 'x < 2'), /inequality/);
});

type Z = [number, number]; const mul = (a: Z, b: Z): Z => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
test('complex answers: exact where short, and every one fits', () => {
  const c = { complex: true }; is('x^2 + 1 = 0', 'x = i or x = -i', c); is('x^2 + 2x + 5 = 0', 'x = -1 + 2i or x = -1 - 2i', c); is('x^2 = 2i', 'x = -1 - i or x = 1 + i', c); is('x^2 = -3', 'x = sqrt(3)*i or x = -sqrt(3)*i', c); is('x^4 + 4 = 0', 'x = -1 + i or x = -1 - i or x = 1 + i or x = 1 - i', c); is('(1 + i)x = 2', 'x = 1 - i', c); is('x^2 - 3x + 2 = 0', 'x = 1 or x = 2', c); assert.match(solve('x^2 + 1 = 0').text, /No real/);
  assert.ok(solve('(x^2 + 1)^2 (x - 1) = 0', c).notes.some(n => /counts 2 times/.test(n))); assert.ok(solve('x^3 - x - 1 = 0', c).about); assert.equal(solve('x^2 - 2i x - 1 = 0', c).text, 'x = i');
  // Highest power last: each answer goes back in, they all differ, and their product is what the equation says it must be.
  for (const [s, p] of [['x^3 - 8 = 0', [-8, 0, 0, 1]], ['x^5 - 1 = 0', [-1, 0, 0, 0, 0, 1]], ['x^4 + x^2 + 1 = 0', [1, 0, 1, 0, 1]], ['x^4 + 2x^2 + 5 = 0', [5, 0, 2, 0, 1]], ['x^3 - x - 1 = 0', [-1, -1, 0, 1]], ['x^4 + x^3 + x^2 + x + 1 = 0', [1, 1, 1, 1, 1]], ['x^7 - 3x + 1 = 0', [1, -3, 0, 0, 0, 0, 0, 1]], ['2x^3 + x - 5 = 0', [-5, 1, 0, 2]], ['x^8 + 1 = 0', [1, 0, 0, 0, 0, 0, 0, 0, 1]]] as [string, number[]][]) { const z = solve(s, c).pairs!, n = p.length - 1; assert.equal(z.length, n, s); let all: Z = [1, 0]; for (const r of z) { let v: Z = [0, 0]; for (let k = n; k >= 0; k--) { v = mul(v, r); v[0] += p[k]; } assert.ok(Math.hypot(...v) < 1e-8, `${s} at ${r}`); all = mul(all, r); } assert.ok(abs(all[0] - (n % 2 ? -1 : 1) * p[0] / p[n]) < 1e-8 && abs(all[1]) < 1e-8, s); for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) assert.ok(Math.hypot(z[a][0] - z[b][0], z[a][1] - z[b][1]) > 1e-6); }
  for (const [s, want] of [['(2 + 3i)(1 - i)', '5 + i'], ['sqrt(-4)', '2i'], ['(1 + i)^8', '16'], ['1/(1 + i)', '1/2 - i/2'], ['e^(i pi)', '-1'], ['sqrt(3 + 4i)', '2 + i'], ['ln(-1)', 'pi*i'], ['|3 + 4i|', '5'], ['(a + b i)^2', 'a^2 - b^2 + 2a*b*i'], ['i^i', 'e^(-pi/2)']]) assert.equal(algebra('simplify', s, c).text, want, s);
  refuses('sin x = 2', /whole powers/, c); refuses('a x^2 + 1 = 0', /numbers in place of a/, { ...c, x: 'x' });
});

test('letters in cubics and quartics, only while it can be read', () => {
  const real = (s: string, f: (x: number, v: Record<string, number>) => number, at: Record<string, number>, count: number) => { const names = Object.keys(at), t = solve(s, { x: 'x' }).text, js = t.split(' or ').map(p => p.slice(4).replace(/(\d)([a-z(])/g, '$1*$2').replace(/\^/g, '**')), got = js.map(j => new Function('sqrt', 'cbrt', 'pi', ...names, `return ${j}`)(sqrt, cbrt, pi, ...names.map(n => at[n]))).filter(Number.isFinite); assert.equal(new Set(got.map(x => x.toFixed(8))).size, count, `${s}: ${t}`); got.forEach(x => assert.ok(abs(f(x, at)) < 1e-7, `${s} at ${x}: ${t}`)); };
  is('x^3 = a', 'x = cbrt(a)', { x: 'x' }); is('x^3 - a^3 = 0', 'x = a', { x: 'x' }); is('x^3 + 3a x^2 + 3a^2 x + a^3 = b', 'x = cbrt(b) - a', { x: 'x' }); is('x^3 - (a + 1)x^2 + a x = 0', 'x = 0 or x = 1 or x = a', { x: 'x' });
  real('x^3 + p x + q = 0', (x, v) => x ** 3 + v.p * x + v.q, { p: 2, q: 5 }, 1); real('x^3 + p x + q = 0', (x, v) => x ** 3 + v.p * x + v.q, { p: -1, q: -7 }, 1); real('x^3 + 3x + a = 0', (x, v) => x ** 3 + 3 * x + v.a, { a: -4 }, 1); real('x^4 + a x^2 + b = 0', (x, v) => x ** 4 + v.a * x * x + v.b, { a: -5, b: 4 }, 4); real('x^4 + a x^3 + b x^2 + a x + 1 = 0', (x, v) => x ** 4 + v.a * (x ** 3 + x) + v.b * x * x + 1, { a: 5, b: 6 }, 2);
  assert.ok(solve('x^3 + p x + q = 0', { x: 'x' }).notes.some(n => /three real answers/.test(n))); assert.ok(!solve('x^3 + 3x + a = 0', { x: 'x' }).notes.some(n => /three real answers/.test(n)));
  refuses('a x^3 + b x^2 + c x + d = 0', /too long to read/, { x: 'x' }); refuses('x^4 + a x + b = 0', /too long to read/, { x: 'x' }); refuses('x^5 + a x + 1 = 0', /power 5/, { x: 'x' });
});

test('systems with sines and cosines', () => {
  /** Puts whole numbers in for n and m, and gives the values of every answer. */
  const all = (s: string) => { const t = solve(s).text.replace(/, for any whole.*$/, ''), out: Record<string, number>[] = []; for (const [n, m] of [[0, 0], [1, 0], [0, 1], [2, -1], [-1, 3]]) for (const row of t.split(' or ')) out.push(Object.fromEntries(row.split(', ').map(p => { const [k, v] = p.split(' = '); return [k, new Function('n', 'm', 'pi', 'sqrt', 'acos', 'asin', 'atan', `return ${v.replace(/(\d)([a-z(])/g, '$1*$2')}`)(n, m, pi, sqrt, acos, asin, atan)]; }))); return out; };
  const fit = (s: string, rows: number, ...f: ((v: any) => number)[]) => { const a = all(s), t = solve(s).text; assert.equal(a.length / 5, rows, t); for (const v of a) for (const g of f) assert.ok(abs(g(v)) < 1e-9, `${s} at ${JSON.stringify(v)}: ${t}`); };
  fit('sin x + cos y = 1, sin x - cos y = 0', 4, v => sin(v.x) + cos(v.y) - 1, v => sin(v.x) - cos(v.y)); fit('r cos t = 3, r sin t = 4', 2, v => v.r * cos(v.t) - 3, v => v.r * sin(v.t) - 4); fit('sin x + sin y = 1, cos x + cos y = 1', 2, v => sin(v.x) + sin(v.y) - 1, v => cos(v.x) + cos(v.y) - 1); fit('x + y = pi/2, sin x + sin y = 1', 2, v => v.x + v.y - pi / 2, v => sin(v.x) + sin(v.y) - 1); fit('sin x cos y = 1/2, cos x sin y = 1/2', 4, v => sin(v.x) * cos(v.y) - 0.5, v => cos(v.x) * sin(v.y) - 0.5);
  fit('3cos a + 2cos b = 4, 3sin a + 2sin b = 1', 2, v => 3 * cos(v.a) + 2 * cos(v.b) - 4, v => 3 * sin(v.a) + 2 * sin(v.b) - 1); fit('tan x = 1, x + y = pi', 1, v => tan(v.x) - 1, v => v.x + v.y - pi); fit('sin(x + y) = 1, cos(x - y) = 1', 1, v => sin(v.x + v.y) - 1, v => cos(v.x - v.y) - 1); fit('sin x + y = 1, sin x - y = 0', 2, v => sin(v.x) + v.y - 1, v => sin(v.x) - v.y);
  assert.match(solve('sin x = 2, cos y = 1').text, /No real/); refuses('x + sin y = 1, x - y = 0', /both inside a sine/); refuses('sin x = cos y, x + y = pi/2', /endless/);
  is('x y = 0, x + y = 1', 'x = 0, y = 1 or x = 1, y = 0'); is('x/y = 2, x - y = 3', 'x = 6, y = 3');
});

test('in a Compute cell', () => {
  const run = (s: string) => new Session().run(s).at(-1) as any; assert.equal(run("solve('x^2 < 4')").text, '-2 < x < 2'); assert.equal(run("solve('x^2 + 1 = 0', 'complex')").text, 'x = i or x = -i'); assert.equal(run("simplify('(1+i)^2', 'complex')").text, '2i'); assert.equal(run("[t, v] = solve('x^2 + 2x + 5 = 0', 'x', 'complex');\nsum(v(:, 2).^2)").text, '8'); assert.equal(run("[t, v] = solve('x^2 - 5x + 6 = 0');\nsum(v)").text, '5');
});

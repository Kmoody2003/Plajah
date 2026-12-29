import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GENERATORS } from '../services/museion/generators';
import { checkTable, findBlocks, findCopies, findDigits, findGenerators, parseTable, tableFromRows, type Column } from '../services/museion/dataCheck';
import { checkStatistics, grim, pChi, pF, pT, pZ } from '../services/museion/statCheck';

const fx = JSON.parse(readFileSync(new URL('./fixtures/museion/prng.json', import.meta.url), 'utf8'));
const gen = (id: string) => GENERATORS.find(g => g.id === id)!;
const near = (got: ArrayLike<number>, want: number[], tol: number, what: string) =>
  want.forEach((w, i) => assert.ok(Math.abs(got[i] - w) <= tol, `${what}[${i}] ${got[i]} vs ${w}`));
const col = (name: string, values: number[], decimals: number): Column => ({ name, values, rows: values.map((_, i) => i + 1), decimals });
/** Unseeded, cryptographic randomness: stands in for honest measurements. */
const honest = (n: number, mean: number, sd: number, d: number) => {
  const u = () => (crypto.getRandomValues(new Uint32Array(1))[0] + 0.5) / 2 ** 32;
  return Array.from({ length: n }, () => Number((mean + sd * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u())).toFixed(d)));
};

test('generators replay real numpy and Python output', () => {
  for (const s of [0, 42, 2023]) {
    for (const [id, key] of [['np-normal', 'npLegacyNormal'], ['np-uniform', 'npLegacyUniform'], ['rng-normal', 'npNewNormal'], ['rng-uniform', 'npNewUniform'], ['py-uniform', 'pyRandom'], ['py-gauss', 'pyGauss'], ['py-normalvariate', 'pyNormalvariate']]) {
      const want = fx[key + s];
      near(gen(id).draw(s, want.length), want, 1e-9, `${id} seed ${s}`);
    }
  }
});
test('generators replay published R output for set.seed(42)', () => {
  near(gen('r-norm').draw(42, 10), [1.37095845, -0.56469817, 0.36312841, 0.63286260, 0.40426832, -0.10612452, 1.51152200, -0.09465904, 2.01842371, -0.06271410], 6e-9, 'rnorm');
  near(gen('r-unif').draw(42, 5), [0.9148060, 0.9370754, 0.2861395, 0.8304476, 0.6417455], 6e-8, 'runif');
});

test('finds a seeded table made with real numpy, in both arms', () => {
  const r = findGenerators([col('control', fx.fakeTable.control, 2), col('treated', fx.fakeTable.treated, 2)]);
  assert.deepEqual(r.findings.map(f => f.columns[0]).sort(), ['control', 'treated']);
  for (const f of r.findings) { assert.match(f.detail, /np\.random\.seed\(42\)/); assert.ok(f.chance! < 1e-6); assert.deepEqual(f.rows, [1, 20]); }
});
test('finds columns drawn together as one matrix', () => {
  const r = findGenerators([col('a', fx.fakeMatrix.a, 2), col('b', fx.fakeMatrix.b, 2)]);
  assert.equal(r.findings.length, 2);
  assert.match(r.findings[0].detail, /default_rng\(7\)/);
});
test('honest tables raise no findings', () => {
  for (let k = 0; k < 6; k++) {
    const r = checkTable([col('w', honest(150, 70, 12, 1), 1), col('h', honest(150, 170, 9, 1), 1), col('x', honest(150, 5, 1, 4), 4)], { maxSeed: 60 });
    assert.deepEqual(r.findings, []);
  }
});
test('coarse or short columns are reported as not testable, never as clean', () => {
  const r = checkTable([col('score', [1, 2, 3, 2, 1, 3, 2, 1], 0)], { maxSeed: 10 });
  assert.match(r.columns[0].note, /Too few/);
});

test('partial copies: 27 of 38 rows the same after a hidden rescale', () => {
  const a = honest(38, 40, 8, 6), b = a.map((v, i) => (i < 27 ? Number((v * 1.37).toFixed(6)) : Number((v * 1.1 + 5 + i / 7).toFixed(6))));
  const f = findCopies([col('male', a, 6), col('female', b, 6)]);
  assert.equal(f[0]?.kind, 'partial-copy');
  assert.match(f[0].title, /27 of 38/);
});
test('a unit conversion is noted gently, not flagged as strong', () => {
  const kg = honest(30, 70, 10, 1), lb = kg.map(v => Number((v * 2.2046).toFixed(1)));
  const f = findCopies([col('kg', kg, 1), col('lb', lb, 1)]);
  assert.equal(f[0]?.kind, 'linear-copy'); assert.equal(f[0].strength, 'look');
});
test('copied block inside a column, and invented last digits', () => {
  const v = honest(60, 100, 20, 2); for (let i = 0; i < 9; i++) v[40 + i] = v[5 + i];
  const f = findBlocks([col('v', v, 2)]);
  assert.match(f[0].title, /^9 values/); assert.deepEqual(f[0].rows, [41, 49]);
  const typed = honest(300, 500, 100, 1).map((x, i) => Math.floor(x) + (i % 3 ? 0.7 : 0.3));
  assert.equal(findDigits([col('typed', typed.map(x => Number(x.toFixed(1))), 1)])[0]?.kind, 'digits');
});

test('tables parse with headers, quotes, gaps, text columns and decimals', () => {
  const c = parseTable('id,"dose, mg",group,val\n1,2.50,a,10\n2,3.75,b,NA\n3,1.00,a,12\n4,9.25,b,13\n5,8.10,b,14');
  assert.deepEqual(c.map(x => x.name), ['id', 'dose, mg', 'val']);
  assert.equal(c[1].decimals, 2); assert.deepEqual(c[2].rows, [1, 3, 4, 5]);
  assert.equal(tableFromRows([['1.5'], ['2.5'], ['3.5'], ['9.5']])[0].name, 'Column 1');
});

test('distribution tails match scipy', () => {
  const eq = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7 * Math.max(1, b), `${a} vs ${b}`);
  eq(pT(2.2, 28), 0.0362255); eq(pZ(1.96), 0.0499958); eq(pChi(3.841, 1), 0.0500137); eq(pF(4, 2, 45), 0.0251811);
});
test('recomputes reported p-values', () => {
  const r = checkStatistics('We saw t(28) = 2.20, p = .036, and F(2, 45) = 4.00, p < .05. But t(28) = 1.20, p = .03; χ²(1, N = 90) = 3.20, p = .07, t(40) = 1.80, p = .040, z = 2.10, p = .02. Also r(30) = −.50, p = .3');
  assert.deepEqual(r.map(x => x.verdict), ['consistent', 'consistent', 'changes-conclusion', 'consistent', 'one-tailed', 'one-tailed', 'changes-conclusion']);
});
test('scientific notation and prose that only looks like statistics', () => {
  assert.equal(checkStatistics('t(100) = 6.50, p = 3.1 × 10^-9')[0].verdict, 'consistent');
  assert.equal(checkStatistics('at t = 30 min, pH = 7.4').length, 0);
});
test('GRIM: impossible and possible means', () => {
  assert.equal(grim('5.19', 28).possible, false);
  assert.equal(grim('5.18', 28).possible, true);
  assert.equal(grim('3.45', 500).testable, false);
});

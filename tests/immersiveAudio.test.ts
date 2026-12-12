import test from 'node:test';
import assert from 'node:assert/strict';
import { shCount, shEval, sphereQuadrature, mirrorSign, maxReWeights } from '../services/audio/immersive/sh';
import { hrirLeft } from '../services/audio/immersive/headModel';
import { binauralFilters, binauralResponse } from '../services/audio/immersive/binauralDecoder';

const SR = 48000;

/** Magnitude of x at frequency f (single-bin DFT). */
function mag(x: ArrayLike<number>, f: number, sr = SR): number {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { const p = (2 * Math.PI * f * i) / sr; re += x[i] * Math.cos(p); im -= x[i] * Math.sin(p); }
  return Math.hypot(re, im);
}
const db = (v: number) => 20 * Math.log10(v);

/** Lag (frames, + = b later than a) maximizing the cross-correlation of two low-passed signals. */
function lagOf(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const lp = (x: ArrayLike<number>) => { const k = 1 - Math.exp((-2 * Math.PI * 1200) / SR); let y = 0; const o = new Float64Array(x.length + 64); for (let i = 0; i < o.length; i++) { y += k * ((i < x.length ? x[i] : 0) - y); o[i] = y; } return o; };
  const A = lp(a), B = lp(b);
  let best = 0, bv = -Infinity;
  for (let lag = -60; lag <= 60; lag++) {
    let s = 0;
    for (let i = 0; i < A.length; i++) { const j = i + lag; if (j >= 0 && j < B.length) s += A[i] * B[j]; }
    if (s > bv) { bv = s; best = lag; }
  }
  return best;
}

test('the speaker quadrature integrates 3rd-order SH products exactly (N3D orthonormal)', () => {
  const pts = sphereQuadrature(6, 14);
  const n = shCount(3);
  const ys = pts.map((p) => shEval(3, p.az, p.el));
  assert.ok(Math.abs(pts.reduce((s, p) => s + p.w, 0) - 1) < 1e-12);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    let s = 0;
    for (let k = 0; k < pts.length; k++) s += pts[k].w * ys[k][a] * ys[k][b];
    assert.ok(Math.abs(s - (a === b ? 1 : 0)) < 1e-9, `<y${a}, y${b}> = ${s}`);
  }
});

test('channels with m < 0 flip sign in the left/right mirror; max-rE weights fall with degree', () => {
  for (let c = 0; c < 16; c++) {
    const y = shEval(3, 37, 20)[c], ym = shEval(3, -37, 20)[c];
    assert.ok(Math.abs(y - mirrorSign(c) * ym) < 1e-12, `channel ${c}`);
  }
  const w = maxReWeights(3);
  assert.equal(w[0], 1);
  for (let n = 1; n < w.length; n++) assert.ok(w[n] < w[n - 1] && w[n] > 0);
});

test('computed head: a source at the left reaches the left ear ~0.66 ms earlier and brighter', () => {
  const l = hrirLeft(SR, 90, 0), r = hrirLeft(SR, -90, 0); // r = right ear for a left source
  const itdMs = (lagOf(l, r) / SR) * 1000;
  assert.ok(itdMs > 0.5 && itdMs < 0.8, `ITD ${itdMs} ms`);
  const ild = db(mag(l, 4000) / mag(r, 4000));
  assert.ok(ild > 10, `ILD at 4 kHz ${ild} dB`);
  // Lows bend around the head: small level difference.
  assert.ok(Math.abs(db(mag(l, 150) / mag(r, 150))) < 3);
});

test('binaural decoder: direction comes through as time and level differences, symmetric and centred', () => {
  const f = binauralFilters(3, SR);
  assert.equal(f.left.length, 16);
  const front = binauralResponse(f, 0, 0);
  for (let i = 0; i < front.l.length; i++) assert.ok(Math.abs(front.l[i] - front.r[i]) < 1e-6);
  let e = 0; for (const v of front.l) e += v * v;
  assert.ok(Math.abs(e - 0.5) < 1e-3, `front energy per ear ${e}`);

  const left = binauralResponse(f, 90, 0);
  const ild = db(mag(left.l, 4000) / mag(left.r, 4000));
  assert.ok(ild > 6, `ILD ${ild} dB`);
  const itdMs = (lagOf(left.l, left.r) / SR) * 1000;
  assert.ok(itdMs > 0.35 && itdMs < 0.85, `ITD ${itdMs} ms`);

  const a = binauralResponse(f, 30, 10), b = binauralResponse(f, -30, 10);
  for (let i = 0; i < a.l.length; i++) assert.ok(Math.abs(a.l[i] - b.r[i]) < 1e-6);
});

test('front and back differ (pinna), and lower orders still localize', () => {
  const f = binauralFilters(3, SR);
  const fr = binauralResponse(f, 0, 0).l, bk = binauralResponse(f, 180, 0).l;
  let d = 0;
  for (const hz of [3000, 6000, 9000, 12000]) d += Math.abs(db(mag(fr, hz) / mag(bk, hz)));
  assert.ok(d > 4, `front/back spectral difference ${d} dB`);
  const f1 = binauralFilters(1, SR);
  const l1 = binauralResponse(f1, 90, 0);
  assert.ok(db(mag(l1.l, 2000) / mag(l1.r, 2000)) > 3);
});

test('levelDb reads the decoder loudness by direction (front 0 dB, side louder, mirror equal)', async () => {
  const { levelDb } = await import('../services/audio/immersive/binauralDecoder');
  const f = binauralFilters(3, SR);
  assert.ok(Math.abs(levelDb(f, 0, 0)) < 1e-9);
  const side = levelDb(f, 90, 0);
  assert.ok(side > 2 && side < 6, `side ${side} dB`);
  assert.ok(Math.abs(side - levelDb(f, -90, 0)) < 1e-9);
});

// VOX physical core — folds, air and a real tube instead of a formant filter.
//
// The formant core (engine.ts) makes a pulse SHAPE and paints resonances on it. That is why it can
// perform like a person and still sound like "a computer imitating a voice": nothing in it is air
// moving through a body. This core models the mechanism the ear actually knows:
//
//   kinematic folds  Two edges of each fold (lower and upper lip of the glottis) swing with a phase lag
//                    — the mucosal wave (Titze 1984; Story & Titze 1995 kinematic model). The glottis
//                    is the narrower of the two, so it opens from below and peels shut from below. It
//                    is an AREA, not a sound: adduction, posterior gap (most women, children, breathy
//                    voices), register and pressing set how it moves. Pitch stays exactly as written.
//   aerodynamics     Air flows through that area by Bernoulli against the pressure the tract pushes
//                    back at the glottis (Ishizaka & Flanagan 1972; Titze 2008 "nonlinear source–
//                    filter coupling"). So the flow pulse skews, ripples with F1, the open phase damps
//                    the formants, and loud notes snap shut harder — all emerge, none are painted on.
//   turbulence       Breath noise grows with the square of the flow (Reynolds), so it pulses with
//                    each cycle and is filtered by the singer's own throat like real aspiration.
//   the tube         A Kelly–Lochbaum waveguide at 2·VOICE_SR: ~44 sections of 4 mm for a man, ~37
//                    for a woman, with wall losses and a radiating, frequency-dependent lip end.
//                    Its shape is this singer's: an epilarynx tube (narrow in trained singers: the
//                    singer's ring), plus a per-person anatomical fingerprint drawn from the seed, so
//                    every voice in a choir has its own upper resonances like real people do.
//   articulation     The singer "listens": a controller reshapes the tube every few milliseconds
//                    until its first three resonances sit on the vowel and consonant targets the
//                    performance layer asks for (cosine log-area perturbation, Schroeder 1967 /
//                    Mermelstein 1967, closed by measuring the tube's own resonances).
//
// Everything above the source (pitch, breath, registers, articulations, consonant timing) is the
// same control layer as the formant core, so every preset can be heard both ways.

import { FRIC_GAIN, ASP_GAIN, INH_GAIN, gauss, rng, type Controls, type VoiceParams } from './engine';
import { A_OPEN, ARTIC_KEYS, FIT_LAM, LIP_SECTIONS, POSTURE, PRO_SECTIONS, fitArticStep, shapeArtic, type Artic } from './articulators';

// engine.ts imports this file, so its constants are repeated here (module-load order)
const VOICE_SR = 44100, K = 16;

const RHO = 1.14e-3;        // air density, g/cm³
const C = 35000;            // speed of sound in warm humid air, cm/s
const OS = 2;               // tube steps per output sample
const FST = VOICE_SR * OS;  // tube rate
export const DX = C / FST;  // section length, cm (~0.40)
const SUB = K * OS;         // tube steps per control frame
// the radiating lip end reflects lows through a one-pole: its group delay lengthens the tube (end correction)
const LIP_HZ = 4200;
const LIP_A = 1 - Math.exp(-2 * Math.PI * LIP_HZ / FST);
const LIP_DELAY = (1 - LIP_A) / LIP_A / 2 + 0.5;
const A_MIN = 0.2, A_MAX = 12;
// 2:1 decimator: Blackman-windowed sinc, 63 taps, cutoff 19 kHz at the tube rate, unity DC gain
const DMASK = 63;
const DEC = (() => {
  const T = 63, fc = 19000 / FST, h = new Float64Array(T);
  let sum = 0;
  for (let i = 0; i < T; i++) {
    const m = i - (T - 1) / 2;
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (T - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (T - 1));
    h[i] = sinc * w; sum += h[i];
  }
  for (let i = 0; i < T; i++) h[i] /= sum;
  return h;
})();
// how hard the tract's back-pressure loads the glottal flow. 1 = the bare Bernoulli orifice, which
// with F1 under ~2·f0 locks into subharmonic chaos; real glottal flow is partly shielded (ventricles,
// subglottal absorption, the folds' own compliance), so the loading is scaled
const KAPPA = 0.5;

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

// output calibration: the radiated pressure is scaled so a sung vowel sits at the formant core's
// level, which keeps the consonant branch and ensembles balanced (measured, see tests)
const VCAL = 0.1;
const NCAL = 120;
const FRC = 0; // frication made in the tube: off. Injected at the narrowing it came out at 11–16 kHz and
                // blurred s with sh; the shaped hiss branch (fa) carries the consonants until that is solved

/** First resonances of a lossless tube, closed at the glottis and open at the lips (Hz). */
export function tubeFormants(A: ArrayLike<number>, n: number, out: Float64Array, fMax = 4800, step = 30, endSteps = LIP_DELAY): number {
  let found = 0, prevV = 0, prevF = 0;
  const zc = RHO * C;
  for (let f = step; f <= fMax && found < out.length; f += step) {
    const kd = 2 * Math.PI * f * DX / C, cs0 = Math.cos(kd), sn = Math.sin(kd);
    // chain matrix [[a, jb], [jc, d]] from glottis to lips; p_lips = a · p_glottis when U_glottis = 0
    let a = 1, b = 0, c = 0, d = 1;
    for (let i = 0; i < n; i++) {
      let zs: number, ys: number, cs = cs0;
      const Z = zc / A[i];
      if (i === n - 1 && endSteps > 0) { const ke = kd * (1 + endSteps); cs = Math.cos(ke); zs = Z * Math.sin(ke); ys = Math.sin(ke) / Z; }
      else { zs = Z * sn; ys = sn / Z; }
      const na = cs * a - zs * c, nb = cs * b + zs * d, nc = ys * a + cs * c, nd = cs * d - ys * b;
      a = na; b = nb; c = nc; d = nd;
    }
    if (f > step && (a > 0) !== (prevV > 0)) out[found++] = prevF + (f - prevF) * prevV / (prevV - a);
    prevV = a; prevF = f;
  }
  return found;
}

export interface Throat {
  n: number;          // sections
  lengthCm: number;
  base: Float64Array; // ln area of the neutral shape (anatomy + epilarynx)
  neutral: Float64Array; // its F1..F3
  /** articulated throats: the body sections (larynx to teeth), then the lips and protrusion zone */
  nBody: number;
  artic: boolean;
  /** sections from the folds to the lips (the open air past them is left out of drawings) */
  nDraw: number;
}

/** This singer's neutral throat: length from the body, an epilarynx, and a per-person fingerprint. */
export function throat(p: VoiceParams, seed: number): Throat {
  const sex = clamp(p.sex, 0, 1);
  const L = lerp(17.0, 14.7, sex) / Math.max(0.5, p.tract);
  const artic = (p.artic ?? 0) > 0;
  // an articulated throat keeps its lips (1.2 cm) and room for protrusion as separate sections
  const nB = artic ? Math.max(20, Math.round((L - 1.2) / DX)) : Math.max(20, Math.round(L / DX));
  const n = artic ? nB + LIP_SECTIONS + PRO_SECTIONS : nB;
  const base = new Float64Array(n);
  const ar = rng((seed * 7919 + 104729) >>> 0);
  const ph = [0, 1, 2, 3, 4, 5].map(() => ar() * 2 * Math.PI);
  const am = [0, 1, 2, 3, 4, 5].map((k) => (0.1 + 0.08 * ar()) / (1 + 0.35 * k));
  const a0 = lerp(3.2, 2.4, sex);
  const epiN = Math.max(3, Math.round(lerp(2.6, 2.2, sex) / DX));
  const ring = clamp(p.singer, 0, 1);
  for (let i = 0; i < nB; i++) {
    const x = (i + 0.5) / nB;
    let la = Math.log(a0);
    for (let k = 0; k < ph.length; k++) la += am[k] * Math.cos((k + 2) * Math.PI * x + ph[k]);
    // epilarynx: the short tube above the folds. Narrow relative to the pharynx it clusters F3–F5
    // into the singer's formant and lets the tract load the folds harder (Titze & Story 1997)
    if (i < epiN) la += Math.log(lerp(0.5, 0.16, ring)) * (1 - 0.4 * (i / epiN) ** 2);
    base[i] = la;
  }
  for (let i = nB; i < n; i++) base[i] = Math.log(i < nB + LIP_SECTIONS ? 3 : A_OPEN);
  const neutral = new Float64Array(3);
  const A = new Float64Array(n);
  for (let i = 0; i < n; i++) A[i] = Math.exp(base[i]);
  tubeFormants(A, n, neutral);
  return { n, lengthCm: (nB + (artic ? LIP_SECTIONS : 0)) * DX, base, neutral, nBody: nB, artic, nDraw: artic ? nB + LIP_SECTIONS : n };
}

/** A streaming tube shaper: each frame, the tube steered so F1..F3 land on the targets given. */
export interface AreaCtl { frame(F1: number, F2: number, F3: number, out: Float32Array, off: number): void }
export function areaController(th: Throat, F1: number, F2: number, F3: number): AreaCtl {
  const { n, base, neutral } = th;
  const Fc = [F1, F2, F3];
  const cosT = [1, 2, 3].map((m) => Float64Array.from({ length: n }, (_, i) => Math.cos((2 * m - 1) * Math.PI * (i + 0.5) / n)));
  const bias = [0, 0, 0], last = [9, 9, 9], err = [1, 1, 1];
  const A = new Float64Array(n), meas = new Float64Array(3);
  const tgs = [0, 0, 0];
  const shape = (fi: number, bb: number[]) => {
    for (let i = 0; i < n; i++) {
      let la = base[i];
      for (let m = 0; m < 3; m++) la -= 2 * (tgs[m] + bb[m]) * cosT[m][i];
      A[i] = clamp(Math.exp(la), A_MIN, A_MAX);
    }
  };
  // resonances (as ln F/neutral) of the shape the controller would make with this bias
  const probe = (fi: number, bb: number[], o: number[]) => {
    shape(fi, bb);
    if (tubeFormants(A, n, meas) < 3) return false;
    for (let m = 0; m < 3; m++) o[m] = Math.log(meas[m] / neutral[m]);
    return true;
  };
  const y0 = [0, 0, 0], y1 = [0, 0, 0], bb = [0, 0, 0];
  const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  // damped Gauss–Newton on the bias, with a numerical Jacobian: area limits make the map nonlinear,
  // and a plain integrator can lock onto the wrong mode in a fast vowel change
  const correct = (fi: number) => {
    for (let m = 0; m < 3; m++) tgs[m] = Math.log(Math.max(60, Fc[m]) / neutral[m]);
    if (!probe(fi, bias, y0)) return;
    for (let m = 0; m < 3; m++) { err[m] = tgs[m] - y0[m]; last[m] = tgs[m]; }
    if (Math.max(Math.abs(err[0]), Math.abs(err[1]), Math.abs(err[2])) < 0.006) return;
    for (let k = 0; k < 3; k++) {
      bb[0] = bias[0]; bb[1] = bias[1]; bb[2] = bias[2]; bb[k] += 0.04;
      if (!probe(fi, bb, y1)) return;
      for (let m = 0; m < 3; m++) J[m][k] = (y1[m] - y0[m]) / 0.04;
    }
    // (JᵀJ + λI) Δ = Jᵀ err
    const lam = 0.05;
    const M = [0, 1, 2].map((i) => [0, 1, 2].map((j) => J[0][i] * J[0][j] + J[1][i] * J[1][j] + J[2][i] * J[2][j] + (i === j ? lam : 0)));
    const v = [0, 1, 2].map((i) => J[0][i] * err[0] + J[1][i] * err[1] + J[2][i] * err[2]);
    const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    if (Math.abs(det) < 1e-9) return;
    const solve = (col: number) => {
      const Mc = M.map((row, i) => row.map((x, j) => (j === col ? v[i] : x)));
      return (Mc[0][0] * (Mc[1][1] * Mc[2][2] - Mc[1][2] * Mc[2][1]) - Mc[0][1] * (Mc[1][0] * Mc[2][2] - Mc[1][2] * Mc[2][0]) + Mc[0][2] * (Mc[1][0] * Mc[2][1] - Mc[1][1] * Mc[2][0])) / det;
    };
    for (let k = 0; k < 3; k++) bias[k] = clamp(bias[k] + clamp(solve(k), -0.25, 0.25), -1.2, 1.2);
  };
  for (let it = 0; it < 12; it++) correct(0);
  // the shape follows the controller through a ~10 ms lag (articulators are muscles, and a stepped
  // shape would buzz); once the tube is as close as this body can get, the controller stops
  // fidgeting until the target moves again — otherwise it hunts and the vowel flutters
  const biasS = bias.slice();
  const aB = 1 - Math.exp(-(16 / 44100) / 0.01);
  let held = false, prevOff = 9;
  let fi = 0;
  return { frame(a1: number, a2: number, a3: number, out: Float32Array, off: number) {
    Fc[0] = a1; Fc[1] = a2; Fc[2] = a3;
    if (fi % 8 === 0) {
      let moved = 0, off = 0;
      for (let m = 0; m < 3; m++) {
        moved = Math.max(moved, Math.abs(Math.log(Math.max(60, Fc[m]) / neutral[m]) - last[m]));
        off = Math.max(off, Math.abs(err[m]));
      }
      if (moved > 0.004) held = false;
      if (!held && (moved > 0.004 || off > 0.008)) {
        correct(fi);
        const now = Math.max(Math.abs(err[0]), Math.abs(err[1]), Math.abs(err[2]));
        if (moved <= 0.004 && now > 0.7 * prevOff) held = true;
        prevOff = now;
      }
    }
    for (let m = 0; m < 3; m++) { tgs[m] = Math.log(Math.max(60, Fc[m]) / neutral[m]); biasS[m] += aB * (bias[m] - biasS[m]); }
    shape(fi, biasS);
    for (let i = 0; i < n; i++) out[off + i] = A[i];
    fi++;
  } };
}

/** One frame of what the speech organs are asked to do (see Controls: ar*, tip, cons*). */
export interface ArticFrame {
  prior: number[];          // the posture the singer is heading for (ARTIC_KEYS order)
  tip: number;              // tongue tip sealed at the ridge (hummed n)
  consCm: number; consW: number; consArea: number; consWt: number; // a consonant gesture
}

/**
 * The articulatory tube shaper: a posture of jaw, tongue and lips (plus three small fine terms),
 * fitted every few milliseconds so the tube's F1..F3 land on the vowel targets, held near the
 * vowel's natural posture, moving through a muscle-like lag. Consonant gestures are laid on top
 * as real narrowings and closures, so their formant transitions come from the tube itself.
 */
export interface ArticCtl extends AreaCtl { framePosture(F1: number, F2: number, F3: number, a: ArticFrame, out: Float32Array, off: number): void; posture(): number[] }
export function articController(th: Throat, F1: number, F2: number, F3: number, prior: number[]): ArticCtl {
  const n = th.n;
  const A = new Float64Array(n), meas = new Float64Array(3);
  const q = [...prior, 0, 0, 0], q0 = [...prior, 0, 0, 0], qS = q.slice();
  const tgt = [F1, F2, F3], last = [0, 0, 0];
  let tip = 0;
  const post: Artic = { jaw: 0, tx: 0, th: 0, lip: 0, pro: 0 };
  const setPost = (qq: number[]) => { for (let k = 0; k < 5; k++) post[ARTIC_KEYS[k]] = qq[k]; };
  const measure = (qq: number[], o: number[]) => {
    setPost(qq);
    shapeArtic(post, th.base, n, DX, A, tip, 0, 1, 1, 0, A_MIN, A_MAX, qq.slice(5));
    if (tubeFormants(A, n, meas) < 3) return false;
    o[0] = meas[0]; o[1] = meas[1]; o[2] = meas[2];
    return true;
  };
  for (let it = 0; it < 30; it++) if (fitArticStep(q, q0, tgt, measure, FIT_LAM) < 0.004) break;
  qS.splice(0, 8, ...q);
  const aS = 1 - Math.exp(-(16 / 44100) / 0.012); // articulators move through a ~12 ms lag
  let fi = 0, held = false, err = 1, stall = 0;
  const fine = [0, 0, 0];
  const ctl: ArticCtl = {
    frame(a1, a2, a3, out, off) { ctl.framePosture(a1, a2, a3, { prior: q0.slice(0, 5), tip: 0, consCm: 0, consW: 1, consArea: 1, consWt: 0 }, out, off); },
    posture: () => qS.slice(0, 5),
    framePosture(a1, a2, a3, af, out, off) {
      if (fi % 8 === 0) {
        let moved = 0;
        const T = [a1, a2, a3];
        for (let m = 0; m < 3; m++) moved = Math.max(moved, Math.abs(Math.log(Math.max(60, T[m]) / Math.max(60, last[m] || T[m]))));
        for (let k = 0; k < 5; k++) moved = Math.max(moved, Math.abs(af.prior[k] - q0[k]) * 0.2);
        tip = af.tip;
        if (moved > 0.004) held = false;
        if (!held) {
          for (let m = 0; m < 3; m++) { tgt[m] = Math.max(60, T[m]); last[m] = T[m]; }
          for (let k = 0; k < 5; k++) q0[k] = af.prior[k];
          const prevErr = err;
          const e = fitArticStep(q, q0, tgt, measure, FIT_LAM);
          if (e >= 0) err = e;
          // keep refining while it still gets closer; rest once on target or truly stuck (a hunting
          // controller makes the vowel flutter)
          stall = err > 0.995 * prevErr ? stall + 1 : 0;
          if (moved <= 0.004 && (err < 0.008 || stall >= 4)) held = true;
        }
      }
      for (let k = 0; k < 8; k++) qS[k] += aS * (q[k] - qS[k]);
      setPost(qS);
      fine[0] = qS[5]; fine[1] = qS[6]; fine[2] = qS[7];
      shapeArtic(post, th.base, n, DX, A, af.tip, af.consCm, af.consW, af.consArea, af.consWt, A_MIN, A_MAX, fine);
      for (let i = 0; i < n; i++) out[off + i] = A[i];
      fi++;
    },
  };
  return ctl;
}

/** Fit a full posture (5 articulators + 3 fine terms) for F1..F3 targets on this throat, offline. */
export function fitPosture(th: Throat, T: number[], prior: number[], tip = 0, iters = 40): number[] {
  const n = th.n, A = new Float64Array(n), meas = new Float64Array(3);
  const q = [...prior, 0, 0, 0], q0 = q.slice();
  const post: Artic = { jaw: 0, tx: 0, th: 0, lip: 0, pro: 0 };
  const measure = (qq: number[], o: number[]) => {
    for (let k = 0; k < 5; k++) post[ARTIC_KEYS[k]] = qq[k];
    shapeArtic(post, th.base, n, DX, A, tip, 0, 1, 1, 0, A_MIN, A_MAX, qq.slice(5));
    if (tubeFormants(A, n, meas) < 3) return false;
    o[0] = meas[0]; o[1] = meas[1]; o[2] = meas[2];
    return true;
  };
  for (let it = 0; it < iters; it++) if (fitArticStep(q, q0, T, measure, FIT_LAM) < 0.004) break;
  return q;
}

/** Shape the tube for a full posture (8 values) straight away, no fitting (the live voice). */
export function shapePosture(th: Throat, q: ArrayLike<number>, tip: number, out: Float32Array, off: number, scratch: Float64Array): void {
  const post: Artic = { jaw: q[0], tx: q[1], th: q[2], lip: q[3], pro: q[4] };
  shapeArtic(post, th.base, th.n, DX, scratch, tip, 0, 1, 1, 0, A_MIN, A_MAX, [q[5], q[6], q[7]]);
  for (let i = 0; i < th.n; i++) out[off + i] = scratch[i];
}

/** The posture prior of a frame (from the controls' articulator tracks), or the vowel's own. */
const priorOf = (c: Controls, fi: number, out: number[]) => {
  if (c.ar) for (let k = 0; k < 5; k++) out[k] = c.ar[k][fi];
  return out;
};

/** Tube shapes per control frame, steered so F1..F3 land on the targets in c.F. With `post`, an
 *  articulated throat also writes its posture (jaw, tongue place, tongue height, lips, protrusion) per frame. */
export function areaTrack(c: Controls, th: Throat, post?: Float32Array): Float32Array {
  const out = new Float32Array(c.frames * th.n);
  if (th.artic) {
    const pr = ARTIC_KEYS.map((k) => POSTURE.a[k]);
    const ctl = articController(th, c.F[0][0], c.F[1][0], c.F[2][0], priorOf(c, 0, pr).slice());
    const af: ArticFrame = { prior: pr, tip: 0, consCm: 0, consW: 1, consArea: 1, consWt: 0 };
    for (let fi = 0; fi < c.frames; fi++) {
      priorOf(c, fi, pr);
      af.tip = c.tip ? c.tip[fi] : 0;
      af.consCm = c.cCm ? c.cCm[fi] : 0; af.consW = c.cW ? c.cW[fi] : 1; af.consArea = c.cA ? c.cA[fi] : 1; af.consWt = c.cWt ? c.cWt[fi] : 0;
      ctl.framePosture(c.F[0][fi], c.F[1][fi], c.F[2][fi], af, out, fi * th.n);
      if (post) post.set(ctl.posture(), fi * 5);
    }
    return out;
  }
  const ctl = areaController(th, c.F[0][0], c.F[1][0], c.F[2][0]);
  for (let fi = 0; fi < c.frames; fi++) ctl.frame(c.F[0][fi], c.F[1][fi], c.F[2][fi], out, fi * th.n);
  return out;
}

/** Render with the physical core. Same controls as the formant core, same post stages. */
export function renderPhys(c: Controls, p: VoiceParams, N: number, r: () => number, seed: number): Float32Array {
  const out = new Float32Array(N);
  const th = throat(p, seed);
  physStream(p, r, th)(c, areaTrack(c, th), N, out, 0);
  return out;
}

/** The physical core as a stream: call it block after block with that block's control frames (and
 *  one frame of lookahead) and their tube shapes; every bit of state carries over, so a live voice
 *  and an offline render are the same instrument. N must be a multiple of K. */
export type PhysRun = (c: Controls, AT: Float32Array, N: number, out: Float32Array, off: number) => void;
export function physStream(p: VoiceParams, r: () => number, th: Throat): PhysRun {
  const n = th.n;
  const sex = clamp(p.sex, 0, 1);

  // waveguide state: R[i] right-going pressure arriving at section i's lip side, L[i] left-going at its glottis side
  const R = new Float64Array(n), L = new Float64Array(n), nR = new Float64Array(n), nL = new Float64Array(n);
  const k0 = new Float64Array(n), k1 = new Float64Array(n), kI = new Float64Array(n), loss = new Float64Array(n), lossI = new Float64Array(n);
  const refl = (A: Float32Array, o: number, kk: Float64Array) => {
    for (let j = 1; j < n; j++) { const a = A[o + j - 1], b = A[o + j]; kk[j] = (a - b) / (a + b); }
  };
  const zc = RHO * C;
  let lipLp = 0, uLipPrev = 0;
  // ── articulated throat: the nose as a real side branch, hiss made at the narrowing ──
  const art = th.artic;
  const sB = (th.nBody * DX) / 16;
  const iv = art ? Math.min(th.nBody - 2, Math.max(2, Math.round((9.4 * sB) / DX))) : -1; // velum (nasal port)
  const nN = art ? Math.max(8, Math.round((11 * sB) / DX)) : 0;                        // nasopharynx → nostrils
  const NA = new Float64Array(nN), kN = new Float64Array(nN);
  for (let i = 0; i < nN; i++) {
    const x = (i + 0.5) / nN;
    NA[i] = (x < 0.12 ? lerp(1.1, 2.2, x / 0.12) : x > 0.82 ? lerp(2.4, 1.2, (x - 0.82) / 0.18) : 2.4 + 0.4 * Math.sin(9 * x)) * lerp(1, 0.82, sex);
  }
  for (let j = 1; j < nN; j++) kN[j] = (NA[j - 1] - NA[j]) / (NA[j - 1] + NA[j]);
  const NR = new Float64Array(nN), NL = new Float64Array(nN), nNR = new Float64Array(nN), nNL = new Float64Array(nN);
  const lossN = Math.exp(-Math.PI * 160 / FST); // nasal mucosa: wide, damped resonances
  let noseLp = 0, uNosePrev = 0, portA = 0, portI = 0;
  let ic = -1;                                    // the narrowest section (frication source just past it)
  let fHp = 0, fPrev = 0, fLp1 = 0, fLp2 = 0;
  // jet noise at an obstacle is strongest in the mid-highs and falls away above ~7 kHz; the cavity in
  // front of the narrowing then picks out its own band (short for s: high; long, rounded for sh: low)
  const fLpA = 1 - Math.exp(-2 * Math.PI * 7000 / FST);
  const hpF = Math.exp(-2 * Math.PI * 1200 / VOICE_SR);
  const nOpen = art ? th.nBody + LIP_SECTIONS : n;
  const aLip = LIP_A;

  // folds
  const aMax = lerp(0.17, 0.11, sex); // cm², peak glottal area of a full chest cycle
  let phase = 1, cyc = 0, cAmp = 1, cOq = p.oq, cInc = 0, cS = 0, cPhi = 0.6, cNorm = 1;
  let agLp = 0, tiltT = 0.5, fold = 1;
  // glottal area at phase ph: the narrower of the lower and upper fold edges. Contact is smoothed
  // over a few per cent of the swing (folds meet along their length like a zipper, not at one
  // instant), which band-limits the closure the way real tissue does
  const DEL = 0.03;
  let cEps = 0.04;
  const foldArea = (ph: number) => {
    const t = 2 * Math.PI * ph;
    const x1 = Math.sin(t) - cS, x2 = Math.sin(t - cPhi) - cS, d = x1 - x2;
    const m = 0.5 * (x1 + x2 - (Math.sqrt(d * d + DEL * DEL) - DEL));
    const open = m <= -cEps ? 0 : m >= cEps ? m : ((m + cEps) * (m + cEps)) / (4 * cEps);
    return vibA * open * cNorm;
  };
  const dRing = new Float64Array(DMASK + 1);
  let dPos = 0;
  // noise
  let nHp = 0, nPrev = 0, aHp = 0, aPrev = 0, nI = 0;
  const hpA = Math.exp(-2 * Math.PI * 900 / VOICE_SR);
  const hpB = Math.exp(-2 * Math.PI * 400 / VOICE_SR);
  const nLp = Math.exp(-2 * Math.PI * 250 / FST); // turbulence is injected as flow; the lips differentiate
  // glottal turbulence is a broad noise that falls away above a few kHz (two poles at 3.2 kHz); left
  // flat it reached 20 kHz as a steady hiss over every vowel
  const tLp = 1 - Math.exp(-2 * Math.PI * 3200 / VOICE_SR);
  let t1 = 0, t2 = 0;
  // the mouth is not a pinhole: it radiates the lows rising 6 dB/octave, but above about 5 kHz
  // (where the mouth is as wide as the wavelength allows) the rise levels off
  const radLp = 1 - Math.exp(-2 * Math.PI * 5200 / VOICE_SR);
  let radY = 0;
  const airA = p.airHz > 0 ? 1 - Math.exp(-2 * Math.PI * Math.min(p.airHz, VOICE_SR * 0.45) / VOICE_SR) : 0;
  let air1 = 0, air2 = 0;
  // post stages (same as the formant core)
  let zx1 = 0, zx2 = 0, zA = 1, zB = 0, zC = 0;
  let bx1 = 0, bx2 = 0, by1 = 0, by2 = 0, b0 = 0, b2 = 0, a1 = 0, a2 = 0, otG = 0;
  let fx1 = 0, fx2 = 0, fy1 = 0, fy2 = 0, fx3 = 0, fx4 = 0, fy3 = 0, fy4 = 0, fb0 = 0, fb2 = 0, fa1 = 0, fa2 = 0;
  let px1 = 0, px2 = 0, pA = 1, pB = 0, pC = 0;
  {
    const pf = Math.min(VOICE_SR * 0.42, p.piriformHz * lerp(1, 1.12, sex) * p.tract), pbw = 450;
    const Cc = -Math.exp(-2 * Math.PI * pbw / VOICE_SR);
    const Bc = 2 * Math.exp(-Math.PI * pbw / VOICE_SR) * Math.cos(2 * Math.PI * pf / VOICE_SR);
    const A0 = 1 - Bc - Cc;
    pA = 1 / A0; pB = -Bc / A0; pC = -Cc / A0;
  }
  let dcX = 0, dcY = 0, fade = 0.999;
  const dcR = Math.exp(-2 * Math.PI * 35 / VOICE_SR);
  let ps = 0, gap = 0, vibA = 0;
  let step = 0;

  let primed = false, primedLoss = false;
  // a section's area at this tube step, between this frame and the next (no closure per step: the
  // audio thread must not allocate)
  let atF = 0, atB = 0, atN = 0, atArr: Float32Array = new Float32Array(1);
  const At = (j: number) => atArr[atB + j] + (atArr[atN + j] - atArr[atB + j]) * atF;
  return (c: Controls, AT: Float32Array, N: number, out: Float32Array, off: number) => {
  if (!primed) { refl(AT, 0, k1); primed = true; }
  for (let s = 0; s < N; s++) {
    const fi = (s / K) | 0;
    const fr = (s - fi * K) / K;
    if (s % K === 0) {
      k0.set(k1);
      refl(AT, Math.min(fi + 1, c.frames - 1) * n, k1);
      for (let j = 1; j < n; j++) kI[j] = (k1[j] - k0[j]) / SUB;
      step = 0;
      const ampF = c.amp[fi], rgF = c.reg[fi];
      // closure sharpness still rises with pressure: the glottal area is smoothed less when loud
      const tilt = Math.max(500, p.tiltHz * 1.6 * (0.3 + 0.7 * ampF) * (1 - 0.6 * rgF) * (1 + 0.5 * c.press[fi]));
      tiltT = 1 - Math.exp(-2 * Math.PI * tilt / FST);
      // losses: walls + nasal coupling + the preset's bandwidth scale (F1 ≈ 40–60 Hz wide when closed)
      const bwHz = 32 * p.bw * (1 + 1.2 * c.nasal[fi]) * (1 + 0.6 * p.whisper);
      fade = Math.exp(-Math.PI * bwHz / FST);
      // narrow passages lose more to viscosity and the soft walls (no high-Q cavities between constrictions)
      // (every per-section value glides across the frame like the reflections do: a value that
      // jumps each frame while the lips or tongue move makes a buzz and clicks)
      const f1 = Math.min(fi + 1, c.frames - 1) * n;
      for (let j = 0; j < n; j++) {
        const A1 = AT[f1 + j];
        let l = fade * Math.exp(-0.0006 / A1);
        // past the lips is open air: it absorbs what the lips radiate instead of ringing
        if (art && j >= nOpen) l *= 1 - 0.2 * clamp((A1 - 8) / 24, 0, 1);
        if (!primedLoss) loss[j] = l;
        lossI[j] = (l - loss[j]) / SUB;
      }
      primedLoss = true;
      if (art) {
        const pT = Math.min(1, c.nasal[Math.min(fi + 1, c.frames - 1)]) * 0.7;
        portI = (pT - portA) / SUB;
        ic = -1;
        if (c.cfr && c.cfr[fi] > 0.002) {
          // the hiss is made where the consonant narrows the tube (its place), not wherever the
          // vowel happens to be narrowest (after a rounded u that was the lips, and the s went dull)
          if (c.cWt && c.cWt[fi] > 0.3 && c.cCm![fi] > 0) {
            ic = c.cCm![fi] >= 16.9 ? th.nBody : Math.min(nOpen - 1, Math.max(3, Math.floor((c.cCm![fi] * sB) / DX)));
          } else {
            let mA = 1e9;
            for (let j = 3; j < nOpen; j++) if (AT[fi * n + j] < mA) { mA = AT[fi * n + j]; ic = j; }
          }
        }
      }
      {
        const zfr = c.zf[fi], zbw = 200;
        const Cc = -Math.exp(-2 * Math.PI * zbw / VOICE_SR);
        const Bc = 2 * Math.exp(-Math.PI * zbw / VOICE_SR) * Math.cos(2 * Math.PI * zfr / VOICE_SR);
        const A0 = 1 - Bc - Cc;
        zA = 1 / A0; zB = -Bc / A0; zC = -Cc / A0;
      }
      const oc = c.otHz[fi];
      otG = p.ot * c.otOn[fi];
      if (otG > 0.001 && oc > 40 && oc < VOICE_SR * 0.45) {
        const w0 = 2 * Math.PI * oc / VOICE_SR, al = Math.sin(w0) / (2 * p.otQ), q0 = 1 + al;
        b0 = al / q0; b2 = -al / q0; a1 = -2 * Math.cos(w0) / q0; a2 = (1 - al) / q0;
      } else otG = 0;
      if (c.fa[fi] > 1e-5 || c.fa[fi + 1] > 1e-5) {
        const w0 = 2 * Math.PI * c.fc[fi] / VOICE_SR, al = Math.sin(w0) / (2 * c.fq[fi]), q0 = 1 + al;
        fb0 = al / q0; fb2 = -al / q0; fa1 = -2 * Math.cos(w0) / q0; fa2 = (1 - al) / q0;
      }
    }
    const f0 = c.f0[fi] + (c.f0[fi + 1] - c.f0[fi]) * fr;
    const amp = Math.max(0, c.amp[fi] + (c.amp[fi + 1] - c.amp[fi]) * fr);
    const vg = c.vg[fi] + (c.vg[fi + 1] - c.vg[fi]) * fr;
    const fry = c.fry[fi], rg = c.reg[fi], ro = c.rough[fi], br = c.breath[fi], pr = c.press[fi];
    const sub = Math.max(p.sub, ro * 0.6);

    // ── folds: one cycle's mechanics are drawn when the previous cycle ends ──
    phase += cInc;
    if (phase >= 1) {
      phase -= 1;
      cyc++;
      const odd = (cyc & 1) === 1 && sub > 0;
      const jit = 1 + (p.jitter + fry * 0.06 + ro * 0.03) * gauss(r);
      let rate = f0 * p.foldRatio;
      if (fry > 0) rate = Math.exp(lerp(Math.log(rate), Math.log(42 * Math.max(0.4, 1 + 0.3 * gauss(r))), fry));
      const asym = sub * Math.max(p.subShift, ro * 0.08);
      rate *= odd ? 1 / (1 + asym) : 1 / Math.max(0.5, 1 - asym);
      cInc = Math.max(20, rate * jit) / VOICE_SR;
      if (!Number.isFinite(cInc)) cInc = Math.max(20, f0) / VOICE_SR;
      cAmp = Math.max(0, 1 + (p.shimmer + ro * 0.15) * gauss(r)) * (odd ? 1 - sub : 1) * (fry > 0 ? lerp(1, 0.55 + 0.45 * r(), fry) : 1);
      const soft = p.softBreathy * 0.15 * clamp(1 - amp, 0, 1);
      const oqR = lerp(p.oq + soft, Math.max(p.oq, 0.8), rg) * (1 - 0.22 * pr);
      cOq = clamp(lerp(odd ? oqR * (1 + 0.35 * sub) : oqR, 0.28, fry), 0.2, 0.95);
      // mucosal wave: thick chest folds have a big lower/upper phase lag, thin head folds almost none
      const sqN = lerp(p.sq, 1.3, rg);
      cPhi = clamp(0.55 + 0.3 * (sqN - 2.4), 0.2, 1.1) * (1 + 0.3 * pr);
      // contact softness: thick chest folds slap shut, thin head folds meet gently and barely close
      cEps = lerp(0.04, 0.3, rg) * (1 - 0.4 * pr);
      // adduction that gives this open quotient: open while both edges are apart
      const arg = (Math.PI - cPhi - 2 * Math.PI * cOq) / 2;
      cS = clamp(Math.sin(Math.max(-Math.PI / 2, arg)), -0.97, 0.9);
      cNorm = 1 / Math.max(0.05, Math.cos(cPhi / 2) - cS);
      // vibrating amplitude: pressure drives it, thin head folds and pressing shrink it
      vibA = aMax * cAmp * (0.3 + 0.7 * Math.sqrt(Math.min(1.5, amp))) * lerp(1, 0.62, rg) * (1 - 0.25 * pr) * (1 - p.whisper);
      // posterior gap (a chink that never closes): soft closure, head voice, breathiness, whisper
      gap = aMax * (0.5 * p.closure + 0.06 * rg + 0.35 * p.leak + 0.12 * br + 0.06 * Math.max(0, p.oq - 0.6)) + 0.12 * p.whisper;
      ps = 7800 * Math.min(1.6, amp);
    }
    const psV = ps * vg;

    // breath turbulence (as flow at the glottis; filtered by the throat like real aspiration)
    const w = gauss(r);
    nHp = hpA * (nHp + w - nPrev); nPrev = w;
    t1 += tLp * (nHp - t1); t2 += tLp * (t1 - t2);
    const w2 = gauss(r);
    aHp = hpB * (aHp + w2 - aPrev); aPrev = w2;
    const softN = 1 + p.softBreathy * 1.2 * clamp(1 - amp, 0, 1);

    // ── two tube steps per output sample ──
    let y = 0;
    for (let q = 0; q < OS; q++) {
      // the folds are evaluated at the tube rate (not interpolated): a closure computed at 44.1 kHz
      // and stretched to 88.2 kHz folds its corner back into the audio band as inharmonic hash
      let phq = phase - cInc * (OS - 1 - q) / OS;
      if (phq < 0) phq += 1;
      agLp += tiltT * (foldArea(phq) - agLp);
      const agq = (agLp + gap) * fold;
      step++;
      for (let j = 1; j < n; j++) k0[j] += kI[j];
      for (let j = 0; j < n; j++) loss[j] += lossI[j];
      portA += portI;
      atF = step / SUB; atB = fi * n; atN = Math.min(fi + 1, c.frames - 1) * n; atArr = AT;
      const A0 = At(0);
      const Z0 = zc / A0;
      // Bernoulli through the glottis against the tract's back-pressure (the folds feel the vowel)
      const D = psV - 2 * KAPPA * L[0];
      let U = 0;
      if (D > 0 && agq > 1e-6) {
        const a = RHO / (2 * agq * agq);
        U = (2 * D) / (Z0 + Math.sqrt(Z0 * Z0 + 4 * a * D));
      }
      const uPeak = Math.max(1, (vibA + gap) * Math.sqrt(2 * Math.max(1, ps) / RHO));
      const g = clamp(U / uPeak, 0, 1);
      const turb = t2 * 2.2 * ((p.aspiration * softN + 0.15 * rg + 0.6 * br) * g * g * (1 - p.whisper) * 1.6 * vg
        + p.leak + p.whisper * 0.55 + c.asp[fi] * 0.25 + br * 0.12) * amp
        + aHp * (c.ha[fi] * ASP_GAIN + c.inh[fi] * INH_GAIN);
      nI = nLp * nI + (1 - nLp) * turb;
      const uIn = U + nI * NCAL;
      // scattering junctions
      nR[0] = L[0] + Z0 * uIn;
      for (let j = 1; j < n; j++) {
        if (j === iv) {
          // three-way junction at the velum: throat below, mouth ahead, nose above (areas as admittances)
          const A1 = At(iv - 1), A2 = At(iv), A3 = Math.max(0, portA);
          const pj = (2 * (A1 * R[iv - 1] + A2 * L[iv] + A3 * NL[0])) / (A1 + A2 + A3);
          nR[iv] = pj - L[iv]; nL[iv - 1] = pj - R[iv - 1]; nNR[0] = pj - NL[0];
          continue;
        }
        const wv = k0[j] * (R[j - 1] - L[j]);
        nR[j] = R[j - 1] + wv;
        nL[j - 1] = L[j] + wv;
      }
      let uNose = 0;
      if (art) {
        for (let j = 1; j < nN; j++) { const wv = kN[j] * (NR[j - 1] - NL[j]); nNR[j] = NR[j - 1] + wv; nNL[j - 1] = NL[j] + wv; }
        const rN = NR[nN - 1];
        noseLp += aLip * (rN - noseLp);
        const rlN = -0.94 * noseLp;
        nNL[nN - 1] = rlN;
        uNose = (rN - rlN) / (zc / NA[nN - 1]);
        for (let j = 0; j < nN; j++) { NR[j] = nNR[j] * lossN; NL[j] = nNL[j] * lossN; }
        // turbulence where the air squeezes through the narrowing (s, sh, f, x…): pressure noise
        // launched toward the lips just past it, so the cavity in front shapes the hiss
        if (ic >= 0 && FRC > 0) {
          const wn = gauss(r);
          fHp = hpF * (fHp + wn - fPrev); fPrev = wn;
          fLp1 += fLpA * (fHp - fLp1); fLp2 += fLpA * (fLp1 - fLp2);
          nR[Math.min(n - 1, ic + 1)] += fLp2 * c.cfr[fi] * amp * FRC * 2.2;
        }
      }
      // lips: low frequencies reflect (inverted), highs radiate away
      const rIn = R[n - 1];
      lipLp += aLip * (rIn - lipLp);
      const rl = -0.94 * lipLp;
      nL[n - 1] = rl;
      const uLip = (rIn - rl) / (zc / At(n - 1));
      // decimation: a windowed-sinc low-pass at the tube rate, then every second sample (a plain
      // average of the two steps let everything above 22 kHz fold back down as aliasing)
      dRing[dPos] = uLip - uLipPrev + uNose - uNosePrev; dPos = (dPos + 1) & DMASK;
      uLipPrev = uLip; uNosePrev = uNose;
      for (let j = 0; j < n; j++) { R[j] = nR[j] * loss[j]; L[j] = nL[j] * loss[j]; }
    }
    for (let k = 0; k < DEC.length; k++) y += DEC[k] * dRing[(dPos - 1 - k) & DMASK];
    y *= OS * VCAL;
    radY += radLp * (y - radY); y = radY;
    // the tube's losses rise with frequency in a real throat (viscous and thermal, ∝ √f; soft walls);
    // ours are flat, so the closure's highs stood as a level plateau 5–16 kHz (~-45 dB re peak) that
    // heard as a digital sheen. Two poles at airHz bring it down to measured singers' ~-60 dB at 16 kHz.
    if (airA > 0) { air1 += airA * (y - air1); air2 += airA * (air1 - air2); y = air2; }

    // ── post stages shared with the formant core ──
    if (p.piriform > 0) {
      const z = pA * y + pB * px1 + pC * px2;
      px2 = px1; px1 = y;
      y = lerp(y, z, p.piriform);
    }
    const nz = c.nasal[fi] + (c.nasal[fi + 1] - c.nasal[fi]) * fr;
    if (nz > 0.005 && !art) {
      const z = zA * y + zB * zx1 + zC * zx2;
      zx2 = zx1; zx1 = y;
      y = lerp(y, z * 0.8, nz);
    } else { zx2 = zx1; zx1 = y; }
    if (otG > 0) {
      const bp = b0 * y + b2 * bx2 - a1 * by1 - a2 * by2;
      bx2 = bx1; bx1 = y; by2 = by1; by1 = bp;
      y += otG * bp;
    }
    const fAmp = c.fa[fi] + (c.fa[fi + 1] - c.fa[fi]) * fr;
    if (fAmp > 1e-5) {
      const w3 = gauss(r);
      const bp1 = fb0 * w3 + fb2 * fx2 - fa1 * fy1 - fa2 * fy2;
      fx2 = fx1; fx1 = w3; fy2 = fy1; fy1 = bp1;
      const bp = fb0 * bp1 + fb2 * fx4 - fa1 * fy3 - fa2 * fy4;
      fx4 = fx3; fx3 = bp1; fy4 = fy3; fy3 = bp;
      y += bp * fAmp * FRIC_GAIN * 1.6;
    } else { fx1 = fx2 = fy1 = fy2 = fx3 = fx4 = fy3 = fy4 = 0; }
    const o = y - dcX + dcR * dcY; dcX = y; dcY = o;
    out[off + s] = Number.isFinite(o) ? o * p.level : 0;
  }
  };
}

// VOX articulators: the tube is made by a jaw, a tongue body, a tongue tip and two lips, not by
// abstract shapes. A vowel is a posture (where the tongue body sits and how high, how open the jaw,
// how round and how far forward the lips) and the controller fine-tunes that posture until the
// tube's resonances land on the vowel; a consonant is a gesture of one articulator (the lips for
// p b m w, the tip for t d n s l r, the back of the tongue for k g ŋ x), made as a real narrowing
// or closure in the tube at its place.
//
// The geometry is a compact version of the articulatory models of Maeda (1990) and Story (2005):
// log-area offsets along the tract, placed by landmarks measured on adult tracts (Fant 1960; Story,
// Titze & Hoffman 1996 MRI area functions) and scaled to this singer's tract length:
//   0–2.5 cm larynx tube · 2.5–8.5 pharynx · ~9.4 velum (nasal port) · 10.8 velar · 12.6 palatal ·
//   14.8 alveolar ridge · 15.6 teeth · 16–17 lips, plus up to 1.2 cm of lip protrusion.

import type { Vowel } from './engine';

/** One posture of the speech organs, every value 0..1. */
export interface Artic {
  jaw: number;     // 0 closed … 1 wide open
  tx: number;      // tongue body place: 0 deep in the pharynx (a) … 1 under the hard palate (i)
  th: number;      // tongue body height: how close it comes to the roof / back wall
  lip: number;     // lip opening: 0 closed … 1 wide
  pro: number;     // lip protrusion (rounding forward): 0 … 1 (1.2 cm)
}
/** fitter weights: stay near the vowel's posture; the fine terms are held back hard */
export const FIT_LAM = [0.02, 0.02, 0.02, 0.02, 0.02, 0.05, 0.05, 0.05];
export const ARTIC_KEYS: (keyof Artic)[] = ['jaw', 'tx', 'th', 'lip', 'pro'];

/** Vowel postures (the controller starts here and stays close to them). Fitted to the male and female
 *  vowel tables (engine.VOWELS, VOWELS_F) and averaged across both bodies. */
export const POSTURE: Record<Vowel, Artic> = {
  a:  { jaw: 0.82, tx: 0.03, th: 0.79, lip: 0.84, pro: 0.0 },
  ae: { jaw: 0.88, tx: 0.8, th: 0.37, lip: 1.0, pro: 0.0 },
  e:  { jaw: 0.53, tx: 0.83, th: 0.55, lip: 0.86, pro: 0.0 },
  i:  { jaw: 0.21, tx: 0.96, th: 0.93, lip: 0.69, pro: 0.0 },
  o:  { jaw: 0.5, tx: 0.15, th: 0.96, lip: 0.51, pro: 0.55 },
  u:  { jaw: 0.31, tx: 0.57, th: 0.84, lip: 0.28, pro: 0.93 },
  oe: { jaw: 0.53, tx: 0.78, th: 0.49, lip: 0.46, pro: 0.57 },
  y:  { jaw: 0.27, tx: 0.95, th: 0.84, lip: 0.38, pro: 0.81 },
  m:  { jaw: 0.25, tx: 0.45, th: 0.35, lip: 0, pro: 0.1 },   // hum: lips closed, the nose sings
  n:  { jaw: 0.3, tx: 0.6, th: 0.4, lip: 0.5, pro: 0 },      // tip closed at the ridge (see NASAL_TIP)
};
/** Vowels sung with the tongue tip closed at the ridge (the tube is shut there; the nose radiates). */
export const NASAL_TIP: Partial<Record<Vowel, number>> = { n: 1 };

/** Place of each consonant gesture, cm along a 17 cm (adult male) tract. 0 = no oral constriction. */
export const PLACE_CM: Record<string, number> = {
  lab: 17, ld: 17, den: 15.6, alv: 14.8, ret: 14.1, post: 13.8, pal: 12.6, vel: 10.8, uvu: 9.6, phar: 6.5, glot: 0,
};
/** Width (cm, sd) of each articulator's narrowing: lips and tip are sharp, the tongue body is broad. */
export const PLACE_W: Record<string, number> = {
  lab: 0.6, ld: 0.5, den: 0.45, alv: 0.5, ret: 0.5, post: 0.7, pal: 1.0, vel: 1.1, uvu: 1.1, phar: 1.4, glot: 0,
};

export const LIP_SECTIONS = 3;     // the lip tube (always there)
export const PRO_SECTIONS = 3;     // protrusion: open space at rest, more lip tube when rounded
export const A_CLOSED = 0.02;      // a closure (lips, tip or dorsum sealed); not tighter: a seal that snaps much harder rings the tube as a click
export const A_OPEN = 80;          // outside the lips (wide enough to act as open air)

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

/**
 * The tube for a posture (and an optional consonant narrowing), written into out[0..n).
 * base: this singer's neutral log-areas (anatomy, epilarynx), n sections of dx cm, the last
 * LIP_SECTIONS + PRO_SECTIONS of which are the lips and the protrusion zone.
 */
export function shapeArtic(
  a: Artic, base: ArrayLike<number>, n: number, dx: number, out: Float64Array,
  tipClose = 0, consCm = 0, consW = 1, consArea = 1, consWt = 0, aMin = 0.2, aMax = 12,
  fine?: ArrayLike<number>,
): void {
  const nLip = LIP_SECTIONS, nPro = PRO_SECTIONS, nBody = n - nLip - nPro;
  const s = (nBody * dx) / 16; // landmark scale: this singer's tract (teeth at the body's end) vs 16 cm
  const g = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
  const jaw = clamp(a.jaw, 0, 1), tx = clamp(a.tx, 0, 1), th = clamp(a.th, 0, 1);
  const xc = (4.2 + 8.8 * tx) * s;                  // tongue body centre, low pharynx → hard palate
  const thE = th * (1 - 0.45 * jaw);                 // an open jaw carries the tongue down
  const lipA = 0.02 + 4.6 * Math.pow(clamp(a.lip, 0, 1), 1.8) * (0.5 + 0.7 * jaw);
  const proN = clamp(a.pro, 0, 1) * nPro;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * dx;
    let la: number;
    if (i < nBody) {
      la = base[i];
      // tongue body: a broad narrowing at its place; the tongue's mass bulges the pharynx when it
      // moves back and frees it when it moves forward (volume is conserved)
      la -= 2.6 * thE * g(x, xc, 2.2 * s);
      la += 0.75 * (tx - 0.45) * g(x, 5.2 * s, 2.2 * s);
      // jaw: an open jaw opens the front of the mouth
      la += 1.3 * (jaw - 0.4) * clamp((x - 8.5 * s) / (4.5 * s), 0, 1);
      // fine shaping the five controls cannot reach (tongue root, the tongue's sideways shape):
      // three gentle whole-tract terms, held close to zero by the fitter
      if (fine) for (let m = 0; m < 3; m++) la -= 2 * fine[m] * Math.cos((2 * m + 1) * Math.PI * (i + 0.5) / nBody);
      // vowels never pinch the tube shut (too narrow a passage turns to noise and instability);
      // only a consonant or the hummed n closes it
      la = Math.max(la, Math.log(aMin));
      if (tipClose > 0) la = la + (Math.log(A_CLOSED) - la) * tipClose * g(x, 14.8 * s, 0.45 * s);
      out[i] = Math.exp(la);
    } else if (i < nBody + nLip) {
      out[i] = lipA;
    } else {
      // protrusion: rounded lips push the lip tube forward; unrounded, these sections are open air
      const k = i - nBody - nLip, f = clamp(proN - k, 0, 1);
      out[i] = Math.exp(Math.log(A_OPEN) + (Math.log(lipA) - Math.log(A_OPEN)) * f);
    }
  }
  // a consonant gesture: narrow (or close) the tube at its place
  if (consWt > 0 && consCm > 0) {
    // how much of the gesture is the lips: blended over the last cm, so a closure sliding from the
    // tongue tip to the lips (s → v, n → m) never flips from one to the other in a frame
    const labW = clamp((consCm - 15.9) / 1.0, 0, 1);
    for (let i = 0; i < n; i++) {
      // lips: the lip sections, plus as much of the protrusion as the rounding pushes forward,
      // fractionally — a whole section snapping from shut to open air in one frame blows the tube up
      const wLip = i < nBody ? 0 : i < nBody + nLip ? 1 : clamp(proN - (i - nBody - nLip), 0, 1);
      const wTongue = labW < 1 && i < nBody ? g((i + 0.5) * dx, consCm * s, consW * s) : 0;
      const w = labW * wLip + (1 - labW) * wTongue;
      if (w < 0.02) continue;
      const tgt = Math.min(out[i], consArea);
      out[i] = Math.exp(Math.log(out[i]) + (Math.log(tgt) - Math.log(out[i])) * w * consWt);
    }
  }
  for (let i = 0; i < n; i++) out[i] = clamp(out[i], A_CLOSED, i >= nBody + nLip ? A_OPEN : aMax);
}

/** The narrowing a consonant makes: target area (cm²) by manner and place. */
export function consArea(m: string, place: string, name?: string): number {
  if (m === 'stop' || m === 'nasal' || m === 'tap' || m === 'trill') return A_CLOSED;
  if (m === 'fric') return place === 'alv' || place === 'post' ? 0.06 : place === 'vel' || place === 'uvu' ? 0.12 : 0.15;
  if (m === 'lat') return 0.3;     // tip closed in the middle, air round the sides
  if (m === 'glide') return name === 'w' ? 0.25 : 0.4;
  if (m === 'h' && place === 'phar') return 0.5;
  return 1;
}

/** Solve M x = v (small, dense) by Gaussian elimination with partial pivoting; false if singular. */
function solve(M: number[][], v: number[], x: number[]): boolean {
  const n = v.length;
  const A = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return false;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  for (let r = n - 1; r >= 0; r--) { let s = A[r][n]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return true;
}

const W3 = [1, 1, 0.5]; // F3 matters less to the vowel than F1, F2

/**
 * One damped Gauss–Newton step on the posture q (5 values in ARTIC_KEYS order): bring the tube's
 * F1..F3 (measure) to the targets T, staying close to the prior posture q0 (lam). Returns the
 * largest remaining log error, or -1 when the tube could not be measured.
 */
export function fitArticStep(q: number[], q0: number[], T: number[], measure: (q: number[], out: number[]) => boolean, lam: number | number[] = 0.04, lo = 0, hi = 1): number {
  const y0 = [0, 0, 0], y1 = [0, 0, 0];
  if (!measure(q, y0)) return -1;
  const e = [0, 1, 2].map((m) => Math.log(T[m] / y0[m]));
  const P = q.length, J: number[][] = [[], [], []];
  for (let k = 0; k < P; k++) {
    const h = q[k] > hi - 0.05 ? -0.03 : 0.03;
    const qq = q.slice(); qq[k] += h;
    if (!measure(qq, y1)) return -1;
    for (let m = 0; m < 3; m++) J[m][k] = Math.log(y1[m] / y0[m]) / h;
  }
  const M: number[][] = [], v: number[] = [];
  for (let i = 0; i < P; i++) {
    M.push([]);
    for (let j = 0; j < P; j++) {
      const li = typeof lam === 'number' ? lam : lam[i];
      let s = i === j ? li : 0;
      for (let m = 0; m < 3; m++) s += W3[m] * J[m][i] * J[m][j];
      M[i].push(s);
    }
    let r = (typeof lam === 'number' ? lam : lam[i]) * (q0[i] - q[i]);
    for (let m = 0; m < 3; m++) r += W3[m] * J[m][i] * e[m];
    v.push(r);
  }
  const d = new Array(P).fill(0);
  if (!solve(M, v, d)) return -1;
  // backtracking: take the step only as far as it really lowers the cost (errors + distance from
  // the posture); the area map is nonlinear and a full step can overshoot into another mode
  const cost = (qq: number[], ee: number[]) => {
    let c = 0;
    for (let m = 0; m < 3; m++) c += W3[m] * ee[m] * ee[m];
    for (let k = 0; k < P; k++) { const l = typeof lam === 'number' ? lam : lam[k]; c += l * (qq[k] - q0[k]) ** 2; }
    return c;
  };
  const c0 = cost(q, e);
  const qn = q.slice(), en = [0, 0, 0];
  for (let tries = 0, f = 1; tries < 4; tries++, f *= 0.5) {
    for (let k = 0; k < P; k++) qn[k] = clamp(q[k] + clamp(d[k] * f, -0.15, 0.15), k < 5 ? 0 : -0.5, k < 5 ? 1 : 0.5);
    if (!measure(qn, y1)) continue;
    for (let m = 0; m < 3; m++) en[m] = Math.log(T[m] / y1[m]);
    if (cost(qn, en) < c0) { for (let k = 0; k < P; k++) q[k] = qn[k]; return Math.max(Math.abs(en[0]), Math.abs(en[1]), Math.abs(en[2])); }
  }
  return Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2]));
}

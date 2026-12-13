// Real spherical harmonics for Ambisonics: ACN channel order, N3D normalization, up to 3rd order.
//
// Coordinates: x forward, y left, z up. Azimuth is counter-clockwise from the front (+90° = hard
// left), elevation up from the horizon, both in degrees. N3D means the mean of y_a·y_b over the
// sphere is δ_ab, so encoding, decoding and quadrature need no per-channel constants.
//
// Channels with m < 0 are odd in y: they flip sign between a point and its left/right mirror.
// The binaural decoder uses that to build the right ear from the left ear's filters.

export const MAX_ORDER = 3;

export const shCount = (order: number) => (order + 1) * (order + 1);

/** Degree n and order m of ACN channel i. */
export function acnNm(i: number): { n: number; m: number } {
  const n = Math.floor(Math.sqrt(i));
  return { n, m: i - n * n - n };
}

/** +1 if channel i is even under left/right mirroring (y → −y), −1 if odd. */
export const mirrorSign = (i: number) => (acnNm(i).m < 0 ? -1 : 1);

const RAD = Math.PI / 180;

export function unitVector(azDeg: number, elDeg: number): [number, number, number] {
  const az = azDeg * RAD, el = elDeg * RAD;
  return [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
}

/** N3D real SH of direction (az, el), ACN order, into `out` (length ≥ shCount(order)). */
export function shEval(order: number, azDeg: number, elDeg: number, out = new Float64Array(shCount(order))): Float64Array {
  const [x, y, z] = unitVector(azDeg, elDeg);
  out[0] = 1;
  if (order >= 1) {
    const s3 = Math.sqrt(3);
    out[1] = s3 * y; out[2] = s3 * z; out[3] = s3 * x;
  }
  if (order >= 2) {
    const s15 = Math.sqrt(15);
    out[4] = s15 * x * y;
    out[5] = s15 * y * z;
    out[6] = (Math.sqrt(5) / 2) * (3 * z * z - 1);
    out[7] = s15 * x * z;
    out[8] = (s15 / 2) * (x * x - y * y);
  }
  if (order >= 3) {
    const a = Math.sqrt(35 / 8), b = Math.sqrt(105), c = Math.sqrt(21 / 8);
    out[9] = a * y * (3 * x * x - y * y);
    out[10] = b * x * y * z;
    out[11] = c * y * (5 * z * z - 1);
    out[12] = (Math.sqrt(7) / 2) * z * (5 * z * z - 3);
    out[13] = c * x * (5 * z * z - 1);
    out[14] = (b / 2) * z * (x * x - y * y);
    out[15] = a * x * (x * x - 3 * y * y);
  }
  return out;
}

/** Legendre polynomial P_n(x). */
function legendre(n: number, x: number): number {
  let p0 = 1, p1 = x;
  if (n === 0) return p0;
  for (let k = 2; k <= n; k++) { const p = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p; }
  return p1;
}

/** max-rE per-degree weights (Zotter & Frank): the tightest energy image a decoder can make. */
export function maxReWeights(order: number): number[] {
  const x = Math.cos((137.9 * RAD) / (order + 1.51));
  return Array.from({ length: order + 1 }, (_, n) => legendre(n, x));
}

/** Gauss–Legendre nodes and weights on [−1, 1]. */
function gaussLegendre(n: number): { x: number[]; w: number[] } {
  const x: number[] = [], w: number[] = [];
  for (let i = 0; i < n; i++) {
    let t = Math.cos(Math.PI * (i + 0.75) / (n + 0.5));
    for (let it = 0; it < 60; it++) {
      let p0 = 1, p1 = t;
      for (let k = 2; k <= n; k++) { const p = ((2 * k - 1) * t * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p; }
      const dp = (n * (t * p1 - p0)) / (t * t - 1);
      const dt = p1 / dp;
      t -= dt;
      if (Math.abs(dt) < 1e-15) break;
    }
    let p0 = 1, p1 = t;
    for (let k = 2; k <= n; k++) { const p = ((2 * k - 1) * t * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p; }
    const dp = (n * (t * p1 - p0)) / (t * t - 1);
    x.push(t); w.push(2 / ((1 - t * t) * dp * dp));
  }
  return { x, w };
}

export interface SpherePoint { az: number; el: number; w: number }

/**
 * A product quadrature (Gauss–Legendre rings × equal azimuths) exact for spherical polynomials
 * up to degree 2·rings − 1 in elevation and az − 1 in azimuth. Weights sum to 1. Azimuths sit at
 * half steps, so the set is its own left/right mirror image.
 */
export function sphereQuadrature(rings: number, perRing: number): SpherePoint[] {
  const gl = gaussLegendre(rings);
  const pts: SpherePoint[] = [];
  for (let r = 0; r < rings; r++) {
    const el = Math.asin(gl.x[r]) / RAD;
    for (let k = 0; k < perRing; k++) {
      const az = ((k + 0.5) * 360) / perRing - 180;
      pts.push({ az, el, w: gl.w[r] / 2 / perRing });
    }
  }
  return pts;
}

// A computed head: left-ear impulse responses from a structural model, no measured data needed
// (Brown & Duda, "A structural model for binaural sound synthesis", IEEE TSAP 1998).
//
//   • Interaural time difference: the path around a rigid sphere of radius a (Woodworth).
//   • Head shadow: a one-pole/one-zero filter whose high-frequency gain α(θ) runs from +6 dB facing
//     the ear to −20 dB behind it (θ = angle between the source and the ear's axis).
//   • Pinna: five short echoes whose delays depend on azimuth and elevation (front/back and
//     up/down notches).
//   • Shoulder/torso: one low-passed echo whose delay grows as the source drops.
//
// The right ear is the left ear's mirror image: hrirLeft(−az, el). Everything here is plain math,
// so the same filters come out in Node tests, live playback and the offline export.

const RAD = Math.PI / 180;
const C_SOUND = 343;

export interface HeadOptions {
  /** Head radius in metres (default 0.0875). */
  radius?: number;
  /** Impulse response length in frames (default 256). */
  length?: number;
}

/** Windowed-sinc fractional delay: adds an impulse of `gain` at time `t` (frames) into `out`. */
function addImpulse(out: Float64Array, t: number, gain: number) {
  const half = 8;
  const i0 = Math.floor(t);
  for (let i = i0 - half + 1; i <= i0 + half; i++) {
    if (i < 0 || i >= out.length) continue;
    const d = i - t;
    const sinc = Math.abs(d) < 1e-9 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
    const win = 0.5 + 0.5 * Math.cos((Math.PI * d) / half);
    out[i] += gain * sinc * win;
  }
}

/** Left-ear impulse response for a source at (az, el) degrees (az +90 = left, el +90 = up). */
export function hrirLeft(sampleRate: number, azDeg: number, elDeg: number, opts: HeadOptions = {}): Float64Array {
  const a = opts.radius ?? 0.0875;
  const len = opts.length ?? 256;
  const az = azDeg * RAD, el = elDeg * RAD;
  const u = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  // Left ear on +y. θ: angle between the source and the ear axis.
  const theta = Math.acos(Math.max(-1, Math.min(1, u[1])));
  // Woodworth: time relative to the head centre, plus a/c so it is never negative.
  const tHead = theta < Math.PI / 2 ? -(a / C_SOUND) * Math.cos(theta) : (a / C_SOUND) * (theta - Math.PI / 2);
  const t0 = (tHead + a / C_SOUND) * sampleRate + 2; // + 2 frames so the sinc's left half fits

  // Direct sound, pinna echoes and shoulder echo as impulses (before the head-shadow filter).
  const x = new Float64Array(len);
  addImpulse(x, t0, 1);
  const s = sampleRate / 44100;
  const rho = [0.5, -1, 0.5, -0.25, 0.25];
  const A = [1, 5, 5, 5, 5];
  const B = [2, 4, 7, 11, 13];
  const D = [1, 0.5, 0.5, 0.5, 0.5];
  // Pinna azimuth: 0 facing the ear's side of the head front, ±180 behind.
  const azEar = azDeg;
  for (let k = 0; k < 5; k++) {
    const tau = (A[k] * Math.cos((azEar * RAD) / 2) * Math.sin(D[k] * (Math.PI / 2 - el)) + B[k]) * s;
    addImpulse(x, t0 + Math.max(1, tau), rho[k]);
  }
  // Shoulder: ~1.2 ms below, shorter as the source rises; low-passed (torso is soft).
  if (elDeg > -60) {
    const dShoulder = 0.0012 * (1 - 0.55 * Math.sin(el)) * sampleRate;
    const sh = new Float64Array(len);
    addImpulse(sh, t0 + dShoulder, 0.22);
    let lp = 0; const k = 1 - Math.exp((-2 * Math.PI * 3000) / sampleRate);
    for (let i = 0; i < len; i++) { lp += k * (sh[i] - lp); x[i] += lp; }
  }

  // Head shadow H(s) = (1 + α s τ) / (1 + s τ), τ = a / (2c), bilinear transform.
  const alphaMin = 0.1, thetaMin = 150 * RAD;
  const alpha = (1 + alphaMin / 2) + (1 - alphaMin / 2) * Math.cos((theta / thetaMin) * Math.PI);
  const tau = a / (2 * C_SOUND);
  const K = 2 * sampleRate;
  const b0 = 1 + alpha * tau * K, b1 = 1 - alpha * tau * K;
  const a0 = 1 + tau * K, a1 = 1 - tau * K;
  const out = new Float64Array(len);
  let xPrev = 0, yPrev = 0;
  for (let i = 0; i < len; i++) {
    const y = (b0 * x[i] + b1 * xPrev - a1 * yPrev) / a0;
    out[i] = y; xPrev = x[i]; yPrev = y;
  }
  // Fade the last 32 frames so truncation never clicks.
  for (let i = 0; i < 32; i++) out[len - 1 - i] *= i / 32;
  return out;
}

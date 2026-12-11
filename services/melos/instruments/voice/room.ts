// A small stereo room for the listening files only. On air the
// AetherHall is the room; this just keeps the prototype WAVs from sounding like a dry booth.

import { VOICE_SR } from './engine';

// Feedback delay network (Jot 1991): 8 lines, Hadamard mixing, per-line damping, input diffusion
// and a pre-delay. Smoother and less metallic than a comb bank, so the room does not add its own
// ringing to the voice.
class Diffuser {
  private buf: Float32Array; private i = 0;
  constructor(n: number, private g: number) { this.buf = new Float32Array(n); }
  run(x: number) {
    const b = this.buf[this.i];
    const v = x - this.g * b;
    this.buf[this.i] = v;
    if (++this.i >= this.buf.length) this.i = 0;
    return b + this.g * v;
  }
}

export function room(L: Float32Array, R: Float32Array, wet = 0.28, size = 0.86, damp = 0.35): [Float32Array, Float32Array] {
  const sr = VOICE_SR;
  const rt60 = Math.max(0.6, 0.8 + (size - 0.7) * 11);
  const lens = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2903].map((n) => Math.round(n * (0.8 + size * 0.4) * sr / 44100));
  const bufs = lens.map((n) => new Float32Array(n));
  const idx = new Int32Array(8);
  const gains = lens.map((n) => Math.pow(10, (-3 * n) / (sr * rt60)));
  const lp = new Float64Array(8);
  const dampC = 0.15 + damp * 0.6;            // high frequencies die faster (air, soft surfaces)
  const pre = Math.round(0.022 * sr);
  const preL = new Float32Array(pre), preR = new Float32Array(pre);
  let pi = 0;
  const dl = [new Diffuser(142, 0.7), new Diffuser(107, 0.7), new Diffuser(379, 0.6), new Diffuser(277, 0.6)];
  const dr = [new Diffuser(151, 0.7), new Diffuser(113, 0.7), new Diffuser(367, 0.6), new Diffuser(263, 0.6)];
  const oL = new Float32Array(L.length), oR = new Float32Array(R.length);
  const o = new Float64Array(8);
  for (let n = 0; n < L.length; n++) {
    let xl = preL[pi], xr = preR[pi];
    preL[pi] = L[n]; preR[pi] = R[n];
    if (++pi >= pre) pi = 0;
    for (const d of dl) xl = d.run(xl);
    for (const d of dr) xr = d.run(xr);
    for (let k = 0; k < 8; k++) {
      const y = bufs[k][idx[k]];
      lp[k] += (1 - dampC) * (y - lp[k]);
      o[k] = lp[k] * gains[k];
    }
    // 8-point Hadamard, normalised
    for (let h = 1; h < 8; h <<= 1) for (let i = 0; i < 8; i += h << 1) for (let j = i; j < i + h; j++) { const a = o[j], b = o[j + h]; o[j] = a + b; o[j + h] = a - b; }
    let yl = 0, yr = 0;
    for (let k = 0; k < 8; k++) {
      const v = o[k] * 0.35355339 + (k & 1 ? xr : xl) * 0.5;
      const y = bufs[k][idx[k]];
      if (k & 1) yr += y; else yl += y;
      bufs[k][idx[k]] = v;
      if (++idx[k] >= lens[k]) idx[k] = 0;
    }
    oL[n] = L[n] * (1 - wet * 0.5) + yl * wet * 0.5;
    oR[n] = R[n] * (1 - wet * 0.5) + yr * wet * 0.5;
  }
  return [oL, oR];
}

/** 16-bit PCM stereo WAV with TPDF dither. */
export function wav16(L: Float32Array, R: Float32Array, sr = VOICE_SR): Uint8Array {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const d = (Math.random() - Math.random()) / 32768;
    v.setInt16(44 + i * 4, Math.max(-32768, Math.min(32767, Math.round((L[i] + d) * 32767))), true);
    v.setInt16(46 + i * 4, Math.max(-32768, Math.min(32767, Math.round((R[i] + d) * 32767))), true);
  }
  return new Uint8Array(buf);
}

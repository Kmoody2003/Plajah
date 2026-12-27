// shaderAudio — the sound a Shadertoy-style look hears: a 512×2 texture (row 0 spectrum, row 1 waveform, chroma in
// alpha) and the four levels, with the punch curve and the quiet breathing at rest that ShaderLayer has always used.
// Shared by ShaderLayer and the Pixels compositor so a look moves the same in both.
import type { GL } from './glUtil';
import { extractChroma, smoothChroma, writeChromaAlpha } from './audioChroma';

export class ShaderAudio {
  readonly tex: WebGLTexture;
  bass = 0; mid = 0; treble = 0; level = 0;
  private px = new Uint8Array(512 * 2 * 4);
  private fft = new Uint8Array(512);
  private wave = new Uint8Array(1024);
  private chroma = new Float32Array(12);

  constructor(private gl: GL) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  /** Read the analyser and upload. now in ms, dt in seconds. */
  update(analyser: AnalyserNode | null | undefined, now: number, dt: number) {
    const gl = this.gl;
    if (analyser && this.fft.length !== analyser.frequencyBinCount) this.fft = new Uint8Array(analyser.frequencyBinCount);
    if (analyser && this.wave.length !== analyser.fftSize) this.wave = new Uint8Array(analyser.fftSize);
    if (!analyser) this.fft.fill(0);
    // Update audio texture + bands.
    analyser?.getByteFrequencyData(this.fft as any);
    analyser?.getByteTimeDomainData(this.wave as any);
    const W = 512, td = this.px;
    const fb = this.fft, wb = this.wave;

    // Check if incoming audio is silent or flat
    let hasSignal = false;
    for (let i = 0; i < Math.min(fb.length, 64); i++) {
      if (fb[i] > 2) { hasSignal = true; break; }
    }

    let bass = 0, mid = 0, treble = 0, level = 0;
    if (hasSignal) {
      for (let x = 0; x < W; x++) {
        const fv = fb[Math.floor((x / W) * fb.length)] || 0;
        const wv = wb[Math.floor((x / W) * wb.length)] || 128;
        let o = x * 4;            // row 0 = FFT
        td[o] = td[o + 1] = td[o + 2] = fv; td[o + 3] = 255;
        o = (W + x) * 4;          // row 1 = waveform
        td[o] = td[o + 1] = td[o + 2] = wv; td[o + 3] = 255;
        if (x < W * 0.08) bass += fv; else if (x < W * 0.35) mid += fv; else treble += fv;
        level += fv;
      }
      bass /= (W * 0.08 * 255); mid /= (W * 0.27 * 255); treble /= (W * 0.65 * 255); level /= (W * 255);
      // Boost dynamic contrast and transient punch for GLSL uniforms
      bass = Math.min(1.0, Math.pow(bass * 1.35, 1.25));
      mid = Math.min(1.0, Math.pow(mid * 1.25, 1.15));
      treble = Math.min(1.0, treble * 1.20);
    } else {
      // Ambient rest state: calm breathing oscillation
      const t = now / 1000;
      for (let x = 0; x < W; x++) {
        const fx = x / W;
        const fv = Math.floor((Math.sin(t * 1.8 + fx * 3.14) * 0.5 + 0.5) * Math.exp(-fx * 3.5) * 35);
        const wv = Math.floor(128 + Math.sin(t * 3.0 + fx * 6.28) * 12);
        let o = x * 4;
        td[o] = td[o + 1] = td[o + 2] = fv; td[o + 3] = 255;
        o = (W + x) * 4;
        td[o] = td[o + 1] = td[o + 2] = wv; td[o + 3] = 255;
        if (x < W * 0.08) bass += fv; else if (x < W * 0.35) mid += fv; else treble += fv;
        level += fv;
      }
      bass = (bass / (W * 0.08 * 255)) * 0.5 + 0.04;
      mid = (mid / (W * 0.27 * 255)) * 0.5 + 0.03;
      treble = (treble / (W * 0.65 * 255)) * 0.5 + 0.02;
      level = (level / (W * 255)) * 0.5 + 0.03;
    }

    smoothChroma(this.chroma, extractChroma(fb, analyser?.context.sampleRate || 48_000), dt || 1 / 60);
    writeChromaAlpha(td, this.chroma);
    this.bass = bass; this.mid = mid; this.treble = treble; this.level = level;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 2, gl.RGBA, gl.UNSIGNED_BYTE, td);
  }
  dispose() { this.gl.deleteTexture(this.tex); }
}

// The sound of a tunnel: the engine, tyres and crashes sent through the echo of a hard concrete and tile tube. Slaps off the walls every few
// hundredths of a second, then a long tail that loses its treble first.

/** the tube's echo, one channel (seconds long): early slaps off walls and roof, then a dense tail */
export function tunnelImpulse(rate: number, seconds: number, seed: number): Float32Array {
  const n = Math.floor(rate * seconds), out = new Float32Array(n);
  let s = seed >>> 0 || 1, low = 0;
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; };
  for (let i = Math.floor(rate * 0.012); i < n; i++) {
    const t = i / rate, open = 0.16 + 0.55 * Math.exp(-t * 2.2);            // how much treble is left: tiles are bright, the air is not
    low += (rnd() - low) * open;
    out[i] = low * Math.exp(-t * (6.9 / seconds)) * Math.min(1, (t - 0.012) / 0.05) * 0.5;
  }
  for (const [ms, g] of [[14, 0.7], [23, -0.55], [37, 0.5], [52, -0.4], [71, 0.33], [96, -0.26], [128, 0.2]] as const) {
    const at = Math.floor(rate * (ms + seed % 3) / 1000);
    for (let k = 0; k < 24 && at + k < n; k++) out[at + k] += g * Math.exp(-k / 6);
  }
  return out;
}

/** hangs on the engine and effects buses; costs nothing until the first tunnel */
export class TunnelEcho {
  private send: GainNode | null = null;
  private wet: GainNode | null = null;
  private joined = false;
  private level = 0;
  private dryAt = 0;

  constructor(private ctx: AudioContext, private from: AudioNode[], private to: AudioNode) {}

  get heard(): number { return this.wet?.gain.value ?? 0; }

  /** k: 0 in the open .. 1 deep inside */
  set(k: number): void {
    const { ctx } = this, want = Math.max(0, Math.min(1, k));
    if (want < 0.01 && !this.joined) return;
    if (!this.send) {
      const buf = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.6), ctx.sampleRate);
      for (let c = 0; c < 2; c++) buf.getChannelData(c).set(tunnelImpulse(ctx.sampleRate, 2.6, 7 + c * 12).subarray(0, buf.length));
      const send = ctx.createGain(), hp = ctx.createBiquadFilter(), conv = ctx.createConvolver(), wet = ctx.createGain();
      hp.type = 'highpass'; hp.frequency.value = 90;                         // no build-up of the deepest rumble
      conv.buffer = buf; wet.gain.value = 0;
      send.connect(hp).connect(conv).connect(wet).connect(this.to);
      this.send = send; this.wet = wet;
    }
    if (!this.joined) { for (const f of this.from) f.connect(this.send); this.joined = true; }
    if (Math.abs(want - this.level) > 0.004) { this.level = want; this.wet!.gain.setTargetAtTime(want * 0.85, ctx.currentTime, want > 0.5 ? 0.12 : 0.3); }
    // out in the open again: let the tail ring out, then unhook it so it costs nothing
    if (want >= 0.01) this.dryAt = 0;
    else if (!this.dryAt) this.dryAt = ctx.currentTime + 3.5;
    else if (ctx.currentTime > this.dryAt) { for (const f of this.from) f.disconnect(this.send); this.joined = false; this.dryAt = 0; }
  }
}

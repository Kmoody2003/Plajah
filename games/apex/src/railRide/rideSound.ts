/** What you hear in the coach, made on the spot: the roll of the wheels, the joints going under each bogie, tunnels, brakes, the horn far ahead, the station chime. */
export class RideSound {
  private ctx: AudioContext | null = null;
  private out!: GainNode; private roll!: BiquadFilterNode; private rollG!: GainNode; private hiss!: GainNode; private noise!: AudioBuffer; private squeal!: GainNode;
  private joint = 0;
  start(): void {
    if (this.ctx) { void this.ctx.resume(); this.out.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.4); return; }
    const c = new AudioContext(), n = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = n.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.16; d[i] = b * 0.8 + (Math.random() * 2 - 1) * 0.1; }
    this.ctx = c; this.noise = n; this.out = c.createGain(); this.out.gain.value = 0; this.out.gain.setTargetAtTime(0.5, c.currentTime, 0.6);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -10; this.out.connect(lim); lim.connect(c.destination);
    const loop = (f: BiquadFilterNode, g: GainNode, rate: number): void => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; s.playbackRate.value = rate; s.connect(f); f.connect(g); g.connect(this.out); s.start(); };
    this.roll = c.createBiquadFilter(); this.roll.type = 'lowpass'; this.rollG = c.createGain(); this.rollG.gain.value = 0; loop(this.roll, this.rollG, 0.7);
    const h = c.createBiquadFilter(); h.type = 'bandpass'; h.frequency.value = 1500; h.Q.value = 0.5; this.hiss = c.createGain(); this.hiss.gain.value = 0; loop(h, this.hiss, 1);
    const o = c.createOscillator(), o2 = c.createOscillator(); this.squeal = c.createGain(); this.squeal.gain.value = 0; o.frequency.value = 2180; o2.frequency.value = 2213; const sg = c.createGain(); sg.gain.value = 0.5; o.connect(sg); o2.connect(sg); sg.connect(this.squeal); this.squeal.connect(this.out); o.start(); o2.start();
  }
  stop(): void { const c = this.ctx; if (!c) return; this.out.gain.setTargetAtTime(0, c.currentTime, 0.15); setTimeout(() => { if (this.out.gain.value < 0.02) void c.suspend(); }, 900); }
  /** `low` while a table is open: the coach sits under the game */
  step(run: number, v: number, brake: number, tunnel: number, low: boolean): void {
    const c = this.ctx; if (!c) return; const t = c.currentTime, k = Math.min(1, v / 38);
    this.out.gain.setTargetAtTime(low ? 0.26 : 0.5, t, 0.5);
    this.roll.frequency.setTargetAtTime(70 + 260 * k + 320 * tunnel * k, t, 0.2); this.rollG.gain.setTargetAtTime(0.06 + 0.75 * k ** 0.8 * (1 + 0.5 * tunnel), t, 0.2); this.hiss.gain.setTargetAtTime(0.012 + k * 0.028 + tunnel * k * 0.06, t, 0.2);
    this.squeal.gain.setTargetAtTime(brake > 0.4 && v > 0.4 && v < 5 ? 0.005 : 0, t, 0.25);
    // rails 25 m long: each joint is felt by both axles of the near bogie, then, softer, by the far one
    const j = Math.floor(run / 25); if (j !== this.joint) { this.joint = j; if (v > 1.5) { const ax = 2.5 / v; for (const [d, g] of [[0, 1], [ax, 0.85], [17 / v, 0.4], [17 / v + ax, 0.34]]) this.clack(t + d, g * (0.25 + 0.3 * k)); } }
  }
  private clack(at: number, g: number): void {
    const c = this.ctx!; for (const [f, q, a, d] of [[95, 1.2, 1, 0.09], [620, 2.2, 0.32, 0.035]]) { const s = c.createBufferSource(), b = c.createBiquadFilter(), e = c.createGain(); s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f * (0.94 + Math.random() * 0.12); b.Q.value = q; e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(g * a * 2.2, at + 0.004); e.gain.exponentialRampToValueAtTime(0.0008, at + d); s.connect(b); b.connect(e); e.connect(this.out); s.start(at, Math.random() * 2, d + 0.05); }
  }
  /** the locomotive's horn, two coaches ahead: long, long, short, long */
  horn(): void {
    const c = this.ctx; if (!c) return; const f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = 780; g.gain.value = 0; f.connect(g); g.connect(this.out);
    const o = [311, 370, 415, 494, 622].map((hz) => { const x = c.createOscillator(); x.type = 'sawtooth'; x.frequency.value = hz; const a = c.createGain(); a.gain.value = 0.05; x.connect(a); a.connect(f); x.start(); return x; }); let t = c.currentTime + 0.05;
    for (const d of [1.6, 1.6, 0.5, 2.4]) { g.gain.setTargetAtTime(0.3, t, 0.07); g.gain.setTargetAtTime(0, t + d, 0.12); t += d + 0.55; } o.forEach((x) => x.stop(t + 0.5));
  }
  chime(): void { const c = this.ctx; if (!c) return; [659, 523, 784].forEach((hz, i) => { const o = c.createOscillator(), e = c.createGain(), t = c.currentTime + i * 0.34; o.type = 'sine'; o.frequency.value = hz; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.13, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0005, t + 1.6); o.connect(e); e.connect(this.out); o.start(t); o.stop(t + 1.7); }); }
}

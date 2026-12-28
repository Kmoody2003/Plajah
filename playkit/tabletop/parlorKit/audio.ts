// Procedural acoustic room-reverb audio engine for all Blue Lantern table & alley sports.
// Modeled after playkit/tabletop/ballSound.ts: modal resonances + filtered transient noise + warm room IR.

export type ParlorSoundKind =
  | 'pingTable'
  | 'pingPaddle'
  | 'pingNet'
  | 'foosKick'
  | 'foosWall'
  | 'foosGoal'
  | 'foosRod'
  | 'dartThrow'
  | 'dartSisal'
  | 'dartWire'
  | 'dartWood'
  | 'puckMallet'
  | 'puckWall'
  | 'puckGoal'
  | 'pinHit'
  | 'pinScatter'
  | 'gutterThud'
  | 'skeeLaunch'
  | 'skeeRim'
  | 'skeeScore'
  | 'chime'
  | 'buzzer'
  | 'cheer';

type Mode = [hz: number, level: number, decay: number];
interface VoiceSpec {
  seconds: number;
  modes: Mode[];
  noise: number;
  noiseDecay: number;
  noiseCut: number;
  attack: number;
  pitchJitter?: number;
}

const RATE = 48000;
const TAKES = 4;

const VOICES: Record<ParlorSoundKind, VoiceSpec> = {
  // Table tennis celluloid hollow pop
  pingTable: { seconds: 0.08, modes: [[1620, 0.9, 0.008], [2840, 0.65, 0.006], [4280, 0.35, 0.004], [620, 0.25, 0.012]], noise: 0.25, noiseDecay: 0.002, noiseCut: 0.7, attack: 0.00015 },
  pingPaddle: { seconds: 0.10, modes: [[980, 0.85, 0.011], [1920, 0.6, 0.007], [3400, 0.28, 0.004], [380, 0.4, 0.018]], noise: 0.35, noiseDecay: 0.003, noiseCut: 0.45, attack: 0.0002 },
  pingNet: { seconds: 0.09, modes: [[420, 0.4, 0.018], [910, 0.25, 0.01]], noise: 0.6, noiseDecay: 0.012, noiseCut: 0.25, attack: 0.001 },

  // Foosball resin ball, hollow wooden cabinet, chrome rod, steel goal pan
  foosKick: { seconds: 0.13, modes: [[1140, 0.85, 0.008], [2180, 0.65, 0.005], [360, 0.5, 0.018], [4120, 0.3, 0.003]], noise: 0.45, noiseDecay: 0.0025, noiseCut: 0.55, attack: 0.0002 },
  foosWall: { seconds: 0.16, modes: [[195, 0.9, 0.028], [390, 0.45, 0.018], [840, 0.25, 0.009]], noise: 0.32, noiseDecay: 0.008, noiseCut: 0.2, attack: 0.0006 },
  foosGoal: { seconds: 0.45, modes: [[280, 0.7, 0.07], [510, 0.85, 0.09], [890, 0.65, 0.06], [1480, 0.4, 0.04], [2400, 0.2, 0.02]], noise: 0.45, noiseDecay: 0.025, noiseCut: 0.35, attack: 0.0004 },
  foosRod: { seconds: 0.08, modes: [[680, 0.5, 0.012], [1540, 0.35, 0.007], [210, 0.4, 0.016]], noise: 0.4, noiseDecay: 0.006, noiseCut: 0.3, attack: 0.0005 },

  // Darts
  dartThrow: { seconds: 0.14, modes: [[240, 0.12, 0.03]], noise: 0.85, noiseDecay: 0.035, noiseCut: 0.22, attack: 0.012 },
  dartSisal: { seconds: 0.12, modes: [[125, 1.0, 0.022], [235, 0.55, 0.014], [460, 0.2, 0.007]], noise: 0.48, noiseDecay: 0.006, noiseCut: 0.18, attack: 0.0004 },
  dartWire: { seconds: 0.28, modes: [[2680, 0.8, 0.045], [4120, 0.65, 0.035], [5890, 0.4, 0.022], [920, 0.2, 0.018]], noise: 0.3, noiseDecay: 0.004, noiseCut: 0.7, attack: 0.0001 },
  dartWood: { seconds: 0.16, modes: [[215, 0.9, 0.024], [490, 0.55, 0.014], [920, 0.25, 0.007]], noise: 0.38, noiseDecay: 0.005, noiseCut: 0.25, attack: 0.0003 },

  // Air hockey acrylic puck
  puckMallet: { seconds: 0.11, modes: [[1950, 0.85, 0.006], [3320, 0.7, 0.0045], [5120, 0.42, 0.003], [520, 0.35, 0.012]], noise: 0.45, noiseDecay: 0.0018, noiseCut: 0.72, attack: 0.00012 },
  puckWall: { seconds: 0.12, modes: [[1380, 0.8, 0.009], [2480, 0.55, 0.006], [420, 0.4, 0.015]], noise: 0.35, noiseDecay: 0.003, noiseCut: 0.55, attack: 0.0002 },
  puckGoal: { seconds: 0.55, modes: [[220, 0.8, 0.18], [330, 0.7, 0.16], [440, 0.9, 0.22], [660, 0.45, 0.15]], noise: 0.25, noiseDecay: 0.04, noiseCut: 0.25, attack: 0.004 },

  // Bowling maple pins
  pinHit: { seconds: 0.22, modes: [[760, 0.95, 0.024], [1480, 0.78, 0.016], [2340, 0.5, 0.011], [320, 0.55, 0.035]], noise: 0.5, noiseDecay: 0.006, noiseCut: 0.42, attack: 0.0002 },
  pinScatter: { seconds: 0.48, modes: [[680, 0.85, 0.045], [1180, 0.7, 0.036], [1890, 0.55, 0.028], [2950, 0.4, 0.018], [260, 0.6, 0.05]], noise: 0.65, noiseDecay: 0.055, noiseCut: 0.32, attack: 0.0005 },
  gutterThud: { seconds: 0.28, modes: [[82, 1.0, 0.06], [148, 0.6, 0.04], [240, 0.25, 0.02]], noise: 0.45, noiseDecay: 0.03, noiseCut: 0.1, attack: 0.002 },

  // Skee ball wooden lane & brass bells
  skeeLaunch: { seconds: 0.18, modes: [[165, 0.75, 0.032], [320, 0.4, 0.02]], noise: 0.45, noiseDecay: 0.025, noiseCut: 0.18, attack: 0.002 },
  skeeRim: { seconds: 0.15, modes: [[620, 0.85, 0.018], [1280, 0.55, 0.012], [290, 0.5, 0.022]], noise: 0.35, noiseDecay: 0.005, noiseCut: 0.38, attack: 0.0003 },
  skeeScore: { seconds: 0.55, modes: [[880, 0.8, 0.16], [1318.5, 0.75, 0.18], [1760, 0.55, 0.14], [2637, 0.3, 0.09]], noise: 0.1, noiseDecay: 0.008, noiseCut: 0.4, attack: 0.0005 },

  // Shared club feedback
  chime: { seconds: 0.48, modes: [[523.25, 0.7, 0.16], [659.25, 0.65, 0.18], [783.99, 0.7, 0.2], [1046.5, 0.45, 0.14]], noise: 0.05, noiseDecay: 0.004, noiseCut: 0.4, attack: 0.001 },
  buzzer: { seconds: 0.32, modes: [[145, 0.9, 0.12], [218, 0.65, 0.1], [290, 0.45, 0.08]], noise: 0.25, noiseDecay: 0.06, noiseCut: 0.18, attack: 0.002 },
  cheer: { seconds: 0.85, modes: [[392, 0.35, 0.22], [493.88, 0.35, 0.24], [587.33, 0.4, 0.28], [783.99, 0.3, 0.24]], noise: 0.55, noiseDecay: 0.36, noiseCut: 0.18, attack: 0.035 },
};

function renderVoice(v: VoiceSpec): Float32Array<ArrayBuffer> {
  const n = Math.floor(v.seconds * RATE);
  const d = new Float32Array(n);
  const jitter = v.pitchJitter ?? 0.04;
  const modes = v.modes.map(([f, a, k]) => ({
    w: (2 * Math.PI * f * (1 + (Math.random() - 0.5) * jitter)) / RATE,
    a: a * (0.85 + Math.random() * 0.3),
    k: k * (0.88 + Math.random() * 0.24),
    p: Math.random() * 0.8,
  }));
  let low = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let s = 0;
    for (const m of modes) s += m.a * Math.sin(m.w * i + m.p) * Math.exp(-t / m.k);
    low += (Math.random() * 2 - 1 - low) * v.noiseCut;
    s += low * v.noise * Math.exp(-t / v.noiseDecay);
    const env = Math.min(1, t / Math.max(1e-5, v.attack)) * Math.min(1, (n - i) / 360);
    d[i] = s * env;
    if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
  }
  const inv = peak > 1e-6 ? 1 / peak : 1;
  for (let i = 0; i < n; i++) d[i] *= inv;
  return d;
}

export class ParlorAudio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private bank = new Map<ParlorSoundKind, AudioBuffer[]>();
  private last = new Map<ParlorSoundKind, number>();
  private bedGain: GainNode | null = null;
  private bedFilter: BiquadFilterNode | null = null;
  private muted = false;

  wake(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.88;

    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -9;
    comp.ratio.value = 5.5;
    comp.attack.value = 0.001;
    comp.release.value = 0.09;
    this.out.connect(comp).connect(c.destination);

    // Warm furnished Blue Lantern room impulse response
    const irLen = Math.floor(c.sampleRate * 0.52);
    const ir = c.createBuffer(2, irLen, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / c.sampleRate;
        low += (Math.random() * 2 - 1 - low) * (0.45 * Math.exp(-t * 4.5) + 0.05);
        data[i] = low * Math.exp(-t / 0.14) * Math.min(1, t / 0.004);
      }
    }
    const verb = c.createConvolver();
    verb.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = 0.28;
    this.out.connect(verb).connect(wet).connect(comp);

    // Continuous rolling / air-cushion bed
    const bedBuf = c.createBuffer(1, RATE * 2, RATE);
    const bd = bedBuf.getChannelData(0);
    let low = 0;
    for (let i = 0; i < bd.length; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.08;
      bd[i] = low * 2.8;
    }
    for (let i = 0; i < 1800; i++) {
      bd[i] = bd[i] * (i / 1800) + bd[bd.length - 1800 + i] * (1 - i / 1800);
    }
    const bedSrc = c.createBufferSource();
    bedSrc.buffer = bedBuf;
    bedSrc.loop = true;
    bedSrc.loopEnd = (bd.length - 1800) / RATE;
    this.bedFilter = c.createBiquadFilter();
    this.bedFilter.type = 'lowpass';
    this.bedFilter.frequency.value = 260;
    this.bedGain = c.createGain();
    this.bedGain.gain.value = 0;
    bedSrc.connect(this.bedFilter).connect(this.bedGain).connect(this.out);
    bedSrc.start();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  mute(on: boolean): void {
    this.muted = on;
    if (this.ctx) {
      this.out.gain.setTargetAtTime(on ? 0 : 0.88, this.ctx.currentTime, 0.02);
    }
  }

  private getBank(kind: ParlorSoundKind): AudioBuffer[] | null {
    const c = this.ctx;
    if (!c) return null;
    let list = this.bank.get(kind);
    if (!list) {
      const spec = VOICES[kind];
      list = Array.from({ length: TAKES }, () => {
        const samples = renderVoice(spec);
        const buf = c.createBuffer(1, samples.length, RATE);
        buf.copyToChannel(samples, 0);
        return buf;
      });
      this.bank.set(kind, list);
    }
    return list;
  }

  play(kind: ParlorSoundKind, intensity = 0.8, pan = 0, pitch = 1): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || intensity <= 0.01) return;
    const now = c.currentTime;
    const prev = this.last.get(kind) ?? -1;
    if (now - prev < 0.014) return;
    this.last.set(kind, now);

    const list = this.getBank(kind);
    if (!list) return;
    const src = c.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    const x = Math.min(1, Math.max(0.05, intensity));
    src.playbackRate.value = pitch * (0.95 + 0.09 * x) * (0.985 + Math.random() * 0.03);

    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 1800 + 11000 * Math.sqrt(x);

    const gain = c.createGain();
    gain.gain.value = Math.pow(x, 0.72) * 0.82;

    const panner = c.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));

    src.connect(filt).connect(gain).connect(panner).connect(this.out);
    src.start(now);
    src.onended = () => panner.disconnect();
  }

  /** Set rolling ball or air-table cushion bed level (0..1) and cutoff frequency (Hz). */
  setBed(level: number, cutoffHz = 280): void {
    if (!this.ctx || !this.bedGain || !this.bedFilter) return;
    const clamped = Math.max(0, Math.min(1, level));
    this.bedGain.gain.setTargetAtTime(clamped * 0.22, this.ctx.currentTime, 0.05);
    this.bedFilter.frequency.setTargetAtTime(cutoffHz, this.ctx.currentTime, 0.05);
  }

  /** Play a short celebratory brass triad (e.g. strike, 180, goal, match win). */
  fanfare(high = false): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const notes = high ? [523.25, 659.25, 783.99, 1046.5] : [392, 493.88, 587.33];
    notes.forEach((hz, idx) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'triangle';
      const t0 = c.currentTime + idx * 0.065;
      osc.frequency.setValueAtTime(hz, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(gain).connect(this.out);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }
}

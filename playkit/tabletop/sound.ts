// playkit/tabletop/sound.ts
//
// The sound of a table: wood, card stock, chips, bells. Everything is synthesized with Web Audio (no files to
// fetch), so the first click makes sound even offline. Each sound sits in the stereo field where it happened and
// rings in the room the table stands in. One AudioContext per engine, shared with anything else that must stay on
// the same clock (the Rhythm Checkers beat).

export type SfxName =
  | 'tick'      // select a piece / card
  | 'wood'      // chess or checker set down
  | 'capture'   // a piece taken
  | 'crown'     // checker kinged / pawn promoted
  | 'check'     // chess check
  | 'domino'    // tile laid on the felt
  | 'card'      // a card played or flipped
  | 'draw'      // a card or tile drawn to the hand
  | 'deal'      // a fresh hand dealt
  | 'shuffle'   // riffle
  | 'sweep'     // trick gathered
  | 'chips'     // chips into the pot
  | 'turn'      // your turn (online)
  | 'win' | 'lose' | 'tie'
  | 'nope'      // not allowed
  | 'slam'      // a heavy landing: big capture, all-in
  | 'trump'     // a trick taken with trump
  | 'trick'     // a trick won
  | 'chime'     // a card home on its foundation (pitch climbs)
  | 'omen'      // hearts broken, the queen of spades
  | 'jackpot'   // a pot or a blackjack comes to you

// ── voices ──────────────────────────────────────────────────────────────────────
/** Pitch of the sound being built. Voices are laid down synchronously, so one variable is enough. */
let P = 1;
const jit = (v: number, amt: number) => v * (1 + (Math.random() * 2 - 1) * amt);

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/** Filtered noise burst (wood knocks, card snaps, riffles). */
function burst(c: AudioContext, out: AudioNode, t: number, o: { type: BiquadFilterType; f: number; q?: number; peak: number; a?: number; d: number; f2?: number }) {
  const src = c.createBufferSource(); src.buffer = noiseFor(c);
  const flt = c.createBiquadFilter(); flt.type = o.type; flt.frequency.setValueAtTime(o.f * P, t); flt.Q.value = o.q ?? 1;
  if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2 * P, t + (o.a ?? 0.002) + o.d);
  const g = c.createGain(); env(g, t, o.peak, o.a ?? 0.002, o.d);
  src.connect(flt).connect(g).connect(out);
  src.start(t, Math.random() * 1.2); src.stop(t + (o.a ?? 0.002) + o.d + 0.05);
}

/** Pitched tone with a decay envelope (body thumps, chimes, stabs). */
function tone(c: AudioContext, out: AudioNode, t: number, o: { f: number; f2?: number; type?: OscillatorType; peak: number; a?: number; d: number; lp?: number }) {
  const osc = c.createOscillator(); osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f * P, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2 * P, t + (o.a ?? 0.003) + o.d);
  const g = c.createGain(); env(g, t, o.peak, o.a ?? 0.003, o.d);
  let node: AudioNode = osc;
  if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
  node.connect(g).connect(out);
  osc.start(t); osc.stop(t + (o.a ?? 0.003) + o.d + 0.05);
}

/** A bell partial set: fundamental + inharmonic overtones (crown, chips, wins). */
function bell(c: AudioContext, out: AudioNode, t: number, f: number, peak: number, d: number) {
  tone(c, out, t, { f, peak, d });
  tone(c, out, t, { f: f * 2.76, peak: peak * 0.35, d: d * 0.5 });
  tone(c, out, t, { f: f * 5.4, peak: peak * 0.12, d: d * 0.25 });
}

function woodKnock(c: AudioContext, out: AudioNode, t: number, pitch = 1, peak = 0.7) {
  burst(c, out, t, { type: 'bandpass', f: jit(1300 * pitch, 0.08), q: 7, peak: peak * 0.9, d: 0.05 });
  tone(c, out, t, { f: jit(210 * pitch, 0.05), f2: 110 * pitch, peak: peak * 0.8, d: 0.07 });
  burst(c, out, t, { type: 'highpass', f: 4500, peak: peak * 0.15, d: 0.012 });
}

const SYNTH: Record<SfxName, (c: AudioContext, o: AudioNode, t: number) => void> = {
  tick: (c, o, t) => { tone(c, o, t, { f: jit(2300, 0.03), peak: 0.12, d: 0.03 }); },
  wood: (c, o, t) => woodKnock(c, o, t, jit(1, 0.04)),
  capture: (c, o, t) => {
    woodKnock(c, o, t, 1.15, 0.75);
    woodKnock(c, o, t + 0.075, 0.9, 0.55);
    burst(c, o, t + 0.09, { type: 'bandpass', f: 900, f2: 300, q: 1.5, peak: 0.12, d: 0.18 }); // piece slid off
  },
  crown: (c, o, t) => { [880, 1108.7, 1318.5, 1760].forEach((f, i) => bell(c, o, t + i * 0.07, f, 0.22, 0.6)); },
  check: (c, o, t) => {
    tone(c, o, t, { f: 659, type: 'triangle', peak: 0.28, d: 0.16 });
    tone(c, o, t + 0.11, { f: 988, type: 'triangle', peak: 0.3, d: 0.3 });
  },
  domino: (c, o, t) => {
    burst(c, o, t, { type: 'bandpass', f: jit(3200, 0.1), q: 9, peak: 0.6, d: 0.04 });
    tone(c, o, t, { f: jit(2150, 0.05), peak: 0.18, d: 0.06 });
    burst(c, o, t + 0.035, { type: 'bandpass', f: jit(2600, 0.1), q: 9, peak: 0.3, d: 0.03 });
    tone(c, o, t, { f: 160, f2: 90, peak: 0.35, d: 0.06 });
  },
  card: (c, o, t) => {
    burst(c, o, t, { type: 'bandpass', f: 5200, f2: 1800, q: 0.9, peak: 0.45, a: 0.004, d: 0.07 });
    burst(c, o, t + 0.05, { type: 'lowpass', f: 900, peak: 0.18, d: 0.04 }); // lands on felt
  },
  draw: (c, o, t) => { burst(c, o, t, { type: 'bandpass', f: 1800, f2: 4200, q: 0.8, peak: 0.3, a: 0.03, d: 0.12 }); },
  deal: (c, o, t) => { for (let i = 0; i < 5; i++) SYNTH.card(c, o, t + i * 0.075); },
  shuffle: (c, o, t) => {
    for (let i = 0; i < 26; i++) burst(c, o, t + i * 0.022 + Math.random() * 0.006, { type: 'bandpass', f: jit(3800, 0.25), q: 2, peak: 0.16 + 0.1 * Math.sin((i / 26) * Math.PI), d: 0.018 });
    burst(c, o, t + 0.62, { type: 'lowpass', f: 700, peak: 0.3, d: 0.06 }); // squared up
  },
  sweep: (c, o, t) => { burst(c, o, t, { type: 'bandpass', f: 1200, f2: 3800, q: 0.7, peak: 0.28, a: 0.06, d: 0.22 }); },
  chips: (c, o, t) => {
    for (let i = 0; i < 4; i++) {
      const at = t + i * 0.045 + Math.random() * 0.015;
      tone(c, o, at, { f: jit(4100, 0.12), peak: 0.13, d: 0.07 });
      tone(c, o, at, { f: jit(6900, 0.1), peak: 0.06, d: 0.04 });
      burst(c, o, at, { type: 'highpass', f: 6000, peak: 0.1, d: 0.01 });
    }
  },
  turn: (c, o, t) => { bell(c, o, t, 784, 0.18, 0.35); bell(c, o, t + 0.1, 1046.5, 0.2, 0.5); },
  win: (c, o, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, o, t + i * 0.1, { f, type: 'sawtooth', lp: 2600, peak: 0.16, a: 0.01, d: i === 3 ? 0.9 : 0.22 }));
    [1046.5, 1318.5, 1568].forEach(f => bell(c, o, t + 0.42, f, 0.1, 1.1));
  },
  lose: (c, o, t) => { [392, 349.23, 293.66].forEach((f, i) => tone(c, o, t + i * 0.16, { f, type: 'triangle', peak: 0.2, a: 0.01, d: i === 2 ? 0.7 : 0.2 })); },
  tie: (c, o, t) => { tone(c, o, t, { f: 523.25, type: 'triangle', peak: 0.18, d: 0.25 }); tone(c, o, t + 0.14, { f: 523.25, type: 'triangle', peak: 0.16, d: 0.4 }); },
  nope: (c, o, t) => { tone(c, o, t, { f: 140, f2: 95, type: 'square', lp: 500, peak: 0.25, d: 0.12 }); },
  slam: (c, o, t) => {
    tone(c, o, t, { f: 120, f2: 42, peak: 0.85, d: 0.26 });
    woodKnock(c, o, t, 0.8, 0.9);
    burst(c, o, t, { type: 'lowpass', f: 1400, f2: 200, peak: 0.4, d: 0.2 });
    burst(c, o, t + 0.05, { type: 'highpass', f: 5200, peak: 0.07, a: 0.02, d: 0.3 });
  },
  trick: (c, o, t) => { [659.25, 987.77].forEach((f, i) => bell(c, o, t + i * 0.06, f, 0.13, 0.4)); },
  trump: (c, o, t) => {
    tone(c, o, t, { f: 98, f2: 60, peak: 0.45, d: 0.2 });
    [587.33, 880, 1174.66].forEach((f, i) => tone(c, o, t + i * 0.055, { f, type: 'sawtooth', lp: 3200, peak: 0.12, a: 0.006, d: i === 2 ? 0.45 : 0.12 }));
    bell(c, o, t + 0.12, 1760, 0.09, 0.7);
  },
  chime: (c, o, t) => { bell(c, o, t, 880, 0.17, 0.5); bell(c, o, t + 0.05, 1318.5, 0.08, 0.6); },
  omen: (c, o, t) => {
    [220, 261.63, 311.13].forEach((f, i) => tone(c, o, t + i * 0.03, { f, type: 'triangle', peak: 0.2, a: 0.02, d: 0.8 }));
    tone(c, o, t, { f: 73, f2: 55, peak: 0.5, a: 0.01, d: 0.6 });
    burst(c, o, t, { type: 'highpass', f: 3500, f2: 7500, peak: 0.08, d: 0.16 });
  },
  jackpot: (c, o, t) => {
    for (let i = 0; i < 2; i++) SYNTH.chips(c, o, t + i * 0.16);
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => bell(c, o, t + 0.05 + i * 0.07, f, 0.14, 0.7));
  },
};

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseFor(c: BaseAudioContext): AudioBuffer {
  let b = noises.get(c);
  if (!b) {
    b = c.createBuffer(1, Math.floor(c.sampleRate * 1.5), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noises.set(c, b);
  }
  return b;
}

export interface PlayOpts { /** 1 = as recorded; 1.12 is about two semitones up. */ pitch?: number; /** -1 left … 1 right. */ pan?: number; gain?: number }
/** `seconds` of tail, `wet` 0..1, `bright` = the tail's top end in Hz. */
export interface RoomSound { seconds: number; wet: number; bright: number }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class TabletopSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private send!: GainNode;
  private verb!: ConvolverNode;
  private lastAt = new Map<SfxName, number>();
  private room: RoomSound = { seconds: 0.7, wet: 0.16, bright: 3200 };
  constructor(private level = 0.8) {}

  /** The context, made on first use. Null where Web Audio is missing. */
  audio(): { ctx: AudioContext; out: GainNode } | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      const c = this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = c.createGain(); this.master.gain.value = this.level;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.003; comp.release.value = 0.15;
      // A soft ceiling: straight through up to 0.7, then bending so a pile-up of sounds can never clip.
      const lid = c.createWaveShaper(), curve = new Float32Array(2049);
      for (let i = 0; i < curve.length; i++) { const x = i / 1024 - 1, m = Math.abs(x); curve[i] = Math.sign(x) * (m < 0.7 ? m : 0.7 + 0.25 * Math.tanh((m - 0.7) / 0.25)); }
      lid.curve = curve;
      this.master.connect(comp).connect(lid).connect(c.destination);
      this.bus = c.createGain(); this.bus.connect(this.master);
      this.send = c.createGain(); this.verb = c.createConvolver(); this.send.connect(this.verb).connect(this.master);
      this.setRoom(this.room, true);
      // Browsers keep audio locked until a gesture: unlock on the first tap anywhere.
      const unlock = () => { void this.ctx?.resume(); };
      window.addEventListener('pointerdown', unlock, { capture: true });
      window.addEventListener('keydown', unlock, { capture: true });
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return { ctx: this.ctx, out: this.master };
  }

  setLevel(v: number) { this.level = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  /** The room the table stands in: a panelled study is short and warm, a club is longer, a railway car is tight. */
  setRoom(r: RoomSound, force = false) {
    if (!force && r.seconds === this.room.seconds && r.wet === this.room.wet && r.bright === this.room.bright) return;
    this.room = r;
    const c = this.ctx; if (!c) return;
    this.send.gain.setTargetAtTime(r.wet, c.currentTime, 0.05);
    const n = Math.max(1, Math.floor(r.seconds * c.sampleRate)), ir = c.createBuffer(2, n, c.sampleRate), k = 1 - Math.exp((-2 * Math.PI * r.bright) / c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let y = 0;
      for (let i = 0; i < n; i++) { y += k * ((Math.random() * 2 - 1) - y); d[i] = y * Math.exp((-6.2 * i) / n); }
    }
    this.verb.buffer = ir;
  }

  /** Play one sound now, or `delay` seconds from now. Repeats within 25 ms collapse. */
  play(name: SfxName, delay = 0, o: PlayOpts = {}) {
    if (this.level <= 0) return;
    const a = this.audio();
    if (!a || a.ctx.state !== 'running') return;
    const c = a.ctx, t = c.currentTime + Math.max(0, delay);
    const last = this.lastAt.get(name);
    if (last !== undefined && Math.abs(t - last) < 0.025) return;
    this.lastAt.set(name, t);
    try {
      const out = c.createGain(); out.gain.value = o.gain ?? 1;
      let tail: AudioNode = out;
      if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); out.connect(p); tail = p; }
      tail.connect(this.bus); tail.connect(this.send);
      P = clamp(o.pitch ?? 1, 0.5, 2.5);
      SYNTH[name](c, out, t + 0.005);
    } catch { /* a node failed to start: never break the game */ } finally { P = 1; }
  }
}

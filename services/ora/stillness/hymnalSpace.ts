// The hymnal's room: a stone nave, built as a convolution reverb from a synthesized impulse response.
//
// Sacred music is written FOR a room — chant leaves its notes to hang in the vault, a chorale's
// cadence is completed by the reverberation. Played dry, or through a few feedback delays, the
// same notes sound like a demo. So the hymnal brings its own space: one native ConvolverNode (cheap,
// off the worklet budget) fed by a send per instrument, with a gently tamed dry path beside it.
//
// The impulse response is generated, not sampled: pre-delay, a handful of early reflections off
// near walls, then a dense tail whose high frequencies die faster than its lows (stone absorbs
// treble), ~4 s to fade, decorrelated left and right so it surrounds rather than sits in the middle.

export interface HymnalSpace {
  /** Dry bus: instruments connect their gain node here. */
  dry: GainNode;
  /** Reverb input: per-instrument sends connect here. */
  wet: GainNode;
  /** The finished hymnal bus (after the Music Council's EQ and trim) — what the meter reads. */
  bus: AudioNode;
  /** The council's master EQ: a bell at `freq` (one of the council's six bands), dB, smoothed. */
  setBand(freq: number, gainDb: number): void;
  bandGain(freq: number): number;
  /** The council's loudness trim, dB (≤ 0: the hymnal is never pushed louder than it was set). */
  setTrim(db: number): void;
  trimDb(): number;
  dispose(): void;
}

/** The Music Council's six tonal bands (musicCouncilService BANDS). */
export const COUNCIL_BANDS = [45, 90, 320, 1000, 3500, 10000] as const;

/** A cathedral impulse response. Deterministic (seeded noise), so every viewer gets the same room. */
// A ConvolverNode's cost grows with the impulse length. A 4.2 s stereo nave cost a quarter of the
// audio thread on its own (measured: 25% underruns → 0% with a 0.8 s room), which is what made the
// hymnal drop out and smear into metallic clicks. So this is the near room only — stone walls, under a
// second — and the long tail comes from the channel's Galactic hall, which is already running.
export function cathedralIR(ctx: BaseAudioContext, rt60 = 0.9, seed = 7): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * (rt60 * 1.15 + 0.1));
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sr * 0.028);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let s = (seed + ch * 7919) >>> 0 || 1;
    const noise = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2147483648 - 1; };
    // Early reflections: near walls and pillars, alternating sides.
    const taps = [0.011, 0.019, 0.027, 0.041, 0.053, 0.067, 0.083, 0.097];
    taps.forEach((tt, i) => {
      if ((i + ch) % 2) return;
      // A short soft burst, not a single-sample spike: lone spikes comb-filter into a metallic ring.
      const k = pre + Math.floor(tt * sr);
      const burst = Math.floor(sr * 0.0025);
      for (let j = 0; j < burst && k + j < len; j++) d[k + j] += (0.32 - i * 0.03) * noise() * Math.exp(-j / (burst * 0.35));
    });
    // The tail: exponential decay, with a lowpass that closes over time (treble dies first).
    let lp = 0, dc = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const env = Math.exp((-6.9 * t) / rt60) * Math.min(1, t / 0.07);
      const a = 0.85 * Math.exp(-t / (rt60 * 0.35)) + 0.06;      // brightness falls away
      lp += a * (noise() - lp);
      dc += 0.0015 * (lp - dc);                                  // keep the lows from booming
      d[i] += (lp - dc) * env * 0.9;
    }
  }
  return buf;
}

export function createHymnalSpace(ctx: AudioContext, destination: AudioNode): HymnalSpace {
  // Dry: a touch of warmth, the plastic top taken off, and a little level (the hymnal is quiet music
  // and was measuring -30 dBFS, which read as "small").
  const dry = ctx.createGain();
  const warm = ctx.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 190; warm.gain.value = 1.5;
  const tame = ctx.createBiquadFilter(); tame.type = 'highshelf'; tame.frequency.value = 7500; tame.gain.value = -3;
  const out = ctx.createGain(); out.gain.value = 1.5;
  dry.connect(warm); warm.connect(tame); tame.connect(out);

  // The Music Council's stage: six flat bells and a trim, moved only by the council's mix pass.
  const bells = COUNCIL_BANDS.map((f) => {
    const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1; b.gain.value = 0;
    return b;
  });
  const trim = ctx.createGain(); trim.gain.value = 1;
  let node: AudioNode = out;
  for (const b of bells) { node.connect(b); node = b; }
  node.connect(trim); trim.connect(destination);
  let trimDb = 0;

  // Wet: high-passed into the convolver so the bass doesn't muddy the vault.
  const wet = ctx.createGain(); wet.gain.value = 1;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 170; hp.Q.value = 0.5;
  const conv = ctx.createConvolver(); conv.normalize = true; conv.buffer = cathedralIR(ctx);
  const ret = ctx.createGain(); ret.gain.value = 0.85;
  wet.connect(hp); hp.connect(conv); conv.connect(ret); ret.connect(out);

  return {
    dry, wet, bus: trim,
    setBand(freq, gainDb) {
      const i = COUNCIL_BANDS.findIndex((f) => f === freq);
      if (i >= 0) bells[i].gain.setTargetAtTime(gainDb, ctx.currentTime, 4);
    },
    bandGain(freq) {
      const i = COUNCIL_BANDS.findIndex((f) => f === freq);
      return i >= 0 ? bells[i].gain.value : 0;
    },
    setTrim(db) {
      trimDb = Math.max(-9, Math.min(0, db));
      trim.gain.setTargetAtTime(Math.pow(10, trimDb / 20), ctx.currentTime, 4);
    },
    trimDb: () => trimDb,
    dispose() {
      for (const n of [dry, warm, tame, wet, hp, conv, ret]) { try { n.disconnect(); } catch { /* gone */ } }
      // The tail rings out through `out`, the council's bells and the trim; then they go too.
      window.setTimeout(() => { for (const n of [out, ...bells, trim]) { try { n.disconnect(); } catch { /* gone */ } } }, 6000);
    },
  };
}

/** How much of each player goes to the vault. Voices and bowls live in it; bass barely touches it. */
export const SPACE_SEND: Record<string, number> = {
  choir: 0.55, chant: 0.7, ison: 0.5, ney: 0.55, flute: 0.5, cello: 0.38, violin: 0.4, brass: 0.45, strings: 0.42,
  harp: 0.48, piano: 0.38, pluck: 0.5, drum: 0.55, bowl: 0.75, gong: 0.75, bass: 0.1,
};

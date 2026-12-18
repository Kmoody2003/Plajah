// Pulse 8.3 — mix chains (docs/pulse/pulse-composition-plan.md §3.6, Phase 4).
//
// Distortion is not one sound. A tube adds soft even harmonics, tape rounds peaks, a diode
// barks, a wavefolder makes the vocal growl of dubstep and neuro bass. The old chains ran
// everything through one tanh curve with no oversampling, so every bass and every saturated
// synth had the same fuzzy "amp" grain, and aliasing filled the top end. Here:
//   • a family of transfer curves, picked by genre and role;
//   • every shaper oversampled 4× (offline, so it costs nothing at playback);
//   • Linkwitz-Riley (LR4) crossovers, which sum flat, so splitting bands never hollows the mids;
//   • multiband bass: clean mono sub, warmed body, and the character band where the growl lives.
import type { PulseStyleId } from './styles';
import type { PressingKit } from './pressingKit';

export type SatType = 'tube' | 'tape' | 'diode' | 'fold' | 'clean';

const curveCache = new Map<string, Float32Array<ArrayBuffer>>();

/** Transfer curve for a saturation type at `drive` (0..1). Output peaks at ±1. */
export function satCurve(type: SatType, drive: number): Float32Array<ArrayBuffer> {
  const d = Math.max(0, Math.min(1, drive));
  const key = `${type}:${d.toFixed(2)}`;
  const hit = curveCache.get(key);
  if (hit) return hit;
  const n = 2048;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const f = (x: number): number => {
    switch (type) {
      case 'tube': {
        // Asymmetric soft knee: the positive side saturates sooner → even (2nd) harmonics.
        const g = 1 + d * 4;
        return x >= 0 ? Math.tanh(g * x * 1.15) / 1.15 : Math.tanh(g * x * 0.85) / 0.85;
      }
      case 'tape': {
        // Smooth symmetric arctan knee: rounds peaks, odd harmonics only, very soft.
        const g = 1 + d * 3;
        return (2 / Math.PI) * Math.atan(g * x * 1.4);
      }
      case 'diode': {
        // Harder, asymmetric: a forward-biased knee on one side (bark, bite).
        const g = 1 + d * 7;
        const v = g * x;
        return v >= 0 ? 1 - Math.exp(-v) : -(1 - Math.exp(0.7 * v));
      }
      case 'fold': {
        // Sine wavefolder: past the knee the wave folds back — moving formant-like overtones.
        const g = 1 + d * 3.2;
        return Math.sin((Math.PI / 2) * g * x);
      }
      default:
        return x;
    }
  };
  let peak = 1e-9;
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = f(x); peak = Math.max(peak, Math.abs(c[i])); }
  const zero = f(0);
  for (let i = 0; i < n; i++) c[i] = (c[i] - zero) / peak;
  curveCache.set(key, c);
  return c;
}

/** Two cascaded Butterworth sections = a 4th-order Linkwitz-Riley filter (LP + HP sum flat). */
function lr4(off: BaseAudioContext, type: 'lowpass' | 'highpass', hz: number): [BiquadFilterNode, BiquadFilterNode] {
  const a = off.createBiquadFilter(); a.type = type; a.frequency.value = hz; a.Q.value = Math.SQRT1_2;
  const b = off.createBiquadFilter(); b.type = type; b.frequency.value = hz; b.Q.value = Math.SQRT1_2;
  a.connect(b);
  return [a, b];
}

function shaper(off: BaseAudioContext, type: SatType, drive: number, os: OverSampleType): WaveShaperNode {
  const s = off.createWaveShaper();
  s.curve = satCurve(type, drive);
  s.oversample = os;
  return s;
}

interface BassVoice { growl: SatType; growlDrive: number; growlWet: number; bodyWet: number; split: number }

/** Bass character by genre: what the top band of the bass is made of. */
export function bassVoiceFor(styleId: PulseStyleId | string): BassVoice {
  const s = String(styleId);
  if (/dubstep|riddim|brostep/.test(s)) return { growl: 'fold', growlDrive: 0.55, growlWet: 0.55, bodyWet: 0.18, split: 900 };
  if (/footwork|ghettotech|apex-ritual|rodeo/.test(s)) return { growl: 'diode', growlDrive: 0.46, growlWet: 0.44, bodyWet: 0.26, split: 920 };
  if (/neuro|dnb|drum|jungle|liquid/.test(s)) return { growl: /liquid/.test(s) ? 'tape' : 'diode', growlDrive: /liquid/.test(s) ? 0.25 : 0.5, growlWet: /liquid/.test(s) ? 0.25 : 0.45, bodyWet: 0.16, split: 1000 };
  if (/techno|acid|industrial|hard/.test(s)) return { growl: /acid/.test(s) ? 'diode' : 'tube', growlDrive: 0.42, growlWet: 0.4, bodyWet: 0.2, split: 1200 };
  if (/trance|psy|progressive|melodic/.test(s)) return { growl: 'tube', growlDrive: 0.3, growlWet: 0.3, bodyWet: 0.14, split: 1400 };
  if (/trap|808|booty|brazil|bass/.test(s)) return { growl: 'diode', growlDrive: 0.38, growlWet: 0.38, bodyWet: 0.18, split: 1100 };
  // house, garage, amapiano, afro, organic, deep, disco, french…
  return { growl: 'tape', growlDrive: 0.28, growlWet: 0.26, bodyWet: 0.12, split: 1400 };
}

/**
 * Multiband bass: sub (< 120 Hz) clean and mono, body (120 Hz – split) warmed lightly with tube,
 * character band (> split) through the genre's growl curve, oversampled, open to 11 kHz, with the
 * 300–450 Hz boxiness pulled out of the body. Returns the summed output.
 */
export function wireBassChain(off: BaseAudioContext, input: AudioNode, styleId: PulseStyleId | string, os: OverSampleType, driveOn = true, kit?: PressingKit): AudioNode {
  const v = bassVoiceFor(styleId);
  const out = off.createGain();
  // With the Rust Pressing, the shapers carry 40 samples of oversampling latency: every clean leg
  // goes through the same delay so the bands still sum flat.
  const rust = !!kit && driveOn;
  const clean = (n: AudioNode): AudioNode => (rust ? kit!.delay(n) : n);
  const shape = (type: SatType, drive: number): { input: AudioNode; output: AudioNode } => {
    if (rust) return kit!.shaper(type, drive);
    const sh = shaper(off, type, drive, os);
    return { input: sh, output: sh };
  };

  const subHp = off.createBiquadFilter(); subHp.type = 'highpass'; subHp.frequency.value = 28; subHp.Q.value = 0.7;
  input.connect(subHp);

  // Band 1: sub, clean.
  const [subA, subB] = lr4(off, 'lowpass', 120);
  subHp.connect(subA); clean(subB).connect(out);

  // Upper split.
  const [upA, upB] = lr4(off, 'highpass', 120);
  subHp.connect(upA);

  // Band 2: body 120 Hz … split.
  const [bodyA, bodyB] = lr4(off, 'lowpass', v.split);
  upB.connect(bodyA);
  const box = off.createBiquadFilter(); box.type = 'peaking'; box.frequency.value = 360; box.Q.value = 1.1; box.gain.value = -2.5;
  bodyB.connect(box);
  const bodyDry = off.createGain(); bodyDry.gain.value = 1;
  clean(box).connect(bodyDry).connect(out);
  if (driveOn) {
    const pre = off.createGain(); pre.gain.value = 1.4;
    const sh = shape('tube', 0.3);
    const wet = off.createGain(); wet.gain.value = v.bodyWet;
    const post = off.createBiquadFilter(); post.type = 'lowpass'; post.frequency.value = v.split * 1.6; post.Q.value = 0.6;
    box.connect(pre).connect(sh.input); sh.output.connect(post).connect(wet).connect(out);
  }

  // Band 3: character (growl) above split.
  const [hiA, hiB] = lr4(off, 'highpass', v.split);
  upB.connect(hiA);
  const hiDry = off.createGain(); hiDry.gain.value = driveOn ? 0.75 : 1;
  clean(hiB).connect(hiDry).connect(out);
  if (driveOn) {
    const pre = off.createGain(); pre.gain.value = 1.6;
    const sh = shape(v.growl, v.growlDrive);
    const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 11000; lp.Q.value = 0.6;
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = v.split * 0.8; hp.Q.value = 0.6;
    const wet = off.createGain(); wet.gain.value = v.growlWet;
    hiB.connect(pre).connect(sh.input); sh.output.connect(hp).connect(lp).connect(wet).connect(out);
  }
  return out;
}

export const UNMASK_BLOCK_SEC = 0.02;

/**
 * Lead activity envelope for unmasking: block RMS every 20 ms, normalised to the lead's own loud
 * level (90th percentile), smoothed (fast attack, ~120 ms release), 0..1.
 */
export function leadActivity(buf: AudioBuffer, activeFrames: number, sr: number): Float32Array {
  const blk = Math.max(1, Math.round(UNMASK_BLOCK_SEC * sr));
  const nb = Math.max(1, Math.ceil(Math.min(buf.length, activeFrames) / blk));
  const rms = new Float32Array(nb);
  const chs = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let b = 0; b < nb; b++) {
    let s = 0, n = 0;
    for (const d of chs) for (let i = b * blk; i < Math.min(d.length, (b + 1) * blk); i++) { s += d[i] * d[i]; n++; }
    rms[b] = Math.sqrt(s / Math.max(1, n));
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const ref = Math.max(1e-4, sorted[Math.floor(sorted.length * 0.9)]);
  const out = new Float32Array(nb);
  const rel = Math.exp(-UNMASK_BLOCK_SEC / 0.12);
  let e = 0;
  for (let b = 0; b < nb; b++) {
    const x = Math.min(1, rms[b] / ref);
    const v = x < 0.08 ? 0 : x; // ignore the reverb/delay tail of the lead itself
    e = v > e ? v : e * rel + v * (1 - rel);
    out[b] = e;
  }
  return out;
}

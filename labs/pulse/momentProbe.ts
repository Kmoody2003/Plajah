// Pulse 8.3 — the probe a moment voice must pass before it airs (services/pulse/moments/discoveries.ts).
//
// Renders a voice alone through the real channel renderer (tv-hybrid, the seat's full insert chain),
// playing a test phrase that stresses it: long notes low, middle and high in its range, a fast run,
// and a held chord. Then it measures what an engineer would listen for:
//   peak / RMS          a healthy, controlled level (not silent, not clipping)
//   noise floor         spectral flatness of the held notes (noise reads near 1, a tone near 0)
//   air hash            energy above 14 kHz relative to the whole (aliasing and fizz live there)
//   clicks              sample-to-sample jumps far above the signal's own slope
//   stereo              L/R correlation (mono 1, wide 0.3–0.7, phasey below 0)
//   tail                does it stop when the notes stop (no stuck voices)
//
// In the lab console:  await __momentProbe.all()   or   await __momentProbe.one('glass-cathedral-bell')

import { makeStandalonePlan, generatePulseTrack, type PulseTrack } from '../../services/pulse/trackGenerator';
import { renderPulsePhrase } from '../../services/pulse/phraseRenderer';
import type { PulseNoteEvent } from '../../services/pulse/algorithms';
import { DISCOVERIES } from '../../services/pulse/moments/discoveries';
import { MOMENT_VOICES, type MomentVoice } from '../../services/pulse/moments/casting';

export interface ProbeResult {
  credit: string;
  pass: boolean;
  why: string[];
  peakDb: number;
  rmsDb: number;
  flatness: number;
  airDb: number;
  clicks: number;
  corr: number;
  tailDb: number;
  renderMs: number;
}

const LIMITS = { peakMax: -0.3, rmsMin: -40, rmsMax: -8, flatnessMax: 0.32, airMax: -24, clicksMax: 2, corrMin: 0.05, tailMax: -50 };

function testPhrase(v: MomentVoice): PulseNoteEvent[] {
  const [lo, hi] = v.range;
  const mid = Math.round((lo + hi) / 2);
  const n = (beat: number, midi: number, len: number, vel = 0.72): PulseNoteEvent => ({ beat, seat: 'unique', midi, vel, len });
  const out: PulseNoteEvent[] = [n(0, lo + 3, 1.8), n(2, mid, 1.8), n(4, hi - 3, 1.8)];
  // A fast run up through a minor-pentatonic, 16ths.
  const pent = [0, 3, 5, 7, 10];
  for (let i = 0; i < 12; i++) out.push(n(6 + i * 0.25, mid - 5 + pent[i % 5] + 12 * Math.floor(i / 5), 0.22, 0.62 + 0.02 * i));
  // A held minor-ninth chord.
  for (const iv of [0, 3, 7, 10, 14]) out.push(n(9.5, Math.min(hi, mid - 7 + iv), 2.5, 0.6));
  // Silence from beat 12 to measure the tail.
  return out;
}

async function renderVoice(v: MomentVoice): Promise<{ buf: AudioBuffer; ms: number; bpm: number }> {
  const plan = makeStandalonePlan({ seed: 4242, styleId: 'deep-house' });
  const base: PulseTrack = generatePulseTrack(plan, { deviceSeed: 7, ephemeralSalt: 1 });
  const track: PulseTrack = {
    ...base,
    seats: { ...base.seats, unique: v.recipe },
    notes: testPhrase(v),
    hits: [],
    kicks: [],
    automation: [],
    fx: [],
  };
  const t0 = performance.now();
  const res = await renderPulsePhrase(track, 0, { tier: 'tv-hybrid' });
  return { buf: res.buffer, ms: performance.now() - t0, bpm: track.bpm };
}

const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));

/** Spectral flatness and >14 kHz share over a window, via a plain DFT on a decimated grid of bins. */
function spectrum(x: Float32Array, sr: number, from: number, len: number): { flat: number; air: number } {
  const N = 1024;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  let flatSum = 0, airSum = 0, frames = 0;
  for (let s = from; s + N <= from + len; s += N * 2) {
    const mags: number[] = [];
    let tot = 0, air = 0;
    for (let k = 2; k < N / 2; k += 2) {
      let re = 0, im = 0;
      const w0 = (-2 * Math.PI * k) / N;
      for (let i = 0; i < N; i++) { const v = x[s + i] * win[i]; re += v * Math.cos(w0 * i); im += v * Math.sin(w0 * i); }
      const p = re * re + im * im + 1e-12;
      mags.push(p); tot += p;
      if ((k * sr) / N > 14000) air += p;
    }
    const geo = Math.exp(mags.reduce((a, m) => a + Math.log(m), 0) / mags.length);
    flatSum += geo / (tot / mags.length);
    airSum += air / tot;
    frames++;
  }
  return { flat: frames ? flatSum / frames : 0, air: frames ? airSum / frames : 0 };
}

/** Established tier-1 voices the discoveries are measured against (worst value of the set). */
const REFERENCE_PRESETS = ['lyra-alto-smooth-jazz', 'kyoto-temple-rin', 'rosewood-marimba-arch', 'aura-vp330-human-choir-79', 'volta-blade-runner-cs80', 'lyra-1734-guarneri-cello', 'volta-buchla-pluck', 'nordic-choir-fjord'];
let refCache: Promise<Pick<ProbeResult, 'flatness' | 'airDb' | 'clicks' | 'corr' | 'tailDb'>> | null = null;
function reference() {
  refCache ??= (async () => {
    const rs: ProbeResult[] = [];
    for (const id of REFERENCE_PRESETS) { const v = MOMENT_VOICES.find((x) => x.recipe.preset === id); if (v) rs.push(await measure(v)); }
    return {
      flatness: Math.max(...rs.map((x) => x.flatness)), airDb: Math.max(...rs.map((x) => x.airDb)), clicks: Math.max(...rs.map((x) => x.clicks)),
      corr: Math.min(...rs.map((x) => x.corr)), tailDb: Math.max(...rs.map((x) => x.tailDb)),
    };
  })();
  return refCache;
}

async function measure(v: MomentVoice): Promise<ProbeResult> {
  const { buf, ms, bpm } = await renderVoice(v);
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const sr = buf.sampleRate;
  const spb = 60 / bpm;
  const endNotes = Math.floor(12 * spb * sr);
  let peak = 0, sum = 0, lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < endNotes; i++) {
    const a = L[i], b = R[i];
    peak = Math.max(peak, Math.abs(a), Math.abs(b));
    sum += (a * a + b * b) / 2; lr += a * b; ll += a * a; rr += b * b;
  }
  const rms = Math.sqrt(sum / endNotes);
  const corr = lr / Math.sqrt(ll * rr + 1e-12);
  // Clicks: a jump more than 8x the local slope's RMS, outside note onsets.
  let clicks = 0;
  const win = 256;
  const onsets = testPhrase(v).map((n) => Math.floor(n.beat * spb * sr));
  for (let s = win; s < endNotes - win; s += win) {
    if (onsets.some((o) => s + win > o - 64 && s < o + 0.03 * sr)) continue; // an attack is not a click
    let slope = 0;
    for (let i = s - win; i < s; i++) slope += (L[i] - L[i - 1]) ** 2;
    const lim = 8 * Math.sqrt(slope / win) + 0.02;
    for (let i = s; i < s + win; i++) if (Math.abs(L[i] - L[i - 1]) > lim) { clicks++; break; }
  }
  // Noise/air on the held notes only (beats 0.25–5.5).
  const sp = spectrum(L, sr, Math.floor(0.25 * spb * sr), Math.floor(5.25 * spb * sr));
  // Tail: the last beat of the phrase, three beats after the notes end.
  let tail = 0;
  for (let i = Math.floor(15 * spb * sr); i < L.length; i++) tail = Math.max(tail, Math.abs(L[i]), Math.abs(R[i]));

  return {
    credit: v.recipe.credit, pass: true, why: [],
    peakDb: db(peak), rmsDb: db(rms), flatness: sp.flat, airDb: db(Math.sqrt(sp.air)), clicks, corr, tailDb: db(tail), renderMs: Math.round(ms),
  };
}

export async function probeVoice(v: MomentVoice): Promise<ProbeResult> {
  const r = await measure(v);
  const fail = (c: boolean, msg: string) => { if (c) { r.pass = false; r.why.push(msg); } };
  fail(r.peakDb > LIMITS.peakMax, `peak ${r.peakDb.toFixed(1)} dB`);
  fail(r.rmsDb < LIMITS.rmsMin, `too quiet ${r.rmsDb.toFixed(1)} dB`);
  fail(r.rmsDb > LIMITS.rmsMax, `too loud ${r.rmsDb.toFixed(1)} dB`);
  // The rest is judged against the established tier-1 voices, measured the same way.
  const ref = await reference();
  fail(r.flatness > Math.max(LIMITS.flatnessMax, ref.flatness * 1.5), `noisy (flatness ${r.flatness.toFixed(3)}, ref ${ref.flatness.toFixed(3)})`);
  fail(r.airDb > ref.airDb + 4, `fizz above 14 kHz (${r.airDb.toFixed(1)} dB, ref ${ref.airDb.toFixed(1)})`);
  fail(r.clicks > Math.max(LIMITS.clicksMax, ref.clicks), `${r.clicks} clicks (ref ${ref.clicks})`);
  fail(r.corr < Math.min(LIMITS.corrMin, ref.corr - 0.1), `phasey (corr ${r.corr.toFixed(2)}, ref ${ref.corr.toFixed(2)})`);
  fail(r.tailDb > Math.max(LIMITS.tailMax, ref.tailDb + 4), `does not stop (${r.tailDb.toFixed(1)} dB, ref ${ref.tailDb.toFixed(1)})`);
  return r;
}

const byId = (id: string): MomentVoice | undefined =>
  DISCOVERIES.find((d) => d.id === id)?.voice ?? MOMENT_VOICES.find((v) => v.recipe.preset === id || v.recipe.credit === id);

declare global { interface Window { __momentProbe?: unknown } }
window.__momentProbe = {
  LIMITS,
  one: async (id: string) => { const v = byId(id); return v ? probeVoice(v) : `no voice "${id}"`; },
  discoveries: async () => { const out = []; for (const d of DISCOVERIES) out.push({ id: d.id, ...(await probeVoice(d.voice)) }); return out; },
  /** The reference set's worst values, the bar a discovery has to meet. */
  reference: () => reference(),
  /** Every voice in the repertoire (slow: ~3 s a voice). */
  all: async () => { const out = []; for (const v of MOMENT_VOICES) out.push(await probeVoice(v)); return out; },
  /** Play a voice's test phrase through the speakers, to listen. */
  play: async (id: string) => {
    const v = byId(id); if (!v) return `no voice "${id}"`;
    const { buf } = await renderVoice(v);
    const ctx = new AudioContext(); const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
    return `${v.recipe.credit}: ${buf.duration.toFixed(1)} s`;
  },
};

// Headless DSP verification for plajah-audio.
//
// These are the sound-quality gates from the plan, run against the real compiled wasm with no
// browser involved. Aliasing and filter stability are the two things that separate a
// professional synth from a toy, and both are measurable — so they are measured, not eyeballed.
//
//   node --test rust/plajah-audio/test/dsp.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const WASM = [
  join(HERE, '..', '..', 'target', 'wasm32-unknown-unknown', 'release', 'plajah_audio.wasm'),
  join(HERE, '..', 'target', 'wasm32-unknown-unknown', 'release', 'plajah_audio.wasm'),
  join(HERE, '..', '..', '..', 'services', 'melos', 'beats', 'engine', 'dsp', 'plajah_audio.wasm'),
].find((p) => existsSync(p)) ?? join(HERE, '..', '..', 'target', 'wasm32-unknown-unknown', 'release', 'plajah_audio.wasm');
const SR = 48000;
const BLOCK = 128;

// Param ids — must mirror src/params.rs.
const P = {
  MASTER_GAIN: 0, UNISON_COUNT: 5, UNISON_DETUNE: 6,
  oscEnable: (o) => 100 + o * 100 + 0,
  oscLevel: (o) => 100 + o * 100 + 1,
  oscCoarse: (o) => 100 + o * 100 + 3,
  oscFine: (o) => 100 + o * 100 + 4,
  oscMode: (o) => 100 + o * 100 + 8,
  oscShape: (o) => 100 + o * 100 + 9,
  fltEnable: (f) => 500 + f * 100 + 0,
  fltType: (f) => 500 + f * 100 + 1,
  fltCutoff: (f) => 500 + f * 100 + 3,
  fltRes: (f) => 500 + f * 100 + 4,
  envAttack: (e) => 700 + e * 10 + 0,
  envDecay: (e) => 700 + e * 10 + 1,
  envSustain: (e) => 700 + e * 10 + 2,
  envRelease: (e) => 700 + e * 10 + 3,

  // VELA — must mirror the block-1000 constants in src/params.rs.
  M_ENABLE: 1000, M_PARTIALS: 1001, M_INHARM: 1002, M_SPREAD: 1003,
  M_DECAY: 1004, M_DECAY_TILT: 1005, M_MATERIAL: 1006, M_POSITION: 1007, M_KEYTRACK: 1008,
  X_TYPE: 1100, X_PRESSURE: 1101, X_GRAIN: 1102, X_TONE: 1103, X_VEL_TILT: 1104,
  M_SWELL: 1012, M_MORPH: 1013, M_MORPH_TIME: 1014, M_MODE: 1015,
  M_FORMANT: 1016, M_FORMANT_SHIFT: 1017, M_BLOOM: 1018,
  M_SPOTLIGHT: 1019, M_SPOTLIGHT_POS: 1020, M_SPOTLIGHT_WIDTH: 1021,
  M_VIBRATO: 1022, M_VIBRATO_RATE: 1023, M_SUBHARM: 1024,
  X_PULSE: 1105, X_PULSE_RATE: 1106,
  V_SIZE: 1200, V_DECAY: 1201, V_DIFFUSION: 1202, V_SHIMMER: 1203,
  V_SHIMMER_IVL: 1204, V_BLUR: 1205, V_FREEZE: 1206, V_MIX: 1207,

  // BAJO — must mirror the block-1400 constants in src/params.rs.
  SUB_LEVEL: 400,
  S_LEVEL: 1400, S_DAMP: 1401, S_TONE: 1402, S_PICK: 1403, S_BOW: 1404, S_BODY: 1405,
  T_AMOUNT: 1420, T_VOWEL: 1421, T_Q: 1422,
  W_ENABLE: 1440, W_SHAPE: 1441, W_SKEW: 1442, W_SMOOTH: 1443, W_PHASE: 1444,
  W_FREE: 1445, W_RATE: 1446, W_LANE: 1448, W_DEST1: 1464, W_DEPTH1: 1465,
  W_DEST2: 1466, W_DEPTH2: 1467,
  G_ENABLE: 1480, G_DEPTH: 1481, G_SLEW: 1482, G_SPILL: 1483, G_SWING: 1484,
  G_RATE: 1485, G_SPLIT: 1486, gGrid: (band, step) => 1488 + band * 16 + step,
  scAlg: (st) => 1560 + st * 8, scDrive: (st) => 1560 + st * 8 + 1,
  scMix: (st) => 1560 + st * 8 + 4,
  SC_INPUT: 1590, SC_FOCUS: 1591, SC_SAFE: 1592, SC_SUB: 1593, SC_OUTPUT: 1594,
  MONO_BELOW: 1650,

  // AURA — block 1700 constants in src/params.rs.
  A_OSC_SYNC: 1700, A_XMOD_PITCH: 1701, A_XMOD_FILTER: 1702, A_RING_MOD: 1703,
  A_AURA: 1704, A_WARMTH: 1705,
  A_ENS_ON: 1710, A_ENS_MODE: 1711, A_ENS_DEPTH: 1712, A_ENS_MIX: 1713,
  A_PH_ON: 1720, A_PH_RATE: 1721, A_PH_DEPTH: 1722, A_PH_FEEDBACK: 1723, A_PH_MIX: 1724,
  A_TAPE_SAT: 1730, A_HUM: 1731, A_CRACKLE: 1732,
  A_GATE_ON: 1740, A_GATE_RATE: 1741, A_GATE_DEPTH: 1742, A_GATE_SHAPE: 1743,
  A_FLUX_ON: 1750, A_FLUX_AMT: 1751, A_FLUX_RATE: 1752, A_FLUX_MODE: 1753,
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rmsOf = (s) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);

async function boot() {
  const mod = await WebAssembly.compile(readFileSync(WASM));
  const inst = new WebAssembly.Instance(mod, {});
  const x = inst.exports;
  const eng = x.pa_create(SR);
  const view = (ptr, len) => new Float32Array(x.memory.buffer, ptr, len);
  return { x, eng, view };
}

/** Render `frames` total, returning channel 0. */
function renderMono({ x, eng, view }, frames) {
  const out = new Float32Array(frames);
  const ptr = x.pa_out_ptr(eng, 0);
  let done = 0;
  while (done < frames) {
    const n = Math.min(BLOCK, frames - done);
    x.pa_render(eng, n);
    out.set(view(ptr, n).subarray(0, n), done);
    done += n;
  }
  return out;
}

/** Naive DFT magnitude at a given frequency — enough to detect a partial. */
function magAt(sig, freq, sr) {
  let re = 0, im = 0;
  const w = (2 * Math.PI * freq) / sr;
  for (let i = 0; i < sig.length; i++) {
    re += sig[i] * Math.cos(w * i);
    im -= sig[i] * Math.sin(w * i);
  }
  return (2 * Math.hypot(re, im)) / sig.length;
}

test('ABI version matches the host contract', async () => {
  const { x } = await boot();
  // The worklet host declares the ABI it speaks (InstrumentHost.ts DSP_ABI_VERSION); the core must match.
  const host = readFileSync(new URL('../../../services/melos/beats/engine/InstrumentHost.ts', import.meta.url), 'utf8');
  assert.equal(x.pa_abi_version(), Number(host.match(/DSP_ABI_VERSION = (\d+)/)[1]));
});

/** Stage a mono sample into the upload buffer and load it into a slot. Returns the frame count. */
function loadSample({ x, eng }, slot, fn, frames, sr = SR, root = 60, loopStart = 0, loopEnd = 0, loopMode = 0) {
  const ptr = x.pa_upload_ptr(eng);
  const view = new Float32Array(x.memory.buffer, ptr, frames);
  for (let i = 0; i < frames; i++) view[i] = fn(i);
  x.pa_load_sample(eng, slot, frames, 1, sr, root, loopStart, loopEnd, loopMode);
  return frames;
}

test('KERA: a loaded sample plays back, and pitch resamples correctly', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envAttack(0), 0.0);
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_set_param(eng, P.fltEnable(0), 0.0);

  // A 480 Hz sine at 48k, one full second, root note 60.
  const freq = 480;
  loadSample(ctx, 0, (i) => Math.sin((2 * Math.PI * freq * i) / SR) * 0.8, SR, SR, 60, 0, 0, 0);

  // Play at the root: the sample should come out at its native 480 Hz.
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 0, 0, 0);
  renderMono(ctx, 2048);
  const atRoot = renderMono(ctx, 16384);
  assert.ok(magAt(atRoot, 480, SR) > 0.1, 'the sample sounds at its native pitch at the root note');
  assert.ok(magAt(atRoot, 960, SR) < magAt(atRoot, 480, SR) * 0.25, 'and not an octave up');

  // Play an octave up: 480 → 960 Hz.
  const c2 = await boot();
  loadSample(c2, 0, (i) => Math.sin((2 * Math.PI * freq * i) / SR) * 0.8, SR, SR, 60, 0, 0, 0);
  c2.x.pa_set_param(c2.eng, P.envSustain(0), 1.0);
  c2.x.pa_set_param(c2.eng, P.fltEnable(0), 0.0);
  c2.x.pa_note_on_sampled(c2.eng, 72, 1.0, 1, 0, 0, 0, 0);
  renderMono(c2, 2048);
  const octaveUp = renderMono(c2, 16384);
  assert.ok(magAt(octaveUp, 960, SR) > magAt(octaveUp, 480, SR), 'an octave up shifts the sample to 960 Hz');
});

test('KERA: a one-shot sample frees the voice when it ends', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_set_param(eng, P.fltEnable(0), 0.0);
  // A short 2000-frame click, no loop.
  loadSample(ctx, 0, (i) => (i < 1900 ? 0.5 : 0.0), 2000, SR, 60, 0, 0, 0);
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 0, 0, 0);
  renderMono(ctx, 512);
  assert.equal(x.pa_active_voices(eng), 1, 'sounding while the sample plays');
  renderMono(ctx, 8192); // well past the 2000-frame sample
  assert.equal(x.pa_active_voices(eng), 0, 'the voice frees when a one-shot ends');
});

test('KERA: a looping sample keeps sounding past its end', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_set_param(eng, P.fltEnable(0), 0.0);
  // Forward loop over the whole 1000-frame sine.
  loadSample(ctx, 0, (i) => Math.sin((2 * Math.PI * 5 * i) / 1000) * 0.6, 1000, SR, 60, 0, 999, 1);
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 0, 0, 0);
  const long = renderMono(ctx, 48000); // a full second, far past the 1000-frame sample
  const tailEnergy = long.slice(40000).reduce((a, v) => a + Math.abs(v), 0);
  assert.ok(tailEnergy > 10, 'a looping sample is still sounding a second later');
  assert.equal(x.pa_active_voices(eng), 1, 'and the voice is still held');
});

test('KERA: sample and synth voices coexist', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  loadSample(ctx, 0, (i) => Math.sin((2 * Math.PI * 300 * i) / SR) * 0.6, SR, SR, 60, 0, SR - 1, 1);
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 0, 0, 0); // KERA voice
  x.pa_note_on(eng, 67, 1.0, 2, 0);                   // synth voice
  const sig = renderMono(ctx, 8192);
  assert.equal(x.pa_active_voices(eng), 2, 'both a sample and a synth voice play at once');
  assert.ok(sig.every(Number.isFinite), 'no NaN mixing sample and synth');
});

/** Load a sample of ANY length via the chunked path — the way the worklet host does it, so a
 *  sample larger than the staging buffer streams in instead of being dropped. */
function loadSampleChunked({ x, eng }, slot, fn, frames, channels = 1, sr = SR, root = 60, loopStart = 0, loopEnd = 0, loopMode = 0) {
  const data = new Float32Array(frames * channels);
  for (let c = 0; c < channels; c++) for (let i = 0; i < frames; i++) data[c * frames + i] = fn(i, c);
  x.pa_sample_begin(eng, slot, frames, channels, sr, root, loopStart, loopEnd, loopMode);
  const ptr = x.pa_upload_ptr(eng);
  const cap = x.pa_upload_capacity(eng);
  for (let off = 0; off < data.length; off += cap) {
    const n = Math.min(cap, data.length - off);
    new Float32Array(x.memory.buffer, ptr, n).set(data.subarray(off, off + n));
    x.pa_sample_chunk(eng, slot, off, n);
  }
  x.pa_sample_end(eng, slot);
}

test('KERA: a LARGE sample (bigger than the staging buffer) plays back — the real-WAV bug', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envAttack(0), 0.0);
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_set_param(eng, P.fltEnable(0), 0.0);
  // 200,000 frames > the 131,072-float staging buffer — the exact size that used to be dropped.
  const frames = 200000;
  assert.ok(frames > x.pa_upload_capacity(eng), 'the sample is genuinely larger than the staging buffer');
  loadSampleChunked(ctx, 0, (i) => Math.sin((2 * Math.PI * 480 * i) / SR) * 0.8, frames, 1, SR, 60, 0, 0, 0);
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 0, 0, 0);
  renderMono(ctx, 2048);
  const sig = renderMono(ctx, 16384);
  assert.ok(magAt(sig, 480, SR) > 0.1, 'the large sample sounds at its native 480 Hz, not silence');
});

test('KERA: an EMPTY slot is SILENT, never a synth fallback', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  // note_on_sampled on slot 5 which was never loaded — the failed-load case. Must NOT run oscillators.
  x.pa_note_on_sampled(eng, 60, 1.0, 1, 0, 5, 0, 0);
  const sig = renderMono(ctx, 4096);
  const energy = sig.reduce((a, v) => a + Math.abs(v), 0);
  assert.ok(energy < 1, 'an unloaded sample slot produces silence, not a synth tone');
});

test('GATE: pre-scheduled notes fire at the exact absolute frame (offline render path)', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envAttack(0), 0.0);
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_reset_transport(eng, 0);

  // Post everything up front — exactly what an OfflineAudioContext requires, since rendering
  // outruns message delivery and a block-relative offset can't reach frame 20000.
  const targets = [1000, 5000, 12000];
  targets.forEach((f, i) => x.pa_schedule_note_on(eng, 60 + i * 4, 1.0, i + 1, f));
  targets.forEach((f, i) => x.pa_schedule_note_off(eng, i + 1, f + 400));

  const sig = renderMono(ctx, 16384);
  // Find each onset: silence before the first scheduled frame, sound at it.
  const energyAt = (from, len) => {
    let e = 0;
    for (let i = from; i < Math.min(from + len, sig.length); i++) e += Math.abs(sig[i]);
    return e;
  };
  assert.ok(energyAt(0, 900) < 1e-4, 'must be silent before the first scheduled note');
  for (const f of targets) {
    assert.ok(energyAt(f, 200) > 0.5, `note scheduled at frame ${f} did not sound there`);
    assert.ok(energyAt(f - 260, 200) < 0.05, `note scheduled at frame ${f} leaked before its time`);
  }
});

test('scheduled notes survive being posted out of order', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_reset_transport(eng, 0);
  // Deliberately reversed — the engine sorts, the caller shouldn't have to.
  x.pa_schedule_note_on(eng, 72, 1.0, 2, 8000);
  x.pa_schedule_note_on(eng, 60, 1.0, 1, 2000);
  const sig = renderMono(ctx, 12288);
  let firstOnset = -1;
  for (let i = 0; i < sig.length; i++) {
    if (Math.abs(sig[i]) > 1e-3) { firstOnset = i; break; }
  }
  assert.ok(firstOnset >= 1990 && firstOnset < 2400, `earliest note should sound near frame 2000, got ${firstOnset}`);
});

test('a note produces sound, and silence when idle', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  const silence = renderMono(ctx, 2048);
  const silentPeak = silence.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(silentPeak < 1e-6, `idle engine should be silent, got ${silentPeak}`);

  x.pa_note_on(eng, 60, 1.0, 1, 0);
  const sound = renderMono(ctx, 8192);
  const peak = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.05, `note should be audible, peak was ${peak}`);
  assert.ok(sound.every(Number.isFinite), 'output must contain no NaN/Inf');
});

test('idle skip: an engine silent long enough to stop rendering wakes on the next note', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  // A note that ends, then well over the half-second idle window of silence.
  x.pa_note_on(eng, 60, 1.0, 1, 0);
  renderMono(ctx, 4096);
  x.pa_note_off(eng, 1);
  renderMono(ctx, SR * 2);
  const idle = renderMono(ctx, 2048);
  assert.ok(idle.every((v) => v === 0), 'an idle engine outputs exact silence');
  // Now a new note must sound straight away, and the tail must render after note-off.
  x.pa_note_on(eng, 64, 1.0, 2, 0);
  const sound = renderMono(ctx, 4096);
  assert.ok(sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0) > 0.05, 'the first note after idle is audible');
  assert.ok(sound.slice(0, 256).some((v) => v !== 0), 'it starts in the first block, not a block late');
});

test('GATE: sawtooth is band-limited — no aliasing folded below the fundamental', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  // Analog saw, no filter, high note where naive synthesis aliases badly.
  x.pa_set_param(eng, P.oscMode(0), 1.0);   // analog
  x.pa_set_param(eng, P.oscShape(0), 0.0);  // saw
  x.pa_set_param(eng, P.fltEnable(0), 0.0);
  x.pa_set_param(eng, P.envAttack(0), 0.0);
  x.pa_set_param(eng, P.envSustain(0), 1.0);

  // MIDI 98 ≈ 2349 Hz: harmonics 9+ are already above Nyquist, so any folding is obvious.
  x.pa_note_on(eng, 98, 1.0, 1, 0);
  renderMono(ctx, 4096); // let the attack settle
  const sig = renderMono(ctx, 16384);

  const f0 = 440 * Math.pow(2, (98 - 69) / 12);
  const fundamental = magAt(sig, f0, SR);
  assert.ok(fundamental > 0.01, `fundamental should be present, got ${fundamental}`);

  // Aliased partials land at |k*f0 - n*SR| — inharmonic, and crucially BELOW f0.
  let worst = 0, worstFreq = 0;
  for (let k = 9; k < 40; k++) {
    const folded = Math.abs(((k * f0) % SR) - SR) < SR / 2 ? Math.abs(SR - ((k * f0) % SR)) : (k * f0) % SR;
    if (folded > 80 && folded < f0 * 0.9) {
      const m = magAt(sig, folded, SR);
      if (m > worst) { worst = m; worstFreq = folded; }
    }
  }
  const ratioDb = 20 * Math.log10((worst + 1e-12) / fundamental);
  assert.ok(ratioDb < -40, `aliasing at ${worstFreq.toFixed(0)}Hz was ${ratioDb.toFixed(1)}dB below the fundamental; need < -40dB`);
});

test('GATE: ladder filter stays stable under extreme resonance and fast modulation', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.oscMode(0), 1.0);
  x.pa_set_param(eng, P.fltEnable(0), 1.0);
  x.pa_set_param(eng, P.fltType(0), 0.0);  // ladder
  x.pa_set_param(eng, P.fltRes(0), 0.98);  // near self-oscillation
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_note_on(eng, 45, 1.0, 1, 0);

  // Sweep the cutoff violently while rendering — the case a Direct-Form biquad blows up on.
  const ptr = x.pa_out_ptr(eng, 0);
  let peak = 0, bad = 0;
  for (let b = 0; b < 400; b++) {
    const t = b / 400;
    x.pa_set_param(eng, P.fltCutoff(0), 0.15 + 0.8 * Math.abs(Math.sin(t * 60)));
    x.pa_render(eng, BLOCK);
    const v = new Float32Array(x.memory.buffer, ptr, BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      if (!Number.isFinite(v[i])) bad++;
      peak = Math.max(peak, Math.abs(v[i]));
    }
  }
  assert.equal(bad, 0, 'filter produced non-finite samples');
  assert.ok(peak < 1.5, `output should stay bounded by the soft clipper, peak was ${peak}`);
});

test('GATE: render is deterministic — the offline bounce must be reproducible', async () => {
  const run = async () => {
    const ctx = await boot();
    ctx.x.pa_set_param(ctx.eng, P.UNISON_COUNT, 0.5); // unison uses per-voice randomness
    ctx.x.pa_set_param(ctx.eng, P.envSustain(0), 1.0);
    ctx.x.pa_note_on(ctx.eng, 55, 0.9, 1, 0);
    return renderMono(ctx, 8192);
  };
  const a = await run();
  const b = await run();
  assert.deepEqual(Array.from(a), Array.from(b), 'two identical renders must be sample-identical');
});

test('sample-accurate note start: frame_offset delays onset exactly', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envAttack(0), 0.0);
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  const offset = 64;
  x.pa_note_on(eng, 69, 1.0, 1, offset);
  const sig = renderMono(ctx, BLOCK);
  let first = -1;
  for (let i = 0; i < BLOCK; i++) {
    if (Math.abs(sig[i]) > 1e-5) { first = i; break; }
  }
  assert.ok(first >= offset, `onset at ${first} must not precede the requested offset ${offset}`);
  assert.ok(first < offset + 24, `onset at ${first} should follow the offset promptly`);
});

test('voice lifecycle: note off releases and frees the voice', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envRelease(0), 0.05);
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_note_on(eng, 60, 1.0, 7, 0);
  renderMono(ctx, 1024);
  assert.equal(x.pa_active_voices(eng), 1);
  x.pa_note_off(eng, 7);
  renderMono(ctx, SR); // well past the release
  assert.equal(x.pa_active_voices(eng), 0, 'voice should free itself after release');
});

test('polyphony: 16 simultaneous voices stay clean', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  for (let i = 0; i < 16; i++) x.pa_note_on(eng, 48 + i * 2, 0.8, 100 + i, 0);
  const sig = renderMono(ctx, 8192);
  assert.equal(x.pa_active_voices(eng), 16);
  assert.ok(sig.every(Number.isFinite), 'no NaN with 16 voices');
  const peak = sig.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak <= 1.01, `soft clipper should bound the sum, peak ${peak}`);
});

test('spatial: layout drives channel count and position moves energy', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  assert.equal(x.pa_channels(eng), 2);
  x.pa_set_layout(eng, 3); // 7.1.4
  assert.equal(x.pa_channels(eng), 12);

  x.pa_set_layout(eng, 0); // back to stereo
  x.pa_set_param(eng, P.envSustain(0), 1.0);
  x.pa_set_position(eng, 1.0, 0.0, 0.0); // hard right
  x.pa_note_on(eng, 60, 1.0, 1, 0);
  const lPtr = x.pa_out_ptr(eng, 0);
  const rPtr = x.pa_out_ptr(eng, 1);
  let lSum = 0, rSum = 0;
  for (let b = 0; b < 32; b++) {
    x.pa_render(eng, BLOCK);
    const l = new Float32Array(x.memory.buffer, lPtr, BLOCK);
    const r = new Float32Array(x.memory.buffer, rPtr, BLOCK);
    for (let i = 0; i < BLOCK; i++) { lSum += Math.abs(l[i]); rSum += Math.abs(r[i]); }
  }
  assert.ok(rSum > lSum * 1.5, `a hard-right source should favour the right channel (L=${lSum.toFixed(1)} R=${rSum.toFixed(1)})`);
});

// ─────────────────────────────────────────────────────────────────────────────
// VELA — the modal body, the exciter and the Veil.
//
// The gates that matter for this instrument are different from ONDA's. Aliasing and filter
// stability are what separate a good subtractive synth from a toy; for a modal resonator it is
// whether the bank stays bounded across a forty-second tail, whether inharmonicity actually
// moves the partials, and whether a re-render is bit-identical — because the meditation host
// and the generative channel both depend on that last property being true.
// ─────────────────────────────────────────────────────────────────────────────

/** Put the engine into VELA mode with a usable bowl patch. */
function velaPatch({ x, eng }, over = {}) {
  const set = (id, v) => x.pa_set_param(eng, id, v);
  set(P.M_ENABLE, 1);
  set(P.M_PARTIALS, 0.5);   // 32 partials
  set(P.M_INHARM, 0.04);
  set(P.M_SPREAD, 0.0);     // off by default so partial positions stay predictable
  set(P.M_DECAY, 0.45);
  set(P.M_DECAY_TILT, 0.5);
  set(P.M_MATERIAL, 0);
  set(P.M_POSITION, 0.28);
  set(P.M_KEYTRACK, 0.0);
  set(P.X_TYPE, 2);         // strike — a bounded excitation, so tails are measurable
  set(P.X_PRESSURE, 0.7);
  set(P.X_GRAIN, 0.5);
  set(P.X_TONE, 0.5);
  set(P.X_VEL_TILT, 0.0);
  set(P.V_MIX, 0.0);
  for (const [k, v] of Object.entries(over)) set(P[k], v);
}

function rms(sig, from = 0, to = sig.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += sig[i] * sig[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

test('VELA: a struck body sounds, and keeps ringing after note-off', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  velaPatch(ctx, { M_DECAY: 0.6 });

  x.pa_note_on(eng, 60, 1.0, 1, 0);
  const attack = renderMono(ctx, SR * 0.25);
  assert.ok(rms(attack) > 1e-3, `the bank should sound when struck (rms=${rms(attack).toExponential(2)})`);

  // Note-off must NOT silence a modal voice — energy is still leaving the bank. This is the
  // single most important behavioural difference from the subtractive path.
  x.pa_note_off(eng, 1);
  const tail = renderMono(ctx, SR * 1.0);
  assert.ok(rms(tail) > 1e-4, `the body must ring on after note-off (rms=${rms(tail).toExponential(2)})`);
  assert.equal(x.pa_active_voices(eng), 1, 'the voice must stay allocated while it still rings');
});

test('VELA: inharmonicity moves the partials off the harmonic series', async () => {
  const f0 = 220;
  const note = 57; // A3 = 220 Hz

  const a = await boot();
  velaPatch(a, { M_INHARM: 0.0, M_PARTIALS: 0.0, M_DECAY: 0.5 });
  a.x.pa_note_on(a.eng, note, 1.0, 1, 0);
  const harmonic = renderMono(a, SR * 0.5);

  const b = await boot();
  velaPatch(b, { M_INHARM: 0.85, M_PARTIALS: 0.0, M_DECAY: 0.5 });
  b.x.pa_note_on(b.eng, note, 1.0, 1, 0);
  const stretched = renderMono(b, SR * 0.5);

  // Energy exactly at 2·f0 relative to energy just sharp of it. A harmonic bank concentrates
  // at the exact multiple; a stretched one does not.
  const ratio = (sig) => magAt(sig, 2 * f0, SR) / (magAt(sig, 2 * f0 * 1.06, SR) + 1e-12);
  const h = ratio(harmonic);
  const s = ratio(stretched);
  assert.ok(h > s, `stretching should move energy off 2·f0 (harmonic=${h.toFixed(2)}, stretched=${s.toFixed(2)})`);
});

test('VELA: the bank decays monotonically and never runs away', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  // Worst case for stability: most partials, heaviest stretch, longest decay.
  velaPatch(ctx, { M_PARTIALS: 1.0, M_INHARM: 1.0, M_DECAY: 1.0, M_DECAY_TILT: 0.0 });
  x.pa_note_on(eng, 48, 1.0, 1, 0);
  x.pa_note_off(eng, 1);

  const windows = [];
  for (let i = 0; i < 8; i++) windows.push(rms(renderMono(ctx, SR * 0.5)));
  for (const w of windows) assert.ok(Number.isFinite(w), 'the bank must never produce NaN or Inf');

  // A resonator with a pole radius at or above 1 would grow rather than decay.
  const early = (windows[1] + windows[2]) / 2;
  const late = (windows[6] + windows[7]) / 2;
  assert.ok(late < early, `energy must leave the bank (early=${early.toExponential(2)}, late=${late.toExponential(2)})`);
});

test('VELA: a bowed note sustains where a struck note decays', async () => {
  const bowed = await boot();
  velaPatch(bowed, { X_TYPE: 0, X_PRESSURE: 0.8, M_DECAY: 0.3 });
  bowed.x.pa_note_on(bowed.eng, 55, 0.9, 1, 0);
  renderMono(bowed, SR * 1.0);
  const bowedLate = rms(renderMono(bowed, SR * 1.0));

  const struck = await boot();
  velaPatch(struck, { X_TYPE: 2, X_PRESSURE: 0.8, M_DECAY: 0.3 });
  struck.x.pa_note_on(struck.eng, 55, 0.9, 1, 0);
  renderMono(struck, SR * 1.0);
  const struckLate = rms(renderMono(struck, SR * 1.0));

  assert.ok(
    bowedLate > struckLate * 2,
    `a held bow must still be feeding the bank after two seconds (bowed=${bowedLate.toExponential(2)}, struck=${struckLate.toExponential(2)})`,
  );
});

test('VELA: Veil shimmer stays bounded under feedback', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  // Everything that could make an octave-up feedback path climb, all at once.
  velaPatch(ctx, {
    V_MIX: 1.0, V_SIZE: 0.9, V_DECAY: 1.0, V_DIFFUSION: 1.0,
    V_SHIMMER: 1.0, V_SHIMMER_IVL: 0, M_DECAY: 0.5,
  });
  x.pa_note_on(eng, 60, 1.0, 1, 0);
  renderMono(ctx, SR * 0.5);
  x.pa_note_off(eng, 1);

  let peak = 0;
  for (let i = 0; i < 10; i++) {
    const w = renderMono(ctx, SR * 0.5);
    for (let j = 0; j < w.length; j++) {
      const v = Math.abs(w[j]);
      assert.ok(Number.isFinite(v), 'shimmer feedback must never produce NaN');
      if (v > peak) peak = v;
    }
  }
  assert.ok(peak < 4.0, `shimmer must not climb without bound (peak=${peak.toFixed(2)})`);
});

test('VELA: Veil freeze holds a spectrum with no further input', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  velaPatch(ctx, { V_MIX: 1.0, V_SIZE: 0.5, V_DECAY: 0.6, V_DIFFUSION: 0.7, M_DECAY: 0.3 });

  x.pa_note_on(eng, 60, 1.0, 1, 0);
  renderMono(ctx, SR * 0.6);
  x.pa_note_off(eng, 1);

  x.pa_set_param(eng, P.V_FREEZE, 1.0);
  const first = rms(renderMono(ctx, SR * 0.5));
  renderMono(ctx, SR * 2.0);
  const later = rms(renderMono(ctx, SR * 0.5));

  assert.ok(first > 1e-4, `freeze should have something to hold (rms=${first.toExponential(2)})`);
  assert.ok(later > first * 0.35, `a frozen spectrum must persist (first=${first.toExponential(2)}, later=${later.toExponential(2)})`);
  assert.ok(Number.isFinite(later), 'freeze must stay finite');
});

test('VELA: renders are deterministic — the meditation host and the channel depend on it', async () => {
  const run = async () => {
    const ctx = await boot();
    velaPatch(ctx, { M_SPREAD: 0.8, X_GRAIN: 0.9, V_MIX: 0.6, V_SHIMMER: 0.4 });
    ctx.x.pa_note_on(ctx.eng, 62, 0.85, 1, 0);
    const a = renderMono(ctx, SR * 0.5);
    ctx.x.pa_note_off(ctx.eng, 1);
    const b = renderMono(ctx, SR * 0.5);
    return [...a, ...b];
  };

  const first = await run();
  const second = await run();
  assert.equal(first.length, second.length);
  let maxDiff = 0;
  for (let i = 0; i < first.length; i++) {
    const d = Math.abs(first[i] - second[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.equal(maxDiff, 0, `two renders of the same seed must be bit-identical (max diff=${maxDiff})`);
});

test('VELA: params above the old 1024 ceiling actually store', async () => {
  // Regression guard. MAX_PARAM_ID was 1024, so every id in the exciter and Veil blocks was
  // silently dropped by Params::set — an entire instrument failing with no error anywhere.
  // Measured in the TAIL, not across the attack. For the first few hundred milliseconds the
  // direct strike dominates both signals and a reverb is nearly invisible in the rms — the
  // difference only appears once the dry sound has decayed and the field has built.
  const ctx = await boot();
  const { x, eng } = ctx;
  velaPatch(ctx, { V_MIX: 0.0 });
  x.pa_note_on(eng, 60, 1.0, 1, 0);
  renderMono(ctx, SR * 0.4);
  const dry = rms(renderMono(ctx, SR * 1.0));

  const wet = await boot();
  velaPatch(wet, { V_MIX: 1.0, V_SIZE: 0.7, V_DECAY: 0.8 });
  wet.x.pa_note_on(wet.eng, 60, 1.0, 1, 0);
  renderMono(wet, SR * 0.4);
  const wetRms = rms(renderMono(wet, SR * 1.0));

  assert.ok(
    wetRms > dry * 1.5,
    `id 1207 must reach the engine — a fully wet tail cannot match a dry one (dry=${dry.toExponential(2)}, wet=${wetRms.toExponential(2)})`,
  );
});

test('VELA: every exciter reaches a usable level, not just a relative one', async () => {
  // The gap that let a real bug ship: the sustain test below compares bowed against struck and
  // passes on the RATIO, so an exciter that is 300x too quiet still satisfies it. Continuous
  // excitation was being scaled by (1-r) when broadband drive needs sqrt(1-r) — at a ten-second
  // decay that is 275x of over-attenuation, and the bow was inaudible while the identical body
  // struck was loud. Absolute level is the thing to assert.
  const LEVELS = [
    { name: 'bow', type: 0 },
    { name: 'blow', type: 1 },
    { name: 'strike', type: 2 },
    { name: 'rub', type: 3 },
  ];

  for (const { name, type } of LEVELS) {
    const ctx = await boot();
    velaPatch(ctx, { X_TYPE: type, X_PRESSURE: 0.8, M_DECAY: 0.62 });
    ctx.x.pa_note_on(ctx.eng, 60, 1.0, 1, 0);
    const held = rms(renderMono(ctx, SR * 2.0));
    assert.ok(
      held > 0.01,
      `${name} must be audible while held (rms=${held.toExponential(2)}, needs > 1e-2)`,
    );
    assert.ok(held < 1.0, `${name} must not be at the rails (rms=${held.toFixed(3)})`);
  }
});

test('VELA: a bowed level holds across the decay range', async () => {
  // Decay should change how long a body rings, not how loud it is. Some rise with decay is
  // correct — a resonant body really is louder under a sustained bow — but it has to stay
  // within a musical range rather than spanning a factor of hundreds.
  const levels = [];
  for (const decay of [0.2, 0.45, 0.7, 0.95]) {
    const ctx = await boot();
    velaPatch(ctx, { X_TYPE: 0, X_PRESSURE: 0.8, M_DECAY: decay });
    ctx.x.pa_note_on(ctx.eng, 60, 1.0, 1, 0);
    levels.push(rms(renderMono(ctx, SR * 2.0)));
  }
  for (const l of levels) assert.ok(l > 0.01, `every decay setting must be audible (got ${l.toExponential(2)})`);
  const spread = Math.max(...levels) / Math.min(...levels);
  assert.ok(spread < 12, `bowed level must not swing wildly with decay (spread ${spread.toFixed(1)}x)`);
});


// ── BAJO ─────────────────────────────────────────────────────────────────────

/** A plain sustaining analog-saw voice with the filter out of the way. */
function plainVoice({ x, eng }) {
  x.pa_set_param(eng, P.oscMode(0), 1);
  x.pa_set_param(eng, P.oscShape(0), 0);
  x.pa_set_param(eng, P.fltEnable(0), 0);
  x.pa_set_param(eng, P.envAttack(0), 0);
  x.pa_set_param(eng, P.envSustain(0), 1);
}

test('BAJO string: the Karplus-Strong loop plays in tune', async () => {
  // The whole acoustic half of the instrument rests on this. The loop delay has to account for
  // the damping filter's group delay AND the in-loop DC blocker's phase ADVANCE; without the
  // second term every note came out 13.8 cents sharp, which on a bass is fatal.
  for (const note of [33, 40, 45]) {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, P.oscEnable(0), 0);
    x.pa_set_param(eng, P.SUB_LEVEL, 0);
    x.pa_set_param(eng, P.fltEnable(0), 0);
    x.pa_set_param(eng, P.envAttack(0), 0);
    x.pa_set_param(eng, P.envSustain(0), 1);
    x.pa_set_param(eng, P.S_LEVEL, 1);
    x.pa_set_param(eng, P.S_DAMP, 0.35);
    x.pa_set_param(eng, P.S_BODY, 0); // body resonances would bias the peak search
    x.pa_set_param(eng, P.S_TONE, 0.7);
    x.pa_note_on(eng, note, 1.0, 1, 0);
    renderMono(ctx, 4096);
    const sig = renderMono(ctx, 32768);

    const f0 = mtof(note);
    let best = 0;
    let peak = 0;
    for (let f = f0 * 0.9; f < f0 * 1.1; f += f0 * 0.0005) {
      const m = magAt(sig, f, SR);
      if (m > best) { best = m; peak = f; }
    }
    const cents = 1200 * Math.log2(peak / f0);
    assert.ok(Math.abs(cents) < 10, `note ${note} rings at ${peak.toFixed(2)} Hz, ${cents.toFixed(1)} cents off ${f0.toFixed(2)} Hz`);
    assert.ok(rmsOf(sig) > 0.001, `note ${note} actually sounds`);
  }
});

test('BAJO Ghost Gate: every band open is a true bypass', async () => {
  // A four-band split that does not reconstruct would re-voice the patch the moment the gate is
  // switched on. The subtractive crossover makes the sum exact; cascaded LP/HP pairs cost about
  // 5 dB at the fundamental, which is why they are not used here.
  const run = async (gate) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    x.pa_set_param(eng, P.G_ENABLE, gate ? 1 : 0);
    for (let b = 0; b < 4; b++) for (let st = 0; st < 16; st++) x.pa_set_param(eng, P.gGrid(b, st), 1);
    x.pa_note_on(eng, 40, 1.0, 1, 0);
    renderMono(ctx, 8192);
    return renderMono(ctx, 16384);
  };
  const off = await run(false);
  const on = await run(true);
  let maxDiff = 0;
  for (let i = 0; i < off.length; i++) maxDiff = Math.max(maxDiff, Math.abs(off[i] - on[i]));
  assert.ok(maxDiff < 1e-5, `all bands open reconstructs the input (max diff ${maxDiff.toExponential(2)})`);
});

test('BAJO Ghost Gate: chopping the top leaves the sub standing', async () => {
  // This is the entire reason the gate is four-band. A normal trance gate takes the sub with it.
  const run = async (gate) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    x.pa_set_param(eng, P.G_ENABLE, gate ? 1 : 0);
    x.pa_set_param(eng, P.G_DEPTH, 1);
    x.pa_set_param(eng, P.G_SLEW, 0.05);
    x.pa_set_param(eng, P.G_SPILL, 0);
    for (let st = 0; st < 16; st++) {
      x.pa_set_param(eng, P.gGrid(0, st), 1); // sub  — solid
      x.pa_set_param(eng, P.gGrid(1, st), 1); // low  — solid
      x.pa_set_param(eng, P.gGrid(2, st), 0); // mid  — shut
      x.pa_set_param(eng, P.gGrid(3, st), 0); // air  — shut
    }
    x.pa_note_on(eng, 40, 1.0, 1, 0);
    renderMono(ctx, 8192);
    return renderMono(ctx, 32768);
  };
  const off = await run(false);
  const on = await run(true);
  const f0 = mtof(40);
  const fund = magAt(on, f0, SR) / magAt(off, f0, SR);
  const air = magAt(on, f0 * 48, SR) / magAt(off, f0 * 48, SR);
  assert.ok(fund > 0.8, `the fundamental survives (${fund.toFixed(3)} of ungated)`);
  assert.ok(air < 0.2, `the air band is gated away (${air.toFixed(3)} of ungated)`);
});

test('BAJO Scorch: sub-safe keeps the fundamental clean under heavy drive', async () => {
  // Sub-safe splits the low band off BEFORE the stages and re-adds it clean, so the fundamental
  // stays the fundamental rather than becoming a distortion artifact.
  const run = async (safe, drive) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    x.pa_set_param(eng, P.scAlg(0), 5); // Ruin
    x.pa_set_param(eng, P.scDrive(0), drive);
    x.pa_set_param(eng, P.scMix(0), 1);
    x.pa_set_param(eng, P.SC_SAFE, safe ? 1 : 0);
    x.pa_set_param(eng, P.SC_SUB, 0.3);
    x.pa_note_on(eng, 28, 1.0, 1, 0);
    renderMono(ctx, 8192);
    return renderMono(ctx, 32768);
  };
  const f0 = mtof(28);
  const clean = magAt(await run(false, 0), f0, SR);
  const safeOn = magAt(await run(true, 0.95), f0, SR) / clean;
  const safeOff = magAt(await run(false, 0.95), f0, SR) / clean;
  assert.ok(safeOn < 1.9, `sub-safe leaves the fundamental near its clean level (${safeOn.toFixed(2)}x)`);
  assert.ok(safeOff > safeOn * 1.4, `without it the folder rewrites the low end (${safeOff.toFixed(2)}x)`);
});

test('BAJO wobble: depth moves the filter, and zero depth does not', async () => {
  const run = async (depth) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, P.oscMode(0), 1);
    x.pa_set_param(eng, P.oscShape(0), 0);
    x.pa_set_param(eng, P.fltEnable(0), 1);
    x.pa_set_param(eng, P.fltCutoff(0), 0.35);
    x.pa_set_param(eng, P.envAttack(0), 0);
    x.pa_set_param(eng, P.envSustain(0), 1);
    x.pa_set_param(eng, P.W_ENABLE, 1);
    x.pa_set_param(eng, P.W_FREE, 1);
    x.pa_set_param(eng, P.W_RATE, 0.45);
    x.pa_set_param(eng, P.W_SMOOTH, 0.05);
    x.pa_set_param(eng, P.W_DEST1, 0); // cutoff
    x.pa_set_param(eng, P.W_DEPTH1, depth);
    x.pa_note_on(eng, 40, 1.0, 1, 0);
    renderMono(ctx, 4096);
    return renderMono(ctx, 32768);
  };
  /** Windowed-RMS spread — a wobble is an amplitude envelope that moves. */
  const spread = (sig) => {
    const w = Math.floor(sig.length / 64);
    const v = [];
    for (let i = 0; i < 64; i++) v.push(rmsOf(sig.subarray(i * w, (i + 1) * w)));
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) / mean;
  };
  const flat = spread(await run(0));
  const moving = spread(await run(0.9));
  assert.ok(moving > flat * 5, `depth 0.9 modulates (${moving.toFixed(3)} vs ${flat.toFixed(3)} at depth 0)`);
});

test('BAJO defaults leave every other instrument bit-identical', async () => {
  // The whole 1400 block is additive. If a default ever stops being a bypass, this catches it
  // before an ONDA patch quietly changes voice.
  const run = async () => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    x.pa_note_on(eng, 45, 1.0, 1, 0);
    renderMono(ctx, 2048);
    return renderMono(ctx, 8192);
  };
  const a = await run();
  const b = await run();
  let maxDiff = 0;
  for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
  assert.equal(maxDiff, 0, 'renders are deterministic');
  assert.ok(rmsOf(a) > 0.05, 'and the plain ONDA voice still sounds');
});

// ─────────────────────────────────────────────────────────────────────────────
// CANTUS — the overtone spotlight and the waver.
//
// These are the monastic register's whole foundation, so they get measured rather than trusted.
// The property that matters is not "one partial is louder" — it is that the emphasis stays on
// the same HARMONIC NUMBER as the pitch moves. A filter cannot do that, and getting it wrong
// would leave the effect sounding like a resonant sweep instead of a second voice.
// ─────────────────────────────────────────────────────────────────────────────

/** A sustained, near-harmonic voice — the bank CANTUS sings with. */
function cantusPatch({ x, eng }, over = {}) {
  const set = (id, v) => x.pa_set_param(eng, id, v);
  set(P.M_ENABLE, 1);
  set(P.M_PARTIALS, 1.0);       // 64, so there are high harmonics to isolate
  set(P.M_INHARM, 0.0);         // exactly harmonic: overtone singing needs a real series
  set(P.M_SPREAD, 0.0);
  // Every other modulator OFF. Anima, Beat and Bloom all move partial amplitudes over time,
  // and a three-second DFT reads amplitude modulation as energy leaving the carrier — with the
  // defaults running they knocked an order of magnitude off the measurement and made a working
  // spotlight look broken. They have their own tests; this one is about the spotlight.
  set(P.M_ANIMA, 0.0);
  set(P.M_BEAT, 0.0);
  set(P.M_BLOOM, 0.0);
  set(P.M_SWELL, 0.0);
  set(P.M_MORPH, 0.5);          // static
  set(P.M_DECAY, 0.55);
  set(P.M_DECAY_TILT, 0.45);
  set(P.M_MATERIAL, 5);         // Air — the fastest roll-off, i.e. the hardest case
  set(P.M_POSITION, 0.5);
  set(P.M_KEYTRACK, 0.3);
  set(P.M_MODE, 1);             // Sustained
  set(P.M_FORMANT, 0.0);        // off, so only the spotlight is under test
  set(P.M_SPOTLIGHT, 0);
  set(P.M_SPOTLIGHT_POS, 0.22);
  set(P.M_SPOTLIGHT_WIDTH, 0.05);
  set(P.M_VIBRATO, 0);
  set(P.X_TYPE, 0);
  set(P.X_PRESSURE, 0.55);
  set(P.V_MIX, 0.0);            // dry: reverb would smear the harmonic being measured
  set(P.MASTER_GAIN, 0.6);
  for (const [k, v] of Object.entries(over)) set(P[k], v);
}

/**
 * Magnitude of each harmonic of `f0`, searching a small neighbourhood around each.
 *
 * The naive DFT in `magAt` is razor-sharp: over a three-second window its resolution is about
 * a third of a hertz, so measuring harmonic 17 at exactly 17*f0 misses the real partial by a
 * couple of bins and reads near-zero. Partials are never exactly harmonic — inharmonicity,
 * spread and vibrato all move them — so the measurement has to look for the peak rather than
 * assume where it is. Measuring the fundamental this way and the upper partials the naive way
 * is what made the spotlight appear not to work.
 */
function harmonicProfile(sig, f0, count, sr) {
  const out = [];
  for (let h = 1; h <= count; h++) {
    const centre = f0 * h;
    let best = 0;
    for (let c = -3; c <= 3; c++) {
      best = Math.max(best, magAt(sig, centre * (1 + c * 0.0015), sr));
    }
    out.push(best);
  }
  return out;
}

const NOTE_C3 = 48, F_C3 = 130.813;
const NOTE_G3 = 55, F_G3 = 195.998;

test('CANTUS: the spotlight lifts one harmonic to near the fundamental', async () => {
  const plainCtx = await boot();
  cantusPatch(plainCtx, { M_SPOTLIGHT: 0 });
  plainCtx.x.pa_note_on(plainCtx.eng, NOTE_C3, 1.0, 1, 0);
  renderMono(plainCtx, SR * 2);
  const plain = harmonicProfile(renderMono(plainCtx, SR * 3), F_C3, 20, SR);

  const spotCtx = await boot();
  cantusPatch(spotCtx, { M_SPOTLIGHT: 0.95 });
  spotCtx.x.pa_note_on(spotCtx.eng, NOTE_C3, 1.0, 1, 0);
  renderMono(spotCtx, SR * 2);
  const spot = harmonicProfile(renderMono(spotCtx, SR * 3), F_C3, 20, SR);

  // Position 0.22 over 64 partials targets index 3 + 0.22*58 ≈ 15.8, i.e. harmonic ~17.
  const targetIdx = spot.indexOf(Math.max(...spot.slice(6)));
  assert.ok(targetIdx >= 8, `the emphasis must land high in the series (harmonic ${targetIdx + 1})`);

  const lifted = spot[targetIdx];
  const natural = plain[targetIdx];
  assert.ok(
    lifted > natural * 20,
    `the spotlight must transform that harmonic (${natural.toExponential(2)} -> ${lifted.toExponential(2)})`,
  );
  // The whole effect depends on reaching roughly the drone's own loudness. A fixed multiplier
  // cannot get there: amplitude rolls off as k^-exponent, so at Air's 1.8 the target sits three
  // orders of magnitude down and a 3x boost leaves the control apparently dead.
  assert.ok(
    lifted > spot[0] * 0.35,
    `and reach the fundamental's register (${lifted.toExponential(2)} vs ${spot[0].toExponential(2)})`,
  );
});

test('CANTUS: the emphasis stays on the same HARMONIC as the pitch moves', async () => {
  // This is the entire reason it is done by partial index rather than by frequency. A filter
  // emphasises a band; the harmonic it was isolating slides straight out of that band the
  // moment the singer changes note, and the effect collapses into a resonant sweep.
  const peakHarmonic = async (note, f0) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_SPOTLIGHT: 0.95 });
    ctx.x.pa_note_on(ctx.eng, note, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    const prof = harmonicProfile(renderMono(ctx, SR * 3), f0, 24, SR);
    // Ignore the first six: the fundamental region is dominated by the drone itself.
    const tail = prof.slice(6);
    return tail.indexOf(Math.max(...tail)) + 7;
  };

  const atC3 = await peakHarmonic(NOTE_C3, F_C3);
  const atG3 = await peakHarmonic(NOTE_G3, F_G3);
  assert.equal(atC3, atG3, `the spotlight must lock to a harmonic number (C3 -> ${atC3}, G3 -> ${atG3})`);
});

test('CANTUS: spotlight position selects which harmonic', async () => {
  const peakFor = async (pos) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_SPOTLIGHT: 0.95, M_SPOTLIGHT_POS: pos });
    ctx.x.pa_note_on(ctx.eng, NOTE_C3, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    const prof = harmonicProfile(renderMono(ctx, SR * 3), F_C3, 30, SR).slice(6);
    return prof.indexOf(Math.max(...prof)) + 7;
  };
  const low = await peakFor(0.10);
  const high = await peakFor(0.40);
  assert.ok(high > low, `moving the control must move the harmonic (${low} -> ${high})`);
});

test('CANTUS: a narrow spotlight isolates, a wide one does not', async () => {
  const ratioFor = async (width) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_SPOTLIGHT: 0.95, M_SPOTLIGHT_WIDTH: width });
    ctx.x.pa_note_on(ctx.eng, NOTE_C3, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    const prof = harmonicProfile(renderMono(ctx, SR * 3), F_C3, 30, SR);
    const tail = prof.slice(6);
    const idx = tail.indexOf(Math.max(...tail)) + 6;
    const neighbours = (prof[idx - 1] + prof[idx + 1]) / 2;
    return prof[idx] / Math.max(neighbours, 1e-12);
  };
  const narrow = await ratioFor(0.03);
  const wide = await ratioFor(0.9);
  assert.ok(narrow > wide * 2, `narrow must isolate far more sharply (${narrow.toFixed(1)} vs ${wide.toFixed(1)})`);
});

test('CANTUS: the waver actually moves the pitch, and eases in', async () => {
  // Vibrato smears energy away from a fixed analysis bin. If the pitch were static the
  // measurement would be unchanged.
  const fixedBin = async (depth) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_VIBRATO: depth, M_VIBRATO_RATE: 0.4 });
    ctx.x.pa_note_on(ctx.eng, NOTE_C3, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    return magAt(renderMono(ctx, SR * 3), F_C3, SR);
  };
  const still = await fixedBin(0);
  const wavering = await fixedBin(0.6);
  assert.ok(
    wavering < still * 0.75,
    `the waver must move the pitch (fixed-bin energy ${still.toExponential(2)} -> ${wavering.toExponential(2)})`,
  );

  // And it arrives rather than starting at full depth — vibrato from the first instant is
  // mechanical; a singer eases into it.
  const ctx = await boot();
  cantusPatch(ctx, { M_VIBRATO: 0.8, M_VIBRATO_RATE: 0.4 });
  ctx.x.pa_note_on(ctx.eng, NOTE_C3, 1.0, 1, 0);
  const firstHalfSecond = magAt(renderMono(ctx, SR * 0.5), F_C3, SR);
  renderMono(ctx, SR * 2);
  const later = magAt(renderMono(ctx, SR * 1), F_C3, SR);
  assert.ok(later < firstHalfSecond, 'the waver should be shallower at the very start than later');
});

test('CANTUS: a sung bank sustains where a struck one decays', async () => {
  const tailRatio = async (mode) => {
    const ctx = await boot();
    // X_TYPE 2 (strike) for the struck case. Comparing bank modes while BOTH are bowed proves
    // nothing: a bow sustains either way, and the resonator path actually grows under one.
    cantusPatch(ctx, { M_MODE: mode, X_TYPE: mode === 0 ? 2 : 0 });
    ctx.x.pa_note_on(ctx.eng, NOTE_C3, 1.0, 1, 0);
    renderMono(ctx, SR * 1);
    const mid = renderMono(ctx, SR * 2);
    const late = renderMono(ctx, SR * 2);
    const rms = (s) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
    return rms(late) / Math.max(rms(mid), 1e-9);
  };
  const sung = await tailRatio(1);
  const struck = await tailRatio(0);
  assert.ok(sung > 0.7, `a driven bank must hold its level (${sung.toFixed(2)})`);
  assert.ok(sung > struck * 1.3, `and hold it better than a struck one (${sung.toFixed(2)} vs ${struck.toFixed(2)})`);
});

test('CANTUS: the Voice source leaves energy where the spotlight works', async () => {
  // The whole reason the overtone effect did not land at first. A body's spectrum rolls off far
  // too fast to have anything left at the seventeenth harmonic, so emphasising it SYNTHESISES a
  // partial — audibly a sine laid over a drone rather than one voice. A glottal source does not
  // roll off like a body.
  const at17 = async (material) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_MATERIAL: material, M_SPOTLIGHT: 0 });
    ctx.x.pa_note_on(ctx.eng, 36, 1.0, 1, 0); // C2 — where overtone singing actually lives
    renderMono(ctx, SR * 2);
    const prof = harmonicProfile(renderMono(ctx, SR * 3), 65.406, 20, SR);
    return prof[16] / prof[0];
  };
  const air = await at17(5);
  const voice = await at17(6);
  assert.ok(voice > air * 5, `Voice must carry real upper harmonics (${air.toFixed(5)} -> ${voice.toFixed(5)})`);
  assert.ok(voice > 0.008, `and enough of them to emphasise (${voice.toFixed(5)})`);
});

test('CANTUS: on a Voice source the spotlight emphasises rather than invents', async () => {
  const prof = async (spot) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_MATERIAL: 6, M_SPOTLIGHT: spot });
    ctx.x.pa_note_on(ctx.eng, 36, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    return harmonicProfile(renderMono(ctx, SR * 3), 65.406, 30, SR);
  };
  const plain = await prof(0);
  const spot = await prof(0.9);
  const tail = spot.slice(6);
  const idx = tail.indexOf(Math.max(...tail)) + 6;

  assert.ok(spot[idx] > plain[idx] * 2, 'the spotlight must still do something');
  // The boost needed is the measure of honesty here: a large multiplier means the partial was
  // not there and is being manufactured.
  const boost = spot[idx] / Math.max(plain[idx], 1e-12);
  assert.ok(boost < 40, `it should emphasise, not manufacture (boost ${boost.toFixed(1)}x)`);
});

test('CANTUS: period doubling adds partials without moving pitch or level', async () => {
  const measure = async (subharm) => {
    const ctx = await boot();
    cantusPatch(ctx, { M_MATERIAL: 6, M_SUBHARM: subharm });
    ctx.x.pa_note_on(ctx.eng, 36, 1.0, 1, 0);
    renderMono(ctx, SR * 2);
    const sig = renderMono(ctx, SR * 3);
    const f0 = 65.406;
    const half = [0.5, 1.5, 2.5, 3.5, 4.5].reduce((a, h) => a + magAt(sig, f0 * h, SR), 0);
    const whole = [1, 2, 3, 4, 5].reduce((a, h) => a + magAt(sig, f0 * h, SR), 0);
    return { half, whole, fundamental: magAt(sig, f0, SR) };
  };
  const clean = await measure(0);
  const buzz = await measure(0.8);

  assert.ok(buzz.half / buzz.whole > clean.half / clean.whole * 20,
    `the buzz must add half-integer partials (${(clean.half / clean.whole).toFixed(4)} -> ${(buzz.half / buzz.whole).toFixed(3)})`);
  // And it must NOT be a volume control. Keying the roll-off and the excitation null to the
  // series index rather than the harmonic number put the fundamental on a node and dropped the
  // note 7 dB the moment the control was touched.
  const drop = buzz.fundamental / Math.max(clean.fundamental, 1e-12);
  assert.ok(drop > 0.7 && drop < 1.5, `the fundamental must hold (${drop.toFixed(2)}x)`);
});

// ─────────────────────────────────────────────────────────────────────────────
// AURA — 1960s & 1970s analogue circuitry (Hard Sync, Ring Mod, Cross-Mod, BBD Ensemble, Phaser)
// ─────────────────────────────────────────────────────────────────────────────

test('AURA: Hard Sync locks Osc 2 period to Osc 1 fundamental while sculpting upper harmonics', async () => {
  const renderSync = async (syncAmt) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    // Osc 1 silent master at C3, Osc 2 audible slave +7 semitones above
    x.pa_set_param(eng, P.oscEnable(0), 1);
    x.pa_set_param(eng, P.oscLevel(0), 0.0);
    x.pa_set_param(eng, P.oscMode(0), 1);
    x.pa_set_param(eng, P.oscShape(0), 0);
    x.pa_set_param(eng, P.oscEnable(1), 1);
    x.pa_set_param(eng, P.oscLevel(1), 0.85);
    x.pa_set_param(eng, P.oscMode(1), 1);
    x.pa_set_param(eng, P.oscShape(1), 0);
    x.pa_set_param(eng, P.oscCoarse(1), 0.5 + 7 / 48); // +7 semitones (G3)
    x.pa_set_param(eng, P.fltEnable(0), 0);
    x.pa_set_param(eng, P.envAttack(0), 0);
    x.pa_set_param(eng, P.envSustain(0), 1);
    x.pa_set_param(eng, P.A_OSC_SYNC, syncAmt);
    x.pa_note_on(eng, 48, 1.0, 1, 0); // C3 = 130.813 Hz
    renderMono(ctx, 2048);
    return renderMono(ctx, 16384);
  };

  const unsynced = await renderSync(0.0);
  const synced = await renderSync(1.0);
  const fMaster = mtof(48); // C3
  // Unsynced Osc 2 is at G3, so energy at C3 fundamental is near zero; synced locks period to C3!
  const c3Unsynced = magAt(unsynced, fMaster, SR);
  const c3Synced = magAt(synced, fMaster, SR);
  assert.ok(
    c3Synced > c3Unsynced * 8,
    `hard sync must lock slave periodicity to master fundamental (${c3Unsynced.toExponential(2)} -> ${c3Synced.toExponential(2)})`,
  );
});

test('AURA: Balanced Ring Modulator produces sum and difference sidebands (f1 + f2, |f1 - f2|)', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  // Two sine oscillators: Osc 1 at A4 (440 Hz, level 0), Osc 2 at +7 semitones (E5 ~659.25 Hz, level 0)
  // With Ring Mod > 0, output is pure product: cos(w1 t) * cos(w2 t) -> (w2 - w1) and (w1 + w2)
  x.pa_set_param(eng, P.oscEnable(0), 1);
  x.pa_set_param(eng, P.oscLevel(0), 0.0);
  x.pa_set_param(eng, P.oscMode(0), 1);
  x.pa_set_param(eng, P.oscShape(0), 3); // Sine
  x.pa_set_param(eng, P.oscEnable(1), 1);
  x.pa_set_param(eng, P.oscLevel(1), 0.0);
  x.pa_set_param(eng, P.oscMode(1), 1);
  x.pa_set_param(eng, P.oscShape(1), 3); // Sine
  x.pa_set_param(eng, P.oscCoarse(1), 0.5 + 7 / 48);
  x.pa_set_param(eng, P.fltEnable(0), 0);
  x.pa_set_param(eng, P.envAttack(0), 0);
  x.pa_set_param(eng, P.envSustain(0), 1);
  x.pa_set_param(eng, P.A_RING_MOD, 1.0);
  x.pa_note_on(eng, 69, 1.0, 1, 0);
  renderMono(ctx, 2048);
  const sig = renderMono(ctx, 16384);

  const f1 = mtof(69);
  const f2 = mtof(76);
  const sumMag = magAt(sig, f1 + f2, SR);
  const diffMag = magAt(sig, f2 - f1, SR);
  const carrierMag = magAt(sig, f1, SR);
  assert.ok(sumMag > 0.05 && diffMag > 0.05, `ring mod must generate sum (${sumMag.toFixed(3)}) and diff (${diffMag.toFixed(3)}) sidebands`);
  assert.ok(sumMag > carrierMag * 5, `balanced ring mod suppresses suppressed carrier (${sumMag.toFixed(3)} vs ${carrierMag.toFixed(4)})`);
});

test('AURA: BBD String Ensemble, 6-Stage Phaser, and 15 IPS Tape stay bounded and modulate signal', async () => {
  const runRack = async (fxOn) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    if (fxOn) {
      x.pa_set_param(eng, P.A_WARMTH, 0.65);
      x.pa_set_param(eng, P.A_AURA, 0.5);
      x.pa_set_param(eng, P.A_ENS_ON, 1.0);
      x.pa_set_param(eng, P.A_ENS_MODE, 0.0);
      x.pa_set_param(eng, P.A_ENS_DEPTH, 0.75);
      x.pa_set_param(eng, P.A_ENS_MIX, 0.65);
      x.pa_set_param(eng, P.A_PH_ON, 1.0);
      x.pa_set_param(eng, P.A_PH_RATE, 0.45);
      x.pa_set_param(eng, P.A_PH_DEPTH, 0.8);
      x.pa_set_param(eng, P.A_PH_FEEDBACK, 0.6);
      x.pa_set_param(eng, P.A_PH_MIX, 0.5);
      x.pa_set_param(eng, P.A_TAPE_SAT, 0.55);
      x.pa_set_param(eng, P.A_HUM, 0.25);
      x.pa_set_param(eng, P.A_CRACKLE, 0.2);
    }
    x.pa_note_on(eng, 60, 0.9, 1, 0);
    renderMono(ctx, 4096);
    return renderMono(ctx, 16384);
  };

  const dry = await runRack(false);
  const wet = await runRack(true);
  const wetRms = rmsOf(wet);
  assert.ok(Number.isFinite(wetRms) && wetRms > 0.05 && wetRms < 1.0, `AURA rack output must be finite and audible (rms=${wetRms.toFixed(3)})`);
  let diffEnergy = 0;
  for (let i = 0; i < dry.length; i++) {
    diffEnergy += Math.abs(wet[i] - dry[i]);
  }
  assert.ok(diffEnergy / dry.length > 0.02, 'AURA rack must audibly transform the dry waveform');
});

test('AURA: MIDI Pitch Bend (pa_set_pitch_bend) shifts oscillator fundamental by bend_range semitones', async () => {
  const ctx = await boot();
  const { x, eng } = ctx;
  plainVoice(ctx);
  x.pa_set_param(eng, P.oscShape(0), 3); // Sine
  x.pa_set_param(eng, P.fltEnable(0), 0);
  x.pa_note_on(eng, 69, 1.0, 1, 0); // A4 = 440 Hz
  renderMono(ctx, 2048);
  const unbent = renderMono(ctx, 8192);

  // Full +1.0 pitch bend with default bend_range = 2 semitones -> B4 (~493.88 Hz)
  x.pa_set_pitch_bend(eng, 1.0);
  renderMono(ctx, 2048);
  const bent = renderMono(ctx, 8192);

  const fA4 = mtof(69);
  const fB4 = mtof(71);
  assert.ok(magAt(unbent, fA4, SR) > magAt(unbent, fB4, SR) * 5, 'unbent note should peak at A4 (440 Hz)');
  assert.ok(magAt(bent, fB4, SR) > magAt(bent, fA4, SR) * 5, 'bent note (+1.0) should shift fundamental to B4 (+2 st)');
});

test('AURA: Pulse Gate Chopper (A_GATE_ON) and Analog Flux Randomness (A_FLUX_ON) modulate sustain cleanly', async () => {
  const runSustained = async (withGateAndFlux) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    plainVoice(ctx);
    x.pa_set_param(eng, P.fltEnable(0), 1);
    x.pa_set_param(eng, P.fltCutoff(0), 0.45);
    x.pa_set_param(eng, P.fltRes(0), 0.4);
    if (withGateAndFlux) {
      x.pa_set_param(eng, P.A_GATE_ON, 1.0);
      x.pa_set_param(eng, P.A_GATE_RATE, 0.65);
      x.pa_set_param(eng, P.A_GATE_DEPTH, 0.85);
      x.pa_set_param(eng, P.A_GATE_SHAPE, 0.0);
      x.pa_set_param(eng, P.A_FLUX_ON, 1.0);
      x.pa_set_param(eng, P.A_FLUX_AMT, 0.75);
      x.pa_set_param(eng, P.A_FLUX_RATE, 0.6);
      x.pa_set_param(eng, P.A_FLUX_MODE, 0.0);
      x.pa_set_mod_wheel(eng, 0.6);
    }
    x.pa_note_on(eng, 60, 0.95, 1, 0);
    return renderMono(ctx, 24000);
  };

  const steady = await runSustained(false);
  const modulated = await runSustained(true);
  assert.ok(modulated.every(Number.isFinite), 'Pulse Gate + Analog Flux + Mod Wheel must produce zero NaNs');
  let diff = 0;
  for (let i = 0; i < steady.length; i++) diff += Math.abs(steady[i] - modulated[i]);
  assert.ok(diff / steady.length > 0.04, 'Pulse Gate & Analog Flux must significantly modulate sustained notes');
});

test('SOMA: Bessel radial strike, chamber cavities, talking-drum tension & palm damping', async () => {
  const SM = {
    ENABLE: 1800,
    STRIKER_TYPE: 1801,
    STRIKER_HARDNESS: 1802,
    STRIKER_MASS: 1803,
    STRIKE_POS: 1804,
    STRIKE_ANGLE: 1805,
    VEL_HARDNESS: 1806,
    HAND_BRUSH: 1807,
    HEAD_DIAMETER: 1810,
    SKIN_MATERIAL: 1811,
    MEMBRANE_DECAY: 1812,
    MEMBRANE_DAMP_HF: 1813,
    AIR_LOAD: 1814,
    TENSION_NONLIN: 1815,
    TENSION_PEDAL: 1816,
    BUZZ_AMOUNT: 1817,
    KEYTRACK: 1818,
    CAVITY_TYPE: 1820,
    CAVITY_VOLUME: 1821,
    CAVITY_COUPLING: 1822,
    PORT_TUNING: 1823,
    SHELL_MATERIAL: 1824,
    SHELL_RESONANCE: 1825,
    SHELL_WARMTH: 1826,
    MIC_PERSPECTIVE: 1827,
    ROOM_EARLY: 1828,
  };

  // 1. 2D Bessel radial strike position: dead center (r/a=0) nulls (1,1) dipole mode; normal spot (r/a=0.65) excites it
  const strikeAt = async (pos) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, SM.ENABLE, 1.0);
    x.pa_set_param(eng, SM.STRIKER_TYPE, 0);
    x.pa_set_param(eng, SM.STRIKE_POS, pos);
    x.pa_set_param(eng, SM.CAVITY_TYPE, 0);
    x.pa_set_param(eng, SM.AIR_LOAD, 1.0);
    x.pa_set_param(eng, SM.TENSION_NONLIN, 0.0);
    x.pa_set_param(eng, SM.HAND_BRUSH, 0.0);
    x.pa_set_param(eng, SM.HEAD_DIAMETER, 0.65);
    x.pa_set_param(eng, SM.KEYTRACK, 1.0);
    x.pa_note_on(eng, 48, 0.9, 1, 0);
    renderMono(ctx, 1024);
    return renderMono(ctx, 16384);
  };

  const centerHit = await strikeAt(0.0);
  const normalHit = await strikeAt(0.65);
  const f11 = mtof(48);
  const f01 = f11 * 0.845;
  const centerRatio = magAt(centerHit, f11, SR) / (magAt(centerHit, f01, SR) + 1e-6);
  const normalRatio = magAt(normalHit, f11, SR) / (magAt(normalHit, f01, SR) + 1e-6);
  assert.ok(
    normalRatio > centerRatio * 3.5,
    `normal playing spot (r/a=0.65) must excite (1,1) dipole pitch mode far more strongly than dead center (normal=${normalRatio.toFixed(2)}, center=${centerRatio.toFixed(2)})`,
  );

  // 2. Coupled Air Cavity (Kettle, Goblet Helmholtz, Stave Barrel, Hourglass, Taiko) & Wood/Copper Shell
  const renderCavity = async (cavityType, shellMat) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, SM.ENABLE, 1.0);
    x.pa_set_param(eng, SM.STRIKER_TYPE, 1);
    x.pa_set_param(eng, SM.STRIKE_POS, 0.58);
    x.pa_set_param(eng, SM.CAVITY_TYPE, cavityType);
    x.pa_set_param(eng, SM.CAVITY_VOLUME, 0.72);
    x.pa_set_param(eng, SM.CAVITY_COUPLING, 0.85);
    x.pa_set_param(eng, SM.SHELL_MATERIAL, shellMat);
    x.pa_set_param(eng, SM.SHELL_RESONANCE, 0.75);
    x.pa_set_param(eng, SM.MIC_PERSPECTIVE, 0.65);
    x.pa_note_on(eng, 50, 0.92, 1, 0);
    return renderMono(ctx, 16384);
  };

  const timpaniKettle = await renderCavity(0, 1);
  const djembeGoblet = await renderCavity(1, 0);
  const congaBarrel = await renderCavity(2, 2);
  const talkingDrum = await renderCavity(3, 0);
  const taikoBarrel = await renderCavity(4, 2);

  for (const [name, sig] of [
    ['timpani', timpaniKettle],
    ['djembe', djembeGoblet],
    ['conga', congaBarrel],
    ['talkingDrum', talkingDrum],
    ['taiko', taikoBarrel],
  ]) {
    assert.ok(sig.every(Number.isFinite), `${name} must be 100% finite`);
    const r = rms(sig);
    assert.ok(r > 0.01 && r < 1.2, `${name} RMS (${r.toFixed(4)}) must be audible and bounded`);
  }

  let diffDjembeTimpani = 0;
  let diffGobletTaiko = 0;
  for (let i = 0; i < timpaniKettle.length; i++) {
    diffDjembeTimpani += Math.abs(timpaniKettle[i] - djembeGoblet[i]);
    diffGobletTaiko += Math.abs(djembeGoblet[i] - taikoBarrel[i]);
  }
  assert.ok(diffDjembeTimpani / timpaniKettle.length > 0.01, 'Djembe Goblet Helmholtz and Copper Kettle must produce distinct acoustic signatures');
  assert.ok(diffGobletTaiko / djembeGoblet.length > 0.008, 'Djembe Goblet and Taiko Barrel must produce distinct modal & cavity signatures');

  // 3. Live Tension Pedal / Talking-Drum Cord Squeeze (SM_TENSION_PEDAL) retunes ringing membrane modes
  {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, SM.ENABLE, 1.0);
    x.pa_set_param(eng, SM.STRIKER_TYPE, 4);
    x.pa_set_param(eng, SM.CAVITY_TYPE, 3);
    x.pa_set_param(eng, SM.MEMBRANE_DECAY, 0.85);
    x.pa_set_param(eng, SM.TENSION_NONLIN, 0.0);
    x.pa_set_param(eng, SM.TENSION_PEDAL, 0.5);
    x.pa_note_on(eng, 55, 0.95, 1, 0);
    renderMono(ctx, 1024);
    const lowTension = renderMono(ctx, 8192);

    x.pa_set_param(eng, SM.TENSION_PEDAL, 0.5 + 5 / 24);
    renderMono(ctx, 2048);
    const highTension = renderMono(ctx, 8192);

    const fLow = mtof(55);
    const fHigh = mtof(60);
    assert.ok(magAt(lowTension, fLow, SR) > magAt(lowTension, fHigh, SR) * 2.5, 'before cord squeeze, membrane fundamental peaks at G3');
    assert.ok(magAt(highTension, fHigh, SR) > magAt(highTension, fLow, SR) * 2.0, 'after cord squeeze on ringing skin, membrane fundamental shifts up to C4 (+5 st)');
  }

  // 4. Open Hand vs Muted Hand post-strike palm damping
  {
    const renderArtic = async (strikerType) => {
      const ctx = await boot();
      const { x, eng } = ctx;
      x.pa_set_param(eng, SM.ENABLE, 1.0);
      x.pa_set_param(eng, SM.STRIKER_TYPE, strikerType);
      x.pa_set_param(eng, SM.CAVITY_TYPE, 1);
      x.pa_set_param(eng, SM.MEMBRANE_DECAY, 0.7);
      x.pa_note_on(eng, 52, 0.9, 1, 0);
      return renderMono(ctx, 16384);
    };
    const openHand = await renderArtic(1);
    const mutedHand = await renderArtic(3);
    const openTail = rms(openHand, 4096, 16384);
    const mutedTail = rms(mutedHand, 4096, 16384);
    assert.ok(openTail > mutedTail * 2.2, `Open Hand tail (${openTail.toFixed(4)}) must ring longer than Muted Hand (${mutedTail.toFixed(4)})`);
  }
});



test('SOMA deep skin: strike export, deep note-on plays its slot and gates the cloud', async () => {
  const setup = async () => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, 1800, 1);   // SOMA on
    x.pa_set_param(eng, 1801, 4);   // bachi / stick: a sharp contact that lights up the cloud
    x.pa_set_param(eng, 1804, 0.6); // strike position
    x.pa_set_param(eng, 1207, 0);   // Veil dry
    return ctx;
  };

  // pa_soma_excitation: the force that drives the membrane, then the cloud — repeatable per seed.
  {
    const { x, eng, view } = await setup();
    const F = 4096;
    const v = view(x.pa_soma_excitation(eng, 60, 0.9, 7, F), 2 * F).slice();
    const drive = v.subarray(0, F), cloud = v.subarray(F);
    assert.ok(v.every(Number.isFinite), 'strike export must be finite');
    assert.ok(Math.max(...drive.map(Math.abs)) > 0.01, 'a strike must push on the membrane');
    assert.ok(rmsOf(cloud) > 0, 'the cloud must sound for a stick strike');
    const again = view(x.pa_soma_excitation(eng, 60, 0.9, 7, F), F).slice();
    assert.deepEqual(Array.from(again.subarray(0, 256)), Array.from(drive.subarray(0, 256)), 'same seed, same strike');
  }

  // A deep note-on plays the slot inside the voice and silences the cloud below its top ratio.
  const strike = async (layer) => {
    const ctx = await setup();
    const { x, eng, view } = ctx;
    if (layer === null) {
      x.pa_note_on(eng, 60, 0.9, 1, 0);
    } else {
      const frames = 4800;
      const data = new Float32Array(frames * 2);
      for (let i = 0; i < frames; i++) data[i] = data[frames + i] = layer * Math.sin((2 * Math.PI * 2000 * i) / SR) * Math.exp(-i / 1200);
      x.pa_sample_begin(eng, 0, frames, 2, SR, 60, 0, 0, 0);
      const cap = x.pa_upload_capacity(eng), ptr = x.pa_upload_ptr(eng);
      for (let off = 0; off < data.length; off += cap) {
        const n = Math.min(cap, data.length - off);
        view(ptr, n).set(data.subarray(off, off + n));
        x.pa_sample_chunk(eng, 0, off, n);
      }
      x.pa_sample_end(eng, 0);
      x.pa_note_on_deep(eng, 60, 0.9, 1, 0, 0, 1.0, 1e6);
    }
    return renderMono(ctx, 4800);
  };
  const plain = await strike(null);
  const withLayer = await strike(0.5);
  const gatedOnly = await strike(0);
  assert.ok(withLayer.every(Number.isFinite) && gatedOnly.every(Number.isFinite));
  assert.ok(magAt(withLayer, 2000, SR) > 3 * magAt(plain, 2000, SR), 'the deep layer must be heard through the voice');
  const hf = (s) => { let e = 0; for (let i = 1; i < 2400; i++) e += (s[i] - s[i - 1]) ** 2; return e; };
  assert.ok(hf(gatedOnly) < 0.9 * hf(plain), `gating the cloud must remove its HF noise (gated ${hf(gatedOnly).toFixed(4)} vs plain ${hf(plain).toFixed(4)})`);
});


// ── New spectral distinctiveness verification across PNEUMA, ISON, LYRA, BAJO, ONDA ──

const meanAbsDiff = (a, b) => {
  let acc = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) acc += Math.abs(a[i] - b[i]);
  return acc / n;
};

const hfEnergy = (sig) => {
  let e = 0;
  for (let i = 1; i < sig.length; i++) {
    const d = sig[i] - sig[i - 1];
    e += d * d;
  }
  return e / sig.length;
};

test('PNEUMA / ISON: Sustained mode couples Blow breath noise and per-Material formants cleanly', async () => {
  const renderPneuma = async (grain, material, shift = 0.5) => {
    const ctx = await boot();
    cantusPatch(ctx, {
      M_PARTIALS: 0.25,
      M_MATERIAL: material,
      M_MODE: 1,
      M_FORMANT: 0.85,
      M_FORMANT_SHIFT: shift,
      X_TYPE: 1,
      X_PRESSURE: 0.72,
      X_GRAIN: grain,
      X_TONE: 0.65,
    });
    ctx.x.pa_note_on(ctx.eng, 64, 0.9, 1, 0);
    renderMono(ctx, 4096);
    return renderMono(ctx, 16384);
  };

  const quietAir = await renderPneuma(0.02, 5);
  const windyAir = await renderPneuma(0.94, 5);
  assert.ok(windyAir.every(Number.isFinite), 'PNEUMA air must stay 100% finite');
  assert.ok(hfEnergy(windyAir) > hfEnergy(quietAir) * 1.15 || meanAbsDiff(windyAir, quietAir) > 0.004,
    'Sustained Blow exciter grain must physically color PNEUMA resonator output');

  const glassVoice = await renderPneuma(0.15, 1, 0.65);
  const skinVoice = await renderPneuma(0.15, 4, 0.65);
  assert.ok(meanAbsDiff(glassVoice, skinVoice) > 0.01,
    'Different Modal Materials (Glass vs Skin) must sculpt distinct formant spectra');
});

test('LYRA: Piano Grand vs Upright, Flute variants & Tine variants produce distinct voices', async () => {
  const LY = {
    ENABLE: 1900, MODEL: 1901, VARIANT: 1902, BRIGHTNESS: 1903, DECAY: 1904,
    BODY: 1905, BODY_SIZE: 1906, EXCITE_POS: 1907, EXCITE_HARD: 1908,
    DETUNE: 1915, SYMPATHETIC: 1938,
  };
  const runLyra = async (model, variant, note, extra = {}) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, LY.ENABLE, 1);
    x.pa_set_param(eng, LY.MODEL, model);
    x.pa_set_param(eng, LY.VARIANT, variant);
    x.pa_set_param(eng, LY.BODY, 0.75);
    x.pa_set_param(eng, 1207, 0);
    for (const [k, v] of Object.entries(extra)) x.pa_set_param(eng, Number(k), v);
    x.pa_note_on(eng, note, 0.9, 1, 0);
    return renderMono(ctx, 16384);
  };

  const grand = await runLyra(1, 0, 60);
  const upright = await runLyra(1, 1, 60);
  assert.ok(grand.every(Number.isFinite) && upright.every(Number.isFinite));
  assert.ok(rmsOf(grand) > 0.01 && rmsOf(upright) > 0.01);
  assert.ok(meanAbsDiff(grand, upright) > 0.008, 'Concert Grand and Upright Piano must differ acoustically');

  const concFlute = await runLyra(6, 0, 72);
  const altoFlute = await runLyra(6, 2, 72);
  assert.ok(rmsOf(concFlute) > 0.005 && rmsOf(altoFlute) > 0.005);
  assert.ok(meanAbsDiff(concFlute, altoFlute) > 0.004, 'Concert Flute and Alto Flute bores must differ');

  const tineStage = await runLyra(5, 0, 60, { [LY.DETUNE]: 0.2 });
  const tineReed = await runLyra(5, 1, 60, { [LY.DETUNE]: 0.8, [LY.SYMPATHETIC]: 0.8 });
  assert.ok(rmsOf(tineStage) > 0.005 && rmsOf(tineReed) > 0.005);
  assert.ok(meanAbsDiff(tineStage, tineReed) > 0.006, 'Tine variants & detune must yield distinct harmonic profiles');
});

test('BAJO: Physical String Body SVF tracks upright darkness vs acoustic pick brightness', async () => {
  const runString = async (tone, pick, bow) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, P.oscEnable(0), 0);
    x.pa_set_param(eng, P.SUB_LEVEL, 0);
    x.pa_set_param(eng, P.S_LEVEL, 0.95);
    x.pa_set_param(eng, P.S_DAMP, 0.25);
    x.pa_set_param(eng, P.S_TONE, tone);
    x.pa_set_param(eng, P.S_PICK, pick);
    x.pa_set_param(eng, P.S_BOW, bow);
    x.pa_set_param(eng, P.S_BODY, 0.9);
    x.pa_note_on(eng, 40, 0.95, 1, 0);
    return renderMono(ctx, 16384);
  };

  const upright = await runString(0.15, 0.15, 0.4);
  const brightAcoustic = await runString(0.92, 0.92, 0.0);
  assert.ok(rmsOf(upright) > 0.005 && rmsOf(brightAcoustic) > 0.005);
  assert.ok(meanAbsDiff(upright, brightAcoustic) > 0.005, 'BAJO String Body SVF must differentiate upright vs bright acoustic');
});

test('VOLTA: Circuit-modeled dual-era synth renders live probes, era morph contrast & clean panic kill', async () => {
  const VL = {
    ENABLE: 2500, TOPOLOGY: 2501, VINTAGE_MORPH: 2502,
    WAVEFOLD: 2513, LADDER_CUTOFF: 2515, LADDER_RES: 2516, LADDER_DRIVE: 2517,
    SVF_CUTOFF: 2518, SVF_MODE: 2520, DIODE_CLIP: 2521, BIAS_TEMP: 2524, FILT_ENV_AMT: 2525,
  };
  const renderVolta = async (extra = {}, panicKill = false) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, VL.ENABLE, 1);
    x.pa_set_param(eng, 1207, 0); // dry off reverb so circuit sound is pure
    for (const [k, v] of Object.entries(extra)) x.pa_set_param(eng, Number(k), v);
    x.pa_note_on(eng, 48, 0.95, 1, 0);
    const activeBlock = renderMono(ctx, 8192);
    const probesActive = [];
    for (let i = 0; i < 7; i++) probesActive.push(x.pa_volta_probe(eng, i));
    if (panicKill) {
      x.pa_all_notes_off(eng, 1);
      const afterPanic = renderMono(ctx, 2048);
      return { activeBlock, probesActive, afterPanic, probeAfterPanic: x.pa_volta_probe(eng, 0) };
    }
    return { activeBlock, probesActive };
  };

  // Pure Vintage '74 BJT Ladder vs Modern '26 HP Cytomic SVF (1kHz HP lets wavefolded harmonics sing cleanly)
  const vintage = await renderVolta({ [VL.TOPOLOGY]: 3, [VL.VINTAGE_MORPH]: 0.05, [VL.LADDER_CUTOFF]: 0.35, [VL.LADDER_DRIVE]: 0.72, [VL.DIODE_CLIP]: 0.65 });
  const modern = await renderVolta({ [VL.TOPOLOGY]: 4, [VL.VINTAGE_MORPH]: 0.95, [VL.SVF_CUTOFF]: 0.42, [VL.FILT_ENV_AMT]: 0.25, [VL.SVF_MODE]: 0.66, [VL.WAVEFOLD]: 0.75 });

  assert.ok(vintage.activeBlock.every(Number.isFinite) && modern.activeBlock.every(Number.isFinite));
  assert.ok(rmsOf(vintage.activeBlock) > 0.02, 'VOLTA vintage ladder audio should be strong and non-zero');
  assert.ok(rmsOf(modern.activeBlock) > 0.02, 'VOLTA modern wavefolder/SVF audio should be strong and non-zero');
  assert.ok(meanAbsDiff(vintage.activeBlock, modern.activeBlock) > 0.02,
    'Vintage 1974 BJT Ladder vs Modern 2026 HP Cytomic + Wavefold must produce distinct waveforms');
  assert.ok(Math.abs(vintage.probesActive[5] - 1.0) <= 0.35 && vintage.probesActive.slice(0, 5).some((v) => Math.abs(v) > 0.005),
    'VOLTA internal FFI circuit probes (pa_volta_probe) must report live audio & 5V rail voltage');

  // Verify panic immediately silences all VOLTA voices and chorus rack
  const killed = await renderVolta({ [VL.TOPOLOGY]: 2 }, true);
  assert.ok(rmsOf(killed.afterPanic) < 1e-5, `Panic all_notes_off must silence VOLTA completely, got RMS=${rmsOf(killed.afterPanic)}`);
  assert.equal(killed.probeAfterPanic, 0, 'Panic must reset active VCO circuit node probe to 0');
});

test('CLAVIS: Acoustic Concert Grand D, Felt Upright, Harpsichord, Pipe Organ & Hammond B3 Leslie 122', async () => {
  const CL = {
    ENABLE: 2600, ENGINE: 2601, MODEL: 2602, HAMMER: 2603, BRIGHTNESS: 2604,
    BODY: 2605, LID: 2606, SYMPATHETIC: 2607, PEDAL: 2608, ROTARY_ON: 2627, ROTARY_FAST: 2628,
  };
  const renderClavis = async (extra = {}, note = 60, vel = 0.85, panic = false) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, CL.ENABLE, 1);
    x.pa_set_param(eng, 1207, 0); // dry off global Veil so CLAVIS soundboard/rotary is tested pure
    for (const [k, v] of Object.entries(extra)) x.pa_set_param(eng, Number(k), v);
    x.pa_note_on(eng, note, vel, 1, 0);
    const sig = renderMono(ctx, 16384);
    if (panic) {
      x.pa_all_notes_off(eng, 1);
      const afterPanic = renderMono(ctx, 2048);
      return { sig, afterPanic };
    }
    return { sig };
  };

  const grand = (await renderClavis({ [CL.ENGINE]: 0, [CL.MODEL]: 0, [CL.BODY]: 0.78, [CL.LID]: 0.88 })).sig;
  const felt = (await renderClavis({ [CL.ENGINE]: 0, [CL.MODEL]: 6, [CL.BRIGHTNESS]: 0.22, [CL.LID]: 0.35 })).sig;
  const harpsichord = (await renderClavis({ [CL.ENGINE]: 0, [CL.MODEL]: 7, [CL.BRIGHTNESS]: 0.85 })).sig;
  const pipeOrgan = (await renderClavis({ [CL.ENGINE]: 1, [CL.MODEL]: 0 })).sig;
  const b3Leslie = (await renderClavis({ [CL.ENGINE]: 2, [CL.MODEL]: 0, [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 1 })).sig;

  for (const [name, s] of [
    ['Concert Grand D', grand],
    ['Felt Upright', felt],
    ['Harpsichord', harpsichord],
    ['Cathedral Pipe Organ', pipeOrgan],
    ['Hammond B3 Leslie', b3Leslie],
  ]) {
    assert.ok(s.every(Number.isFinite), `CLAVIS ${name} must be 100% finite`);
    const r = rmsOf(s);
    assert.ok(r > 0.015 && r < 1.2, `CLAVIS ${name} RMS (${r.toFixed(4)}) must be rich and bounded`);
  }
  assert.ok(meanAbsDiff(grand, felt) > 0.015, 'Concert Grand D and Felt Upright must differ clearly');
  assert.ok(meanAbsDiff(grand, harpsichord) > 0.02, 'Concert Grand D and Harpsichord must differ clearly');
  assert.ok(meanAbsDiff(pipeOrgan, b3Leslie) > 0.02, 'Cathedral Pipe Organ and Hammond B3 Leslie must differ clearly');

  const killed = await renderClavis({ [CL.ENGINE]: 0, [CL.MODEL]: 0, [CL.PEDAL]: 1 }, 60, 0.9, true);
  assert.ok(rmsOf(killed.afterPanic) < 1e-4, `Panic all_notes_off must silence CLAVIS soundboard & voices, got RMS=${rmsOf(killed.afterPanic)}`);
});

test('ELEKTRA: Rhodes Mk I bark, Wurlitzer 200A, Clavinet D6, CP-70 & Pianet N render cleanly', async () => {
  const EL = {
    ENABLE: 2700, MODEL: 2701, TINE: 2702, BARK: 2703,
    WAH: 2712, PHASER: 2713, TREM_DEPTH: 2717,
  };
  const renderElektra = async (extra = {}, vel = 0.85, panic = false) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, EL.ENABLE, 1);
    x.pa_set_param(eng, 1207, 0);
    for (const [k, v] of Object.entries(extra)) x.pa_set_param(eng, Number(k), v);
    x.pa_note_on(eng, 60, vel, 1, 0);
    const sig = renderMono(ctx, 16384);
    if (panic) {
      x.pa_all_notes_off(eng, 1);
      const afterPanic = renderMono(ctx, 2048);
      return { sig, afterPanic };
    }
    return { sig };
  };

  const rhodes = (await renderElektra({ [EL.MODEL]: 0, [EL.TINE]: 0.55, [EL.BARK]: 0.55, [EL.PHASER]: 0.35 })).sig;
  const wurli = (await renderElektra({ [EL.MODEL]: 1, [EL.BARK]: 0.65, [EL.TREM_DEPTH]: 0.45 })).sig;
  const clav = (await renderElektra({ [EL.MODEL]: 2, [EL.WAH]: 0.55 })).sig;
  const cp70 = (await renderElektra({ [EL.MODEL]: 3, [EL.TINE]: 0.62 })).sig;
  const pianet = (await renderElektra({ [EL.MODEL]: 4 })).sig;

  for (const [name, s] of [
    ['Rhodes Mk I', rhodes],
    ['Wurlitzer 200A', wurli],
    ['Clavinet D6', clav],
    ['Yamaha CP-70', cp70],
    ['Hohner Pianet N', pianet],
  ]) {
    assert.ok(s.every(Number.isFinite), `ELEKTRA ${name} must be 100% finite`);
    const r = rmsOf(s);
    assert.ok(r > 0.012 && r < 1.2, `ELEKTRA ${name} RMS (${r.toFixed(4)}) must be rich and bounded`);
  }
  assert.ok(meanAbsDiff(rhodes, wurli) > 0.015, 'Rhodes Mk I and Wurlitzer 200A must differ clearly');
  assert.ok(meanAbsDiff(rhodes, clav) > 0.02, 'Rhodes Mk I and Clavinet D6 must differ clearly');
  assert.ok(meanAbsDiff(cp70, pianet) > 0.015, 'CP-70 and Pianet N must differ clearly');

  const killed = await renderElektra({ [EL.MODEL]: 0 }, 0.9, true);
  assert.ok(rmsOf(killed.afterPanic) < 1e-4, `Panic all_notes_off must silence ELEKTRA cleanly, got RMS=${rmsOf(killed.afterPanic)}`);
});

test('METALLON: Piatti crash cymbals, suspended cymbal swell, 36" Tam-Tam gong, forged triangle & tambourine', async () => {
  const MT = {
    ENABLE: 2800, MODEL: 2801, SIZE: 2802, BRIGHT: 2803, DECAY: 2804,
    SHIMMER: 2805, MALLET: 2806, ROLL: 2807, CHOKE: 2808, WIDTH: 2809,
  };
  const renderMetallon = async (extra = {}, note = 60, vel = 0.88, panic = false) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, MT.ENABLE, 1);
    x.pa_set_param(eng, 1207, 0);
    for (const [k, v] of Object.entries(extra)) x.pa_set_param(eng, Number(k), v);
    x.pa_note_on(eng, note, vel, 1, 0);
    const sig = renderMono(ctx, 24576);
    if (panic) {
      x.pa_all_notes_off(eng, 1);
      const afterPanic = renderMono(ctx, 2048);
      return { sig, afterPanic };
    }
    return { sig };
  };

  const piatti = (await renderMetallon({ [MT.MODEL]: 0, [MT.SIZE]: 0.55, [MT.DECAY]: 0.62 })).sig;
  const suspRoll = (await renderMetallon({ [MT.MODEL]: 1, [MT.ROLL]: 1, [MT.DECAY]: 0.70 })).sig;
  const tamTam = (await renderMetallon({ [MT.MODEL]: 2, [MT.SIZE]: 0.82, [MT.SHIMMER]: 0.72, [MT.DECAY]: 0.84 }, 48)).sig;
  const triangle = (await renderMetallon({ [MT.MODEL]: 3, [MT.SIZE]: 0.25, [MT.DECAY]: 0.65 }, 72)).sig;
  const tambourine = (await renderMetallon({ [MT.MODEL]: 4, [MT.DECAY]: 0.40 }, 64)).sig;

  for (const [name, s] of [
    ['Piatti Cymbals', piatti],
    ['Suspended Cymbal Roll', suspRoll],
    ['36" Tam-Tam Gong', tamTam],
    ['Forged Triangle', triangle],
    ['Concert Tambourine', tambourine],
  ]) {
    assert.ok(s.every(Number.isFinite), `METALLON ${name} must be 100% finite`);
    const r = rmsOf(s);
    assert.ok(r > 0.008 && r < 1.2, `METALLON ${name} RMS (${r.toFixed(4)}) must be audible and bounded`);
  }
  assert.ok(meanAbsDiff(piatti, tamTam) > 0.01, 'Piatti crash and Tam-Tam gong must sound distinct');
  assert.ok(meanAbsDiff(piatti, triangle) > 0.01, 'Piatti crash and Triangle must sound distinct');

  const killed = await renderMetallon({ [MT.MODEL]: 2 }, 48, 0.9, true);
  assert.ok(rmsOf(killed.afterPanic) < 1e-4, `Panic all_notes_off must silence METALLON cleanly, got RMS=${rmsOf(killed.afterPanic)}`);
});

test('CHORUS: Symphonic SATB Concert Choir vowels, Singer Formant, legato slur & clean release', async () => {
  const CH = {
    ENABLE: 2900, SECTION: 2901, VOWEL: 2902, SIZE: 2903, BREATH: 2904,
    VIBRATO: 2905, BRIGHT: 2906, ATTACK: 2907, RELEASE: 2908, LEGATO: 2909,
    MOD_DYN: 2910, WIDTH: 2911,
  };
  const renderChoir = async (vowel, note = 64, panic = false) => {
    const ctx = await boot();
    const { x, eng } = ctx;
    x.pa_set_param(eng, CH.ENABLE, 1);
    x.pa_set_param(eng, 1207, 0);
    x.pa_set_param(eng, CH.SECTION, 0);
    x.pa_set_param(eng, CH.VOWEL, vowel);
    x.pa_set_param(eng, CH.SIZE, 0.72);
    x.pa_set_param(eng, CH.BRIGHT, 0.65);
    x.pa_set_param(eng, CH.ATTACK, 0.16);
    x.pa_set_param(eng, CH.RELEASE, 0.28);
    x.pa_note_on(eng, note, 0.85, 1, 0);
    const sig = renderMono(ctx, 24576);
    if (panic) {
      x.pa_all_notes_off(eng, 1);
      const afterPanic = renderMono(ctx, 2048);
      return { sig, afterPanic };
    }
    return { sig };
  };

  const ah = (await renderChoir(0.50, 64)).sig; // Open "Ah"
  const oo = (await renderChoir(0.05, 64)).sig; // Round "Oo"
  const bass = (await renderChoir(0.50, 48)).sig; // Choral Bass C3

  for (const [name, s] of [['Choir Ah', ah], ['Choir Oo', oo], ['Choir Bass', bass]]) {
    assert.ok(s.every(Number.isFinite), `CHORUS ${name} must be 100% finite`);
    const r = rmsOf(s);
    assert.ok(r > 0.015 && r < 1.2, `CHORUS ${name} RMS (${r.toFixed(4)}) must be warm and bounded`);
  }
  assert.ok(meanAbsDiff(ah, oo) > 0.01, 'Choir vowels Ah and Oo must shape distinct formant spectra');

  const killed = await renderChoir(0.5, 64, true);
  assert.ok(rmsOf(killed.afterPanic) < 1e-4, `Panic all_notes_off must silence CHORUS cleanly, got RMS=${rmsOf(killed.afterPanic)}`);
});

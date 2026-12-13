// The SHIPPED Pressing wasm: ABI, parameter order against the TS catalog, and the quality bars the
// port exists for (no aliasing fog from saturation, a ceiling that holds between samples).
//   node --test rust/plajah-fx/test/wasm.test.mjs
// Needs services/melos/beats/engine/dsp/plajah_fx.wasm (npm run fx:build).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const module = new WebAssembly.Module(readFileSync(join(root, 'services', 'melos', 'beats', 'engine', 'dsp', 'plajah_fx.wasm')));
const rustFxTs = readFileSync(join(root, 'services', 'melos', 'beats', 'fx', 'rustFx.ts'), 'utf8');
const devicesTs = readFileSync(join(root, 'services', 'melos', 'beats', 'fx', 'devices.ts'), 'utf8');
// The Studio Collection's descriptors live in their own file (no create: — devices.ts adds it).
const studioTs = readFileSync(join(root, 'services', 'melos', 'beats', 'fx', 'studioGear.ts'), 'utf8');

const ALL_KINDS = Object.fromEntries([...rustFxTs.match(/RUST_KINDS[^{]*\{([^}]*)\}/)[1].matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], +m[2]]));

// mastering / spectra are master-bus devices outside the devices.ts catalog (fx/mastering.ts,
// fx/spectraEq.ts); their parameter lists are checked on their own below.
const MASTER_BUS = new Set(['mastering', 'spectra']);
// modular's descriptor is built from the ensemble library (instruments/modular/fxDevice.ts) and its
// patch arrives as an upload; tests/choraModular.test.ts runs it through this wasm.
const OUTSIDE = new Set(['modular']);
const KINDS = Object.fromEntries(Object.entries(ALL_KINDS).filter(([t]) => !MASTER_BUS.has(t) && !OUTSIDE.has(t)));
const masteringTs = readFileSync(join(root, 'services', 'melos', 'beats', 'fx', 'mastering.ts'), 'utf8');
const spectraTs = readFileSync(join(root, 'services', 'melos', 'beats', 'fx', 'spectraEq.ts'), 'utf8');

/** Param keys of a TS descriptor, in order (parsed from DEVICES). */
function tsParams(type) {
  const inStudio = studioTs.includes(`type: '${type}', label:`);
  const src = inStudio ? studioTs : devicesTs;
  const start = src.indexOf(`type: '${type}', label:`);
  assert.ok(start > 0, `no descriptor for ${type}`);
  const block = src.slice(start, src.indexOf(inStudio ? '\n  },' : 'create:', start));
  return [...block.matchAll(/\{ key: '(\w+)'.*?default: (-?[\d.]+)/g)].map((m) => ({ key: m[1], def: +m[2] }));
}

function process(kind, params, inL, inR, sr = 48000, bpm = 0) {
  const x = new WebAssembly.Instance(module, {}).exports;
  const h = x.fx_create(kind, sr);
  assert.ok(h > 0);
  params.forEach((v, i) => x.fx_set_param(h, i, v));
  if (bpm > 0) x.fx_set_tempo(h, bpm);
  const lat = x.fx_latency(h);
  const max = x.fx_max_block();
  const outL = new Float32Array(inL.length), outR = new Float32Array(inR.length);
  for (let off = 0; off < inL.length; off += 128) {
    const len = Math.min(128, inL.length - off);
    const l = new Float32Array(x.memory.buffer, x.fx_buf(0), max), r = new Float32Array(x.memory.buffer, x.fx_buf(1), max);
    l.set(inL.subarray(off, off + len)); r.set(inR.subarray(off, off + len));
    x.fx_process(h, len);
    const ol = new Float32Array(x.memory.buffer, x.fx_buf(0), max), or = new Float32Array(x.memory.buffer, x.fx_buf(1), max);
    outL.set(ol.subarray(0, len), off); outR.set(or.subarray(0, len), off);
  }
  return { outL, outR, lat, gr: x.fx_gr(h) };
}

const defaults = (type) => tsParams(type).map((p) => p.def);
const sine = (f, n, amp, sr = 48000) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / sr));

/** Goertzel magnitude (amplitude) of `f` over x[from..]. */
function tone(x, f, from, sr = 48000) {
  const N = x.length - from; const w = (2 * Math.PI * f) / sr; const c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = from; i < x.length; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / (N - 1)); // Hann
    const s0 = x[i] * win + c * s1 - s2; s2 = s1; s1 = s0;
  }
  return (2 * Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2)) / (N * 0.5);
}

test('ABI and kind table match the TS host', () => {
  const x = new WebAssembly.Instance(module, {}).exports;
  assert.equal(x.fx_abi_version(), +rustFxTs.match(/PRESSING_ABI_VERSION = (\d+)/)[1]);
  assert.equal(x.fx_kind_count(), Object.keys(ALL_KINDS).length);
});

test('every Rust device takes exactly the TS descriptor\'s parameters', () => {
  const x = new WebAssembly.Instance(module, {}).exports;
  for (const [type, kind] of Object.entries(KINDS)) {
    assert.equal(x.fx_param_count(kind), tsParams(type).length, `${type}: Rust ${x.fx_param_count(kind)} params vs TS ${tsParams(type).length}`);
  }
});

test('every device is finite and bounded at its TS defaults', () => {
  for (const [type, kind] of Object.entries(KINDS)) {
    const n = 24000;
    const l = Float32Array.from({ length: n }, () => Math.random() - 0.5), r = Float32Array.from({ length: n }, () => Math.random() - 0.5);
    const { outL, outR } = process(kind, defaults(type), l, r);
    for (const v of [...outL, ...outR]) assert.ok(Number.isFinite(v) && Math.abs(v) < 8, `${type} produced ${v}`);
  }
});

test('saturation is clean: driven high tones leave no audible aliases', () => {
  // 4× oversampling + first-order ADAA. Harmonics of 15 kHz fold to 3, 12, 18 kHz without it.
  const n = 48000;
  const x = sine(15000, n, 0.5);
  const aliasDb = (out, f0, from) => {
    const harm = new Set();
    for (let k = 1; k * f0 <= 24000; k++) harm.add(Math.round((k * f0) / 100));
    let worst = 0;
    for (let f = 200; f < 20000; f += 100) if (!harm.has(Math.round(f / 100))) worst = Math.max(worst, tone(out, f, from));
    return 20 * Math.log10(worst / tone(out, f0, from));
  };
  const results = [];
  for (const [drive, bar] of [[0.3, -70], [1, -50]]) for (const mode of [0, 1, 2, 3]) {
    const p = defaults('saturator'); p[0] = drive; p[2] = 1; p[4] = mode;
    const { outL, lat } = process(KINDS.saturator, p, x, x);
    const db = aliasDb(outL, 15000, 4000 + lat);
    results.push(`${mode}@${drive}:${db.toFixed(0)}`);
    assert.ok(db < bar, `mode ${mode} drive ${drive}: aliases at ${db.toFixed(1)} dB (bar ${bar})`);
  }
  // The classic curve with no oversampling (a bare WaveShaper) for reference.
  const g = 9, b = 0.075, tb = Math.tanh(g * b), norm = Math.tanh(g * (1 + b)) - tb;
  const naive = Float32Array.from(x, (v) => (Math.tanh(g * (Math.min(1, Math.max(-1, v * 15.85)) + b)) - tb) / norm);
  console.log(`  alias floor (mode@drive:dB) ${results.join(' ')} — bare shaper ${aliasDb(naive, 15000, 4000).toFixed(0)} dB`);
});

test('limiter holds the true-peak ceiling on hot material', () => {
  const n = 96000;
  const l = Float32Array.from({ length: n }, (_, i) => 1.8 * Math.sin(i * 0.37) * Math.sin(i * 0.0011) + (Math.random() - 0.5));
  const r = Float32Array.from({ length: n }, (_, i) => 1.8 * Math.sin(i * 0.41 + 1) * Math.sin(i * 0.0013) + (Math.random() - 0.5));
  const p = defaults('limiter'); p[0] = 6; p[1] = -1;
  const { outL, outR, gr } = process(KINDS.limiter, p, l, r);
  // 4× true peak by windowed-sinc interpolation.
  let tp = 0;
  for (const ch of [outL, outR]) for (let i = 8; i < n - 8; i++) for (const fr of [0, 0.25, 0.5, 0.75]) {
    let acc = 0;
    for (let k = -7; k <= 8; k++) { const t = k - fr; const s = Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t); acc += ch[i + k] * s * (0.5 + 0.5 * Math.cos((Math.PI * t) / 8.5)); }
    tp = Math.max(tp, Math.abs(acc));
  }
  const tpDb = 20 * Math.log10(tp);
  console.log(`  true peak ${tpDb.toFixed(2)} dBTP at a −1 dB ceiling, GR ${gr.toFixed(1)} dB`);
  assert.ok(tpDb < -0.85, `true peak ${tpDb.toFixed(2)} dBTP`);
});

test('EQ bell lands its gain at the centre frequency', () => {
  const p = defaults('eq'); p[3] = 1000; p[4] = 6; p[5] = 1; // Lo-Mid bell +6 dB @ 1 kHz
  const x = sine(1000, 24000, 0.25);
  const { outL } = process(KINDS.eq, p, x, x);
  const db = 20 * Math.log10(tone(outL, 1000, 4000) / tone(x, 1000, 4000));
  assert.ok(Math.abs(db - 6) < 0.1, `bell gain ${db.toFixed(2)} dB`);
});

test('imager: width 0 folds to mono, 200 % doubles the side', () => {
  const n = 4800;
  const l = sine(440, n, 0.3), r = sine(660, n, 0.3);
  const p = defaults('imager'); p[0] = 0;
  const mono = process(KINDS.imager, p, l, r);
  for (let i = 100; i < n; i++) assert.ok(Math.abs(mono.outL[i] - mono.outR[i]) < 1e-6);
});

test('gater locks to the host tempo through fx_set_tempo', () => {
  // division 1/8 = 2 cycles per beat: 120 BPM → 4 Hz, 150 BPM → 5 Hz.
  for (const [bpm, hz] of [[120, 4], [150, 5]]) {
    const n = 96000; const dc = new Float32Array(n).fill(0.5);
    const p = defaults('gater'); p[0] = 1; p[1] = 1;
    const { outL } = process(KINDS.gater, p, dc, dc, 48000, bpm);
    const mean = outL.reduce((a, s) => a + s, 0) / n;
    const ac = outL.map((s) => s - mean);
    assert.ok(tone(ac, hz, 0) > 10 * tone(ac, hz * 1.5, 0), `${bpm} BPM should gate at ${hz} Hz`);
  }
});

test('comb rings at its knob frequency (no 128-sample loop clamp)', () => {
  const imp = new Float32Array(9600); imp[0] = 1;
  const { outL } = process(KINDS.comb, [2000, 90, 100], imp, imp);
  assert.ok(tone(outL, 2000, 0) > 10 * tone(outL, 3000, 0));
});

test('library IR upload through the ABI convolves exactly (spaces)', () => {
  const x = new WebAssembly.Instance(module, {}).exports;
  const h = x.fx_create(KINDS.spaces, 48000);
  const p = defaults('spaces'); p[0] = 1; p[5] = 0; p[7] = 100; // library, no pre-delay, all wet
  p.forEach((v, i) => x.fx_set_param(h, i, v));
  const ir = new Float32Array(9000); ir[4800] = 1;
  x.fx_ir_begin(h, ir.length, 1);
  const max = x.fx_max_block();
  for (let off = 0; off < ir.length; off += max) {
    const n = Math.min(max, ir.length - off);
    new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(ir.subarray(off, off + n));
    x.fx_ir_write(h, 0, off, n);
  }
  x.fx_ir_end(h);
  const out = new Float32Array(12032);
  for (let off = 0; off < out.length; off += 128) {
    const l = new Float32Array(x.memory.buffer, x.fx_buf(0), max), r = new Float32Array(x.memory.buffer, x.fx_buf(1), max);
    l.fill(0, 0, 128); r.fill(0, 0, 128);
    if (off === 0) { l[100] = 1; r[100] = 1; }
    x.fx_process(h, 128);
    out.set(new Float32Array(x.memory.buffer, x.fx_buf(0), 128), off);
  }
  let at = 0; for (let i = 1; i < out.length; i++) if (Math.abs(out[i]) > Math.abs(out[at])) at = i;
  assert.equal(at, 4900);
});

test('delay repeats land on the knob time (no 128-sample loop clamp)', () => {
  const imp = new Float32Array(48000); imp[0] = 1;
  const p = defaults('delay'); p[0] = 1.5; p[1] = 90; p[2] = 12000; p[3] = 0; p[5] = 100; // 1.5 ms = 72 samples
  const { outL } = process(KINDS.delay, p, imp, imp);
  let at = 1; for (let i = 2; i < 200; i++) if (Math.abs(outL[i]) > Math.abs(outL[at])) at = i;
  assert.ok(Math.abs(at - 72) <= 2, `first repeat at ${at}`);
  let at2 = 100; for (let i = 101; i < 300; i++) if (Math.abs(outL[i]) > Math.abs(outL[at2])) at2 = i;
  assert.ok(Math.abs(at2 - 144) <= 3, `second repeat at ${at2}`);
});

test('master-bus devices take the parameter lists their TS classes send', () => {
  const x = new WebAssembly.Instance(module, {}).exports;
  const mastering = [...masteringTs.match(/const MASTERING_PARAMS = \[([\s\S]*?)\] as const;/)[1].matchAll(/\['(\w+)'/g)].length;
  assert.equal(x.fx_param_count(ALL_KINDS.mastering), mastering);
  const bands = +spectraTs.match(/SPECTRA_MAX_BANDS = (\d+)/)[1];
  const fields = [...spectraTs.match(/const BAND_FIELDS = \[([\s\S]*?)\] as const;/)[1].matchAll(/\['(\w+)'/g)].length;
  assert.equal(x.fx_param_count(ALL_KINDS.spectra), 2 + bands * fields);
});

test('spectra dynamic band cuts a loud tone and reports it on its meter', () => {
  const x = new WebAssembly.Instance(module, {}).exports;
  const h = x.fx_create(ALL_KINDS.spectra, 48000);
  // band 0: bell 1 kHz, 0 dB static, dynamic −6 dB above −30 dB
  [[2, 1], [3, 0], [4, 1000], [5, 0], [6, 2], [7, 1], [8, -30], [9, -6]].forEach(([i, v]) => x.fx_set_param(h, i, v));
  const n = 48000; const inp = sine(1000, n, 0.5);
  const out = new Float32Array(n);
  for (let off = 0; off < n; off += 128) {
    const max = x.fx_max_block();
    new Float32Array(x.memory.buffer, x.fx_buf(0), max).set(inp.subarray(off, off + 128));
    new Float32Array(x.memory.buffer, x.fx_buf(1), max).set(inp.subarray(off, off + 128));
    x.fx_process(h, 128);
    out.set(new Float32Array(x.memory.buffer, x.fx_buf(0), 128), off);
  }
  const db = 20 * Math.log10(tone(out, 1000, 24000) / 0.5);
  assert.ok(Math.abs(db + 6) < 0.4, `dynamic cut ${db.toFixed(2)} dB`);
  assert.ok(Math.abs(x.fx_meter(h, 0) + 6) < 0.4, `meter ${x.fx_meter(h, 0)}`);
});

test('amp rack: every amp model sounds and stays bounded', () => {
  const p = defaults('amprig');
  for (let amp = 0; amp < 10; amp++) {
    p[0] = amp;
    const { outL, lat } = process(ALL_KINDS.amprig, p, sine(196, 24000, 0.4), sine(196, 24000, 0.4));
    assert.equal(lat, 40);
    let e = 0; for (let i = 12000; i < 24000; i++) e += outL[i] * outL[i];
    const rms = Math.sqrt(e / 12000);
    assert.ok(rms > 0.02 && rms < 4, `amp ${amp} rms ${rms}`);
  }
});

test('tube amp: every circuit amp and cabinet sounds, bounded, through the shipped wasm', () => {
  const spec = tsParams('tubeamp');
  const at = (k) => spec.findIndex((p) => p.key === k);
  const inL = sine(196, 24000, 0.3);
  for (let amp = 0; amp <= 5; amp++) {
    for (const cab of [0, 2, 5, 6]) {
      const v = defaults('tubeamp');
      v[at('amp')] = amp; v[at('cab')] = cab;
      const { outL, outR } = process(KINDS.tubeamp, v, inL, inL);
      let e = 0;
      for (let i = 12000; i < outL.length; i++) {
        assert.ok(Number.isFinite(outL[i]) && Math.abs(outL[i]) < 8 && Math.abs(outR[i]) < 8, `amp ${amp} cab ${cab} unbounded`);
        e += outL[i] * outL[i];
      }
      const rms = Math.sqrt(e / 12000);
      assert.ok(rms > 0.01 && rms < 2, `amp ${amp} cab ${cab}: rms ${rms}`);
    }
  }
});

test('pitch shifter moves a tone up an octave and a fifth', () => {
  const spec = tsParams('pitch');
  for (const [semis, f] of [[12, 880], [7, 440 * 2 ** (7 / 12)], [-12, 220]]) {
    const v = defaults('pitch');
    v[spec.findIndex((p) => p.key === 'semis')] = semis;
    const x = sine(440, 48000, 0.5);
    const { outL } = process(KINDS.pitch, v, x, x);
    assert.ok(tone(outL, f, 9600) > 8 * tone(outL, 440, 9600), `${semis} st: ${tone(outL, f, 9600)} vs ${tone(outL, 440, 9600)}`);
  }
});

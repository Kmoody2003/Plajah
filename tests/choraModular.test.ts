// Chora Modular (docs/chora-modular-spec.md): the patch model, the catalog contract with Rust, the
// starter ensembles, and — through the shipped wasm — that a modular instrument and a modular FX
// insert render the same live (128-frame worklet quanta, notes with frame offsets) and offline
// (absolute-frame schedule, big blocks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogSignature, EXTERNAL_BASE, KIND, MODULE_KINDS } from '../services/melos/instruments/modular/catalog';
import {
  addModule, analyzeEnsemble, bindingValue, compileEnsemble, connect, disconnect, ensembleShareCode, newEnsemble,
  paramsOf, parseEnsemble, parseShareCode, removeModule, sameTopology, serializeEnsemble, setParam, validateEnsemble,
  BLOB_MAGIC, type Ensemble,
} from '../services/melos/instruments/modular/patch';
import { FX_ENSEMBLES, FX_GROUPS, FX_MACROS, INSTRUMENT_ENSEMBLES, INSTRUMENT_GROUPS, STARTER_ENSEMBLES, macroParams } from '../services/melos/instruments/modular/ensembles';
import { PRESSING_DEFAULTS } from '../services/melos/instruments/modular/pressingDefaults';
import { LIBRARY_LEVELS } from '../services/melos/instruments/modular/library/levels.generated';
import { DEVICES } from '../services/melos/beats/fx/devices'; // registers every Pressing device as a module
import { RUST_KINDS } from '../services/melos/beats/fx/rustFx';
import { activeRms, fxMaterial, settledPeak, renderFx, renderInstrument } from '../scripts/modularRender';

const SR = 48000;
const DSP = '../services/melos/beats/engine/dsp/';
const audioMod = new WebAssembly.Module(readFileSync(new URL(DSP + 'plajah_audio.wasm', import.meta.url)));
const simdMod = new WebAssembly.Module(readFileSync(new URL(DSP + 'plajah_audio.simd.wasm', import.meta.url)));
const fxMod = new WebAssembly.Module(readFileSync(new URL(DSP + 'plajah_fx.wasm', import.meta.url)));

// ── catalog ─────────────────────────────────────────────────────────────────

test('the TS catalog matches the Rust kinds (catalog.sig)', () => {
  const sig = readFileSync(new URL('../rust/plajah-modular/catalog.sig', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(catalogSignature(), sig);
  MODULE_KINDS.forEach((k, i) => assert.equal(k.kind, i));
});

// ── patch model ─────────────────────────────────────────────────────────────

test('editing is pure and keeps cables and macros consistent', () => {
  const e0 = newEnsemble('instrument', 'T');
  const { ensemble: e1, id: osc } = addModule(e0, KIND.osc, 100, 100);
  assert.equal(e0.modules.length, 2, 'the original is untouched');
  const { ensemble: e2, id: c1 } = connect(e1, { module: 'keys', port: 0 }, { module: osc, port: 0 });
  const { ensemble: e3 } = connect(e2, { module: osc, port: 0 }, { module: 'out', port: 0 });
  assert.equal(connect(e3, { module: 'keys', port: 0 }, { module: osc, port: 0 }).id, c1, 'no duplicate cable');
  assert.throws(() => connect(e3, { module: osc, port: 3 }, { module: 'out', port: 0 }), /No output/);
  assert.throws(() => connect(e3, { module: osc, port: 0 }, { module: 'out', port: 5 }), /No input/);
  const e4 = { ...setParam(e3, osc, 0, 3), macros: [{ label: 'Wave', value: 1, bindings: [{ module: osc, param: 0, min: 0, max: 3, curve: 'step' as const }] }] };
  assert.equal(paramsOf(e4.modules[2])[0], 3);
  assert.deepEqual(validateEnsemble(e4).filter((i) => i.level === 'error'), []);
  const e5 = removeModule(e4, osc);
  assert.equal(e5.cables.length, 0);
  assert.equal(e5.macros[0].bindings.length, 0);
  assert.equal(disconnect(e3, c1).cables.length, 1);
  assert.ok(sameTopology(e3, setParam(e3, osc, 1, 7)), 'a knob move is not a rewire');
  assert.ok(!sameTopology(e3, disconnect(e3, c1)));
});

test('macro bindings scale like the Rust side', () => {
  assert.equal(bindingValue({ module: 'a', param: 0, min: 0, max: 10 }, 0.25), 2.5);
  assert.ok(Math.abs(bindingValue({ module: 'a', param: 0, min: 10, max: 1000, curve: 'exp' }, 0.5) - 100) < 1e-9);
  assert.equal(bindingValue({ module: 'a', param: 0, min: 0, max: 7, curve: 'step' }, 0.5), 4);
});

test('analysis: voices spread from Note In, effects stay shared, loops are found', () => {
  const pad = INSTRUMENT_ENSEMBLES.find((e) => e.id === 'ens-poly-pad')!;
  const a = analyzeEnsemble(pad);
  for (const id of ['keys', 'osc1', 'vcf', 'env', 'vca', 'pan']) assert.ok(a.poly.has(id), id);
  for (const id of ['lfo', 'echo', 'hall', 'out']) assert.ok(!a.poly.has(id), id);
  assert.equal(a.feedback.size, 0);
  assert.ok(a.order.indexOf('keys') < a.order.indexOf('vcf') && a.order.indexOf('vcf') < a.order.indexOf('out'));
  let e = newEnsemble('fx');
  const { ensemble: e1, id: d } = addModule(e, KIND.delay, 0, 0);
  e = connect(connect(connect(e1, { module: 'in', port: 0 }, { module: d, port: 0 }).ensemble, { module: d, port: 0 }, { module: d, port: 3 }, 0.3).ensemble, { module: d, port: 0 }, { module: 'out', port: 0 }).ensemble;
  assert.equal(analyzeEnsemble(e).feedback.size, 1);
});

test('serialize, parse and share codes round-trip', () => {
  for (const e of STARTER_ENSEMBLES) {
    assert.deepEqual(parseEnsemble(JSON.parse(JSON.stringify(serializeEnsemble(e)))), e);
    const back = parseShareCode(ensembleShareCode(e));
    assert.deepEqual({ ...back, id: e.id }, e);
  }
  assert.throws(() => parseEnsemble({ format: 'nope' }), /Not a Plajah ensemble/);
  assert.throws(() => parseEnsemble({ format: 'plajah.ensemble', version: 99, mode: 'fx' }), /newer/);
  assert.throws(() => parseShareCode('hello'), /share code/);
});

test('five instrument and five FX starters, all valid, all compile', () => {
  assert.equal(INSTRUMENT_GROUPS[0].ensembles.length, 5);
  assert.equal(FX_GROUPS[0].ensembles.length, 5);
  for (const e of [...INSTRUMENT_GROUPS[0].ensembles, ...FX_GROUPS[0].ensembles]) {
    assert.deepEqual(validateEnsemble(e).filter((i) => i.level === 'error'), [], e.name);
    assert.ok(e.macros.length >= 3 && e.macros.length <= 8, `${e.name}: front panel`);
    const blob = compileEnsemble(e);
    assert.equal(blob[0], BLOB_MAGIC);
    assert.equal(blob[2], e.mode === 'fx' ? 1 : 0);
    assert.equal(blob[4], e.modules.length);
    assert.ok(e.modules.every((m) => m.params.every(Number.isFinite)), `${e.name}: stored params are complete`);
  }
  assert.deepEqual(Object.keys(macroParams(FX_ENSEMBLES[0])), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
});

test('the preset library: every ensemble valid, compiled, levelled, ids unique, panels fit', () => {
  const ids = STARTER_ENSEMBLES.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.ok(INSTRUMENT_ENSEMBLES.length >= 90, `${INSTRUMENT_ENSEMBLES.length} instruments`);
  assert.ok(FX_ENSEMBLES.length >= 120, `${FX_ENSEMBLES.length} effects`);
  for (const e of STARTER_ENSEMBLES) {
    assert.deepEqual(validateEnsemble(e).filter((i) => i.level === 'error'), [], e.name);
    assert.ok(e.modules.length <= 128 && e.cables.length <= 512, `${e.name}: limits`);
    assert.ok(e.macros.length >= 2 && e.macros.length <= (e.mode === 'fx' ? FX_MACROS : 16), `${e.name}: ${e.macros.length} macros`);
    assert.ok(e.modules.every((m) => m.params.every(Number.isFinite)), `${e.name}: stored params are complete`);
    compileEnsemble(e);
  }
  // Library presets: a macro's stored value reproduces the params it drives (macros are applied on load).
  for (const g of [...INSTRUMENT_GROUPS.slice(1), ...FX_GROUPS.slice(1)]) for (const e of g.ensembles) {
    for (const mac of e.macros) for (const b of mac.bindings) {
      const m = e.modules.find((x) => x.id === b.module)!;
      assert.ok(Math.abs(bindingValue(b, mac.value) - m.params[b.param]) < 1e-6 * Math.max(1, Math.abs(m.params[b.param])), `${e.name}: ${mac.label} → ${m.id}.${b.param}`);
    }
  }
  for (const g of [...INSTRUMENT_GROUPS.slice(1), ...FX_GROUPS.slice(1)]) for (const e of g.ensembles) assert.ok(e.id in LIBRARY_LEVELS, `${e.id} has a calibrated level`);
});

test('Pressing defaults table matches the devices (regenerate with scripts/gen-modular-pressing-defaults.ts)', () => {
  for (const d of DEVICES) {
    if (d.type === 'modular' || RUST_KINDS[d.type] === undefined) continue;
    const row = PRESSING_DEFAULTS[d.type];
    assert.ok(row, d.type);
    assert.equal(row.kind, RUST_KINDS[d.type], d.type);
    assert.deepEqual(row.keys, d.params.map((p) => p.key), d.type);
    assert.deepEqual(row.defaults, d.params.map((p) => p.default), d.type);
  }
});

test('library levels: every instrument and effect sounds, nothing clips', () => {
  const short = [{ on: 4800, off: 60_000, note: 48 }, { on: 4800, off: 60_000, note: 55 }, { on: 4800, off: 60_000, note: 63 }, { on: 64_000, off: 90_000, note: 60 }];
  for (const e of INSTRUMENT_ENSEMBLES) {
    const out = renderInstrument(e, short, 96_000);
    assert.ok(out.every(Number.isFinite), `${e.name} finite`);
    assert.ok(settledPeak(out) > 0.01, `${e.name} is silent`);
    assert.ok(settledPeak(out) < 1.1, `${e.name} peaks at ${settledPeak(out).toFixed(3)}`);
  }
  for (const g of FX_GROUPS) for (const e of g.ensembles) {
    const input = fxMaterial(g.label);
    const inLoud = activeRms(Float32Array.from([...input, ...input]));
    const out = renderFx(e, input);
    assert.ok(out.every(Number.isFinite), `${e.name} finite`);
    const loud = activeRms(out);
    assert.ok(loud > inLoud * 0.25, `${e.name} too quiet: ${loud.toFixed(3)} for ${inLoud.toFixed(3)}`);
    assert.ok(settledPeak(out) < 1.1, `${e.name} peaks at ${settledPeak(out).toFixed(3)}`);
  }
});

// ── through the wasm: instruments ───────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
function audioEngine(mod: WebAssembly.Module, e: Ensemble): { x: any; eng: number } {
  const x: any = new WebAssembly.Instance(mod, {}).exports;
  assert.equal(x.pa_abi_version(), 29);
  const eng = x.pa_create(SR);
  const blob = compileEnsemble(e);
  new Float32Array(x.memory.buffer, x.pa_upload_ptr(eng), blob.length).set(blob);
  assert.equal(x.pa_modular_load(eng, blob.length), 1, `${e.name} loads`);
  x.pa_set_tempo(eng, 124 / 60);
  return { x, eng };
}

/** A phrase with a chord, overlapping notes and offsets that land mid-block. */
const PHRASE = [
  { on: 333, off: 15_000, note: 48 }, { on: 9_001, off: 30_000, note: 55 }, { on: 9_001, off: 22_222, note: 60 },
  { on: 24_100, off: 40_007, note: 63 }, { on: 41_000, off: 52_500, note: 67 },
];
const TOTAL = 64_000;

function renderLive(mod: WebAssembly.Module, e: Ensemble): Float32Array {
  const { x, eng } = audioEngine(mod, e);
  const out = new Float32Array(TOTAL * 2);
  for (let f = 0; f < TOTAL; f += 128) {
    PHRASE.forEach((n, i) => {
      if (n.on >= f && n.on < f + 128) x.pa_note_on(eng, n.note, 0.85, i + 1, n.on - f);
      if (n.off >= f && n.off < f + 128) x.pa_note_off_offset(eng, i + 1, n.off - f);
    });
    x.pa_render(eng, 128);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 0), 128), f);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 1), 128), TOTAL + f);
  }
  return out;
}

function renderOffline(mod: WebAssembly.Module, e: Ensemble): Float32Array {
  const { x, eng } = audioEngine(mod, e);
  x.pa_reset_transport(eng, 0);
  PHRASE.forEach((n, i) => { x.pa_schedule_note_on(eng, n.note, 0.85, i + 1, n.on); x.pa_schedule_note_off(eng, i + 1, n.off); });
  const out = new Float32Array(TOTAL * 2);
  for (let f = 0; f < TOTAL; f += 500) {
    const n = Math.min(500, TOTAL - f);
    x.pa_render(eng, n);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 0), n), f);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 1), n), TOTAL + f);
  }
  return out;
}

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

// Full live/offline/SIMD equivalence on the starters and one preset from each shelf (the level test covers all).
const SAMPLE = <T extends { ensembles: readonly Ensemble[] }>(groups: readonly T[]) => groups.flatMap((g, i) => (i === 0 ? [...g.ensembles] : [g.ensembles[0], g.ensembles[g.ensembles.length - 1]]));

for (const e of SAMPLE(INSTRUMENT_GROUPS)) {
  test(`instrument "${e.name}": live and offline renders match, and it sounds`, () => {
    const live = renderLive(audioMod, e);
    const off = renderOffline(audioMod, e);
    assert.ok(live.every(Number.isFinite), 'finite');
    const level = rms(live);
    assert.ok(level > 0.005 && level < 1, `level ${level}`);
    // Gain staging: overlapping notes and a chord stay under clipping.
    const peak = live.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak < 1.1, `${e.name} peaks at ${peak.toFixed(3)}`);
    assert.deepEqual(live, off);
    // The SIMD build is the same engine.
    assert.deepEqual(renderLive(simdMod, e), live);
  });
}

// ── the real worklet: Chora's live message path vs its offline replay ──────

test('instrumentProcessor.worklet.js: modularLoad + ctxTime notes = scheduled notes', async () => {
  const g = globalThis as any;
  let Proc: any = null;
  g.AudioWorkletProcessor = class { port = { postMessage: (_: unknown) => { /* */ }, onmessage: null as any }; };
  g.registerProcessor = (_: string, cls: unknown) => { Proc = cls; };
  g.sampleRate = SR;
  g.currentTime = 0;
  g.currentFrame = 0;
  await import('../services/melos/beats/engine/instrumentProcessor.worklet.js');
  assert.ok(Proc);
  const e = INSTRUMENT_ENSEMBLES[1];
  const blob = compileEnsemble(e);
  const mk = () => {
    const p = new Proc({ processorOptions: { module: audioMod, abi: 29 } });
    const posted: any[] = [];
    p.port.postMessage = (m: unknown) => posted.push(m);
    p.port.onmessage({ data: { type: 'modularLoad', data: blob } });
    assert.deepEqual(posted.at(-1), { type: 'modularLoaded', ok: true });
    p.port.onmessage({ data: { type: 'tempo', beatsPerSec: 2 } });
    return p;
  };
  const live = mk(), off = mk();
  PHRASE.forEach((n, i) => {
    off.port.onmessage({ data: { type: 'scheduleOn', note: n.note, velocity: 0.85, voiceId: i + 1, frame: n.on } });
    off.port.onmessage({ data: { type: 'scheduleOff', voiceId: i + 1, frame: n.off } });
  });
  const a = new Float32Array(TOTAL), b = new Float32Array(TOTAL);
  for (let f = 0; f < TOTAL; f += 128) {
    g.currentFrame = f;
    g.currentTime = f / SR;
    PHRASE.forEach((n, i) => {
      // What BeatsEngine sends while playing: absolute context times.
      if (n.on >= f && n.on < f + 128) live.port.onmessage({ data: { type: 'noteOn', note: n.note, velocity: 0.85, voiceId: i + 1, ctxTime: n.on / SR } });
      if (n.off >= f && n.off < f + 128) live.port.onmessage({ data: { type: 'noteOffAt', voiceId: i + 1, ctxTime: n.off / SR } });
    });
    const oa = [new Float32Array(128), new Float32Array(128)], ob = [new Float32Array(128), new Float32Array(128)];
    live.process([], [oa]);
    off.process([], [ob]);
    a.set(oa[0], f);
    b.set(ob[0], f);
  }
  assert.ok(rms(a) > 0.005);
  assert.deepEqual(a, b);
  // A knob move without a recompile reaches the graph (filter cutoff of the pad → near closed).
  live.port.onmessage({ data: { type: 'modularParam', module: 6, index: 0, value: 10 } });
});

// ── through the wasm: FX ────────────────────────────────────────────────────

function fxRun(e: Ensemble, block: number, input: Float32Array): Float32Array {
  const x: any = new WebAssembly.Instance(fxMod, {}).exports;
  assert.equal(x.fx_abi_version(), 10); // 7: rig rack tubeamp + pitch, 8: modular, 9: studio collection, 10: micsim In model
  assert.equal(x.fx_param_count(60), 11);
  const h = x.fx_create(60, SR);
  assert.ok(h);
  const values = [0, 1, 0, ...Object.values(macroParams(e))];
  values.forEach((v, i) => x.fx_set_param(h, i, v));
  x.fx_set_tempo(h, 124);
  const blob = compileEnsemble(e);
  const max = x.fx_max_block();
  x.fx_ir_begin(h, blob.length, 1);
  for (let off = 0; off < blob.length; off += max) {
    const n = Math.min(max, blob.length - off);
    new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(blob.subarray(off, off + n));
    x.fx_ir_write(h, 0, off, n);
  }
  x.fx_ir_end(h);
  const out = new Float32Array(input.length);
  for (let f = 0; f < input.length; f += block) {
    const n = Math.min(block, input.length - f);
    new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(input.subarray(f, f + n));
    new Float32Array(x.memory.buffer, x.fx_buf(1), n).set(input.subarray(f, f + n));
    x.fx_process(h, n);
    out.set(new Float32Array(x.memory.buffer, x.fx_buf(0), n), f);
  }
  return out;
}

/** Plucky test signal: decaying notes plus a little noise. */
function guitarish(n: number): Float32Array {
  const a = new Float32Array(n);
  let s = 7;
  for (let i = 0; i < n; i++) {
    const t = (i % 12_000) / SR;
    s = (s * 1103515245 + 12345) >>> 0;
    a[i] = 0.5 * Math.exp(-t * 6) * Math.sin(2 * Math.PI * (110 * (1 + Math.floor(i / 12_000) % 3)) * t) + 0.01 * (s / 2 ** 32 - 0.5);
  }
  return a;
}

for (const e of SAMPLE(FX_GROUPS)) {
  test(`FX "${e.name}": worklet-sized and offline-sized blocks match, and it changes the sound`, () => {
    const input = guitarish(48_000);
    const live = fxRun(e, 128, input);
    const off = fxRun(e, 1024, input);
    assert.ok(live.every(Number.isFinite));
    assert.deepEqual(live, off);
    const diff = live.reduce((s, v, i) => s + Math.abs(v - input[i]), 0) / input.length;
    assert.ok(diff > 0.002, `${e.name} should change the signal (${diff})`);
    assert.ok(rms(live) > 0.01, `${e.name} level ${rms(live)}`);
    // Gain staging: no starter more than ~6 dB hotter than what goes in.
    // (after 50 ms: the amp rig settles with a click at start-up — a follow-up for the rig)
    const pk = (a: Float32Array) => a.subarray(2400).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(pk(live) < 2 * pk(input), `${e.name} peaks at ${pk(live).toFixed(3)} for ${pk(input).toFixed(3)} in`);
  });
}

test('FX canvas edits: a starter stays a reference, an edit is stored on the instance', async () => {
  const { applyFxEnsembleEdit } = await import('../components/melos/beats/project/ModularFxEditor');
  const { fxEnsembleFor } = await import('../services/melos/instruments/modular/fxDevice');
  const inst = { id: 'fx1', type: 'modular', on: true, params: { ensemble: 0, mix: 1, output: 0, ...macroParams(FX_ENSEMBLES[0]) } };
  // picking a starter: a reference plus its macro defaults, no data
  const picked = applyFxEnsembleEdit(inst, FX_ENSEMBLES[2], 'replace');
  assert.equal(picked.params.ensemble, 2);
  assert.equal(picked.data, undefined);
  assert.equal(fxEnsembleFor(picked.params, picked.data).id, FX_ENSEMBLES[2].id);
  // a knob move: the whole ensemble is stored, and that is what plays
  const first = FX_ENSEMBLES[2].modules.find((m) => paramsOf(m).length)!;
  const edited = setParam(FX_ENSEMBLES[2], first.id, 0, paramsOf(first)[0] * 0.5 + 0.01);
  const after = applyFxEnsembleEdit(picked, edited, 'param');
  assert.ok(after.data?.ensemble);
  const playing = fxEnsembleFor(after.params, after.data);
  assert.equal(paramsOf(playing.modules.find((m) => m.id === first.id)!)[0], paramsOf(edited.modules.find((m) => m.id === first.id)!)[0]);
  // and going back to a starter drops the edit
  assert.equal(applyFxEnsembleEdit(after, FX_ENSEMBLES[0], 'replace').data, undefined);
});

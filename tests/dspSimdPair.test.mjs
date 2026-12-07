// The DSP core ships twice: plajah_audio.wasm (scalar, for old TV browsers) and
// plajah_audio.simd.wasm (simd128, picked by InstrumentHost where supported). Both must come from
// the same source. `npm run audio:build` writes plajah_audio.build.json with both hashes; this
// fails when a file was rebuilt or replaced on its own.
//   node --test tests/dspSimdPair.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const dir = new URL('../services/melos/beats/engine/dsp/', import.meta.url);
const sha = (f) => createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex').slice(0, 12);

test('scalar and SIMD DSP cores are a matched pair', () => {
  const pair = JSON.parse(readFileSync(new URL('plajah_audio.build.json', dir), 'utf8'));
  assert.equal(sha('plajah_audio.wasm'), pair.scalar, 'plajah_audio.wasm changed without the SIMD build: run npm run audio:build');
  assert.equal(sha('plajah_audio.simd.wasm'), pair.simd, 'plajah_audio.simd.wasm changed without the scalar build: run npm run audio:build');
});

test('both cores speak the same ABI and render the same notes', async () => {
  const boot = async (f) => {
    const x = new WebAssembly.Instance(await WebAssembly.compile(readFileSync(new URL(f, dir))), {}).exports;
    const e = x.pa_create(48000);
    x.pa_set_param(e, 1900, 1); x.pa_set_param(e, 1901, 3); // LYRA sax
    x.pa_note_on(e, 62, 0.8, 1, 0);
    let sum = 0;
    for (let i = 0; i < 375; i++) { x.pa_render(e, 128); for (const v of new Float32Array(x.memory.buffer, x.pa_out_ptr(e, 0), 128)) sum += v * v; }
    return { abi: x.pa_abi_version(), sum };
  };
  const a = await boot('plajah_audio.wasm');
  const b = await boot('plajah_audio.simd.wasm');
  assert.equal(a.abi, b.abi);
  assert.ok(a.sum > 0);
  assert.ok(Math.abs(a.sum - b.sum) / a.sum < 1e-3, `energy differs: ${a.sum} vs ${b.sum}`);
});

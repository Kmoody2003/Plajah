// Speed of FULGUR presets in the shipped WebAssembly engine (what the browser runs): plays the
// calibration phrase (palm-muted power chords, a held open chord, a lead line) through each preset
// and prints how many times faster than real time it renders.
//
//   npx tsx scripts/audio/fulgurWasmBench.ts [preset-id,...] [--simd]
import fs from 'node:fs';
import path from 'node:path';
import { FULGUR_PRESETS } from '../../services/melos/instruments/fulgur/presets';
import { fulgurEngineParams, newFulgurPatch } from '../../services/melos/instruments/fulgur/patch';

const SR = 48000;
const simd = process.argv.includes('--simd');
const only = process.argv.slice(2).find((a) => !a.startsWith('--'))?.split(',');
const file = path.resolve(`services/melos/beats/engine/dsp/plajah_audio${simd ? '.simd' : ''}.wasm`);
const mod = new WebAssembly.Module(fs.readFileSync(file));
type W = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };

// [start s, midi, velocity, length s]
const notes: Array<[number, number, number, number]> = [];
let t = 0;
for (const root of [40, 43, 45, 40]) {
  for (let r = 0; r < 4; r++) {
    [0, 7, 12].forEach((iv, j) => notes.push([t + j * 0.008, root + iv, 0.85, 0.2]));
    t += 0.25;
  }
}
[40, 47, 52, 56, 59, 64].forEach((m, j) => notes.push([t + j * 0.012, m, 0.8, 1.6]));
t += 1.8;
[64, 67, 69, 71, 74, 71, 69, 67].forEach((m, j) => notes.push([t + j * 0.22, m, 0.8, 0.24]));
const dur = t + 8 * 0.22 + 1.0;

for (const p of FULGUR_PRESETS) {
  if (only && !only.includes(p.id)) continue;
  const x = new WebAssembly.Instance(mod, {}).exports as unknown as W;
  const eng = x.pa_create(SR);
  x.pa_set_layout(eng, 0);
  for (const [k, v] of fulgurEngineParams(newFulgurPatch(p.id))) x.pa_set_param(eng, k, v);
  x.pa_reset_transport(eng, 0);
  notes.forEach(([at, m, vel, len], i) => {
    x.pa_schedule_note_on(eng, m, vel, i + 1, Math.round(at * SR));
    x.pa_schedule_note_off(eng, i + 1, Math.round((at + len) * SR));
  });
  const frames = Math.round(dur * SR);
  const B = 128;
  // the first block warms the amp up (tube operating points) — keep it out of the timing
  x.pa_render(eng, B);
  const t0 = performance.now();
  for (let d = B; d < frames; d += B) x.pa_render(eng, Math.min(B, frames - d));
  const secs = (performance.now() - t0) / 1000;
  x.pa_destroy(eng);
  console.log(`${p.id.padEnd(26)} ${(dur / secs).toFixed(2)}x real time`);
}

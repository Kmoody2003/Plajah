// Every KLASMA preset must fall silent after note-off: no feedback loop (Shimmer, glitch buffer,
// comb, delay) may sustain or build noise. Renders through the shipped scalar wasm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KLASMA_PRESETS } from '../services/melos/instruments/klasma/presets';
import { klasmaEngineParams, newKlasmaPatch } from '../services/melos/instruments/klasma/patch';

const SR = 48000;
const mod = new WebAssembly.Module(readFileSync(new URL('../services/melos/beats/engine/dsp/plajah_audio.wasm', import.meta.url)));
const db = (x: number) => 10 * Math.log10(x + 1e-20);

function tailLevels(presetId: string): { held: number; tail: number[] } {
  const p = KLASMA_PRESETS.find((x) => x.id === presetId)!;
  const x: any = new WebAssembly.Instance(mod, {}).exports;
  const e = x.pa_create(SR);
  for (const [i, v] of klasmaEngineParams(newKlasmaPatch(p))) x.pa_set_param(e, i, v);
  x.pa_set_tempo(e, 140 / 60);
  // Three notes in a row (noise must not build up across repeats), then 8 s of nothing.
  const secs = 11, blocks = Math.ceil((secs * SR) / 128);
  const on = [0, 0.8, 1.6].map((t) => Math.round((t * SR) / 128)), off = on.map((b) => b + Math.round((0.6 * SR) / 128));
  const win = new Float64Array(secs); let held = 0;
  for (let b = 0; b < blocks; b++) {
    on.forEach((ob, k) => { if (b === ob) x.pa_note_on(e, p.note, 0.9, k + 1, 0); });
    off.forEach((fb, k) => { if (b === fb) x.pa_note_off(e, k + 1); });
    x.pa_render(e, 128);
    const L = new Float32Array(x.memory.buffer, x.pa_out_ptr(e, 0), 128), R = new Float32Array(x.memory.buffer, x.pa_out_ptr(e, 1), 128);
    const sec = Math.floor((b * 128) / SR);
    for (let i = 0; i < 128; i++) { const v = L[i] * L[i] + R[i] * R[i]; assert.ok(Number.isFinite(v), `${presetId} not finite`); win[sec] += v; if (sec < 2) held = Math.max(held, v); }
  }
  return { held: db(held), tail: Array.from(win, (s) => db(s / SR)) };
}

test('every KLASMA preset decays to silence after note-off', () => {
  const bad: string[] = [];
  for (const p of KLASMA_PRESETS) {
    const { tail } = tailLevels(p.id);
    // Last note released at 2.2 s. From 4 s on every second must be quieter than the one before
    // (≥ 3 dB, i.e. no loop sustaining or building), and the last second well below audibility.
    const rising = tail.slice(4).some((v, i, a) => i > 0 && v > -95 && v > a[i - 1] - 3);
    if (rising || tail[10] > -75) bad.push(`${p.id}: ${tail.map((v) => v.toFixed(0)).join(' ')}`);
  }
  assert.deepEqual(bad, [], `presets still sounding long after note-off:\n${bad.join('\n')}`);
});

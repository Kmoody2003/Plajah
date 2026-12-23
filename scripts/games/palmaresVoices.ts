/** The melodic players of the Palmares songs: Plajah's own modelled instruments, one engine each, rendered offline. */
import { RV } from '../../services/melos/instruments/soma/params';
import { tonosEngineParams, tonosPatchFor } from '../../services/melos/instruments/tonos/patch';
import { newVelaPatch, velaEngineParams } from '../../services/melos/instruments/vela/patch';
import { VELA_PRESETS } from '../../services/melos/instruments/vela/presets';
import { PNEUMA_PRESETS } from '../../services/melos/instruments/vela/suite';
import { newOrchestraPatch, orchestraEngineParams } from '../../services/melos/instruments/orchestra/patch';
import { orchestraPresetById } from '../../services/melos/instruments/orchestra/presets';
export type Wasm = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
export interface Note { at: number; dur: number; key: number; vel: number; bend?: number }
export function voiceParams(id: string): Array<[number, number]> {
  if (id.startsWith('tonos-')) return tonosEngineParams(tonosPatchFor(id));
  const v = [...PNEUMA_PRESETS, ...VELA_PRESETS].find((p) => p.id === id); if (v) return velaEngineParams(newVelaPatch(v));
  const o = orchestraPresetById(id); if (!o) throw new Error(`no voice ${id}`); return orchestraEngineParams(newOrchestraPatch(o.family, o));
}
/** Tongues and bars: each key by itself, evened out most of the way, as a maker files them until none is lost. */
export function strike(mod: WebAssembly.Module, sr: number, id: string, notes: Note[], frames: number, room: number): [Float32Array, Float32Array] {
  const L = new Float32Array(frames), R = new Float32Array(frames), keys = [...new Set(notes.map((n) => n.key))], got = keys.map((k) => { const own = notes.filter((n) => n.key === k), [l, r] = sing(mod, sr, id, own, frames, room); let e = 0, m = 0; for (const n of own) { const a = Math.max(0, Math.round(n.at * sr)); for (let i = a; i < a + sr * 0.3 && i < frames; i++) { e += l[i] ** 2 + r[i] ** 2; m++; } } return { l, r, rms: Math.sqrt(e / m) + 1e-9 }; });
  const top = Math.max(...got.map((g) => g.rms)); for (const g of got) { const k = (top / g.rms) ** 0.82; for (let i = 0; i < frames; i++) { L[i] += g.l[i] * k; R[i] += g.r[i] * k; } } return [L, R];
}
export function sing(mod: WebAssembly.Module, sr: number, id: string, notes: Note[], frames: number, room: number): [Float32Array, Float32Array] {
  const x = new WebAssembly.Instance(mod, {}).exports as unknown as Wasm, eng = x.pa_create(sr); for (const [k, v] of voiceParams(id)) x.pa_set_param(eng, k, k === RV.MIX ? room : v);
  if (/kalimba/.test(id)) { x.pa_set_param(eng, 1004, 0.44); x.pa_set_param(eng, 1008, 0); } // a steel tongue rings on; the preset is cut short for a fast arpeggio
  if (/marimba/.test(id)) x.pa_set_param(eng, 1004, 0.3);
  const L = new Float32Array(frames), R = new Float32Array(frames), l = x.pa_out_ptr(eng, 0), r = x.pa_out_ptr(eng, 1); let at = 0, quiet = 0; // nothing is worked out once the last note has rung away
  const run = (to: number) => { while (at < to) { if (at > quiet) { at = to; break; } const n = Math.min(128, to - at); x.pa_render(eng, n); L.set(new Float32Array(x.memory.buffer, l, n), at); R.set(new Float32Array(x.memory.buffer, r, n), at); at += n; } };
  const ev = notes.flatMap((n, i) => [{ t: n.at, on: true, n, i }, { t: n.at + n.dur, on: false, n, i }]).sort((a, b) => a.t - b.t || Number(a.on) - Number(b.on));
  for (const e of ev) { run(Math.min(frames, Math.max(0, Math.round(e.t * sr)))); quiet = Math.max(quiet, at + sr * 4); if (e.on) x.pa_note_on(eng, e.n.key, e.n.vel, e.i + 1, 0); else x.pa_note_off(eng, e.i + 1); }
  run(frames); x.pa_destroy(eng); return [L, R];
}

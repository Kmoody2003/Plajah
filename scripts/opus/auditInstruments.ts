// Opus 8.4 instrument audit: renders every orchestral chair alone through the real
// plajah_audio.wasm and prints objective tone metrics, so changes can be measured, not guessed.
//
//   npx tsx scripts/opus/auditInstruments.ts [outDir]
//
// For each chair three test phrases are rendered:
//   A. legato line (8 notes, mf) through the full Opus chain, hall off (dry)
//   B. one long note, crescendo pp -> ff (Opus chain dry)  -> pitch / timbre motion over a sustain
//   C. same long note on the RAW engine (no Opus EQ / lowpass) -> what the post chain removes
// Metrics (all on the sustained portion unless noted):
//   centroid   spectral centroid, Hz
//   >5k / >10k share of energy above 5 kHz / 10 kHz (air / brilliance), dB relative to total
//   flux       mean spectral flux between 46 ms frames (0 = frozen tone; real players move)
//   f0 sd      pitch wobble, cents standard deviation (0 = synth-perfect)
//   amSd       amplitude fluctuation, dB standard deviation
//   brightRise centroid at ff divided by centroid at pp (real wind/brass ≈ 2–4×, strings ≈ 1.5–2×)
//   dynRange   RMS ff minus RMS pp, dB (real instrument ≈ 25–40 dB)
//   attack     10 %→90 % envelope rise of the first legato note, ms
//   lostHi     change in >5 kHz share, raw engine (vel .85, late crescendo) -> Opus chain ff
import fs from 'node:fs';
import path from 'node:path';
import { OpusRendererCore, type SerializedOpusScore } from '../../services/opus/opusRendererCore';
import { OPUS_RIGS } from '../../services/opus/orchestraRigs';
import type { OpusNoteEvent, OpusRigId } from '../../services/opus/types';
import { orchestraEngineParams, newOrchestraPatch } from '../../services/melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../../services/melos/instruments/orchestra/presets';
import { RV as ORC_RV, AU, CN, AR, type OrchestraFamily } from '../../services/melos/instruments/orchestra/params';

// --alt: seat the flagship orchestral engines (ARCO / CORNU / AULOS) in the chairs Opus gives to LYRA
const ALT: Partial<Record<OpusRigId, [OrchestraFamily, string]>> = {
  violin1: ['arco', 'arco-solo-violin'], violin2: ['arco', 'arco-full-strings'], viola: ['arco', 'arco-viola-melancholy'],
  cello: ['arco', 'arco-solo-cello-expressive'], oboe: ['aulos', 'aulos-oboe-solo'], englishHorn: ['aulos', 'aulos-cor-anglais-elegy'],
  bassClarinet: ['aulos', 'aulos-bass-clarinet-thriller'], frenchHorn: ['cornu', 'cornu-solo-horn'], trumpet: ['cornu', 'cornu-concert-trumpet'],
  trombone: ['cornu', 'cornu-brass-quintet'], tuba: ['cornu', 'cornu-tuba-orchestral'],
  flute: ['aulos', 'aulos-concert-flute'], clarinet: ['aulos', 'aulos-clarinet-solo'], bassoon: ['aulos', 'aulos-bassoon'],
};
const altMode = process.argv.includes('--alt');
if (altMode) {
  for (const [id, [fam, pid]] of Object.entries(ALT) as Array<[OpusRigId, [OrchestraFamily, string]]>) {
    const preset = presetsForOrchestra(fam).find((p) => p.id === pid)!;
    // Seated as Opus seats its physical chairs: the mod wheel is the dynamic (MOD_DYN), legato lines.
    const params = () => {
      const m = new Map<number, number>(orchestraEngineParams(newOrchestraPatch(fam, preset)));
      m.set(ORC_RV.MIX, 0);
      const P = fam === 'aulos' ? AU : fam === 'cornu' ? CN : AR;
      m.set(P.MOD_DYN, 1);
      m.set(P.LEGATO, 1);
      return [...m.entries()];
    };
    (OPUS_RIGS as Record<string, unknown>)[id] = { ...OPUS_RIGS[id], engine: fam, name: `${OPUS_RIGS[id].name} [ALT ${pid}]`, buildParams: params };
  }
}

const SR = 48000;
const WASM = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
const outDir = process.argv.slice(2).find((a) => !a.startsWith('--'));
const mod = new WebAssembly.Module(fs.readFileSync(WASM));

type W = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };

function midNote(id: OpusRigId): number {
  const s = OPUS_RIGS[id];
  return Math.round(s.floor + (s.ceiling - s.floor) * 0.38);
}

function score(id: OpusRigId, events: OpusNoteEvent[], dur: number): SerializedOpusScore {
  return {
    id: `audit-${id}`, seed: 1, venue: 'conservatory-stage', durationSec: dur,
    movements: [{ at: 0, end: dur, rigs: [id] } as never], events,
  };
}

function renderOpus(id: OpusRigId, events: OpusNoteEvent[], dur: number): Float32Array {
  const core = new OpusRendererCore(mod, score(id, events, dur), SR, 0, { hallMix: 0, roomAir: false });
  const parts: Float32Array[] = [];
  let t = 0;
  while (t < dur) { const c = core.renderChunk(2); const m = new Float32Array(c.frames); for (let i = 0; i < c.frames; i++) m[i] = (c.left[i] + c.right[i]) * 0.5; parts.push(m); t += c.durationSec; }
  core.dispose();
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function renderRaw(id: OpusRigId, note: number, dur: number, hold: number): Float32Array {
  const x = new WebAssembly.Instance(mod, {}).exports as unknown as W;
  const eng = x.pa_create(SR);
  x.pa_set_layout(eng, 0);
  for (const [k, v] of OPUS_RIGS[id].buildParams({ chamber: false })) x.pa_set_param(eng, k, v);
  x.pa_reset_transport(eng, 0);
  x.pa_set_mod_wheel?.(eng, 0.3);
  x.pa_schedule_note_on(eng, note, 0.85, 1, 0);
  x.pa_schedule_note_off(eng, 1, Math.round(hold * SR));
  const frames = Math.round(dur * SR);
  const out = new Float32Array(frames);
  const B = 256;
  for (let d = 0; d < frames; d += B) {
    const n = Math.min(B, frames - d);
    // same crescendo the Opus chain gets, so B and C are comparable
    x.pa_set_mod_wheel?.(eng, 0.25 + 0.7 * Math.min(1, d / (hold * SR)));
    x.pa_render(eng, n);
    const L = new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 0), n);
    const R = new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 1), n);
    for (let i = 0; i < n; i++) out[d + i] = (L[i] + R[i]) * 0.5;
  }
  x.pa_destroy(eng);
  return out;
}

// ── analysis ────────────────────────────────────────────────────────────────
const N = 2048;
const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
function mag(x: Float32Array, at: number): Float64Array {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[at + i] ?? 0) * win[i];
  // iterative radix-2 FFT
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= N; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < N; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
      const ur = re[i + k], ui = im[i + k];
      const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
      re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
  const m = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) m[i] = Math.hypot(re[i], im[i]); return m;
}
const rmsDb = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return 10 * Math.log10(s / Math.max(1, b - a) + 1e-20); };
function spectral(x: Float32Array, a: number, b: number) {
  let cSum = 0, cW = 0, hi5 = 0, hi10 = 0, tot = 0, flux = 0, nf = 0; let prev: Float64Array | null = null;
  for (let p = a; p + N < b; p += N / 2) {
    const m = mag(x, p);
    for (let k = 1; k < m.length; k++) { const f = (k * SR) / N, e = m[k] * m[k]; cSum += f * m[k]; cW += m[k]; tot += e; if (f > 5000) hi5 += e; if (f > 10000) hi10 += e; }
    if (prev) { let d = 0, s = 0; for (let k = 1; k < m.length; k++) { d += Math.abs(m[k] - prev[k]); s += m[k]; } flux += d / Math.max(1e-12, s); nf++; }
    prev = m;
  }
  return { centroid: cSum / Math.max(1e-12, cW), hi5: 10 * Math.log10(hi5 / tot + 1e-12), hi10: 10 * Math.log10(hi10 / tot + 1e-12), flux: flux / Math.max(1, nf) };
}
function f0Track(x: Float32Array, a: number, b: number, expectHz: number) {
  const cents: number[] = []; const amps: number[] = [];
  const W = Math.round(SR * 0.04);
  for (let p = a; p + W * 2 < b; p += Math.round(SR * 0.02)) {
    const lo = Math.floor(SR / (expectHz * 1.12)), hi = Math.ceil(SR / (expectHz / 1.12));
    let best = 0, bl = lo; for (let l = lo; l <= hi; l++) { let s = 0; for (let i = 0; i < W; i++) s += x[p + i] * x[p + i + l]; if (s > best) { best = s; bl = l; } }
    // parabolic refine
    const c = (l: number) => { let s = 0; for (let i = 0; i < W; i++) s += x[p + i] * x[p + i + l]; return s; };
    const y0 = c(bl - 1), y1 = c(bl), y2 = c(bl + 1); const off = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
    cents.push(1200 * Math.log2(SR / (bl + off) / expectHz)); amps.push(rmsDb(x, p, p + W));
  }
  const sd = (v: number[]) => { const m = v.reduce((s, q) => s + q, 0) / v.length; return Math.sqrt(v.reduce((s, q) => s + (q - m) ** 2, 0) / v.length); };
  return { f0sd: sd(cents), amSd: sd(amps), meanCents: cents.reduce((s, q) => s + q, 0) / cents.length };
}
function attackMs(x: Float32Array, a: number, b: number) {
  let pk = 0; const env: number[] = []; const H = 48;
  for (let p = a; p < b; p += H) { let m = 0; for (let i = 0; i < H; i++) m = Math.max(m, Math.abs(x[p + i] ?? 0)); env.push(m); pk = Math.max(pk, m); }
  const i10 = env.findIndex((v) => v >= pk * 0.1), i90 = env.findIndex((v) => v >= pk * 0.9);
  return ((i90 - i10) * H * 1000) / SR;
}
function wav(file: string, x: Float32Array) {
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); let pk = 1e-9; for (const v of x) pk = Math.max(pk, Math.abs(v));
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round((x[i] / pk) * 0.89 * 32767), 44 + i * 2); fs.writeFileSync(file, b);
}

// ── run ─────────────────────────────────────────────────────────────────────
const SKIP = new Set<OpusRigId>(['cymbals', 'tamTam', 'triangle', 'granCassa', 'concertSnare']);
// --only=flute,oboe: just these chairs
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const ids = (Object.keys(OPUS_RIGS) as OpusRigId[]).filter((r) => !SKIP.has(r) && (!altMode || r in ALT) && (!only || only.includes(r)));
if (outDir) fs.mkdirSync(outDir, { recursive: true });
const rows: string[] = [];
rows.push(['chair', 'engine', 'centroid', '>5k dB', '>10k dB', 'flux', 'f0 sd¢', 'amSd dB', 'brightRise', 'dynRange', 'attack ms', 'lostHi dB', 'tuning¢', 'x realtime'].join('\t'));
for (const id of ids) {
  const spec = OPUS_RIGS[id];
  const n0 = midNote(id);
  const hz = 440 * 2 ** ((n0 - 69) / 12);
  try {
    // A legato line
    const steps = [0, 2, 4, 5, 7, 5, 4, 2];
    const evA: OpusNoteEvent[] = steps.map((s, i) => ({ at: 0.2 + i * 0.5, rig: id, note: Math.min(spec.ceiling, n0 + s), velocity: 0.6, holdSec: 0.48, role: 'melody', movementIndex: 0 }));
    const tA = performance.now();
    const a = renderOpus(id, evA, 5.5);
    const speed = 5.5 / ((performance.now() - tA) / 1000);
    // B crescendo long note: pp then ff as two notes so velocity matters, 3 s each
    const evB: OpusNoteEvent[] = [
      { at: 0.1, rig: id, note: n0, velocity: 0.16, holdSec: 3.0, role: 'melody', movementIndex: 0, articulation: 'legato' },
      { at: 3.6, rig: id, note: n0, velocity: 0.95, holdSec: 3.0, role: 'melody', movementIndex: 0, articulation: 'legato' },
    ];
    const b = renderOpus(id, evB, 7.2);
    const c = renderRaw(id, n0, 3.6, 3.0);
    const S = (t: number) => Math.round(t * SR);
    const sp = spectral(b, S(4.3), S(6.4));
    const spPP = spectral(b, S(0.8), S(2.9));
    const raw = spectral(c, S(1.6), S(2.9));
    const sus = f0Track(b, S(4.3), S(6.4), hz);
    const dyn = rmsDb(b, S(4.3), S(6.4)) - rmsDb(b, S(0.8), S(2.9));
    rows.push([id, spec.engine, sp.centroid.toFixed(0), sp.hi5.toFixed(1), sp.hi10.toFixed(1), sp.flux.toFixed(3), sus.f0sd.toFixed(1), sus.amSd.toFixed(2),
      (sp.centroid / Math.max(1, spPP.centroid)).toFixed(2), dyn.toFixed(1), attackMs(a, S(0.2), S(0.68)).toFixed(0), (sp.hi5 - raw.hi5).toFixed(1), sus.meanCents.toFixed(0), speed.toFixed(0)].join('\t'));
    if (outDir) { wav(path.join(outDir, `${id}-A-legato.wav`), a); wav(path.join(outDir, `${id}-B-pp-ff.wav`), b); wav(path.join(outDir, `${id}-C-raw.wav`), c); }
  } catch (err) {
    rows.push(`${id}\t${spec.engine}\tERROR ${(err as Error).message}`);
  }
}
console.log(rows.join('\n'));

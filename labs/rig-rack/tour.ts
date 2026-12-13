// Rig Rack demo tour — FULGUR jams one continuous part while the rack steps through its rigs.
//
//   window.rigTour.plan()            → the tour: [{ id, name, shelf, dur }] (every rig, 6 s each)
//   window.rigTour.render(timeline)  → renders the soundtrack OFFLINE through the engine (never the
//                                      browser's output): FULGUR's jam on a stem worker, then the rack
//                                      in an OfflineAudioContext switching rigs at the timeline's times.
//                                      Returns a handle; read() hands back 24-bit WAV bytes in base64 chunks.
// Driven by labs/rig-rack/record-demo.mjs (Playwright, headless, muted) for the demo video.
import { FxChainHost, type FxInstance } from '../../services/melos/beats/fx/devices';
import { airwindowsSettled } from '../../services/melos/beats/fx/airwindows';
import { RIG_CATEGORY_LABEL, rigPresets } from '../../services/melos/beats/fx/rigPresets';
import { Instrument } from '../../services/melos/beats/engine/InstrumentHost';
import { renderStemInWorker } from '../../services/pulse/stemPool';
import { FG, fulgurDefaults } from '../../services/melos/instruments/fulgur/params';

const SR = 48000;

// ── the jam ─────────────────────────────────────────────────────────────────────────────────────
// E minor rock jam at 112 BPM: a four-chord loop (Em – C – G – D) played as chugs, ringing open
// chords, arpeggios and pentatonic licks, changing feel every four bars so every rig hears rhythm,
// sustain and single notes within its six seconds.
type Note = [number, number, number, number]; // [start s, key, length s, velocity]
const BPM = 112;
const E8 = 60 / BPM / 2;
const BAR = E8 * 8;
const ROOTS = [40, 48, 43, 50]; // E2, C3, G2, D3
const OPEN: number[][] = [[40, 47, 52, 55, 59, 64], [48, 52, 55, 60, 64], [43, 47, 50, 55, 59, 67], [50, 57, 62, 66]];
const PENTA = [64, 67, 69, 71, 74, 76, 79, 81];
type Feel = 'chug' | 'ring' | 'arp' | 'lick' | 'gallop';
const SECTIONS: Feel[][] = [
  ['chug', 'chug', 'chug', 'ring'],
  ['arp', 'arp', 'arp', 'ring'],
  ['chug', 'lick', 'chug', 'lick'],
  ['gallop', 'gallop', 'chug', 'ring'],
  ['ring', 'lick', 'ring', 'lick'],
  ['chug', 'chug', 'lick', 'ring'],
];

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function jamNotes(seconds: number): Note[] {
  const out: Note[] = [];
  const r = rng(7);
  const pc = (root: number) => [root, root + 7, root + 12];
  const strum = (t: number, keys: number[], len: number, vel: number, gap = 0.012) => keys.forEach((k, j) => out.push([t + j * gap, k, len, vel * (0.92 + 0.08 * r())]));
  for (let bar = 0; bar * BAR < seconds; bar++) {
    const t0 = bar * BAR;
    const chord = bar % 4;
    const feel = SECTIONS[Math.floor(bar / 4) % SECTIONS.length][bar % 4];
    const root = ROOTS[chord];
    if (feel === 'chug') {
      const hits: Array<[number, number, number]> = [[0, 1.6, 1], [2, 0.5, 0.72], [3, 0.5, 0.72], [4, 1.6, 0.95], [6, 0.5, 0.72], [7, 0.5, 0.8]];
      for (const [e, l, v] of hits) strum(t0 + e * E8, pc(root), l * E8, v, 0.006);
    } else if (feel === 'gallop') {
      for (let b = 0; b < 4; b++) for (const [e, l] of [[0, 1], [1, 0.5], [1.5, 0.5]] as const) strum(t0 + (b * 2 + e) * E8, pc(root), l * E8 * 0.9, e === 0 ? 0.95 : 0.75, 0.005);
    } else if (feel === 'ring') {
      strum(t0, OPEN[chord], BAR * 0.98, 0.9, 0.022);
    } else if (feel === 'arp') {
      const v = OPEN[chord];
      for (let e = 0; e < 8; e++) out.push([t0 + e * E8, v[[0, 2, 3, 4, 3, 2, 1, 2][e] % v.length], E8 * 2.2, 0.72 + 0.12 * r()]);
    } else {
      // a pentatonic lick: walk up or down the scale, landing long on a chord tone
      let i = 2 + Math.floor(r() * 3);
      const up = r() > 0.4;
      const steps: Array<[number, number]> = [[0, 1], [1, 1], [2, 0.5], [2.5, 0.5], [3, 1], [4, 1], [5, 3]];
      for (const [e, l] of steps) {
        out.push([t0 + e * E8, PENTA[Math.max(0, Math.min(PENTA.length - 1, i))], l * E8 * 0.95, 0.85 + 0.1 * r()]);
        i += up ? (r() > 0.25 ? 1 : -1) : (r() > 0.25 ? -1 : 1);
      }
      strum(t0 + 5 * E8, [root, root + 7], 3 * E8, 0.7, 0.008);
    }
  }
  return out.filter((n) => n[0] < seconds - 0.05);
}

/** FULGUR's jam recorded DI (amp 'Direct': the pickup into the desk), peaks at −12 dBFS. */
async function renderJam(seconds: number, ring = false): Promise<Float32Array> {
  const { inst, messages } = Instrument.createRecorder(SR, { onError: (m) => console.warn('[tour] fulgur:', m) });
  await inst.whenReady();
  const p = { ...fulgurDefaults(), [FG.AMP]: 5, [FG.PEDAL]: 0, [FG.DOUBLE]: 0 };
  inst.setParams(Object.entries(p).map(([k, v]) => [Number(k), v] as [number, number]));
  const frames = Math.ceil(seconds * SR);
  const notes: Note[] = ring ? OPEN[0].map((k, j) => [0.3 + j * 0.03, k, seconds - 0.4, 0.8] as Note) : jamNotes(seconds);
  for (const [t, key, len, vel] of notes) {
    const on = Math.round(t * SR);
    const id = inst.scheduleNoteOn(key, Math.min(1, vel), on);
    inst.scheduleNoteOff(id, Math.min(frames - 1, on + Math.round(len * SR)));
  }
  await inst.flush();
  const { L, R } = await renderStemInWorker(messages, frames, SR);
  const out = new Float32Array(frames);
  let peak = 0;
  for (let i = 0; i < frames; i++) { out[i] = 0.5 * (L[i] + R[i]); peak = Math.max(peak, Math.abs(out[i])); }
  const g = peak > 0 ? 0.25 / peak : 1;
  for (let i = 0; i < frames; i++) out[i] *= g;
  return out;
}

// ── plan + render ───────────────────────────────────────────────────────────────────────────────
export interface TourSeg { id: string; name: string; shelf: string; dur: number; t?: number }

function plan(dur = 6): TourSeg[] {
  return rigPresets().map((p) => ({ id: p.id, name: p.label, shelf: `Rig Rack · ${RIG_CATEGORY_LABEL[p.category]}`, dur }));
}

/**
 * The soundtrack for a recorded timeline ([...segs with t, { end: true, t }], seconds from video
 * start): silence until the first rig shows, then the jam through each rig from the moment it
 * appears. Two racks take turns, so a change is a 15 ms fade-in of the new rig over a 120 ms
 * fade-out of the old one (no click, no gap), and the idle rack is re-patched while it is silent.
 */
async function render(timeline: Array<TourSeg & { end?: boolean; t: number }>, opts: { ring?: boolean; fadeFrom?: number; gain?: number } = {}): Promise<{ seconds: number; peakDb: number; gain: number; chunks: number }> {
  const segs = timeline.filter((s) => !s.end);
  const t0 = segs[0].t, tEnd = timeline[timeline.length - 1].t;
  const seconds = tEnd - t0;
  const jam = await renderJam(seconds + 0.5, opts.ring);
  const frames = Math.ceil(seconds * SR);
  const ctx = new OfflineAudioContext(2, frames, SR);
  const buf = ctx.createBuffer(2, frames, SR);
  buf.copyToChannel(jam.subarray(0, frames), 0); buf.copyToChannel(jam.subarray(0, frames), 1);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const params = (id: string) => rigPresets().find((p) => p.id === id)!.params;
  const racks = [0, 1].map(() => {
    const host = new FxChainHost(ctx);
    const gain = ctx.createGain();
    src.connect(host.input); host.output.connect(gain); gain.connect(ctx.destination);
    return { host, gain };
  });
  const inst = (id: string): FxInstance => ({ id: 'rack', type: 'rigrack', on: true, params: params(id) });
  racks[0].host.setChain([inst(segs[0].id)]);
  racks[0].gain.gain.value = 1;
  racks[1].gain.gain.value = 0;
  if (segs[1]) racks[1].host.setChain([inst(segs[1].id)]);
  const q = 128 / SR;
  const at = (t: number) => Math.round(t / q) * q;
  for (let k = 1; k < segs.length; k++) {
    const t = at(segs[k].t - t0);
    if (t <= 0 || t >= seconds) continue;
    void ctx.suspend(t).then(async () => {
      const next = racks[k % 2], prev = racks[(k + 1) % 2];
      next.gain.gain.setValueAtTime(0, t); next.gain.gain.linearRampToValueAtTime(1, t + 0.015);
      prev.gain.gain.setValueAtTime(1, t); prev.gain.gain.linearRampToValueAtTime(0, t + 0.12);
      void ctx.resume();
    });
    // once the old rack has faded, patch it with the rig after next
    const tp = at(segs[k].t - t0 + 0.25);
    if (segs[k + 1] && tp < seconds) {
      void ctx.suspend(tp).then(async () => {
        const idle = racks[(k + 1) % 2];
        idle.host.setChain([inst(segs[k + 1].id)]);
        await airwindowsSettled(ctx);
        await idle.host.ready();
        void ctx.resume();
      });
    }
  }
  await airwindowsSettled(ctx);
  await Promise.all(racks.map((r) => r.host.ready()));
  src.start(0);
  const out = await ctx.startRendering();
  racks.forEach((r) => r.host.dispose());
  // place it on the video's clock and write 24-bit PCM
  const lead = Math.round(t0 * SR), total = Math.ceil(tEnd * SR);
  const L = new Float32Array(total), R = new Float32Array(total);
  L.set(out.getChannelData(0).subarray(0, total - lead), lead); R.set(out.getChannelData(1).subarray(0, total - lead), lead);
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  // one gain for the whole film, never per rig: −1 dBFS ceiling (or the gain the main film used)
  const g = opts.gain ?? (peak > 0.89 ? 0.89 / peak : 1);
  if (opts.fadeFrom !== undefined) {
    const f0 = Math.round(opts.fadeFrom * SR);
    for (let i = f0; i < total; i++) { const k = Math.max(0, 1 - (i - f0) / (total - f0)); L[i] *= k; R[i] *= k; }
  }
  const bytes = new Uint8Array(44 + total * 6);
  const dv = new DataView(bytes.buffer);
  const w4 = (o: number, s: string) => { for (let i = 0; i < 4; i++) bytes[o + i] = s.charCodeAt(i); };
  w4(0, 'RIFF'); dv.setUint32(4, 36 + total * 6, true); w4(8, 'WAVE'); w4(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 6, true); dv.setUint16(32, 6, true); dv.setUint16(34, 24, true); w4(36, 'data'); dv.setUint32(40, total * 6, true);
  let o = 44;
  for (let i = 0; i < total; i++) for (const v of [L[i], R[i]]) {
    const x = Math.round(Math.max(-1, Math.min(1, v * g)) * 8_388_000);
    bytes[o] = x & 255; bytes[o + 1] = (x >> 8) & 255; bytes[o + 2] = (x >> 16) & 255; o += 3;
  }
  const CH = 4 << 20;
  wav = bytes;
  return { seconds: total / SR, peakDb: 20 * Math.log10(peak * g + 1e-12), gain: g, chunks: Math.ceil(bytes.length / CH) };
}

let wav: Uint8Array | null = null;
/** Chunk i of the last render's WAV (4 MiB each), base64. */
function read(i: number): string {
  if (!wav) return '';
  const part = wav.subarray(i * (4 << 20), (i + 1) * (4 << 20));
  let s = '';
  for (let j = 0; j < part.length; j += 0x8000) s += String.fromCharCode(...part.subarray(j, j + 0x8000));
  return btoa(s);
}

(window as unknown as { rigTour: unknown }).rigTour = { plan, render, read, jamNotes };

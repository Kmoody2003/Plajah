// Rig Rack lab (http://127.0.0.1:3207/rig-rack-lab.html).
//   Live — the real RigRackEditor driving a real FxChainHost (one 'rigrack' insert) on a looping
//     DI source: FULGUR's physically modelled guitar played straight into the desk (amp 'Direct',
//     no pedal, no cab — a real pickup signal, the way a DI box records it), or a simple
//     Karplus–Strong sketch, a bass line, a synth pad.
//   Live vs offline — the current rig renders the same 3 s twice: once through a live AudioContext
//     (captured sample-exact by a recorder worklet) and once through an OfflineAudioContext the way
//     render.ts bounces a track (airwindowsSettled first). The two must agree.
// window.rigLab exposes the state and the check for driving from devtools.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/index.css';
import { FxChainHost, newInstance, type FxInstance } from '../../services/melos/beats/fx/devices';
import { airwindowsSettled } from '../../services/melos/beats/fx/airwindows';
import { rigPresets } from '../../services/melos/beats/fx/rigPresets';
import { RigRackEditor } from '../../components/melos/beats/project/RigRackEditor';
import { Instrument } from '../../services/melos/beats/engine/InstrumentHost';
import { renderStemInWorker } from '../../services/pulse/stemPool';
import { FG, fulgurDefaults } from '../../services/melos/instruments/fulgur/params';
import './tour';

const SR = 48000;
type Source = 'fulgur' | 'guitar' | 'bass' | 'synth';

// ── sources ─────────────────────────────────────────────────────────────────────────────────────
function pluck(out: Float32Array, start: number, f: number, amp: number, len: number, bright: number, seed: number) {
  const n = Math.max(2, Math.round(SR / f));
  const buf = new Float32Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; buf[i] = ((s / 4294967296) * 2 - 1) * amp; }
  let idx = 0, prev = 0;
  for (let i = 0; i < len && start + i < out.length; i++) {
    const cur = buf[idx];
    const next = buf[(idx + 1) % n];
    const v = 0.5 * (cur + next) * 0.996;
    buf[idx] = bright * v + (1 - bright) * prev;
    prev = v;
    out[start + i] += cur;
    idx = (idx + 1) % n;
  }
}

/**
 * A 4 s riff on FULGUR, recorded DI: power chords, a palm-free chug and a single-note lick, so the
 * rig hears real strings, pick and pickup (sustain, decay, harmonics) rather than noise bursts.
 */
async function fulgurDI(seconds = 4): Promise<Float32Array> {
  const { inst, messages } = Instrument.createRecorder(SR, { onError: (m) => console.warn('[lab] fulgur:', m) });
  await inst.whenReady();
  const p = { ...fulgurDefaults(), [FG.AMP]: 5, [FG.PEDAL]: 0, [FG.DOUBLE]: 0 };
  inst.setParams(Object.entries(p).map(([k, v]) => [Number(k), v] as [number, number]));
  const e8 = SR * 0.25; // eighths at 120 BPM
  const pc = (r: number) => [r, r + 7, r + 12];
  // [eighth, keys, length in eighths, velocity]
  const riff: Array<[number, number[], number, number]> = [
    [0, pc(40), 2, 0.95], [2, pc(40), 0.6, 0.7], [3, pc(40), 0.6, 0.7], [4, pc(43), 1, 0.9], [5, pc(45), 3, 0.95],
    [8, pc(40), 2, 0.95], [10, pc(40), 0.6, 0.7], [11, pc(40), 0.6, 0.7], [12, pc(46), 1, 0.9], [13, pc(45), 1.5, 0.9], [14.5, pc(43), 1.5, 0.85],
    [16, [52], 1, 0.85], [17, [55], 1, 0.8], [18, [57], 1, 0.85], [19, [59], 1, 0.8], [20, [62], 2, 0.9], [22, [59], 1, 0.8], [23, [57], 1, 0.8],
    [24, pc(40), 4, 1.0], [28, pc(38), 4, 0.95],
  ];
  for (const [at, keys, len, vel] of riff) {
    keys.forEach((k, j) => {
      const on = Math.round(at * e8) + j * 90; // a downstroke: low string first
      const id = inst.scheduleNoteOn(k, vel, on);
      inst.scheduleNoteOff(id, Math.min(SR * seconds - 1, Math.round((at + len) * e8)));
    });
  }
  await inst.flush();
  const { L, R } = await renderStemInWorker(messages, SR * seconds, SR);
  const out = new Float32Array(SR * seconds);
  let peak = 0;
  for (let i = 0; i < out.length; i++) { out[i] = 0.5 * (L[i] + R[i]); peak = Math.max(peak, Math.abs(out[i])); }
  let ms = 0;
  for (const v of out) ms += v * v;
  // FULGUR's Direct output is the pickup ×4.2 (its DI norm 3 × the 1.4 output stage)
  (window as unknown as { fulgurDI: unknown }).fulgurDI = { peak, rms: Math.sqrt(ms / out.length), pickupPeak: peak / 4.2 };
  const g = peak > 0 ? 0.25 / peak : 1; // −12 dBFS peaks, a typical DI level
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

function makeSource(kind: Source, seconds = 4): Float32Array {
  const out = new Float32Array(SR * seconds);
  const beat = SR * 0.25; // 120 BPM eighths
  if (kind === 'guitar') {
    // E5 · E5 · G5 · A5 power chords, palm-muted chugs between
    const roots = [82.41, 82.41, 98.0, 110.0, 82.41, 82.41, 123.47, 110.0];
    for (let b = 0; b < seconds * 4; b++) {
      const r = roots[b % roots.length];
      const len = b % 2 === 0 ? beat * 2 : beat * 0.6;
      for (const [k, mul] of [[0, 1], [1, 1.4983], [2, 2]] as const) pluck(out, b * beat + k * 40, r * mul, 0.22, len, 0.5, 1234 + b * 7 + k);
    }
  } else if (kind === 'bass') {
    const notes = [41.2, 41.2, 49.0, 55.0, 41.2, 61.74, 55.0, 49.0];
    for (let b = 0; b < seconds * 4; b++) pluck(out, b * beat, notes[b % notes.length], 0.45, beat * 1.8, 0.35, 99 + b);
  } else {
    // detuned saw pad: Am – F – C – G
    const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [130.81, 164.81, 196], [196, 246.94, 293.66]];
    for (let i = 0; i < out.length; i++) {
      const c = chords[Math.floor(i / (SR * (seconds / 4))) % 4];
      let v = 0;
      for (const f of c) for (const d of [-0.004, 0.004]) { const ph = (i * f * (1 + d)) / SR; v += 2 * (ph - Math.floor(ph)) - 1; }
      out[i] = v * 0.05;
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.25 / peak : 1; // −12 dBFS peaks, a typical DI level
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

// ── live vs offline ─────────────────────────────────────────────────────────────────────────────
const RECORDER = `
class Rec extends AudioWorkletProcessor {
  constructor(o) { super(); this.n = o.processorOptions.frames; this.l = new Float32Array(this.n); this.r = new Float32Array(this.n); this.at = 0; this.first = -1; }
  process(inputs) {
    const i = inputs[0];
    if (this.first < 0) this.first = currentFrame;
    if (i && i[0] && this.at < this.n) {
      const k = Math.min(128, this.n - this.at);
      this.l.set(i[0].subarray(0, k), this.at); this.r.set((i[1] || i[0]).subarray(0, k), this.at);
      this.at += k;
      if (this.at >= this.n) this.port.postMessage({ first: this.first, l: this.l, r: this.r });
    } else if (this.at < this.n) { this.at += 128; }
    return this.at < this.n;
  }
}
registerProcessor('rig-lab-rec', Rec);`;

async function renderOffline(src: Float32Array, inst: FxInstance, frames: number): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, frames, SR);
  const buf = ctx.createBuffer(2, frames, SR);
  buf.copyToChannel(src.subarray(0, frames), 0); buf.copyToChannel(src.subarray(0, frames), 1);
  const s = ctx.createBufferSource(); s.buffer = buf;
  const host = new FxChainHost(ctx);
  host.setChain([inst]);
  s.connect(host.input); host.output.connect(ctx.destination);
  await airwindowsSettled(ctx);
  await host.ready();
  s.start(0);
  const out = await ctx.startRendering();
  host.dispose();
  return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
}

async function renderLive(src: Float32Array, inst: FxInstance, frames: number): Promise<Float32Array[]> {
  const ctx = new AudioContext({ sampleRate: SR });
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([RECORDER], { type: 'application/javascript' })));
  const buf = ctx.createBuffer(2, frames, SR);
  buf.copyToChannel(src.subarray(0, frames), 0); buf.copyToChannel(src.subarray(0, frames), 1);
  const s = ctx.createBufferSource(); s.buffer = buf;
  const host = new FxChainHost(ctx);
  host.setChain([inst]);
  await airwindowsSettled(ctx);
  await host.ready();
  // start on a render-quantum boundary a little ahead, and record from exactly that frame
  const startFrame = Math.ceil((ctx.currentTime * SR + SR * 0.2) / 128) * 128;
  const rec = new AudioWorkletNode(ctx, 'rig-lab-rec', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', processorOptions: { frames: frames + SR } });
  const done = new Promise<{ first: number; l: Float32Array; r: Float32Array }>((res) => { rec.port.onmessage = (e) => res(e.data); });
  s.connect(host.input); host.output.connect(rec);
  s.start(startFrame / SR);
  const d = await Promise.race([done, new Promise<never>((_, no) => setTimeout(() => no(new Error('live capture timed out')), 30_000))])
    .finally(() => { host.dispose(); void ctx.close().catch(() => undefined); });
  const off = startFrame - d.first;
  return [d.l.slice(off, off + frames), d.r.slice(off, off + frames)];
}

interface Check { rig: string; peakDb: number; diffDb: number; ok: boolean; ms: number }

async function checkRig(src: Float32Array, params: Record<string, number>, label: string): Promise<Check> {
  const t0 = performance.now();
  const frames = SR * 3;
  const inst: FxInstance = { id: 'rack', type: 'rigrack', on: true, params };
  const [live, offline] = [await renderLive(src, inst, frames), await renderOffline(src, inst, frames)];
  let peak = 0, err = 0, sig = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < frames; i++) {
    peak = Math.max(peak, Math.abs(offline[c][i]));
    err += (live[c][i] - offline[c][i]) ** 2; sig += offline[c][i] ** 2;
  }
  const diffDb = 10 * Math.log10((err + 1e-20) / (sig + 1e-20));
  return { rig: label, peakDb: 20 * Math.log10(peak + 1e-12), diffDb, ok: diffDb < -60 && peak > 1e-3, ms: Math.round(performance.now() - t0) };
}

const PLAYING = new Set<AudioContext>();
const silenceAll = () => { for (const c of PLAYING) void c.close().catch(() => undefined); PLAYING.clear(); };
window.addEventListener('pagehide', silenceAll);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') silenceAll(); });

// ── app ─────────────────────────────────────────────────────────────────────────────────────────
function Lab() {
  const [inst, setInst] = useState<FxInstance>(() => newInstance('rigrack')!);
  const [source, setSource] = useState<Source>('fulgur');
  const [playing, setPlaying] = useState(false);
  const [checks, setChecks] = useState<Check[]>([]);
  const [busy, setBusy] = useState(false);
  const live = useRef<{ ctx: AudioContext; host: FxChainHost; src: AudioBufferSourceNode } | null>(null);
  const [, force] = useState(0);
  const [srcData, setSrcData] = useState<Float32Array>(() => makeSource('guitar'));
  const [srcNote, setSrcNote] = useState('');
  useEffect(() => {
    let live = true;
    if (source !== 'fulgur') { setSrcData(makeSource(source)); setSrcNote(''); return; }
    setSrcNote('rendering FULGUR…');
    fulgurDI().then((d) => { if (live) { setSrcData(d); setSrcNote(''); } })
      .catch((e) => { console.warn(e); if (live) setSrcNote('FULGUR render failed — using the sketch'); });
    return () => { live = false; };
  }, [source]);

  useEffect(() => { live.current?.host.setChain([inst]); }, [inst]);

  // Every context the lab opens to play is tracked here, so Stop (and leaving the page) silences
  // all of them, even if two Play requests overlapped.
  const halt = () => {
    const l = live.current; live.current = null;
    if (l) { try { l.src.stop(); } catch { /* */ } l.host.dispose(); }
    silenceAll();
  };
  const stop = () => { halt(); setPlaying(false); };
  const play = (data = srcData) => {
    halt();
    const ctx = new AudioContext({ sampleRate: SR });
    PLAYING.add(ctx);
    const buf = ctx.createBuffer(2, data.length, SR);
    buf.copyToChannel(data, 0); buf.copyToChannel(data, 1);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const host = new FxChainHost(ctx);
    host.setChain([inst]);
    src.connect(host.input); host.output.connect(ctx.destination);
    src.start();
    live.current = { ctx, host, src };
    setPlaying(true);
    force((n) => n + 1);
  };
  useEffect(() => { if (playing) void play(srcData); }, [srcData]); // eslint-disable-line react-hooks/exhaustive-deps

  const runCheck = async (all: boolean) => {
    setBusy(true);
    const out: Check[] = [];
    const list = all ? rigPresets().map((p) => [p.label, p.params] as const) : [['Current rig', inst.params] as const];
    for (const [label, params] of list) { out.push(await checkRig(srcData, params, label)); setChecks([...out]); }
    setBusy(false);
    return out;
  };

  useEffect(() => {
    (window as unknown as { rigLab: unknown }).rigLab = {
      get params() { return inst.params; },
      load: (id: string) => { const p = rigPresets().find((x) => x.id === id); if (p) setInst((i) => ({ ...i, params: p.params })); },
      check: runCheck, play, stop, presets: () => rigPresets().map((p) => p.id),
      /** live-vs-offline on any rack params (e.g. one module, to find which one differs) */
      checkParams: (params: Record<string, number>, label = 'custom') => checkRig(srcData, params, label),
      setParams: (params: Record<string, number>) => setInst((i) => ({ ...i, params })),
      /** both renders of any single device, for debugging */
      raw: async (type: string, params: Record<string, number>, frames = SR * 3) => {
        const inst: FxInstance = { id: 'dbg', type, on: true, params };
        return { live: await renderLive(srcData, inst, frames), offline: await renderOffline(srcData, inst, frames) };
      },
    };
  });

  return (
    <div className="h-screen flex flex-col">
      <div className="flex items-center gap-3 px-4 py-2 bg-[#141018] border-b border-white/10 text-white text-[12px]">
        <span className="font-black tracking-[0.2em] text-white/60">LAB</span>
        <select value={source} onChange={(e) => setSource(e.target.value as Source)} className="h-7 rounded-md bg-black/60 border border-white/15 px-2" aria-label="Source">
          <option value="fulgur">DI guitar (FULGUR)</option><option value="guitar">Plucked sketch</option><option value="bass">DI bass line</option><option value="synth">Synth pad</option>
        </select>
        {srcNote && <span className="text-white/50">{srcNote}</span>}
        <button onClick={() => (playing ? stop() : play())} className="h-7 px-3 rounded-md font-bold text-black" style={{ background: playing ? '#FF7A45' : '#3DDC97' }}>{playing ? 'Stop' : 'Play'}</button>
        <button disabled={busy} onClick={() => runCheck(false)} className="h-7 px-3 rounded-md border border-white/20 disabled:opacity-40">Live vs offline: this rig</button>
        <button disabled={busy} onClick={() => runCheck(true)} className="h-7 px-3 rounded-md border border-white/20 disabled:opacity-40">…all 24 rigs</button>
        <div className="flex-1 flex gap-2 overflow-x-auto text-[10.5px]">
          {checks.map((c) => (
            <span key={c.rig} className="px-2 py-0.5 rounded whitespace-nowrap" style={{ background: c.ok ? '#3DDC9722' : '#FF4F4F22', color: c.ok ? '#3DDC97' : '#FF8080' }} title={`peak ${c.peakDb.toFixed(1)} dBFS · ${c.ms} ms`}>
              {c.ok ? '✓' : '✗'} {c.rig} {c.diffDb.toFixed(0)} dB
            </span>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <RigRackEditor
          params={inst.params}
          node={live.current?.host.nodeOf(inst.id)}
          onReplace={(params) => setInst((i) => ({ ...i, params }))}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);

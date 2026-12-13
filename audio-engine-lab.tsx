// Audio engine stress lab:  npx vite --config audio-engine-lab.vite.config.mjs
//   -> http://127.0.0.1:3293/audio-engine-lab.html
// Plays eight heavy instruments with dense sequenced parts, the way BeatsEngine schedules them,
// with the render pool on or off, and reports dropouts. Also plays live notes over the top.
import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Instrument, getModule, DSP_ABI_VERSION } from './services/melos/beats/engine/InstrumentHost';
import { openWorkerTrack, renderPoolStats, type WorkerTrack } from './services/melos/beats/engine/renderPool';

type Fam = { name: string; low: number; high: number; params: () => Promise<Array<[number, number]>> };
const I = (p: string) => import(/* @vite-ignore */ `./services/melos/instruments/${p}`);
const FAMS: Fam[] = [
  { name: 'gravis', low: 28, high: 52, params: async () => { const m = await I('gravis/patch.ts'); return m.gravisEngineParams(m.newGravisPatch()); } },
  { name: 'fulgur', low: 40, high: 72, params: async () => { const m = await I('fulgur/patch.ts'); return m.fulgurEngineParams(m.newFulgurPatch()); } },
  { name: 'klasma', low: 30, high: 55, params: async () => { const m = await I('klasma/patch.ts'); return m.klasmaEngineParams(m.newKlasmaPatch()); } },
  { name: 'bajo', low: 28, high: 52, params: async () => { const m = await I('bajo/patch.ts'); return m.bajoEngineParams(m.newBajoPatch()); } },
  { name: 'lyra', low: 45, high: 76, params: async () => { const m = await I('lyra/patch.ts'); return m.lyraEngineParams(m.newLyraPatch()); } },
  { name: 'tonos', low: 50, high: 80, params: async () => { const m = await I('tonos/patch.ts'); return m.tonosEngineParams(m.newTonosPatch()); } },
  { name: 'aura', low: 48, high: 84, params: async () => { const m = await I('aura/patch.ts'); return m.auraEngineParams(m.newAuraPatch()); } },
  { name: 'soma', low: 36, high: 60, params: async () => { const m = await I('soma/patch.ts'); return m.somaEngineParams(m.newSomaPatch()); } },
];

type Row = { name: string; inst: Instrument; wt: WorkerTrack | null; loadMs: number };

function Lab() {
  const [log, setLog] = useState<string[]>([]);
  const [stats, setStats] = useState<string>('');
  const run = useRef<{ stop: () => void } | null>(null);
  const say = (s: string) => setLog((l) => [...l.slice(-30), s]);

  async function start(pool: boolean) {
    run.current?.stop();
    localStorage.setItem('chora.renderPool', pool ? 'on' : 'off');
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.resume();
    const module = await getModule();
    const rows: Row[] = [];
    // A silent master so nothing is too loud; every instrument still renders.
    const master = ctx.createGain();
    master.gain.value = 0.12;
    master.connect(ctx.destination);
    for (const f of FAMS) {
      const t0 = performance.now();
      const inst = await Instrument.create(ctx, { lazy: pool, onError: (m) => say(`${f.name} error ${m}`) });
      inst.output.connect(master);
      const wt = pool ? await openWorkerTrack(ctx, module, DSP_ABI_VERSION) : null;
      if (wt) inst.attachNative(wt);
      inst.setParams(await f.params());
      rows.push({ name: f.name, inst, wt, loadMs: performance.now() - t0 });
    }
    say(`${pool ? 'POOL' : 'AUDIO THREAD ONLY'}: ${rows.length} instruments, sr ${ctx.sampleRate}, cores ${navigator.hardwareConcurrency}`);
    // Scheduler like BeatsEngine: every 25 ms, queue 16ths that fall inside the next 150 ms.
    const spb = 0.5, step = spb / 4;
    let nextStep = ctx.currentTime + 0.1;
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    const timer = setInterval(() => {
      while (nextStep < ctx.currentTime + 0.15) {
        for (const r of rows) {
          const f = FAMS.find((x) => x.name === r.name)!;
          const n = 1 + Math.floor(rnd() * 3);
          for (let k = 0; k < n; k++) {
            const key = f.low + Math.floor(rnd() * (f.high - f.low));
            const id = r.inst.noteOn(key, 0.5 + rnd() * 0.5, nextStep, ctx.currentTime, ctx.sampleRate, true);
            r.inst.noteOffAt(id, nextStep + step * (0.5 + rnd() * 6));
          }
        }
        nextStep += step;
      }
    }, 25);
    const t0 = performance.now();
    let poolStat: unknown = [];
    const statTimer = setInterval(() => {
      void renderPoolStats(ctx).then((x) => { poolStat = x; });
      const ps = (ctx as any).playoutStats;
      const lines = rows.map((r) => {
        const s = r.wt?.stats;
        return `${r.name.padEnd(7)} load ${r.loadMs.toFixed(0)}ms  ${s ? `ring missed ${s.missed} late ${s.late} chunks ${s.chunks} lead ${Number.isFinite(s.minLead) ? s.minLead : '-'}` : 'worklet'}  notes→worker ${r.wt?.sentNotes ?? 0}  heals ${r.inst.heals}`;
      });
      const load = Math.max(...rows.map((r) => r.inst.threadLoad));
      setStats(
        `t=${((performance.now() - t0) / 1000).toFixed(0)}s  audio-thread load ${(load * 100).toFixed(0)}% (worklets awake only)\n` +
        (ps ? `playoutStats: fallback events ${ps.fallbackFramesEvents} fallback ${ps.fallbackDuration?.toFixed?.(3)}s  latency ${ps.averageLatency?.toFixed?.(3)}\n` : 'playoutStats: n/a\n') +
        lines.join('\n'),
      );
      (window as any).__lab = { pool, load, rows: rows.map((r) => ({ name: r.name, stats: r.wt?.stats, heals: r.inst.heals, sent: r.wt?.sentNotes ?? 0, loadMs: r.loadMs })), workers: poolStat, playout: ps ? { events: ps.fallbackFramesEvents, dur: ps.fallbackDuration } : null };
    }, 500);
    run.current = {
      stop: () => { clearInterval(timer); clearInterval(statTimer); for (const r of rows) r.inst.dispose(); void ctx.close(); },
    };
    (window as any).__live = () => { const r = rows[4]; const id = r.inst.noteOn(64, 0.9); setTimeout(() => r.inst.noteOff(id, true), 400); };
  }

  return (
    <div>
      <h2>Audio engine stress lab</h2>
      <button onClick={() => start(true)}>Start (render pool)</button>{' '}
      <button onClick={() => start(false)}>Start (audio thread only)</button>{' '}
      <button onClick={() => (window as any).__live?.()}>Live note (LYRA)</button>{' '}
      <button onClick={() => { run.current?.stop(); run.current = null; }}>Stop</button>
      <pre style={{ background: '#000', padding: 8 }}>{stats}</pre>
      <pre>{log.join('\n')}</pre>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);

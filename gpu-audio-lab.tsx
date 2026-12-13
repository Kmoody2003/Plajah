// GPU audio lab: checks GpuConvolver against the browser's own full-length ConvolverNode, measures
// the CPU it frees, and runs many long reverbs at once.
//   npx vite --config gpu-audio-lab.vite.config.mjs  ->  http://127.0.0.1:3294/gpu-audio-lab.html
import { GpuConvolver, gpuAudioReady } from './services/melos/gpu/GpuConvolver';

const SR = 48000;
const root = document.getElementById('root')!;
root.innerHTML = `<h3>GPU audio lab</h3><div id="adapter">…</div>
<button id="match">1. Match vs ConvolverNode</button> <button id="cost">2. CPU cost (offline)</button> <button id="load">3. Eight 3 s halls live</button>
<pre id="log" style="white-space:pre-wrap"></pre>`;
const log = (s: string) => { document.getElementById('log')!.textContent += s + '\n'; };
const results: Record<string, unknown> = {};
(window as any).__gpuLab = results;

function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s / 4294967295) * 2 - 1; }; }

/** A plausible hall: early reflections then a decaying noise tail, decorrelated per channel. */
function hallIr(seconds: number, ch: number): Float32Array {
  const n = Math.round(seconds * SR), h = new Float32Array(n), r = rng(17 + ch * 101);
  for (let i = 0; i < n; i++) h[i] = r() * Math.exp(-6.9 * i / n) * 0.08;
  for (let k = 0; k < 12; k++) h[Math.round((0.004 + k * 0.0061 + ch * 0.0013) * SR)] += 0.5 / (1 + k);
  return h;
}

function testSignal(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const b = ctx.createBuffer(2, Math.round(seconds * SR), SR), r = rng(5);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const t = i / SR, beat = t % 0.75;
      d[i] = (beat < 0.002 ? 0.9 : 0) + (beat < 0.12 ? r() * 0.3 * (1 - beat / 0.12) : 0) + 0.15 * Math.sin(2 * Math.PI * (220 + 110 * c) * t * (1 + t / seconds));
    }
  }
  return b;
}

function refBank(ctx: BaseAudioContext, irs: Float32Array[]) {
  const input = ctx.createGain(); input.channelCount = 2; input.channelCountMode = 'explicit'; input.channelInterpretation = 'discrete';
  const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
  input.connect(split);
  irs.forEach((h, c) => {
    const n = ctx.createConvolver(); n.normalize = false; n.channelCount = 1; n.channelCountMode = 'explicit';
    const b = ctx.createBuffer(1, h.length, SR); b.copyToChannel(h as Float32Array<ArrayBuffer>, 0); n.buffer = b;
    split.connect(n, c); n.connect(merge, 0, c);
  });
  return { input, output: merge };
}

const recorderSrc = `
class Rec extends AudioWorkletProcessor {
  constructor(o) { super(); this.n = o.processorOptions.frames; this.at = 0; this.a = [new Float32Array(this.n), new Float32Array(this.n)]; this.b = [new Float32Array(this.n), new Float32Array(this.n)]; }
  process(inputs) {
    if (this.at >= this.n) return false;
    const k = Math.min(128, this.n - this.at);
    for (let c = 0; c < 2; c++) {
      const A = inputs[0][c], B = inputs[1][c];
      if (A) this.a[c].set(A.subarray(0, k), this.at);
      if (B) this.b[c].set(B.subarray(0, k), this.at);
    }
    this.at += k;
    if (this.at >= this.n) this.port.postMessage({ a: this.a, b: this.b });
    return true;
  }
}
registerProcessor('lab-rec', Rec);`;

async function match() {
  const ctx = new AudioContext({ sampleRate: SR });
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([recorderSrc], { type: 'text/javascript' })));
  const irs = [hallIr(3, 0), hallIr(3, 1)];
  const gpu = await GpuConvolver.create(ctx, { irs });
  const ref = refBank(ctx, irs);
  const secs = 8;
  const rec = new AudioWorkletNode(ctx, 'lab-rec', { numberOfInputs: 2, numberOfOutputs: 1, processorOptions: { frames: secs * SR } });
  rec.connect(ctx.destination);
  gpu.output.connect(rec, 0, 0);
  ref.output.connect(rec, 0, 1);
  const src = ctx.createBufferSource(); src.buffer = testSignal(ctx, secs);
  src.connect(gpu.input); src.connect(ref.input);
  const done = new Promise<any>((r) => { rec.port.onmessage = (e) => r(e.data); });
  src.start(ctx.currentTime + 0.3);
  const d = await done;
  let peak = 0, err = 0, e2 = 0, s2 = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < d.a[c].length; i++) {
    const x = d.a[c][i], y = d.b[c][i];
    peak = Math.max(peak, Math.abs(y)); err = Math.max(err, Math.abs(x - y)); e2 += (x - y) ** 2; s2 += y * y;
  }
  const r = { path: gpu.path, adapter: gpu.adapter, maxErrOverPeak: err / peak, errDb: 10 * Math.log10(e2 / s2), peak, stats: { ...gpu.stats } };
  results.match = r;
  log(`match: path ${r.path} on ${r.adapter}; max error/peak ${r.maxErrOverPeak.toExponential(2)}, error energy ${r.errDb.toFixed(1)} dB; ${JSON.stringify(r.stats)}`);
  gpu.dispose(); await ctx.close();
}

async function cost() {
  const N = Number(new URLSearchParams(location.search).get('halls') ?? 8), secs = 10;
  const run = async (headOnly: boolean) => {
    const ctx = new OfflineAudioContext(2, secs * SR, SR);
    const sig = testSignal(ctx, secs);
    for (let k = 0; k < N; k++) {
      const irs = [hallIr(3, 2 * k), hallIr(3, 2 * k + 1)].map((h) => headOnly ? h.slice(0, 4096) : h);
      const b = refBank(ctx, irs);
      const s = ctx.createBufferSource(); s.buffer = sig; s.connect(b.input); b.output.connect(ctx.destination); s.start();
    }
    const t0 = performance.now(); await ctx.startRendering(); return performance.now() - t0;
  };
  await run(true);
  const full = await run(false), head = await run(true);
  const r = { reverbs: N, audioSeconds: secs, cpuFullMs: full, cpuHeadOnlyMs: head, cpuPerSecFull: full / secs, cpuPerSecGpuMode: head / secs, saved: 1 - head / full };
  results.cost = r;
  log(`CPU for ${N} stereo 3 s halls, per audio second: all on CPU ${r.cpuPerSecFull.toFixed(1)} ms; GPU mode (CPU keeps 85 ms heads) ${r.cpuPerSecGpuMode.toFixed(1)} ms; CPU saved ${(r.saved * 100).toFixed(0)}%`);
}

async function load(count = Number(new URLSearchParams(location.search).get('halls') ?? 8)) {
  const ctx = new AudioContext({ sampleRate: SR });
  const convs: GpuConvolver[] = [];
  const out = ctx.createGain(); out.gain.value = 0.15; out.connect(ctx.destination);
  const src = ctx.createBufferSource(); src.buffer = testSignal(ctx, 16); src.loop = true;
  for (let k = 0; k < count; k++) {
    const g = await GpuConvolver.create(ctx, { irs: [hallIr(3, 2 * k), hallIr(3, 2 * k + 1)] });
    src.connect(g.input); g.output.connect(out); convs.push(g);
  }
  src.start();
  await new Promise((r) => setTimeout(r, Number(new URLSearchParams(location.search).get("secs") ?? 15) * 1000));
  const bad = (h: Record<string, number>) => (h ? h.missed + h.late : 0);
  const rows = convs.map((g, i) => { const h = g.history; return { i, path: g.path, state: g.gpuState, ...g.stats, last10s: bad(h[h.length - 1]) - bad(h[Math.max(0, h.length - 21)]) }; });
  results.load = rows;
  log(`on GPU at the end: ${rows.filter((r) => r.path === 'gpu').length}/${rows.length}`);
  for (const r of rows) log(`hall ${r.i}: ${r.path}/${r.state} gpu avg ${r.gpuAvgMs.toFixed(2)} ms max ${r.gpuMaxMs.toFixed(1)} ms per 21 ms chunk; late+missed in the last 10 s ${r.last10s} frames; total late ${r.late} missed ${r.missed} switches ${r.switches}`);
  for (const g of convs) g.dispose();
  src.stop(); await ctx.close();
}

gpuAudioReady().then((a) => { document.getElementById('adapter')!.textContent = a ? `WebGPU: ${a}` : 'WebGPU unavailable (CPU fallback)'; results.adapter = a; });
const wrap = (f: () => Promise<void>, name: string) => () => f().then(() => { results[name + 'Done'] = true; }).catch((e) => { log(`${name} failed: ${e?.stack ?? e}`); results[name + 'Error'] = String(e); });
(window as any).__gpuRun = { match: wrap(match, 'match'), cost: wrap(cost, 'cost'), load: wrap(load, 'load') };
document.getElementById('match')!.onclick = (window as any).__gpuRun.match;
document.getElementById('cost')!.onclick = (window as any).__gpuRun.cost;
document.getElementById('load')!.onclick = (window as any).__gpuRun.load;

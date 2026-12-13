/// <reference lib="webworker" />
// aiAudio.worker — one AI audio model, off the audio thread and off the UI thread.
//
// The same file runs three roles, one worker each, so the three models use three cores (and
// whichever accelerators the device has) in parallel instead of queueing on one thread:
//   notes  — Basic Pitch on a sliding 2 s window → sung-note tracker → note events
//   clean  — GTCRN streaming denoiser → cleaned full-band audio straight to the output worklet
//   lyrics — Whisper tiny.en (transformers.js) on voiced phrases → words with timestamps
//
// Audio arrives from the capture worklet over a MessagePort ({ type:'audio', data }), never
// through the main thread. The site isn't cross-origin isolated, so there is no
// SharedArrayBuffer: blocks are copied (≈10 ms each), which costs far less than inference.
//
// main → worker  { type:'init', role, sampleRate, device, options, audioPort, outPort? }
//                { type:'options', options }   { type:'stop' }
// worker → main  { type:'ready', role, device, loadMs, warmMs, tried, probe }
//                { type:'error', role, message }
//                { type:'stats', role, busyPct, avgMs, maxMs, runs, backlogMs }
//                notes:  { type:'notes', events, pitch }
//                lyrics: { type:'lyrics', final, text, words, t0, t1, ms }
//                clean:  { type:'clean', reductionDb, latencyMs }

import { probeAiDevices, deviceCandidates, type AiDevice, type AiDeviceProbe } from './device';
import { AI_MODELS, BP } from './models';
import { StreamResampler } from './resample';

const post = (m: any, transfer?: Transferable[]) => (self as any).postMessage(m, transfer || []);
const now = () => performance.now();

// ── per-role CPU accounting ──────────────────────────────────────────────────
const stats = { busy: 0, runs: 0, sumMs: 0, maxMs: 0, since: now() };
let inflightSince = 0;  // start of a run still in progress (long Whisper passes span several ticks)
function account(ms: number) {
  // Part of this run may already have been counted by earlier ticks while it was in flight.
  const counted = inflightSince ? Math.max(0, stats.since - (now() - ms)) : 0;
  stats.busy += ms - counted; stats.runs++; stats.sumMs += ms; stats.maxMs = Math.max(stats.maxMs, ms);
  inflightSince = 0;
}
const begin = () => { inflightSince = now(); };
let role: 'notes' | 'clean' | 'lyrics' = 'notes';
let backlogMs = 0;
setInterval(() => {
  const wall = now() - stats.since;
  if (inflightSince) stats.busy += now() - Math.max(inflightSince, stats.since);
  if (!stats.runs && wall < 900) return;
  post({ type: 'stats', role, busyPct: Math.round((stats.busy / wall) * 1000) / 10, avgMs: stats.runs ? Math.round((stats.sumMs / stats.runs) * 10) / 10 : 0, maxMs: Math.round(stats.maxMs), runs: stats.runs, backlogMs: Math.round(backlogMs) });
  stats.busy = 0; stats.runs = 0; stats.sumMs = 0; stats.maxMs = 0; stats.since = now();
}, 1000);

let onAudio: ((x: Float32Array) => void) | null = null;
// Times are reported on the capture clock (seconds since the tap started), not from when this
// worker went live, so notes and words from different workers line up.
let originSamples = 0, originSec = 0;
// A flush (capture stopped) first waits for the audio port to go quiet: messages on two ports are
// not ordered against each other, so the flush can overtake audio still queued for this worker.
let lastAudioAt = 0;
const whenQuiet = (fn: () => void) => { const t = () => (now() - lastAudioAt < 250 ? setTimeout(t, 50) : fn()); t(); };
const shiftNote = (e: any) => ({ ...e, note: { ...e.note, start: e.note.start + originSec, end: e.note.end + originSec } });
let onOptions: ((o: any) => void) | null = null;
let stopped = false;

self.onmessage = async (e: MessageEvent) => {
  const m = e.data || {};
  if (m.type === 'options') { onOptions?.(m.options || {}); return; }
  if (m.type === 'stop') { stopped = true; onAudio = null; return; }
  if (m.type !== 'init') return;
  role = m.role;
  const probe = await probeAiDevices();
  const order = deviceCandidates(probe, m.device, AI_MODELS[role].devices);
  try {
    if (role === 'notes') await initNotes(m, order, probe);
    else if (role === 'clean') await initClean(m, order, probe);
    else await initLyrics(m, order, probe);
  } catch (err) {
    post({ type: 'error', role, message: String((err as Error)?.message || err) });
    return;
  }
  const port: MessagePort = m.audioPort;
  // Audio that queued up while the model loaded is stale: skip it until the first fresh block,
  // so the worker starts at "now" instead of seconds behind. (Blocks carry a Date.now() stamp.)
  let live = false;
  port.onmessage = (ev: MessageEvent) => {
    const d = ev.data;
    if (stopped || !d || d.type !== 'audio') return;
    if (!live) {
      if (typeof d.at === 'number' && Date.now() - d.at > 300) return;
      live = true;
      originSamples = typeof d.n0 === 'number' ? d.n0 : 0;
      originSec = originSamples / m.sampleRate;
    }
    lastAudioAt = now();
    onAudio?.(d.data as Float32Array);
  };
};

// ── notes: Basic Pitch ───────────────────────────────────────────────────────
async function initNotes(m: any, order: AiDevice[], probe: AiDeviceProbe) {
  const { openOnBestDevice, allFinite, ort } = await import('./ortRunner');
  const { NoteStream } = await import('./noteStream');
  const info = AI_MODELS.notes;
  const zero = new Float32Array(BP.WINDOW);
  const runModel = async (s: any, x: Float32Array) => s.run({ [BP.INPUT]: new ort.Tensor('float32', x, [1, BP.WINDOW, 1]) });
  const opened = await openOnBestDevice(info.url!, order, async (s) => {
    await runModel(s, zero);                       // compile / first-run allocation
    const t = now();
    const o = await runModel(s, zero);
    return allFinite(o[BP.NOTE].data as Float32Array) ? now() - t : false;
  }, info.freeDims, info.budgetMs);
  post({ type: 'ready', role, device: opened.device, loadMs: opened.loadMs, warmMs: opened.warmMs, tried: opened.tried, probe, model: info.name });

  const stream = new NoteStream(m.options || {}, m.options?.tracker);
  onOptions = (o) => { Object.assign(stream.opts, o); if (o.tracker) stream.tracker.setOptions(o.tracker); };
  const rs = new StreamResampler(m.sampleRate, info.rate);
  let running = false;
  const win = new Float32Array(BP.WINDOW);

  const run = async () => {
    running = true;
    try {
      for (let w = stream.takeWindow(win); w && !stopped; w = stream.takeWindow(win)) {
        const t0 = now(); begin();
        const out = await runModel(opened.session, w.win);
        const ms = now() - t0;
        account(ms);
        const r = stream.consume(w.startFrame, out[BP.NOTE].data as Float32Array, out[BP.ONSET].data as Float32Array, out[BP.CONTOUR].data as Float32Array, ms);
        backlogMs = (stream.backlogSamples / info.rate) * 1000;
        if (r.events.length || r.pitch.length) post({ type: 'notes', events: r.events.map(shiftNote), pitch: r.pitch.map((p) => ({ ...p, t: p.t + originSec })), hopFrames: stream.hopFrames });
      }
    } catch (err) {
      post({ type: 'error', role, message: String((err as Error)?.message || err) });
    } finally { running = false; }
  };

  onAudio = (x) => {
    stream.push(rs.push(x));
    if (!running) void run();
  };
  onOptions = ((prev) => (o: any) => {
    prev(o);
    if (!o.flush) return;
    const done = () => { const ev = stream.flush(); if (ev.length) post({ type: 'notes', events: ev.map(shiftNote), pitch: [] }); post({ type: 'flushed', role }); };
    const wait = () => (running ? setTimeout(wait, 20) : done());
    whenQuiet(wait);
  })(onOptions);
}

// ── clean: GTCRN ─────────────────────────────────────────────────────────────
async function initClean(m: any, order: AiDevice[], probe: AiDeviceProbe) {
  const { openOnBestDevice, allFinite, ort } = await import('./ortRunner');
  const { CleanCore } = await import('./cleanCore');
  const info = AI_MODELS.clean;
  const shapes = { conv: [2, 1, 16, 16, 33], tra: [2, 3, 1, 1, 16], inter: [2, 1, 33, 16] };
  const size = (d: number[]) => d.reduce((a, b) => a * b, 1);
  let conv = new Float32Array(size(shapes.conv)), tra = new Float32Array(size(shapes.tra)), inter = new Float32Array(size(shapes.inter));
  const step = async (s: any, mix: Float32Array) => {
    const o = await s.run({
      mix: new ort.Tensor('float32', mix, [1, 257, 1, 2]),
      conv_cache: new ort.Tensor('float32', conv, shapes.conv),
      tra_cache: new ort.Tensor('float32', tra, shapes.tra),
      inter_cache: new ort.Tensor('float32', inter, shapes.inter),
    });
    conv = o.conv_cache_out.data as Float32Array; tra = o.tra_cache_out.data as Float32Array; inter = o.inter_cache_out.data as Float32Array;
    return o.enh.data as Float32Array;
  };
  const opened = await openOnBestDevice(info.url!, order, async (s) => {
    const mix = new Float32Array(514);
    for (let i = 0; i < 514; i++) mix[i] = (Math.random() - 0.5) * 0.01;
    let ok = allFinite(await step(s, mix));        // compile / first-run allocation
    const t = now();
    for (let k = 0; k < 8; k++) ok = ok && allFinite(await step(s, mix));
    return ok ? (now() - t) / 8 : false;
  }, undefined, info.budgetMs);
  conv.fill(0); tra.fill(0); inter.fill(0);
  post({ type: 'ready', role, device: opened.device, loadMs: opened.loadMs, warmMs: opened.warmMs, tried: opened.tried, probe, model: info.name });

  const core = new CleanCore(m.sampleRate, async (mix) => {
    const t0 = now();
    const r = await step(opened.session, mix);
    account(now() - t0);
    return r;
  });
  Object.assign(core.opts, m.options || {});
  onOptions = (o) => { const { flush, ...rest } = o; Object.assign(core.opts, rest); if (flush) post({ type: 'flushed', role }); };
  const out: MessagePort = m.outPort;
  const forward: MessagePort[] = m.forwardPorts || [];   // notes/lyrics listen to the cleaned signal
  const queue: Float32Array[] = [];
  let busy = false;
  let lastMeter = 0;
  let emittedOut = 0, droppedIn = 0;
  const pump = async () => {
    busy = true;
    try {
      while (queue.length && !stopped) {
        backlogMs = (queue.reduce((a, q) => a + q.length, 0) / m.sampleRate) * 1000;
        const x = queue.shift()!;
        const t0 = now();
        const y = await core.push(x);
        if (core.opts.bypass) account(now() - t0); // DSP-only cost still counts in bypass
        if (y.length) {
          // Output sample k lines up with input sample k (full band), so the clock carries over.
          const at = Date.now(), n0 = originSamples + droppedIn + emittedOut;
          emittedOut += y.length;
          for (const p of forward) p.postMessage({ type: 'audio', data: y.slice(), at, n0 });
          out.postMessage({ type: 'audio', data: y, at, n0 }, [y.buffer]);
        }
        if (now() - lastMeter > 100) {
          lastMeter = now();
          post({ type: 'clean', reductionDb: Math.round(core.lastReductionDb * 10) / 10, latencyMs: Math.round((core.latency / m.sampleRate) * 10000) / 10, fullband: core.fullband });
        }
      }
    } catch (err) {
      post({ type: 'error', role, message: String((err as Error)?.message || err) });
    } finally { busy = false; }
  };
  onAudio = (x) => {
    queue.push(x);
    // Falling behind by more than ~250 ms: drop the oldest audio rather than drift ever later.
    let q = 0; for (const b of queue) q += b.length;
    while (q > m.sampleRate * 0.25 && queue.length > 1) { const d = queue.shift()!.length; q -= d; droppedIn += d; }
    if (!busy) void pump();
  };
}

// ── lyrics: Whisper via transformers.js ──────────────────────────────────────
async function initLyrics(m: any, order: AiDevice[], probe: AiDeviceProbe) {
  const transformers: any = await import('@huggingface/transformers');
  try {
    transformers.env.allowLocalModels = false;   // weights come from the HF CDN, cached by the browser
    transformers.env.useBrowserCache = true;
    transformers.env.backends.onnx.logLevel = 'error';
  } catch { /* */ }
  const info = AI_MODELS.lyrics;
  const hf = m.options?.model || info.hf;
  const clip = await selfCheckClip();
  const tried: { device: AiDevice; error: string }[] = [];
  let pipe: any = null, device: AiDevice = 'wasm', loadMs = 0, warmMs = 0;
  // Placement follows Ambo's measured rules: fp16 Whisper encoders are garbage on the Intel iGPU,
  // so WebGPU runs fp32 encoders; only q4 merged decoders load in ORT web. On CPU an int8 encoder
  // is tried first (Whisper encodes a padded 30 s window every pass, so the encoder dominates).
  const plans: { d: AiDevice; plan: any; label: string }[] = [];
  for (const d of order) {
    if (d === 'webnn-npu') plans.push({ d, label: 'fp16 encoder', plan: { device: { model: 'webnn-npu', encoder_model: 'webnn-npu', decoder_model_merged: probe.webgpu ? 'webgpu' : 'wasm' }, dtype: { model: 'fp16', encoder_model: 'fp16', decoder_model_merged: 'q4' }, session_options: { freeDimensionOverrides: { batch_size: 1, feature_size: 80, encoder_sequence_length: 3000 } } } });
    else if (d === 'wasm') {
      plans.push({ d, label: 'q8 encoder', plan: { device: 'wasm', dtype: { model: 'q8', encoder_model: 'q8', decoder_model_merged: 'q4' } } });
      plans.push({ d, label: 'fp32 encoder', plan: { device: 'wasm', dtype: { model: 'fp32', encoder_model: 'fp32', decoder_model_merged: 'q4' } } });
    } else plans.push({ d, label: 'fp32 encoder', plan: { device: d, dtype: { model: 'fp32', encoder_model: 'fp32', decoder_model_merged: 'q4' } } });
  }
  let label = '';
  for (const { d, plan, label: lab } of plans) {
    const t0 = now();
    try {
      const p = await transformers.pipeline('automatic-speech-recognition', hf, {
        ...plan,
        progress_callback: (x: any) => { if (x?.status === 'progress') post({ type: 'progress', role, file: x.file, progress: x.progress }); },
      });
      loadMs = Math.round(now() - t0);
      const t1 = now();
      if (clip) {
        const r = await p(clip, { return_timestamps: 'word' });
        const text = String((Array.isArray(r) ? r[0] : r)?.text || '').toLowerCase();
        if (!/lord|shepherd/.test(text)) throw new Error(`self-check heard "${text.slice(0, 60)}"`);
      }
      warmMs = Math.round(now() - t1);
      pipe = p; device = d; label = lab;
      break;
    } catch (e) {
      tried.push({ device: d, error: String((e as Error)?.message || e).slice(0, 300) });
      console.warn('[ai-audio] whisper failed on', d, e);
    }
  }
  if (!pipe) throw new Error(`Whisper could not run: ${tried.map((t) => `${t.device}: ${t.error}`).join(' | ')}`);
  post({ type: 'ready', role, device, loadMs, warmMs, tried, probe, model: `${hf.split('/').pop()} · ${label} · self-check ${warmMs} ms` });

  // Phrase segmentation on 16 kHz energy: a phrase opens on voice, closes after `gapMs` of quiet
  // or at `maxSec`. Partials (no word times) every `partialSec` while it's open; one final pass
  // with word timestamps when it closes.
  // On CPU a pass costs seconds, so partials are off there unless asked for.
  const opts = { gapMs: 700, maxSec: 12, partialSec: device === 'wasm' ? Infinity : 1.5, preRollSec: 0.25, minVoicedSec: 0.25, ...(m.options || {}) };
  onOptions = (o) => Object.assign(opts, o);
  const RATE = 16000, BLOCK = 320;           // 20 ms energy blocks
  const rs = new StreamResampler(m.sampleRate, RATE);
  let hist = new Float32Array(RATE * 40);    // rolling history (40 s)
  let histLen = 0, histBase = 0;             // absolute index of hist[0]
  let total = 0, blockAcc = 0, blockEnergy = 0;
  let noise = 1e-4;                          // running noise-floor RMS
  let phraseStart = -1, quietBlocks = 0, voicedBlocks = 0, lastPartial = 0;
  let busy = false;
  const finals: { s: number; e: number }[] = [];
  let partialWanted: { s: number; e: number } | null = null;
  let flushWanted = false;

  const slice = (s: number, e: number) => {
    const a = Math.max(s, histBase) - histBase, b = Math.min(e, histBase + histLen) - histBase;
    return hist.slice(a, Math.max(a, b));
  };
  const clean = (t: string) => t.replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ').replace(/\s+/g, ' ').trim();

  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      while (!stopped) {
        // Queued phrases share one pass (the encoder costs the same for 1 s or 28 s of audio).
        let job = finals.shift() || partialWanted;
        if (!job) break;
        if (job !== partialWanted) while (finals.length && finals[0].e - job.s <= RATE * 28) job = { s: job.s, e: finals.shift()!.e };
        const final = !partialWanted || job !== partialWanted;
        if (!final) partialWanted = null;
        backlogMs = ((total - job.e) / RATE) * 1000;
        const pcm = slice(job.s, job.e);
        if (pcm.length < RATE * 0.3) continue;
        const t0 = now(); begin();
        const r = await pipe(pcm, final ? { return_timestamps: 'word' } : {});
        const ms = now() - t0;
        account(ms);
        const o = Array.isArray(r) ? r[0] : r;
        // Whisper's stock hallucinations on music/noise ("you", "Thank you.", "Thanks for watching!").
        if (HALLUCINATION.test(clean(String(o?.text || '')))) continue;
        const off = originSec + job.s / RATE;
        const words = final
          ? (o?.chunks || []).map((c: any) => ({ text: clean(String(c.text || '')), start: off + Number(c.timestamp?.[0] ?? 0), end: off + Number(c.timestamp?.[1] ?? c.timestamp?.[0] ?? 0) })).filter((w: any) => w.text)
          : [];
        post({ type: 'lyrics', final, text: clean(String(o?.text || '')), words, t0: off, t1: originSec + job.e / RATE, ms: Math.round(ms) });
      }
    } catch (err) {
      post({ type: 'error', role, message: String((err as Error)?.message || err) });
    } finally {
      busy = false;
      if (flushWanted && !finals.length) { flushWanted = false; post({ type: 'flushed', role }); }
    }
  };

  onAudio = (x) => {
    const y = rs.push(x);
    if (histLen + y.length > hist.length) {
      const drop = histLen + y.length - hist.length;
      hist.copyWithin(0, drop, histLen); histLen -= drop; histBase += drop;
    }
    hist.set(y, histLen); histLen += y.length;
    for (let i = 0; i < y.length; i++) {
      blockEnergy += y[i] * y[i];
      if (++blockAcc < BLOCK) continue;
      const rms = Math.sqrt(blockEnergy / BLOCK);
      blockAcc = 0; blockEnergy = 0;
      const at = total + i;
      const voiced = rms > Math.max(noise * 4, 0.008);   // ≈ -42 dBFS floor
      if (!voiced) noise = noise * 0.995 + rms * 0.005; else noise = Math.min(noise, rms);
      if (phraseStart < 0) {
        if (voiced) { phraseStart = Math.max(histBase, at - Math.round(opts.preRollSec * RATE)); quietBlocks = 0; voicedBlocks = 1; lastPartial = at; }
        continue;
      }
      quietBlocks = voiced ? 0 : quietBlocks + 1;
      if (voiced) voicedBlocks++;
      const len = (at - phraseStart) / RATE;
      if (quietBlocks * 20 >= opts.gapMs || len >= opts.maxSec) {
        if (voicedBlocks * 0.02 >= opts.minVoicedSec) finals.push({ s: phraseStart, e: at }); // else a click or a breath
        phraseStart = len >= opts.maxSec && voiced ? at : -1;
        voicedBlocks = 0;
        partialWanted = null;
        lastPartial = at;
      } else if ((at - lastPartial) / RATE >= opts.partialSec && !busy) {
        partialWanted = { s: phraseStart, e: at };
        lastPartial = at;
      }
    }
    total += y.length;
    if (finals.length || partialWanted) void pump();
  };
  onOptions = ((prev) => (o: any) => {
    prev(o);
    if (!o.flush) return;
    whenQuiet(() => {
      if (phraseStart >= 0) { if (voicedBlocks * 0.02 >= opts.minVoicedSec) finals.push({ s: phraseStart, e: total }); phraseStart = -1; }
      partialWanted = null;
      flushWanted = true;
      if (!busy && !finals.length) { flushWanted = false; post({ type: 'flushed', role }); } else void pump();
    });
  })(onOptions);
}

const HALLUCINATION = /^(?:|[.,!?…\s]+|you\.?|thank you\.?|thanks for watching!?|bye\.?|okay\.?|so\.?)$/i;

async function selfCheckClip(): Promise<Float32Array | null> {
  try {
    const r = await fetch('/models/asr-selfcheck.wav', { cache: 'force-cache' });
    if (!r.ok) return null;
    const b = await r.arrayBuffer();
    const v = new DataView(b);
    if (b.byteLength < 64 || v.getUint32(0, false) !== 0x52494646) return null; // 'RIFF'
    let off = 12, dataOff = -1, dataLen = 0, rate = 16000, ch = 1, bits = 16;
    while (off + 8 <= b.byteLength) {
      const id = String.fromCharCode(v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3));
      const len = v.getUint32(off + 4, true);
      if (id === 'fmt ') { ch = v.getUint16(off + 10, true); rate = v.getUint32(off + 12, true); bits = v.getUint16(off + 22, true); }
      if (id === 'data') { dataOff = off + 8; dataLen = len; break; }
      off += 8 + len + (len & 1);
    }
    if (dataOff < 0 || bits !== 16) return null;
    const n = Math.floor(dataLen / 2 / ch), pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) pcm[i] = v.getInt16(dataOff + i * 2 * ch, true) / 32768;
    return rate === 16000 ? pcm : new StreamResampler(rate, 16000).push(pcm);
  } catch { return null; }
}

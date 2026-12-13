// AI audio lab:  npx vite --config ai-audio-lab.vite.config.mjs  ->  http://127.0.0.1:3313/ai-audio-lab.html
// Live sung-note transcription (Basic Pitch), lyric transcription (Whisper) aligned to the notes,
// and live vocal cleanup (GTCRN) — each model in its own worker, on the NPU (WebNN) → GPU
// (WebGPU) → CPU (wasm), with the device, latency and CPU cost of each shown live.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { startAiAudio, sungNotesToClip, clipToMidi, type AiAudioSession, type AiRole, type RoleStatus, type CleanMeter, type LyricLine } from './services/melos/aiAudio/aiAudioHost';
import { probeAiDevices, DEVICE_LABEL, type AiDevice, type AiDeviceProbe } from './services/melos/aiAudio/device';
import { AI_MODELS } from './services/melos/aiAudio/models';
import type { PitchPoint, SungNote } from './services/melos/aiAudio/noteTracker';
import type { NoteLyric } from './services/melos/aiAudio/lyricAlign';

type Source = 'mic' | 'speech' | 'melody' | 'file';
type Monitor = 'off' | 'raw' | 'clean';
const ROLES: AiRole[] = ['notes', 'lyrics', 'clean'];
const ROLE_LABEL: Record<AiRole, string> = { notes: 'Sung notes', lyrics: 'Lyrics', clean: 'Vocal cleanup' };
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m: number) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

const card: React.CSSProperties = { background: '#171a21', border: '1px solid #262b36', borderRadius: 10, padding: 14 };
const pill = (on: boolean, color = '#3ddc97'): React.CSSProperties => ({ display: 'inline-block', padding: '2px 8px', borderRadius: 99, fontSize: 12, background: on ? color + '22' : '#2a2f3a', color: on ? color : '#8a93a6', border: `1px solid ${on ? color + '66' : '#333a48'}` });
const btn: React.CSSProperties = { background: '#2b6fff', color: 'white', border: 0, borderRadius: 8, padding: '8px 14px', cursor: 'pointer', fontWeight: 600 };
const btn2: React.CSSProperties = { ...btn, background: '#2a2f3a' };

/** A sung-like test melody: sawtooth through vowel formants with vibrato ("Amazing grace" opening). */
function melodySource(ctx: AudioContext, dest: AudioNode): { stop: () => void; endsAt: number } {
  const notes: [number, number][] = [[55, 0.5], [60, 1.0], [64, 0.25], [60, 0.25], [64, 1.0], [62, 0.5], [60, 1.0], [57, 0.5], [55, 1.0], [0, 0.6], [55, 0.5], [60, 1.0], [64, 0.25], [60, 0.25], [64, 1.0], [62, 0.5], [67, 1.5]];
  const osc = ctx.createOscillator(); osc.type = 'sawtooth';
  const vib = ctx.createOscillator(); vib.frequency.value = 5.5;
  const vibAmt = ctx.createGain(); vibAmt.gain.value = 6; vib.connect(vibAmt); vibAmt.connect(osc.detune);
  const amp = ctx.createGain(); amp.gain.value = 0;
  const out = ctx.createGain(); out.gain.value = 0.5;
  osc.connect(amp);
  for (const [f, q, g] of [[700, 6, 1], [1150, 8, 0.6], [2700, 10, 0.25]]) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const gg = ctx.createGain(); gg.gain.value = g * 4; amp.connect(b); b.connect(gg); gg.connect(out); }
  out.connect(dest);
  let t = ctx.currentTime + 0.3;
  const spb = 0.55;
  for (const [m, beats] of notes) {
    const d = beats * spb;
    if (m) {
      osc.frequency.setValueAtTime(440 * Math.pow(2, (m - 69) / 12), t);
      amp.gain.setTargetAtTime(0.9, t, 0.02);
      amp.gain.setTargetAtTime(0, t + d - 0.06, 0.02);
    }
    t += d;
  }
  osc.start(); vib.start(); osc.stop(t + 0.5); vib.stop(t + 0.5);
  return { stop: () => { try { osc.stop(); vib.stop(); } catch { /* */ } out.disconnect(); }, endsAt: t + 0.5 };
}

function pinkNoise(ctx: AudioContext): AudioBufferSourceNode {
  const n = ctx.sampleRate * 4, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s;
}

function Lab() {
  const [probe, setProbe] = useState<AiDeviceProbe | null>(null);
  const [force, setForce] = useState<Record<AiRole, AiDevice | 'auto'>>({ notes: 'auto', lyrics: 'auto', clean: 'auto' });
  const [enabled, setEnabled] = useState<Record<AiRole, boolean>>({ notes: true, lyrics: true, clean: true });
  const [source, setSource] = useState<Source>('speech');
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [inputId, setInputId] = useState('');
  const [noiseDb, setNoiseDb] = useState(-30);
  const [monitor, setMonitor] = useState<Monitor>('clean');
  const [cleanOpts, setCleanOpts] = useState({ bypass: false, strength: 1, floorDb: -30 });
  const [bpm, setBpm] = useState(90);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<Record<AiRole, RoleStatus> | null>(null);
  const [meter, setMeter] = useState<CleanMeter | null>(null);
  const [partial, setPartial] = useState('');
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [notes, setNotes] = useState<SungNote[]>([]);
  const [aligned, setAligned] = useState<NoteLyric[]>([]);
  const [longTasks, setLongTasks] = useState(0);
  const sess = useRef<AiAudioSession | null>(null);
  const audio = useRef<{ ctx: AudioContext; raw: GainNode; noise: GainNode; stopSrc: () => void; monRaw: GainNode; monClean: GainNode } | null>(null);
  const pitch = useRef<PitchPoint[]>([]);
  const live = useRef<SungNote | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<File | null>(null);

  useEffect(() => { probeAiDevices().then(setProbe); }, []);
  useEffect(() => {
    try {
      const po = new PerformanceObserver((l) => setLongTasks((n) => n + l.getEntries().length));
      po.observe({ type: 'longtask', buffered: false } as any);
      return () => po.disconnect();
    } catch { return undefined; }
  }, []);

  // Live option changes.
  useEffect(() => { sess.current?.setOptions('clean', cleanOpts); }, [cleanOpts]);
  useEffect(() => { if (audio.current) audio.current.noise.gain.value = noiseDb <= -60 ? 0 : Math.pow(10, noiseDb / 20); }, [noiseDb]);
  useEffect(() => { const a = audio.current; if (!a) return; a.monRaw.gain.value = monitor === 'raw' ? 1 : 0; a.monClean.gain.value = monitor === 'clean' ? 1 : 0; }, [monitor]);

  async function start() {
    setErr(''); setLines([]); setPartial(''); setNotes([]); setAligned([]); pitch.current = []; live.current = null;
    try {
      const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      await ctx.resume();
      const raw = ctx.createGain();
      const noise = ctx.createGain(); noise.gain.value = noiseDb <= -60 ? 0 : Math.pow(10, noiseDb / 20);
      const pn = pinkNoise(ctx); pn.connect(noise); noise.connect(raw); pn.start();
      let stopSrc = () => { try { pn.stop(); } catch { /* */ } };
      // Test clips start once every enabled model is ready, so nothing is played to a model still loading.
      let play: (() => number) | null = null;
      if (source === 'mic') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: inputId ? { exact: inputId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        setInputs((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'));
        ctx.createMediaStreamSource(stream).connect(raw);
        const prev = stopSrc; stopSrc = () => { prev(); stream.getTracks().forEach((t) => t.stop()); };
      } else if (source === 'melody') {
        play = () => { const m = melodySource(ctx, raw); const prev = stopSrc; stopSrc = () => { prev(); m.stop(); }; return m.endsAt; };
      } else {
        const bytes = source === 'file' && fileRef.current ? await fileRef.current.arrayBuffer() : await (await fetch('/models/asr-selfcheck.wav')).arrayBuffer();
        const buf = await ctx.decodeAudioData(bytes);
        // The 2 s self-check verse plays three times with gaps (a file plays once).
        const reps = source === 'file' ? 1 : 3;
        play = () => {
          let at = ctx.currentTime + 0.3;
          for (let i = 0; i < reps; i++) {
            const s = ctx.createBufferSource(); s.buffer = buf; s.connect(raw); s.start(at);
            const prev = stopSrc; stopSrc = () => { prev(); try { s.stop(); } catch { /* */ } };
            at += buf.duration + (i < reps - 1 ? 1.5 : 0);
          }
          return at;
        };
      }
      const monRaw = ctx.createGain(); monRaw.gain.value = monitor === 'raw' ? 1 : 0; raw.connect(monRaw); monRaw.connect(ctx.destination);
      const monClean = ctx.createGain(); monClean.gain.value = monitor === 'clean' ? 1 : 0; monClean.connect(ctx.destination);
      audio.current = { ctx, raw, noise, stopSrc, monRaw, monClean };
      (window as any).__aiLab = { audio, sess };

      const s = await startAiAudio(ctx, raw, { roles: enabled, device: force, clean: cleanOpts });
      sess.current = s;
      s.output.connect(monClean);
      s.on('status', setStatus);
      s.on('probe', setProbe);
      s.on('clean', setMeter);
      s.on('partial', (t) => setPartial(t));
      s.on('line', (l) => { setLines((x) => [...x, l]); setPartial(''); });
      s.on('lyrics', (a) => setAligned([...a]));
      s.on('pitch', (p) => { pitch.current.push(...p); if (pitch.current.length > 4000) pitch.current.splice(0, 1000); });
      s.on('note', (e) => { live.current = e.type === 'on' ? e.note : null; setNotes([...s.notes]); });
      setStatus({ ...s.status });
      setRunning(true);
      if (play) {
        const go = play;
        const off = s.on('status', (st) => {
          if (ROLES.some((r) => st[r].state === 'loading')) return;
          off();
          setTimeout(() => {
            if (!audio.current || audio.current.ctx !== ctx) return;
            const endsAt = go();
            audio.current.stopSrc = stopSrc;
            // Stop once the clip has played out and the last phrase has been transcribed.
            const wait = () => { if (!audio.current || audio.current.ctx !== ctx) return; if (ctx.currentTime > endsAt + 1.5) void stop(); else setTimeout(wait, 250); };
            setTimeout(wait, 1000);
          }, 300);
        });
      }
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    }
  }

  async function stop() {
    const s = sess.current, a = audio.current;
    sess.current = null; audio.current = null;
    setRunning(false);
    if (s) { await s.stop(); setNotes([...s.notes]); setAligned([...s.aligned]); }
    if (a) { a.stopSrc(); setTimeout(() => a.ctx.close(), 3500); }
  }

  function downloadMidi() {
    const clip = sungNotesToClip(notes, aligned, bpm, notes[0]?.start ?? 0);
    const blob = new Blob([clipToMidi(clip, bpm)], { type: 'audio/midi' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sung-take.mid'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // Piano roll: last 12 s, notes + fine pitch trace + aligned lyrics.
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current; if (!c) return;
      const g = c.getContext('2d')!;
      const W = c.width = c.clientWidth * devicePixelRatio, H = c.height = c.clientHeight * devicePixelRatio;
      g.fillStyle = '#0d0f14'; g.fillRect(0, 0, W, H);
      const all = sess.current?.notes || notes;
      const tNow = Math.max(pitch.current.at(-1)?.t ?? 0, all.at(-1)?.end ?? 0, 12);
      const t0 = tNow - 12;
      // Range follows what's on screen (at least two octaves), so a bass voice isn't off the roll.
      const seen = all.filter((n) => (n.end > n.start ? n.end : tNow) >= t0).map((n) => n.midi);
      let lo = seen.length ? Math.min(...seen) - 4 : 48, hi = seen.length ? Math.max(...seen) + 4 : 72;
      if (hi - lo < 24) { const c = (hi + lo) / 2; lo = Math.round(c - 12); hi = lo + 24; }
      const lane = (H - 24 * devicePixelRatio) / (hi - lo);
      const x = (t: number) => ((t - t0) / 12) * W, y = (m: number) => (hi - m) * lane;
      for (let m = lo; m <= hi; m++) { g.fillStyle = [1, 3, 6, 8, 10].includes(m % 12) ? '#12151c' : '#0d0f14'; g.fillRect(0, y(m) - lane / 2, W, lane); if (m % 12 === 0) { g.fillStyle = '#5c6577'; g.font = `${10 * devicePixelRatio}px system-ui`; g.fillText(noteName(m), 4, y(m) + 4); } }
      const lyric = new Map((sess.current?.aligned || aligned).map((a) => [a.noteId, a.text]));
      for (const n of all) {
        const end = n.end > n.start ? n.end : tNow;
        if (end < t0) continue;
        g.fillStyle = n.end > n.start ? '#2b6fff' : '#3ddc97';
        g.fillRect(x(n.start), y(n.midi) - lane * 0.42, Math.max(2, x(end) - x(n.start)), lane * 0.84);
        const l = lyric.get(n.id);
        if (l && l !== '_') { g.fillStyle = '#ffd166'; g.font = `${12 * devicePixelRatio}px system-ui`; g.fillText(l, x(n.start), H - 6 * devicePixelRatio); }
      }
      g.strokeStyle = '#ff5c8a'; g.lineWidth = 1.5 * devicePixelRatio; g.beginPath();
      let prevT = -1, prevM = 0;
      for (const p of pitch.current) { if (p.t < t0) continue; const px = x(p.t), py = y(p.midi); if (p.t - prevT > 0.05 || Math.abs(p.midi - prevM) > 2) g.moveTo(px, py); else g.lineTo(px, py); prevT = p.t; prevM = p.midi; }
      g.stroke();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [notes, aligned]);

  const totalBusy = status ? ROLES.reduce((a, r) => a + (status[r].busyPct || 0), 0) : 0;
  return (
    <div style={{ padding: 18, maxWidth: 1180, margin: '0 auto', display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <h2 style={{ margin: 0 }}>AI audio lab</h2>
        <span style={{ color: '#8a93a6' }}>notes · lyrics · vocal cleanup — NPU → GPU → CPU, each model in its own worker</span>
      </div>

      <div style={{ ...card, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="probe">
        <b style={{ marginRight: 6 }}>This device</b>
        {probe ? <>
          <span style={pill(probe.npu)}>NPU {probe.npu ? 'via WebNN' : probe.webnn ? '— not granted' : '— WebNN off'}</span>
          <span style={pill(probe.webnnGpu)}>WebNN GPU</span>
          <span style={pill(probe.webgpu)}>WebGPU {probe.gpuName && `· ${probe.gpuName}`}{probe.gpuF16 ? ' · f16' : ''}</span>
          <span style={pill(true)}>CPU wasm · {probe.cores} cores</span>
          <span style={pill(probe.crossOriginIsolated, '#ffd166')}>{probe.crossOriginIsolated ? 'threads on' : '1 thread per worker (not isolated)'}</span>
          {probe.notes.map((n, i) => <div key={i} style={{ width: '100%', color: '#8a93a6', fontSize: 12 }}>· {n}</div>)}
        </> : 'probing…'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
        {ROLES.map((r) => {
          const s = status?.[r];
          return (
            <div key={r} style={card} data-testid={`role-${r}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label><input type="checkbox" checked={enabled[r]} disabled={running} onChange={(e) => setEnabled({ ...enabled, [r]: e.target.checked })} /> <b>{ROLE_LABEL[r]}</b></label>
                <select value={force[r]} disabled={running} onChange={(e) => setForce({ ...force, [r]: e.target.value as AiDevice | 'auto' })}>
                  <option value="auto">Auto (best)</option>
                  {(['webnn-npu', 'webnn-gpu', 'webgpu', 'wasm'] as AiDevice[]).map((d) => <option key={d} value={d}>{DEVICE_LABEL[d]}</option>)}
                </select>
              </div>
              <div style={{ color: '#8a93a6', fontSize: 12, margin: '6px 0' }}>{AI_MODELS[r].name} · {AI_MODELS[r].licence}</div>
              {s && s.state !== 'off' && <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                <div>State: <span style={pill(s.state === 'ready', s.state === 'error' ? '#ff5c5c' : '#3ddc97')}>{s.state}{s.state === 'loading' && s.progress ? ` ${Math.round(s.progress * 100)}%` : ''}</span></div>
                {s.device && <div data-testid={`device-${r}`}>Ran on: <b>{DEVICE_LABEL[s.device]}</b></div>}
                {s.model && <div style={{ color: '#8a93a6', fontSize: 12 }}>{s.model}</div>}
                {s.loadMs != null && <div>Load {s.loadMs} ms · warm-up {s.warmMs} ms</div>}
                {s.avgMs != null && <div>Per run: {s.avgMs} ms avg · {s.maxMs} ms max · {s.runs}/s</div>}
                {s.busyPct != null && <div>CPU: <b>{s.busyPct}%</b> of one core{s.device && s.device !== 'wasm' ? ' (incl. waiting on the accelerator)' : ''}</div>}
                {s.backlogMs != null && <div>Behind live: {s.backlogMs} ms</div>}
                {!!s.tried?.length && <div style={{ color: '#ffb46b', fontSize: 12 }}>Fell back from: {s.tried.map((t) => `${DEVICE_LABEL[t.device]} (${t.error.slice(0, 80)})`).join('; ')}</div>}
                {s.error && <div style={{ color: '#ff7b7b', fontSize: 12 }}>{s.error}</div>}
              </div>}
            </div>
          );
        })}
      </div>

      <div style={{ ...card, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>Source <select value={source} disabled={running} onChange={(e) => setSource(e.target.value as Source)}>
          <option value="mic">Microphone</option>
          <option value="speech">Test clip: spoken verse (Ambo self-check)</option>
          <option value="melody">Test: sung-like melody (synth vowel)</option>
          <option value="file">Audio file…</option>
        </select></label>
        {source === 'mic' && inputs.length > 0 && <select value={inputId} disabled={running} onChange={(e) => setInputId(e.target.value)}>{inputs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Input'}</option>)}</select>}
        {source === 'file' && <input type="file" accept="audio/*" disabled={running} onChange={(e) => { fileRef.current = e.target.files?.[0] || null; }} />}
        <label title="Pink noise mixed into the input, to hear the cleanup work">Add noise <input type="range" min={-60} max={-10} value={noiseDb} onChange={(e) => setNoiseDb(+e.target.value)} /> {noiseDb <= -60 ? 'off' : `${noiseDb} dB`}</label>
        <label>Monitor <select value={monitor} onChange={(e) => setMonitor(e.target.value as Monitor)}><option value="off">Off</option><option value="raw">Raw input</option><option value="clean">Cleaned</option></select></label>
        {source === 'mic' && monitor !== 'off' && <span style={{ color: '#ffd166', fontSize: 12 }}>use headphones</span>}
        <span style={{ flex: 1 }} />
        {!running ? <button style={btn} onClick={start} data-testid="start">Start</button> : <button style={btn2} onClick={stop} data-testid="stop">Stop</button>}
      </div>

      <div style={{ ...card, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }} data-testid="clean-meter">
        <b>Cleanup</b>
        <label><input type="checkbox" checked={cleanOpts.bypass} onChange={(e) => setCleanOpts({ ...cleanOpts, bypass: e.target.checked })} /> Bypass (A/B)</label>
        <label>Strength <input type="range" min={0} max={1} step={0.05} value={cleanOpts.strength} onChange={(e) => setCleanOpts({ ...cleanOpts, strength: +e.target.value })} /> {Math.round(cleanOpts.strength * 100)}%</label>
        <label>Floor <input type="range" min={-60} max={-6} value={cleanOpts.floorDb} onChange={(e) => setCleanOpts({ ...cleanOpts, floorDb: +e.target.value })} /> {cleanOpts.floorDb} dB</label>
        {meter && <span style={{ color: '#b9c1d3' }}>
          reduction {meter.reductionDb} dB · algorithmic {meter.latencyMs} ms + buffer {meter.bufferedMs} ms = <b>{Math.round((meter.latencyMs + meter.bufferedMs) * 10) / 10} ms</b> · {meter.fullband ? 'full band' : '16 kHz band'} · underruns {meter.underruns}
        </span>}
      </div>

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <b>Track</b>
          <span style={{ color: '#8a93a6' }}>{notes.length} notes{live.current ? ` · now ${noteName(live.current.midi)}` : ''}</span>
          <span style={{ flex: 1 }} />
          <label>BPM <input type="number" value={bpm} min={40} max={240} style={{ width: 60 }} onChange={(e) => setBpm(+e.target.value || 90)} /></label>
          <button style={btn2} disabled={!notes.length} onClick={downloadMidi}>Download MIDI + lyrics</button>
        </div>
        <canvas ref={canvas} style={{ width: '100%', height: 260, borderRadius: 8, display: 'block' }} />
        <div style={{ marginTop: 8, fontSize: 13, color: '#b9c1d3' }} data-testid="notes">
          {notes.slice(-24).map((n) => { const l = aligned.find((a) => a.noteId === n.id)?.text; return <span key={n.id} style={{ marginRight: 10 }}>{noteName(n.midi)}{n.cents ? `${n.cents > 0 ? '+' : ''}${n.cents}¢` : ''} <span style={{ color: '#6b7488' }}>{n.start.toFixed(2)}s</span>{l ? <span style={{ color: '#ffd166' }}> “{l}”</span> : null}</span>; })}
        </div>
      </div>

      <div style={card} data-testid="lyrics">
        <b>Lyrics</b>
        {partial && <div style={{ color: '#8a93a6', fontStyle: 'italic', marginTop: 6 }}>{partial}…</div>}
        {lines.map((l, i) => <div key={i} style={{ marginTop: 6 }}>
          <span style={{ color: '#6b7488', fontSize: 12 }}>{l.t0.toFixed(1)}–{l.t1.toFixed(1)} s · {l.ms} ms</span>{' '}
          {l.words.length ? l.words.map((w, j) => <span key={j} title={`${w.start.toFixed(2)}–${w.end.toFixed(2)} s`} style={{ marginRight: 5 }}>{w.text}</span>) : l.text}
        </div>)}
      </div>

      <div style={{ color: '#8a93a6', fontSize: 12 }} data-testid="totals">
        All AI workers together: {Math.round(totalBusy * 10) / 10}% of one core ({probe ? Math.round((totalBusy / probe.cores) * 10) / 10 : '–'}% of this CPU) · main-thread long tasks since load: {longTasks}
        {err && <div style={{ color: '#ff7b7b', marginTop: 6 }}>{err}</div>}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);

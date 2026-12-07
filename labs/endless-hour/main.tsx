// Endless Hour lab — look at every scenescape under any device signature, phase and breath.
import '/index.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ShaderLayer from '../../components/plajahPixels/components/ShaderLayer';
import { scenescapes, SCENE_IDS, dressForHour } from '../../components/plajahPixels/engine/presets/scenescapes';
import { STILLNESS_SHADERS } from '../../components/plajahPixels/engine/presets/stillnessShaders';
import { buildPalette, visualSignature, type VisualSignature } from '../../services/fast/deviceSignature';
import { Instrument, SpatialLayout } from '../../services/melos/beats/engine/InstrumentHost';
import { applyOrchestraPatch, newOrchestraPatch } from '../../services/melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../../services/melos/instruments/orchestra/presets';
import { AIRWINDOWS, AirwindowsNode } from '../../services/melos/beats/fx/airwindows';
import EndlessHourPlayer from '../../components/tv/EndlessHourPlayer';
import { StillnessSession } from '../../services/ora/stillness/sessionRunner';
import type { Intention } from '../../services/ora/stillness/autonomousProducer';
import type { Daypart, EndlessScore, ScoreMovement } from '../../services/ora/stillness/scoreComposer';
import { CHANNEL_RIGS } from '../../services/ora/stillness/channelInstruments';
import type { ScoreStreamTelemetry } from '../../services/ora/stillness/scoreStreamEngine';
import type { SessionState } from '../../services/ora/stillness/emotionalEngine';
import type { TalkLine } from '../../services/ora/stillness/hymnBand';
import { parseGuide } from '../../services/ora/stillness/guidedBreath';
import BreathGuide, { type BreathSource } from '../../components/tv/BreathGuide';
import MantraColumn from '../../components/tv/MantraColumn';
import { guideContextFor } from '../../services/ora/stillness/guideContext';
import { pcName } from '../../services/melos/theory';

import guideMd from '../../docs/endless-hour/guided-breathing.md?raw';
const GUIDE = parseGuide(guideMd);

/** The channel's zero-dropout worker-rendered Chora score stream. */
interface LabMusic {
  ctx: AudioContext;
  session: StillnessSession;
  out: AudioNode;
  analyser: AnalyserNode;
  seed: number;
  daypart: Daypart;
  offsetSec: number;
}
function startLabMusic(
  opts: { intention?: Intention; daypart: Daypart; seed?: number; offsetSec?: number },
  onFrame: (s: SessionState, now: string | null, talk: TalkLine[], session: StillnessSession) => void,
): LabMusic {
  // Created inside the click, so the browser lets it play.
  const ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 });
  void ctx.resume();
  const master = ctx.createGain(); master.gain.value = 0; master.gain.setTargetAtTime(0.95, ctx.currentTime, 1.0);
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.78;
  const limiter = ctx.createDynamicsCompressor(); limiter.threshold.value = -3; limiter.ratio.value = 10;
  master.connect(analyser); analyser.connect(limiter); limiter.connect(ctx.destination);
  const q = new URLSearchParams(location.search);
  const resolvedSeed = opts.seed ?? (q.get('seed') ? Number(q.get('seed')) : Math.floor(Math.random() * 0x7fffffff) + 1);
  const offsetSec = opts.offsetSec ?? (Number(q.get('at') ?? 0) || 0);
  const session: StillnessSession = new StillnessSession({
    ctx, destination: master, durationSec: 30 * 60, arrival: 3,
    arp: true, pulse: true, gentleTurn: true, melody: true, hymnal: true,
    daypart: opts.daypart,
    intention: opts.intention,
    seed: resolvedSeed,
    onFrame: (st) => onFrame(st, session.nowPlaying, session.talk, session),
  });
  void session.start(offsetSec);
  // For lab inspection only (instrument list, levels, playbackStats) — the lab is not shipped.
  (window as unknown as { __eh: unknown }).__eh = { ctx, session, master, analyser };
  return { ctx, session, out: master, analyser, seed: resolvedSeed, daypart: opts.daypart, offsetSec };
}

interface MusicSnapshot {
  phase: string;
  elapsed: number;
  nowPlaying: string | null;
  score: EndlessScore | null;
  movement: ScoreMovement | null;
  telemetry: ScoreStreamTelemetry | null;
  talk: TalkLine[];
  rmsDb: number;
  underrunSec: number | null;
  underrunEvents: number | null;
  ctxState: AudioContextState;
}

const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

const rms = (a: AnalyserNode) => { const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); let s = 0; for (const x of b) s += x * x; return Math.sqrt(s / b.length); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Load the channel's ARCO strings and Galactic room exactly as the channel does, and measure them. */
async function audioCheck(log: (m: string) => void): Promise<void> {
  const ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 });
  await ctx.resume();
  // Strings: sul tasto, a three-note chord, measured after the bow has swelled in.
  const inst = await Instrument.create(ctx, { onError: (m) => log('strings error: ' + m) });
  const sa = ctx.createAnalyser(); sa.fftSize = 4096;
  const g = ctx.createGain(); g.gain.value = 0.5;
  inst.output.connect(sa); sa.connect(g); g.connect(ctx.destination);
  inst.setSpatial({ layout: SpatialLayout.Stereo });
  await inst.whenReady();
  const preset = presetsForOrchestra('arco').find((p) => p.id === 'arco-sul-tasto-film')!;
  applyOrchestraPatch(inst, newOrchestraPatch('arco', preset));
  const ids = [62, 66, 69].map((n, i) => inst.noteOn(n, 0.34, ctx.currentTime + i * 0.35, ctx.currentTime, ctx.sampleRate));
  let peak = 0; const t0 = performance.now(); let at = 0;
  for (let i = 0; i < 30; i++) { await wait(100); const r = rms(sa); if (r > peak) { peak = r; at = performance.now() - t0; } }
  log(`strings: peak RMS ${peak.toFixed(4)} (${(20 * Math.log10(peak + 1e-9)).toFixed(1)} dBFS) at ${Math.round(at)} ms`);
  ids.forEach((id) => inst.noteOff(id, true));
  await wait(1500);
  log(`strings after release: RMS ${rms(sa).toFixed(4)}`);
  inst.dispose();

  // Galactic: a short noise burst in, measure the tail out.
  const spec = AIRWINDOWS.find((e) => e.name === 'Galactic')!;
  const gal = new AirwindowsNode(ctx, spec);
  gal.setParams({ A: 0.22, B: 0.30, C: 0.12, D: 1, E: 1 });
  await gal.ready();
  const live = !!(gal as unknown as { node: AudioWorkletNode | null }).node;
  log(`galactic worklet live: ${live}`);
  const ga = ctx.createAnalyser(); ga.fftSize = 4096;
  gal.output.connect(ga); const gg = ctx.createGain(); gg.gain.value = 0.3; ga.connect(gg); gg.connect(ctx.destination);
  const buf = ctx.createBuffer(2, ctx.sampleRate * 0.2, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.3 * (1 - i / d.length); }
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(gal.input); src.start();
  let last = 0; for (const ms of [300, 1000, 2500, 5000, 9000]) { await wait(ms - last); last = ms; log(`galactic tail @${ms}ms: RMS ${rms(ga).toFixed(4)}`); }
  gal.dispose();
  await ctx.close();
  log('done');
}

function fakeSig(seed: number, detail: 0 | 1 | 2): VisualSignature {
  const r = (n: number) => ((Math.imul(seed ^ n, 0x9e3779b1) >>> 0) % 10000) / 10000;
  return { seed, ...buildPalette(seed), lightX: r(1) * 1.4 - 0.7, horizon: 0.3 + r(2) * 0.4, aspect: innerWidth / innerHeight, variant: r(3), detail };
}

const Lab: React.FC = () => {
  const q = new URLSearchParams(location.search);
  const [id, setId] = useState(q.get('scene') || SCENE_IDS[0]);
  const [dev, setDev] = useState<number | null>(q.get('dev') ? Number(q.get('dev')) : null);
  const [detail, setDetail] = useState<0 | 1 | 2>(2);
  const [breathAuto, setBreathAuto] = useState(true);
  const [depth, setDepth] = useState(Number(q.get('depth') ?? 0.4));
  const [bloomKick, setBloomKick] = useState(0);
  const [audioLog, setAudioLog] = useState<string[]>([]);
  const [player, setPlayer] = useState(q.get('player') === '1');
  const [night, setNight] = useState(q.get('night') ? q.get('night') === '1' : (new Date().getHours() < 7 || new Date().getHours() >= 19));
  const [music, setMusic] = useState<LabMusic | null>(null);
  const [intention, setIntention] = useState<Intention | ''>('');
  const [daypart, setDaypart] = useState<Daypart>((q.get('daypart') as Daypart) || 'dusk');
  const [musicState, setMusicState] = useState('');
  const [musicSnap, setMusicSnap] = useState<MusicSnapshot | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const hideUi = q.get('ui') === '0';
  const fromMusic = useRef<{ depth: number; breath: number; bloom: number } | null>(null);
  const breathSrc = useRef<BreathSource | null>(null);
  const settling = useRef<number | undefined>(undefined);

  const launchMusic = (overrides?: { daypart?: Daypart; intention?: Intention | ''; seed?: number; offsetSec?: number }) => {
    const dp = overrides?.daypart ?? daypart;
    const intVal = overrides?.intention !== undefined ? overrides.intention : intention;
    let last = 0;
    const handle = startLabMusic(
      { intention: intVal || undefined, daypart: dp, seed: overrides?.seed, offsetSec: overrides?.offsetSec },
      (st, playing, talk, sess) => {
        fromMusic.current = { depth: st.depth, breath: 0.5 - 0.5 * Math.cos(st.breathPhase * Math.PI * 2), bloom: st.bloom };
        if (st.phase === 'settling' && settling.current === undefined) settling.current = st.t;
        breathSrc.current = { state: st, at: performance.now(), seed: 1, settlingAt: settling.current, ctx: guideContextFor(sess.score?.movementAt(st.t) ?? null, st.t) };
        const now = performance.now();
        if (now - last > 250) {
          last = now;
          const tel = sess.streamTelemetry;
          const level = rms(handle.analyser);
          const rmsDb = level > 1e-6 ? 20 * Math.log10(level) : -60;
          const ps = (handle.ctx as AudioContext & { playbackStats?: { underrunDuration?: number; underrunEvents?: number } }).playbackStats;
          const bufTxt = tel ? ` · buf ${tel.bufferAheadSec.toFixed(0)}s (${tel.lastRtf.toFixed(1)}× RT @ ${Math.round(tel.effectiveSampleRate / 1000)}k)` : '';
          setMusicState(`${st.phase} · ${fmtClock(st.t)}${playing ? ' · ' + playing : ''}${bufTxt}`);
          setMusicSnap({
            phase: st.phase,
            elapsed: st.t,
            nowPlaying: playing,
            score: sess.score,
            movement: sess.score?.movementAt(st.t) ?? null,
            telemetry: tel,
            talk,
            rmsDb,
            underrunSec: ps?.underrunDuration ?? null,
            underrunEvents: ps?.underrunEvents ?? null,
            ctxState: handle.ctx.state,
          });
        }
      },
    );
    setMusic(handle);
    setShowInspector(true);
  };

  const toggleMusic = () => {
    if (music) {
      setMusic(null);
      fromMusic.current = null;
      setMusicState('');
      setMusicSnap(null);
      breathSrc.current = null;
      settling.current = undefined;
      return;
    }
    launchMusic();
  };

  const reseedMusic = () => {
    const freshSeed = Math.floor(Math.random() * 0x7fffffff) + 1;
    launchMusic({ seed: freshSeed, offsetSec: 0 });
  };

  const jumpToMovement = (atSec: number) => {
    if (!music) return;
    launchMusic({ seed: music.seed, offsetSec: atSec });
  };

  const changeDaypart = (dp: Daypart) => {
    setDaypart(dp);
    if (music) launchMusic({ daypart: dp, seed: music.seed, offsetSec: 0 });
  };

  const changeIntention = (intVal: Intention | '') => {
    setIntention(intVal);
    if (music) launchMusic({ intention: intVal, seed: music.seed, offsetSec: 0 });
  };
  // ?auto=1 starts the music on load (the lab pane allows it; a normal browser may wait for a click).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (new URLSearchParams(location.search).get('auto')) toggleMusic(); }, []);
  useEffect(() => () => { if (!music) return; music.session.dispose(true); if (music.ctx.state !== 'closed') void music.ctx.close(); }, [music]);
  const params = useRef<number[]>([0.5, depth, 0.7, 0]);
  const start = useMemo(() => performance.now(), []);

  const sig = useMemo(() => (dev === null ? visualSignature(detail) : fakeSig(dev, detail)), [dev, detail]);
  const all = useMemo(() => [...scenescapes(sig, 1234), ...STILLNESS_SHADERS].map((s) => ({ ...s, src: dressForHour(s.src, !night) })), [sig, night]);
  const shader = all.find((s) => s.id === id) ?? all[0];

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = (performance.now() - start) / 1000;
      // A 10 s breath, eased — the channel's paced rate.
      const m = fromMusic.current;
      if (m) {
        // With music on, the picture follows the music's own breath, depth and blooms.
        params.current[0] = m.breath; params.current[1] = m.depth; params.current[3] = Math.max(m.bloom, params.current[3] * 0.985);
      } else {
        if (breathAuto) params.current[0] = 0.5 - 0.5 * Math.cos((t / 10) * Math.PI * 2);
        params.current[1] = depth;
        params.current[3] = Math.max(0, params.current[3] * 0.985);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [breathAuto, depth, start]);
  useEffect(() => { if (bloomKick) params.current[3] = 1; }, [bloomKick]);

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      {player ? <EndlessHourPlayer companion={false} /> : <ShaderLayer key={shader.id + sig.seed + (night ? 'n' : 'd')} analyser={null} source={shader.src} startTimeMs={start} params={params.current} sanctuary />}
      {!hideUi && (
      <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 6, flexWrap: 'wrap', maxWidth: '96vw' }}>
        {all.map((s) => (
          <button key={s.id} onClick={() => setId(s.id)} style={{ background: s.id === shader.id ? '#7c3aed' : '#111a', color: '#eee', border: '1px solid #333', borderRadius: 6, padding: '4px 8px' }}>{s.name}</button>
        ))}
        <button onClick={() => setDev(Math.floor(Math.random() * 2 ** 31))} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>New device</button>
        <button onClick={() => setDev(null)} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>This device</button>
        <button onClick={() => setDetail((d) => ((d + 1) % 3) as 0 | 1 | 2)} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>detail {detail}</button>
        <button onClick={() => setNight((n) => !n)} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>{night ? '☾ night' : '☀ day'}</button>
        <button onClick={() => setBreathAuto((b) => !b)} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>breath {breathAuto ? 'auto' : 'held'}</button>
        <button onClick={() => setBloomKick((k) => k + 1)} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>bloom</button>
        <button id="audio-check" onClick={() => { setAudioLog(['running…']); const out: string[] = []; void audioCheck((m) => { out.push(m); setAudioLog([...out]); (window as unknown as { __ehAudio: string[] }).__ehAudio = [...out]; }).catch((e) => setAudioLog((l) => [...l, 'error: ' + e])); }} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>Audio check</button>
        <button id="lab-music" onClick={toggleMusic} style={{ background: music ? '#c026d3' : '#7c3aed', color: '#fff', borderRadius: 6, padding: '4px 12px', fontWeight: 600, border: '1px solid #a855f7' }}>{music ? '■ Stop Music' : '♪ Play New Music Engine'}</button>
        <button onClick={reseedMusic} style={{ background: '#1e1b4b', color: '#e0e7ff', border: '1px solid #4338ca', borderRadius: 6, padding: '4px 9px' }} title="Compose a brand-new unrepeatable score from a fresh seed">🎲 Fresh Score</button>
        <select value={daypart} onChange={(e) => changeDaypart(e.target.value as Daypart)} style={{ background: '#111', color: '#eee', border: '1px solid #333', borderRadius: 6, padding: '4px 6px' }}>
          {(['deepNight', 'dawn', 'day', 'dusk'] as const).map((dp) => <option key={dp} value={dp}>daypart: {dp}</option>)}
        </select>
        <select value={intention} onChange={(e) => changeIntention(e.target.value as Intention | '')} style={{ background: '#111', color: '#eee', border: '1px solid #333', borderRadius: 6, padding: '4px 6px' }}>
          <option value="">intention: auto</option>{(['rest', 'ease', 'release', 'clarity', 'sleep'] as const).map((i) => <option key={i} value={i}>intention: {i}</option>)}
        </select>
        <button onClick={() => setShowInspector((v) => !v)} style={{ background: showInspector ? '#312e81' : '#111a', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>{showInspector ? 'Hide Score Panel' : 'Show Score Panel'}</button>
        {musicState && <span style={{ color: '#ddd', fontSize: 12, background: '#000a', padding: '4px 8px', borderRadius: 6, border: '1px solid #333' }}>{musicState}</span>}
        <button id="play-channel" onClick={() => { if (!player && music) toggleMusic(); setPlayer((p) => !p); }} style={{ background: '#111c', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: '4px 8px' }}>{player ? 'Stop channel' : 'Play the channel'}</button>
        <label style={{ color: '#ddd', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, background: '#0008', padding: '2px 8px', borderRadius: 6 }}>depth <input type="range" min={0} max={1} step={0.01} value={depth} onChange={(e) => setDepth(Number(e.target.value))} /></label>
      </div>
      )}
      {!hideUi && !player && showInspector && (
      <div id="music-inspector" style={{ position: 'absolute', right: 14, bottom: 14, width: 410, maxWidth: 'calc(100vw - 28px)', maxHeight: '72vh', overflowY: 'auto', background: 'rgba(10, 11, 20, 0.84)', backdropFilter: 'blur(12px)', color: '#eef2ff', border: '1px solid rgba(168, 85, 247, 0.35)', borderRadius: 12, padding: 14, fontSize: 12, lineHeight: 1.45, boxShadow: '0 12px 36px rgba(0,0,0,0.5)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <strong style={{ fontSize: 13, color: '#f5d0fe' }}>Chora Endless Hour Music Engine</strong>
          <span style={{ fontSize: 11, color: music ? '#86efac' : '#94a3b8' }}>
            {music ? `LIVE · ${musicSnap?.ctxState ?? 'starting'} · seed #${music.seed}` : 'IDLE — click Play New Music Engine'}
          </span>
        </div>
        {!music ? (
          <div style={{ color: '#cbd5e1', fontSize: 12 }}>
            <p style={{ margin: '0 0 8px' }}>Click <b>♪ Play New Music Engine</b> above to audition the zero-dropout Web Worker Chora score stream (AURA gated pads, ONDA crystal arps, VOLTA seq, LYRA pianos/harp, ARCO strings, BAJO bass, SOMA frame drum + AetherHall FDN reverb).</p>
            <button onClick={toggleMusic} style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 14px', fontWeight: 600, cursor: 'pointer', width: '100%' }}>▶ Start Live Music Audition ({daypart})</button>
          </div>
        ) : (
          <>
            {/* Live movement summary */}
            {musicSnap?.movement && (
              <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: '#fff' }}>{musicSnap.movement.title}</span>
                  <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 99, background: musicSnap.movement.originalTheme ? '#4c1d95' : '#1e3a8a', color: '#e0e7ff' }}>
                    {musicSnap.movement.originalTheme ? 'Original Generative Theme' : 'Plajah Hymnal'}
                  </span>
                </div>
                <div style={{ color: '#c4b5fd', fontSize: 11, marginTop: 2 }}>
                  {musicSnap.movement.archetype.replace('_', ' ')} · {pcName(musicSnap.movement.tonicPc)} {musicSnap.movement.mode} · {musicSnap.movement.bpm} BPM · RT60 {musicSnap.movement.reverbRt60.toFixed(1)}s
                  {musicSnap.movement.gateDepth > 0.05 ? ` · Gate ${Math.round(musicSnap.movement.gateDepth * 100)}%` : ''}
                </div>
                {/* Active Chora instruments */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 7 }}>
                  {musicSnap.movement.rigs.map((rid) => (
                    <span key={rid} style={{ fontSize: 10, padding: '2px 7px', borderRadius: 5, background: 'rgba(124, 58, 237, 0.25)', border: '1px solid rgba(168, 85, 247, 0.4)', color: '#f3e8ff' }}>
                      {CHANNEL_RIGS[rid]?.name ?? rid}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Zero-dropout telemetry & live output meter */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10, fontSize: 11 }}>
              <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 6, padding: '6px 8px' }}>
                <div style={{ color: '#94a3b8', fontSize: 10 }}>Worker Speed & Buffer</div>
                <div style={{ fontWeight: 600, color: '#86efac' }}>
                  {musicSnap?.telemetry ? `${musicSnap.telemetry.lastRtf.toFixed(1)}× RT · ${musicSnap.telemetry.bufferAheadSec.toFixed(0)}s ahead` : 'Spinning up WASM…'}
                </div>
                <div style={{ color: '#94a3b8', fontSize: 10 }}>
                  {musicSnap?.telemetry ? `${Math.round(musicSnap.telemetry.effectiveSampleRate / 1000)} kHz · ${musicSnap.telemetry.chunksRendered} chunks` : ''}
                </div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 6, padding: '6px 8px' }}>
                <div style={{ color: '#94a3b8', fontSize: 10 }}>Audio Thread & Output</div>
                <div style={{ fontWeight: 600, color: (musicSnap?.underrunEvents ?? 0) === 0 ? '#86efac' : '#fca5a5' }}>
                  {musicSnap?.underrunEvents !== null && musicSnap?.underrunEvents !== undefined
                    ? `${musicSnap.underrunEvents} underruns (${(musicSnap.underrunSec ?? 0).toFixed(3)}s)`
                    : 'Buffer-only stream (0 worklets)'}
                </div>
                <div style={{ marginTop: 4, height: 6, borderRadius: 3, background: '#1e293b', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.max(0, Math.min(100, ((musicSnap?.rmsDb ?? -60) + 52) * 2.1))}%`, background: 'linear-gradient(90deg, #38bdf8, #a855f7, #f472b6)', transition: 'width 180ms linear' }} />
                </div>
              </div>
            </div>

            {/* Jump directly to any composed movement in the 30-min score */}
            {musicSnap?.score && (
              <div style={{ marginBottom: 8 }}>
                <div style={{ color: '#94a3b8', fontSize: 10, marginBottom: 4 }}>
                  Jump to Movement ({musicSnap.score.movements.length} composed · {musicSnap.score.events.length} notes · {musicSnap.score.daypart})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {musicSnap.score.movements.map((mv) => {
                    const active = musicSnap.movement?.id === mv.id;
                    return (
                      <button
                        key={mv.id}
                        onClick={() => jumpToMovement(mv.at)}
                        style={{
                          fontSize: 10, padding: '3px 7px', borderRadius: 6, cursor: 'pointer',
                          background: active ? '#7c3aed' : 'rgba(255,255,255,0.07)',
                          color: active ? '#fff' : '#cbd5e1',
                          border: active ? '1px solid #c084fc' : '1px solid rgba(255,255,255,0.12)',
                        }}
                      >
                        {mv.index + 1}. {mv.archetype.replace('_', ' ')} ({fmtClock(mv.at)})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Composer & Council Log */}
            {musicSnap && musicSnap.talk.length > 0 && (
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 6 }}>
                <div style={{ color: '#94a3b8', fontSize: 10, marginBottom: 3 }}>Composer & Council Notes</div>
                <div style={{ maxHeight: 84, overflowY: 'auto', fontSize: 10.5, color: '#cbd5e1' }}>
                  {musicSnap.talk.slice(-5).map((l, idx) => (
                    <div key={idx} style={{ marginBottom: 2 }}>
                      <span style={{ color: '#a78bfa' }}>[{l.who}]</span> {l.text}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      )}
      {/* The channel player draws its own guide and mantras; never stack the lab's on top of it. */}
      {music && !hideUi && !player && <BreathGuide source={breathSrc} script={GUIDE} />}
      {music && !hideUi && !player && <MantraColumn source={breathSrc} script={GUIDE} />}
      {audioLog.length > 0 && !hideUi && <pre id="audio-log" style={{ position: 'absolute', top: 60, right: 10, background: '#000c', padding: 8, fontSize: 11 }}>{audioLog.join(String.fromCharCode(10))}</pre>}
      {!hideUi && (
      <div style={{ position: 'absolute', bottom: 10, left: 10, display: 'flex', gap: 4, alignItems: 'center' }}>
        {sig.palette.map((c, i) => <span key={i} style={{ width: 22, height: 22, borderRadius: 4, background: `rgb(${c.map((x) => Math.round(x * 255)).join(',')})` }} />)}
        <span style={{ width: 22, height: 22, borderRadius: 11, background: `rgb(${sig.accent.map((x) => Math.round(x * 255)).join(',')})` }} />
        <span style={{ opacity: 0.7, marginLeft: 8 }}>{sig.harmony} · hue {Math.round(sig.hue)}° · seed {sig.seed.toString(16)}</span>
      </div>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Lab />);

// ProgramOutView — the windowed CLONE of the program output for an external
// display / video wall. It runs in a SEPARATE browser window (opened with
// ?programOut=1) and mirrors the main window's composite:
//
//   • The clip grid's layers, the look, words, light and effects — exactly what Live shows.
//   • State (config, layers, the override flags, isPlaying) arrives live over a
//     BroadcastChannel from the main window.
//   • The audio analyser cannot be cloned, so we reach back into the OPENER
//     window (`window.opener`) and read its live AnalyserNode directly — same
//     origin, so the cross-window method call is allowed. The viz components
//     just call getByteFrequencyData on it each frame.
//
// If there's no opener (window opened standalone) or audio hasn't started yet,
// we show a small "waiting for the studio" card instead of a black void.

import React, { useEffect, useRef, useState } from 'react';
import GLCompositorView from './GLCompositorView';
import { getSilentAnalyser } from '../engine/silentAnalyser';
import GlobalLighting from './GlobalLighting';
import PostProcessLayer from './PostProcessLayer';
import CaptionsOverlay from './CaptionsOverlay';
import { LottieLayer, HtmlLayer, type OverlayState } from './ExtraLayers';
import { LookDecks, WordDecks, useDecks, type LookState } from '../ui/LookPicture';
import '../ui/pixels.css';
import type { BackgroundMedia } from '../types';
import type { LauncherLayer } from './ClipLauncher';
import { AudioDriverSampler } from '../engine/audioDrivers';

export type Overlays = Omit<OverlayState, 'set'>;
export interface ProgramState {
  look: LookState; layers: LauncherLayer[]; isPlaying: boolean;
  /** What changes when a new look or new words come on, and how long the change takes. */
  picKey: string; wordsKey: string; fadeMs: number;
  black: boolean; title: string; line: string; overlay: Overlays; albumUrl?: string;
  bgMedia1: BackgroundMedia[]; bgMedia2: BackgroundMedia[];
}

/** The picture itself: the same looks, words and light as Live, with the same fades. */
const Picture: React.FC<{ s: ProgramState; analyser: AnalyserNode | null; time: React.MutableRefObject<{ currentTime: number }> }> = ({ s, analyser, time }) => {
  const a = analyser ?? getSilentAnalyser(), c = s.look.config;       // a look moves before any song plays
  const looks = useDecks(s.look, s.picKey, s.fadeMs), words = useDecks(s.look, s.wordsKey, s.fadeMs);
  return <>
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', isolation: 'isolate' }}><GLCompositorView layers={s.layers} analyser={a} config={c} isPlaying={s.isPlaying} gpuGenerators={c.gpuGenerators}
      bgSlice={c.enableSlicing && s.bgMedia1 ? { mediaList1: s.bgMedia1, mediaList2: s.bgMedia2 || [] } : null} /></div>
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>{a && <LookDecks decks={looks} analyser={a} isPlaying={s.isPlaying} albumUrl={s.albumUrl} />}</div>
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <GlobalLighting id="global-lighting" config={c} analyser={analyser} isPlaying={s.isPlaying} />
      <PostProcessLayer analyser={analyser} config={c} />
      <WordDecks decks={words} analyser={analyser} isPlaying={s.isPlaying} title={s.title} line={s.line} />
      <CaptionsOverlay id="captions-overlay" config={c.textFrom === 'lyrics' && c.enableText ? { ...c, enableCaptions: false } : c} analyser={analyser} isPlaying={s.isPlaying} audioRef={time as any} />
      {s.overlay.htmlOn && s.overlay.htmlUrl && <HtmlLayer src={s.overlay.htmlUrl} opacity={s.overlay.htmlOpacity} interactive={false} />}
      {s.overlay.lottieOn && s.overlay.lottieUrl && <LottieLayer src={s.overlay.lottieUrl} opacity={s.overlay.lottieOpacity} />}
    </div>
    <div className="px-black" style={{ opacity: s.black ? 1 : 0 }} />
  </>;
};

const ProgramOutView: React.FC = () => {
  const [state, setState] = useState<ProgramState | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const timeRef = useRef({ currentTime: 0 });

  // ── Receive live state from the studio over BroadcastChannel ──────────────
  useEffect(() => {
    const ch = new BroadcastChannel('plajah-program-out');
    ch.onmessage = (e) => {
      const msg = e.data;
      if (msg?.type === 'STATE') {
        const { type, ...rest } = msg as ProgramState & { type: string };
        setState({ ...rest, look: { ...rest.look, start: rest.look.start - performance.timeOrigin } });
      } else if (msg?.type === 'TIME') timeRef.current.currentTime = msg.t;
    };
    // Ask the studio to send the current state immediately on open.
    ch.postMessage({ type: 'REQUEST_STATE' });
    return () => ch.close();
  }, []);

  // ── Pull the live analyser out of the opener window (same origin) ─────────
  // The analyser is a live Web Audio node bound to the studio's AudioContext;
  // it can't cross the channel, but reading its data cross-window is fine.
  useEffect(() => {
    let raf = 0;
    const poll = () => {
      try {
        const opener: any = window.opener;
        const a: AnalyserNode | null = opener && !opener.closed
          ? (opener.__plajahPixelsGetAnalyser?.() ?? null)
          : null;
        setAnalyser(prev => (prev === a ? prev : a));
      } catch { /* opener gone / cross-origin → leave as null */ }
      raf = window.setTimeout(poll, 300) as unknown as number;
    };
    poll();
    return () => clearTimeout(raf);
  }, []);

  // ── Camera shake (mirrors the studio) — CSS transform on the root, since this
  //    projected window is a live clone, not a recorded surface. ──
  const rootRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<ProgramState | null>(null);
  stateRef.current = state;
  const shakeSamplerRef = useRef<AudioDriverSampler | null>(null);
  const shakeAmpRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const root = rootRef.current;
      const cfg = stateRef.current?.look.config as any;
      if (root && cfg) {
        if (cfg.enableBassShake && analyser) {
          const s = (shakeSamplerRef.current ??= new AudioDriverSampler());
          s.update(analyser, performance.now());
          const target = s.intensity * 0.4 + s.density * 0.55;
          shakeAmpRef.current = Math.max(shakeAmpRef.current * 0.82, target);
          if (s.isSnare) shakeAmpRef.current = Math.min(1.6, shakeAmpRef.current + 0.9);
          if (s.isKick)  shakeAmpRef.current = Math.min(1.6, shakeAmpRef.current + 0.4);
          const amp = shakeAmpRef.current * (cfg.bassShakeIntensity ?? 1);
          if (amp > 0.01) {
            const mag = amp * 14;
            const dx = (Math.random() - 0.5) * mag, dy = (Math.random() - 0.5) * mag;
            const rot = (Math.random() - 0.5) * amp * 0.85;
            root.style.transform = `translate(${dx.toFixed(2)}px,${dy.toFixed(2)}px) rotate(${rot.toFixed(3)}deg) scale(${(1 + amp * 0.03).toFixed(4)})`;
          } else if (root.style.transform) root.style.transform = '';
        } else if (root.style.transform) { shakeAmpRef.current = 0; root.style.transform = ''; }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);

  const onDoubleClick = () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  };

  if (!state) {
    return (
      <div style={{ width: '100vw', height: '100dvh', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.4)', fontFamily: 'sans-serif' }}>
          <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 3, textTransform: 'uppercase', color: '#FF8C00' }}>Plajah Pixels · Program Output</div>
          <div style={{ fontSize: 10, marginTop: 8, letterSpacing: 1 }}>Waiting for the studio…</div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      style={{ width: '100vw', height: '100dvh', background: '#000', position: 'relative', overflow: 'hidden', cursor: 'none', transformOrigin: 'center center', willChange: 'transform' }}
      onDoubleClick={onDoubleClick}
    >
      <Picture s={state} analyser={analyser} time={timeRef} />
    </div>
  );
};

export default ProgramOutView;

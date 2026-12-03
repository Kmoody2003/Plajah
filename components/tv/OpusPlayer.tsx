// Channel 8.4, on screen: the live concert bill, performed by services/opus and framed by a
// painting. A television version of labs/opus/main.ts without its programme controls.

import React, { useEffect, useRef, useState } from 'react';
import { deviceSeed } from '../../services/fast/deviceSignature';
import { fetchCuratedMuseumWing, pickMuseumPieceForWork, type CuratedMuseumPiece } from '../../services/opus/artCurator';
import { renderClassicalPainting } from '../../services/opus/classicalPainter';
import { OpusStreamEngine } from '../../services/opus/opusStreamEngine';
import { buildConcertItemScore, concertPositionAt } from '../../services/opus/schedule';
import { activeMovementAndSection } from '../../services/opus/conservatoryNotes';
import { fnv1a } from '../../services/opus/symphonyComposer';
import type { OpusScore } from '../../services/opus/types';
import { useResumeAudio } from './useResumeAudio';

/** How often the frame alternates between the museum work and the atelier painting. */
const ART_FLIP_MS = 42_000;
/** The engine warns 24 s before a work ends; the next one starts rendering this much later. */
const NEXT_WORK_DELAY_MS = 14_000;
const HOUR_MS = 3_600_000;

export const OpusPlayer: React.FC<{ muted?: boolean }> = ({ muted = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OpusStreamEngine | null>(null);
  const mutedRef = useRef(muted);
  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [score, setScore] = useState<OpusScore | null>(null);
  const [movement, setMovement] = useState({ index: 0, title: '' });
  const [museum, setMuseum] = useState<CuratedMuseumPiece | null>(null);
  const [painting, setPainting] = useState('');
  const [showMuseum, setShowMuseum] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const needsGesture = useResumeAudio(ctx);

  useEffect(() => {
    let alive = true;
    let nextTimer = 0;
    let audio: AudioContext;
    let engine: OpusStreamEngine;
    try {
      audio = new AudioContext({ latencyHint: 'playback' });
      engine = new OpusStreamEngine(audio);
    } catch (e) {
      setFailed(String((e as Error)?.message ?? e));
      return;
    }
    engineRef.current = engine;
    setCtx(audio);
    engine.master.gain.value = mutedRef.current ? 0 : 1;
    void audio.resume().catch(() => {});

    const seed = deviceSeed();
    let hour = Math.floor(Date.now() / HOUR_MS);
    let index = concertPositionAt(Date.now()).currentItem.index;
    let queuedFor = '';

    const perform = async (crossfadeSec: number) => {
      try {
        const bill = concertPositionAt(hour * HOUR_MS).bill;
        const work = buildConcertItemScore(bill[index % bill.length], { deviceSeed: seed });
        await engine.transitionToScore(work, { crossfadeSec });
        if (!alive) return;
        setFailed(null);
        setScore(work);
      } catch (e) {
        console.warn('[opus] could not perform:', e);
        if (alive) setFailed(String((e as Error)?.message ?? e));
      }
    };
    // Down the bill in order; once the clock has moved to a new hour, join that hour's bill.
    const advance = (crossfadeSec: number) => {
      const nowHour = Math.floor(Date.now() / HOUR_MS);
      if (nowHour > hour) { hour = nowHour; index = concertPositionAt(Date.now()).currentItem.index; }
      else index += 1;
      void perform(crossfadeSec);
    };
    engine.onApproachingEnd = (finishing) => {
      if (queuedFor === finishing.id) return;
      queuedFor = finishing.id;
      nextTimer = window.setTimeout(() => { if (engine.currentScore?.id === finishing.id) advance(2.8); }, NEXT_WORK_DELAY_MS);
    };
    engine.onWorkEnded = (ended) => { if (queuedFor !== ended.id) advance(1.4); };
    void perform(0.7);

    return () => {
      alive = false;
      window.clearTimeout(nextTimer);
      engine.dispose();
      engineRef.current = null;
      void audio.close();
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    const engine = engineRef.current;
    if (engine) engine.master.gain.setTargetAtTime(muted ? 0 : 1, engine.ctx.currentTime, 0.15);
  }, [muted]);

  useEffect(() => {
    if (!score) return;
    const read = () => {
      const m = activeMovementAndSection(score, engineRef.current?.currentTimeSec ?? 0).movement;
      setMovement((prev) => (prev.index === m.index && prev.title === m.title ? prev : { index: m.index, title: m.title }));
    };
    read();
    const timer = window.setInterval(read, 1000);
    return () => window.clearInterval(timer);
  }, [score]);

  // Each movement gets its own painting, and a museum work when one can be fetched.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!score || !canvas) return;
    let alive = true;
    const style = score.movements[movement.index]?.paintingStyle ?? 'baroque-chiaroscuro';
    const meta = renderClassicalPainting(canvas, { style, seed: fnv1a(`opus:paint:${score.seed}:${movement.index}:${deviceSeed()}:${style}`) });
    setPainting(`${meta.title} · ${meta.styleLabel}, painted by Opus`);
    setShowMuseum(false);
    setMuseum(null);
    void fetchCuratedMuseumWing(score.era, 18)
      .then((wing) => {
        const piece = pickMuseumPieceForWork(wing, score.seed ^ deviceSeed(), movement.index);
        if (!alive || !piece) return;
        const img = new Image();
        img.onload = () => { if (alive) { setMuseum(piece); setShowMuseum(true); } };
        img.src = piece.imageUrl;
      })
      .catch(() => { /* the atelier painting is already on screen */ });
    return () => { alive = false; };
  }, [score, movement.index]);

  useEffect(() => {
    if (!museum) return;
    const timer = window.setInterval(() => setShowMuseum((v) => !v), ART_FLIP_MS);
    return () => window.clearInterval(timer);
  }, [museum]);

  const placard = showMuseum && museum
    ? [museum.title, museum.artist, museum.institution].filter(Boolean).join(' · ')
    : painting;

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: '#0b0806' }}>
      <canvas ref={canvasRef} width={1280} height={720} className="absolute inset-0 w-full h-full object-contain"
        style={{ opacity: showMuseum ? 0 : 1, transition: 'opacity 3s ease-in-out' }} aria-hidden="true" />
      {museum && (
        <img src={museum.imageUrl} alt={museum.title} className="absolute inset-0 w-full h-full object-contain"
          style={{ opacity: showMuseum ? 1 : 0, transition: 'opacity 3s ease-in-out' }} />
      )}
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
      <div className="absolute bottom-6 left-6 max-w-[60%] pointer-events-none select-none">
        <div className="text-[10px] tracking-[0.18em] text-white/40 uppercase">8.4 · Opus</div>
        {score ? (
          <>
            <div className="text-[16px] font-light text-white/85 mt-0.5" style={{ fontFamily: 'Georgia, serif' }}>{score.composer} — {score.title}</div>
            <div className="text-[12px] text-white/50 mt-0.5">{movement.title}</div>
          </>
        ) : (
          !failed && <div className="text-[13px] text-white/50 mt-0.5">The orchestra is tuning…</div>
        )}
      </div>
      <div className="absolute bottom-6 right-6 max-w-[34%] text-right text-[11px] text-white/35 pointer-events-none select-none">{score ? placard : ''}</div>
      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-1/2 text-center pointer-events-none" role="status">
          <p className="text-[13px] text-white/60">{failed ? `Opus could not start — ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default OpusPlayer;

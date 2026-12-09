// Channel 8.4, on screen: the 24/7 live concert television broadcast powered by services/opus,
// featuring 12 hourly-rotating concert halls (6 indoor + 6 outdoor), 11-camera broadcast
// cinematography, Character Forge musicians playing live MIDI notes, Plajah Smart Home lighting
// sync, Tela-powered lower third, and consistent soft British NPR host Clara Vance.

import React, { useEffect, useRef, useState } from 'react';
import { deviceSeed } from '../../services/fast/deviceSignature';
import { fetchCuratedMuseumWing, pickMuseumPieceForWork, type CuratedMuseumPiece } from '../../services/opus/artCurator';
import {
  OpusBroadcastHost,
  composeVenueSwitchAnnouncement,
  composeWorkIntroAnnouncement,
  composeWorkOutroAnnouncement,
  triggerHallApplause,
  type HostAnnouncement,
} from '../../services/opus/broadcastHost';
import { renderClassicalPainting } from '../../services/opus/classicalPainter';
import { CONCERT_HALLS, concertHallForTimestamp, type ConcertHallId } from '../../services/opus/concertVenues';
import { activeMovementAndSection } from '../../services/opus/conservatoryNotes';
import { sampleLiveNotesAt } from '../../services/opus/liveNoteTracker';
import { OpusStreamEngine } from '../../services/opus/opusStreamEngine';
import {
  OpusDistributedAudioPlayer,
  assessLocalAudioCapability,
  probeLanAudioComputeHost,
} from '../../services/opus/distributedAudioRelay';
import { OrchestraHallStage3D } from '../../services/opus/orchestraHallStage';
import { OpusSmartLightingBridge } from '../../services/opus/smartLightingSync';
import { buildConcertItemScore, nextAfterFinished, onAirJoinPoint, type PlannedConcertItem } from '../../services/opus/schedule';
import { fnv1a } from '../../services/opus/symphonyComposer';
import { OpusTelaLowerThirdController, buildOpusLowerThirdTexts } from '../../services/opus/telaBroadcastLowerThird';
import type { OpusRigId, OpusScore } from '../../services/opus/types';
import { useResumeAudio } from './useResumeAudio';

const ART_CYCLE_MS = 18_000;
const LOWER_THIRD_PERIOD_MS = 55_000;

function proxyArtUrl(url: string): string {
  if (!url || url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url;
  return `/api/opus/art-img?url=${encodeURIComponent(url)}`;
}

export const OpusPlayer: React.FC<{ muted?: boolean }> = ({ muted = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stage3dRef = useRef<HTMLDivElement>(null);
  const telaCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageInstanceRef = useRef<OrchestraHallStage3D | null>(null);
  const telaControllerRef = useRef<OpusTelaLowerThirdController | null>(null);
  const smartLightsRef = useRef<OpusSmartLightingBridge | null>(null);
  const museumImgRef = useRef<HTMLImageElement | null>(null);
  const engineRef = useRef<OpusStreamEngine | OpusDistributedAudioPlayer | null>(null);
  const hostRef = useRef<OpusBroadcastHost | null>(null);
  const applaudingRef = useRef(false);
  const scoreRef = useRef<OpusScore | null>(null);
  const activeHallRef = useRef<ConcertHallId>(concertHallForTimestamp(Date.now()).hall.id);
  const workStartAudioRef = useRef(0);
  const lastLowerThirdMsRef = useRef(0);
  const mutedRef = useRef(muted);

  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [score, setScore] = useState<OpusScore | null>(null);
  const [activeHallId, setActiveHallId] = useState<ConcertHallId>(activeHallRef.current);
  const [movement, setMovement] = useState({ index: 0, title: '' });
  const [museum, setMuseum] = useState<CuratedMuseumPiece | null>(null);
  const [painting, setPainting] = useState('');
  const [showMuseum, setShowMuseum] = useState(false);
  const [spotlightLabel, setSpotlightLabel] = useState('CAM 1 · Full Orchestra');
  const [hostCard, setHostCard] = useState<HostAnnouncement | null>(null);
  const [stage3dActive, setStage3dActive] = useState(true);
  const [smartSyncOn, setSmartSyncOn] = useState(false);
  const [syncHex, setSyncHex] = useState('#dfb968');
  const [failed, setFailed] = useState<string | null>(null);
  const needsGesture = useResumeAudio(ctx);

  useEffect(() => {
    let alive = true;
    let nextTimer = 0;
    let applauseTimer = 0;
    let rafId = 0;
    let announceCount = 0;
    let audio: AudioContext;
    let engine: OpusStreamEngine | OpusDistributedAudioPlayer;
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

    // On low-power Smart TVs, quietly discover a PC/Phone Plajah Home Audio Compute Host on LAN
    // and switch to zero-CPU LAN PCM streaming if available!
    const cap = assessLocalAudioCapability();
    const lanReadyPromise = cap.recommendedMode === 'lan-offload'
      ? probeLanAudioComputeHost().then((host) => {
        if (!alive || !host.available) return;
        const prevEnded = engine.onWorkEnded;
        engine.dispose();
        const dist = new OpusDistributedAudioPlayer(audio, {
          hostUrl: host.hostUrl,
          mode: 'lan-offload',
          sampleRate: 44100,
        });
        dist.master.gain.value = mutedRef.current ? 0 : 1;
        dist.onWorkEnded = prevEnded;
        engine = dist;
        engineRef.current = dist;
      }).catch(() => {})
      : Promise.resolve();

    // Mount Tela-powered broadcast lower third + Plajah Smart Home lighting bridge
    if (telaCanvasRef.current) {
      telaControllerRef.current = new OpusTelaLowerThirdController(telaCanvasRef.current);
    }
    const smartBridge = new OpusSmartLightingBridge({
      onStatus: (st) => { if (alive) setSmartSyncOn(st.enabled); },
    });
    smartLightsRef.current = smartBridge;
    setSmartSyncOn(smartBridge.enabled);

    const triggerLowerThird = (work: OpusScore, tSec = 0) => {
      lastLowerThirdMsRef.current = Date.now();
      const hall = CONCERT_HALLS[activeHallRef.current];
      const texts = buildOpusLowerThirdTexts(work, hall.acousticVenue, tSec, hall.id);
      telaControllerRef.current?.show(texts, 10.5);
    };

    const host = new OpusBroadcastHost({
      onAnnouncementStart: (a) => { if (alive) setHostCard(a); },
      onAnnouncementEnd: () => { if (alive) setHostCard(null); },
      onDuckAudio: (ducked) => {
        if (mutedRef.current) return;
        // Keep the orchestra clearly audible with only a gentle -1.7 dB velvet dip under the host voice
        engine.master.gain.setTargetAtTime(ducked ? 0.82 : 1.0, audio.currentTime, ducked ? 0.75 : 1.05);
      },
    });
    host.voiceVolume = 0.42;
    host.voiceEnabled = !mutedRef.current;
    hostRef.current = host;

    // Mount 3D 12-Venue Concert Stage on the next animation frame so audio fetch + WASM worker boot
    // starts immediately without blocking behind synchronous hall/piano/PMREM construction!
    let stage: OrchestraHallStage3D | null = null;
    let stageMountRaf = 0;
    if (stage3dRef.current) {
      const stageHost = stage3dRef.current;
      stageMountRaf = requestAnimationFrame(() => {
        if (!alive) return;
        try {
          stage = new OrchestraHallStage3D(stageHost, {
            onDirectorChange: (st) => {
              if (alive) setSpotlightLabel(`CAM ${st.cameraNum} · ${st.motionStyle} · ${st.focusRigLabel}`);
            },
            onLightingCue: (cue, hallId, focusRig) => {
              if (alive) setSyncHex(cue.hex);
              smartBridge.pushCue(cue, { hallId, focusRig, energy: engine.liveVisualState.dynamicEnergy });
            },
          });
          stage.setVenueHall(activeHallRef.current);
          stageInstanceRef.current = stage;
        } catch {
          setStage3dActive(false);
        }
      });
    }

    const seed = deviceSeed();
    let liveItem: PlannedConcertItem | null = null;
    let finishedForId = '';

    // Perform a planned item, joining it `offsetSec` in (complete works are fetched from the archive)
    const perform = async (item: PlannedConcertItem, offsetSec: number, crossfadeSec: number, announce = true) => {
      try {
        const work = await buildConcertItemScore(item, { deviceSeed: seed });
        if (!alive) return;
        const hall = CONCERT_HALLS[activeHallRef.current];
        const joinAt = Math.min(offsetSec, Math.max(0, work.durationSec - 8));
        finishedForId = '';
        liveItem = item;
        await engine.transitionToScore(work, { crossfadeSec, venue: hall.acousticVenue, offsetSec: joinAt });
        if (!alive) return;
        workStartAudioRef.current = audio.currentTime - joinAt;
        scoreRef.current = work;
        setFailed(null);
        setScore(work);
        stage?.director.resetToAuto();
        triggerLowerThird(work, joinAt);
        if (announce && joinAt < 1) {
          host.announce(composeWorkIntroAnnouncement(work, hall.acousticVenue, announceCount++, hall.id), { force: announceCount <= 1 });
        }
      } catch (e) {
        console.warn('[opus] could not perform:', e);
        if (!alive) return;
        setFailed(String((e as Error)?.message ?? e));
        // Don't sit on the error card: rejoin whatever is on air in a few seconds
        window.clearTimeout(nextTimer);
        nextTimer = window.setTimeout(() => {
          if (!alive) return;
          const join = onAirJoinPoint(Date.now());
          void perform(join.item, join.offsetSec, 1.0, false);
        }, 12_000);
      }
    };

    // After a work ends: follow the broadcast clock (next work, or rejoin what is on air now)
    const advance = (crossfadeSec: number, announce = true) => {
      const nxt = nextAfterFinished(Date.now(), liveItem);
      void perform(nxt.item, nxt.offsetSec, crossfadeSec, announce);
    };

    // Never cut works short on early worker buffer lookahead — play 100% through to `onWorkEnded`!
    if ('onApproachingEnd' in engine) engine.onApproachingEnd = () => {};
    engine.onWorkEnded = (ended) => {
      if (!alive || finishedForId === ended.id) return;
      finishedForId = ended.id;
      const hall = CONCERT_HALLS[activeHallRef.current];
      applaudingRef.current = true;
      if (!mutedRef.current && audio.state === 'running') {
        triggerHallApplause(audio, { durationSec: 4.8, level: 0.13 });
      }
      const outro = composeWorkOutroAnnouncement(ended, hall.acousticVenue, null, hall.id);
      host.announce(outro, { force: true });
      applauseTimer = window.setTimeout(() => { applaudingRef.current = false; }, 4800);
      const leadInMs = Math.max(4600, Math.min(8400, outro.durationMs - 1400));
      nextTimer = window.setTimeout(() => {
        if (alive) advance(2.8, false);
      }, leadInMs);
    };

    void lanReadyPromise.then(() => {
      if (!alive) return;
      const join = onAirJoinPoint(Date.now());
      void perform(join.item, join.offsetSec, 1.0, false);
    });

    // Hourly automatic 12-concert-hall rotation + periodic 55 s Tela lower-third ID
    const clockTimer = window.setInterval(() => {
      if (!alive) return;
      const scheduled = concertHallForTimestamp(Date.now());
      if (scheduled.hall.id !== activeHallRef.current) {
        activeHallRef.current = scheduled.hall.id;
        setActiveHallId(scheduled.hall.id);
        stage?.setVenueHall(scheduled.hall.id);
        stage?.director.resetToAuto();
        engine.setVenue(scheduled.hall.acousticVenue);
        host.announce(composeVenueSwitchAnnouncement(scheduled.hall), { force: true });
        if (scoreRef.current) triggerLowerThird(scoreRef.current, Math.max(0, audio.currentTime - workStartAudioRef.current));
      }
      if (scoreRef.current && Date.now() - lastLowerThirdMsRef.current >= LOWER_THIRD_PERIOD_MS && !telaControllerRef.current?.isShowing) {
        triggerLowerThird(scoreRef.current, Math.max(0, audio.currentTime - workStartAudioRef.current));
      }
    }, 2000);

    let cachedRigsScoreId = '';
    let cachedWorkRigs: OpusRigId[] = [];
    let lastTelemetryMs = 0;
    const feedStage = (nowMs: number) => {
      if (!alive) return;
      rafId = requestAnimationFrame(feedStage);
      if (stage && nowMs - lastTelemetryMs >= 30) {
        lastTelemetryMs = nowMs;
        const cur = scoreRef.current;
        const isPlaying = audio.state === 'running';
        const tSec = cur ? Math.max(0, Math.min(cur.durationSec, audio.currentTime - workStartAudioRef.current)) : 0;
        if (cur && cur.id !== cachedRigsScoreId) {
          cachedRigsScoreId = cur.id;
          cachedWorkRigs = cur.movements.flatMap((m) => m.rigs);
        } else if (!cur && cachedRigsScoreId) {
          cachedRigsScoreId = '';
          cachedWorkRigs = [];
        }
        const vis = engine.liveVisualState;
        const mov = cur ? activeMovementAndSection(cur, tSec).movement : null;
        const liveNotes = cur && isPlaying ? sampleLiveNotesAt(cur.events, tSec) : undefined;
        stage.setTelemetry({
          timeSec: tSec,
          bpm: mov?.bpm ?? 96,
          chairLevels: vis.chairLevels,
          activeRigs: vis.activeRigs,
          workRigs: cachedWorkRigs,
          dynamicEnergy: vis.dynamicEnergy,
          playing: isPlaying,
          applauding: applaudingRef.current,
          era: cur?.era ?? 'Classical',
          liveNotes,
          score: cur ?? undefined,
        });
      }
      telaControllerRef.current?.renderFrame(nowMs);
    };
    rafId = requestAnimationFrame(feedStage);

    return () => {
      alive = false;
      cancelAnimationFrame(stageMountRaf);
      cancelAnimationFrame(rafId);
      window.clearInterval(clockTimer);
      window.clearTimeout(nextTimer);
      window.clearTimeout(applauseTimer);
      host.cancel();
      smartBridge.dispose();
      stage?.dispose();
      stageInstanceRef.current = null;
      engine.dispose();
      engineRef.current = null;
      void audio.close();
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    const engine = engineRef.current;
    if (hostRef.current) hostRef.current.voiceEnabled = !muted;
    if (engine) engine.master.gain.setTargetAtTime(muted ? 0 : 1, engine.ctx.currentTime, 0.15);
  }, [muted]);

  useEffect(() => {
    if (!score) return;
    const read = () => {
      const tSec = ctx ? Math.max(0, ctx.currentTime - workStartAudioRef.current) : 0;
      const m = activeMovementAndSection(score, tSec).movement;
      setMovement((prev) => (prev.index === m.index && prev.title === m.title ? prev : { index: m.index, title: m.title }));
    };
    read();
    const timer = window.setInterval(read, 1000);
    return () => window.clearInterval(timer);
  }, [score, ctx]);

  // Continuously cycling CORS-free museum + procedural classical paintings projected onto the 3D rear wall!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!score || !canvas) return;
    let alive = true;
    let cycleIdx = 0;
    let wingCache: CuratedMuseumPiece[] = [];
    const baseStyle = score.movements[movement.index]?.paintingStyle ?? 'baroque-chiaroscuro';
    const cycleStyles = [
      baseStyle,
      'romantic-landscape',
      'baroque-chiaroscuro',
      'impressionist-pleinair',
      'renaissance-fresco',
      'nocturne-tonalist',
      'dutch-still-life',
    ] as const;

    const paintSlide = (idx: number) => {
      const style = cycleStyles[idx % cycleStyles.length];
      const meta = renderClassicalPainting(canvas, {
        style,
        seed: fnv1a(`opus:paint:${score.seed}:${movement.index}:${deviceSeed()}:${style}:${idx}`),
      });
      setPainting(`${meta.title} · ${meta.styleLabel}, painted by Opus`);
      setShowMuseum(false);
      stageInstanceRef.current?.updateProjectedArtwork(canvas);
    };

    const showMuseumSlide = (idx: number) => {
      if (!wingCache.length) {
        paintSlide(idx);
        return;
      }
      const piece = pickMuseumPieceForWork(wingCache, score.seed ^ deviceSeed(), movement.index + idx);
      if (!piece) {
        paintSlide(idx);
        return;
      }
      const url = proxyArtUrl(piece.imageUrl);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!alive) return;
        museumImgRef.current = img;
        setMuseum({ ...piece, imageUrl: url });
        setShowMuseum(true);
        stageInstanceRef.current?.updateProjectedArtwork(img);
      };
      img.onerror = () => {
        if (alive) paintSlide(idx);
      };
      img.src = url;
    };

    paintSlide(0);
    setMuseum(null);
    museumImgRef.current = null;
    void fetchCuratedMuseumWing(score.era, 18)
      .then((wing) => {
        if (!alive || !wing.length) return;
        wingCache = wing;
        showMuseumSlide(1);
      })
      .catch(() => {});

    const timer = window.setInterval(() => {
      cycleIdx++;
      if ((cycleIdx & 1) === 1 && wingCache.length) showMuseumSlide(cycleIdx);
      else paintSlide(cycleIdx);
    }, ART_CYCLE_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [score, movement.index]);

  const hall = CONCERT_HALLS[activeHallId];
  const placard = showMuseum && museum
    ? [museum.title, museum.artist, museum.institution].filter(Boolean).join(' · ')
    : painting;

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: '#0b0806' }}>
      <div ref={stage3dRef} className="absolute inset-0 z-10" style={{ display: stage3dActive ? 'block' : 'none' }} />
      <canvas ref={canvasRef} width={1280} height={720} className="absolute inset-0 w-full h-full object-contain"
        style={{ opacity: stage3dActive ? 0 : (showMuseum ? 0 : 1), transition: 'opacity 2.4s ease-in-out' }} aria-hidden="true" />
      {museum && !stage3dActive && (
        <img src={museum.imageUrl} alt={museum.title} className="absolute inset-0 w-full h-full object-contain"
          style={{ opacity: showMuseum ? 1 : 0, transition: 'opacity 2.4s ease-in-out' }} />
      )}
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/80 to-transparent pointer-events-none z-20" />
      <canvas ref={telaCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-30" aria-hidden="true" />
      {stage3dActive && (
        <div className="absolute top-5 left-6 z-40 flex items-center gap-2.5">
          <div className="pointer-events-none select-none flex items-center gap-2 px-3 py-1 rounded-full bg-black/65 border border-amber-300/35 text-[10px] tracking-[0.14em] uppercase text-amber-200/90">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_#fcd34d]" />
            <span>{hall.shortName} · {spotlightLabel}</span>
          </div>
          <button
            type="button"
            onClick={() => smartLightsRef.current?.toggle()}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 border border-amber-300/35 hover:border-amber-300/80 text-[10px] tracking-[0.12em] uppercase text-amber-100/90 cursor-pointer"
            title="Sync viewer smart lighting via Plajah Smart Home (Matter, Philips Hue, Nanoleaf, Govee)"
          >
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: syncHex, boxShadow: `0 0 8px ${syncHex}` }} />
            <span>{smartSyncOn ? 'Smart Lights: Sync' : 'Smart Lights'}</span>
          </button>
        </div>
      )}
      {hostCard && (
        <div className="absolute inset-x-6 bottom-36 z-40 pointer-events-none max-w-3xl rounded-xl bg-black/80 border border-amber-300/45 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2 text-[10px] tracking-[0.16em] uppercase text-amber-300/90">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span>{hostCard.eyebrow}</span>
            <span>·</span>
            <span>{hostCard.presenter}</span>
          </div>
          <div className="text-[15px] text-amber-50/95 mt-1 leading-snug" style={{ fontFamily: 'Georgia, serif' }}>{hostCard.text}</div>
        </div>
      )}
      <div className="absolute bottom-6 right-6 max-w-[34%] text-right text-[11px] text-white/55 pointer-events-none select-none z-40">{score ? placard : ''}</div>
      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-1/2 text-center pointer-events-none z-40" role="status">
          <p className="text-[13px] text-white/75">{failed ? `Opus could not start — ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default OpusPlayer;

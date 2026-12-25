// Channel 8.9, on screen: a night out from 1920 to 2026. The band (services/jazz) writes each tune
// from the clock and the Opus stream engine plays it on the real WASM instruments. The picture is
// drawn in code and changes with the decade: sepia sunbursts for New Orleans, a lantern for the
// blues, Art Deco fans for the ballroom, marquee bulbs for Broadway, smoke for bebop and modal,
// neon for fusion and modern jazz. Spec: docs/jazz/jazz-channel-spec.md.

import React, { useEffect, useRef, useState } from 'react';
import { OpusStreamEngine } from '../../services/opus/opusStreamEngine';
import { triggerHallApplause } from '../../services/opus/broadcastHost';
import { playJazzApplause, prefetchApplause } from '../../services/jazz/applause';
import { ACOUSTIC_VENUES } from '../../services/opus/chamberAcoustics';
import type { OpusRigId, OpusScore } from '../../services/opus/types';
import type { SampledChairs } from '../../services/opus/sampledChairs';
import {
  JAZZ_STYLES, RIG_LABEL, composeTune, jazzOnAir, planHour, tuneStartMs, tuneToOpusScore,
  type ComposedTune, type JazzStyle, type ScheduledTune, type TuneMarker,
} from '../../services/jazz';
import { useResumeAudio } from './useResumeAudio';
import { prefetchVesper, vesperTake } from '../../services/singer/vesperPlayback';
import { VESPER } from '../../services/singer/voices';
import type { JazzClubStage } from '../../services/jazz/club/jazzClubStage';
import { clubVenueFor } from '../../services/jazz/club/clubVenues';

interface NowPlaying {
  tune: ScheduledTune;
  composed: ComposedTune;
  score: OpusScore;
  /** Vesper Hale is singing this one (her vocal loaded). */
  sung?: boolean;
}

// The recorded drum kit (services/jazz/kitSamples.ts), fetched once per page and shared by every
// mount. Until it arrives (or if it can't), the physical BANDSTAND kit plays every stroke.
let kitPromise: Promise<SampledChairs | undefined> | null = null;
function loadKit(): Promise<SampledChairs | undefined> {
  kitPromise ??= import('../../services/jazz/kitSamples')
    .then(({ loadJazzKit }) => {
      // decode at the takes' own 44.1 kHz (a live AudioContext would resample them up to 48 kHz,
      // and every worker gets its own copy); the engine resamples each voice as it plays
      const decoder = new OfflineAudioContext(2, 1, 44100);
      return loadJazzKit(async (bytes) => {
        const buf = await decoder.decodeAudioData(bytes);
        return { sampleRate: buf.sampleRate, channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice()) };
      });
    })
    .then((set) => (Object.keys(set).length ? set : undefined))
    .catch(() => {
      kitPromise = null; // try again on the next mount
      return undefined;
    });
  return kitPromise;
}

/** Credits the licences ask for (Weimar Jazz Database: ODbL) and courtesy credits (CC0 drums). */
const CREDITS = 'Timing statistics: Weimar Jazz Database (Jazzomat Research Project, ODbL) · Drums: Big Rusty Drums and Frankensnare by Karoryfer Lecolds (CC0)';

/** Sound only: about how long the first bars take to render on this machine (s), as measured the last time. */
const earReady = (): number => { try { return Math.min(12, Math.max(0.3, Number(localStorage.getItem('plajah.jazz.ready')) || 2)); } catch { return 2; } };
const keepReady = (sec: number): void => { try { localStorage.setItem('plajah.jazz.ready', sec.toFixed(2)); } catch { /* private window */ } };

/** The 3D club (services/jazz/club) is on unless `?club=0` or localStorage `plajah.jazz.club` = 'off'. */
function clubWanted(): boolean {
  try {
    if (new URLSearchParams(location.search).get('club') === '0') return false;
    return localStorage.getItem('plajah.jazz.club') !== 'off';
  } catch {
    return true;
  }
}

const INTERMISSION_LOOK: JazzStyle['look'] = { bg: '#0d0b0a', glow: '#d8b27a', accent: '#6b4a2a', ink: '#f3e7d3', grain: 0.12, motif: 'lantern' };

function styleOf(t: ScheduledTune | null): JazzStyle | null {
  if (!t || t.plan.style === 'intermission') return null;
  return JAZZ_STYLES[t.plan.style];
}

function markerAt(markers: TuneMarker[], sec: number): TuneMarker | null {
  let cur: TuneMarker | null = null;
  for (const m of markers) if (sec >= m.at - 0.05) cur = m;
  return cur;
}

// ── the picture ───────────────────────────────────────────────────────────────────────────────

function drawScene(g: CanvasRenderingContext2D, w: number, h: number, look: JazzStyle['look'], t: number, energy: number, grainSeed: number): void {
  g.fillStyle = look.bg;
  g.fillRect(0, 0, w, h);
  const cx = w / 2;
  const horizon = h * 0.62;
  const glow = g.createRadialGradient(cx, horizon, 10, cx, horizon, w * 0.7);
  glow.addColorStop(0, look.glow + 'aa');
  glow.addColorStop(0.35, look.accent + '55');
  glow.addColorStop(1, look.bg + '00');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);

  g.save();
  switch (look.motif) {
    case 'sunburst': {
      // gold-leaf rays turning slowly behind the bandstand
      const rays = 28;
      for (let i = 0; i < rays; i++) {
        const a0 = Math.PI + (i / rays) * Math.PI + t * 0.02;
        const a1 = a0 + Math.PI / rays * 0.55;
        g.beginPath();
        g.moveTo(cx, horizon);
        g.arc(cx, horizon, w, a0, a1);
        g.closePath();
        g.fillStyle = look.glow + (i % 2 ? '18' : '2a');
        g.fill();
      }
      break;
    }
    case 'deco': {
      // stacked Art Deco fans
      for (let k = 0; k < 7; k++) {
        const r = w * (0.12 + k * 0.075) * (1 + 0.015 * Math.sin(t * 1.2 + k));
        g.beginPath();
        g.arc(cx, horizon, r, Math.PI, 2 * Math.PI);
        g.strokeStyle = look.glow + (k % 2 ? '40' : '70');
        g.lineWidth = 3;
        g.stroke();
      }
      for (let i = 0; i <= 16; i++) {
        const a = Math.PI + (i / 16) * Math.PI;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * w * 0.12, horizon + Math.sin(a) * w * 0.12);
        g.lineTo(cx + Math.cos(a) * w * 0.57, horizon + Math.sin(a) * w * 0.57);
        g.strokeStyle = look.accent + '50';
        g.lineWidth = 1.5;
        g.stroke();
      }
      break;
    }
    case 'marquee': {
      // a proscenium arch of chasing bulbs
      const bulbs = 46;
      for (let i = 0; i < bulbs; i++) {
        const a = Math.PI + (i / (bulbs - 1)) * Math.PI;
        const x = cx + Math.cos(a) * w * 0.42;
        const y = horizon + Math.sin(a) * h * 0.5;
        const on = (Math.floor(t * 6) + i) % 3 === 0;
        g.beginPath();
        g.arc(x, y, on ? 6 : 4, 0, Math.PI * 2);
        g.fillStyle = on ? '#fff3c4' : look.glow + '66';
        g.shadowColor = look.glow;
        g.shadowBlur = on ? 16 : 0;
        g.fill();
      }
      g.shadowBlur = 0;
      // the curtain
      for (let i = 0; i < 18; i++) {
        const x = (i / 18) * w;
        g.fillStyle = look.accent + (i % 2 ? '30' : '22');
        g.fillRect(x, 0, w / 36, h * 0.18 + 10 * Math.sin(t + i));
      }
      break;
    }
    case 'smoke': {
      for (let k = 0; k < 9; k++) {
        const x = (k / 8) * w + 60 * Math.sin(t * 0.21 + k * 1.7);
        const y = horizon - 80 - 120 * ((t * 0.04 + k * 0.13) % 1) * 3;
        const sm = g.createRadialGradient(x, y, 0, x, y, 220);
        sm.addColorStop(0, look.glow + '22');
        sm.addColorStop(1, look.glow + '00');
        g.fillStyle = sm;
        g.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'neon': {
      g.lineWidth = 3;
      g.shadowColor = look.glow;
      g.shadowBlur = 18;
      g.strokeStyle = look.glow + 'cc';
      const flick = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 3.1);
      g.globalAlpha = flick;
      g.beginPath();
      for (let i = 0; i <= 40; i++) {
        const x = w * 0.15 + (i / 40) * w * 0.7;
        const y = h * 0.24 + Math.sin(i * 0.5 + t * 0.6) * 16;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
      g.globalAlpha = 1;
      g.shadowBlur = 0;
      break;
    }
    case 'lantern': {
      const sway = Math.sin(t * 0.7) * 10;
      const lx = cx + sway, ly = h * 0.2;
      const lg = g.createRadialGradient(lx, ly, 4, lx, ly, h * 0.6);
      lg.addColorStop(0, '#fff0c8cc');
      lg.addColorStop(0.15, look.glow + '66');
      lg.addColorStop(1, look.bg + '00');
      g.fillStyle = lg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = look.ink + '55';
      g.beginPath();
      g.moveTo(cx, 0);
      g.lineTo(lx, ly - 14);
      g.stroke();
      break;
    }
  }
  g.restore();

  // the bandstand floor
  const floor = g.createLinearGradient(0, horizon, 0, h);
  floor.addColorStop(0, look.accent + '66');
  floor.addColorStop(1, '#000000ee');
  g.fillStyle = floor;
  g.fillRect(0, horizon, w, h - horizon);
  for (let i = -12; i <= 12; i++) {
    g.beginPath();
    g.moveTo(cx + i * 30, horizon);
    g.lineTo(cx + i * 140, h);
    g.strokeStyle = look.glow + '14';
    g.stroke();
  }
  // a pulse with the band's energy
  g.fillStyle = look.glow + Math.round(20 + 40 * energy).toString(16).padStart(2, '0');
  g.fillRect(0, horizon - 2, w, 3);

  // film grain and a vignette (heavier for older decades; bounded so fallback never starves 3D load)
  if (look.grain > 0) {
    let s = grainSeed;
    const dots = Math.round(240 * look.grain);
    for (let i = 0; i < dots; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const x = (s & 0xffff) / 0xffff * w;
      s = (s * 1664525 + 1013904223) >>> 0;
      const y = (s & 0xffff) / 0xffff * h;
      g.fillStyle = (s & 1) ? '#ffffff18' : '#00000024';
      g.fillRect(x, y, 2, 2);
    }
  }
  const vig = g.createRadialGradient(cx, h / 2, h * 0.3, cx, h / 2, w * 0.75);
  vig.addColorStop(0, '#00000000');
  vig.addColorStop(1, '#000000cc');
  g.fillStyle = vig;
  g.fillRect(0, 0, w, h);
}

// ── the player ────────────────────────────────────────────────────────────────────────────────

/** What is coming out of the speakers: the moment of the channel's clock (ms), and the tune. */
export interface JazzHeard { at: number; room: string; title: string; band: string; what: string }

export const JazzPlayer: React.FC<{
  muted?: boolean; /** Lab only: the broadcast clock (ms). */ clock?: () => number;
  /** Sound only (a booth in a game's Blue Lantern room, where the game draws the band): no picture, this loud (0..1), and it says what is being heard. */
  ear?: { level: number; onHeard: (h: JazzHeard) => void };
}> = ({ muted = false, clock, ear }) => {
  const earRef = useRef(ear);
  earRef.current = ear;
  const clockRef = useRef(clock ?? Date.now);
  clockRef.current = clock ?? Date.now;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clubHostRef = useRef<HTMLDivElement>(null);
  const clubRef = useRef<JazzClubStage | null>(null);
  const applaudUntilRef = useRef(0);
  const [clubReady, setClubReady] = useState(false);
  const clubReadyRef = useRef(false);
  const engineRef = useRef<OpusStreamEngine | null>(null);
  const nowRef = useRef<NowPlaying | null>(null);
  const startAudioRef = useRef(0);
  const mutedRef = useRef(muted);
  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [now, setNow] = useState<NowPlaying | null>(null);
  const [section, setSection] = useState<TuneMarker | null>(null);
  const [chord, setChord] = useState('');
  const [players, setPlayers] = useState<Array<{ label: string; level: number }>>([]);
  const [upNext, setUpNext] = useState<ScheduledTune | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const needsGesture = useResumeAudio(ctx);

  useEffect(() => {
    let alive = true;
    let raf = 0;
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
    engine.master.gain.value = mutedRef.current ? 0 : earRef.current?.level ?? 1;
    setCtx(audio);
    void audio.resume().catch(() => {});

    // Compute the opening tune immediately so the 3D club room and bandstand start building in
    // parallel with audio pre-roll instead of waiting behind kit decode + vocal fetch + render.
    const join = jazzOnAir(clockRef.current());
    const initialComposed = composeTune(join.tune.plan);
    const earlyClubTune = {
      id: join.tune.plan.id,
      venue: join.tune.plan.venue,
      style: styleOf(join.tune),
      bpm: join.tune.plan.bpm,
      events: initialComposed.events,
      markers: initialComposed.markers,
    };

    // the 3D club: loaded on demand (three.js is a big chunk); the 2D picture stays until its first frame
    const sendTune = (np: NowPlaying | null) => {
      const club = clubRef.current;
      if (!club || !np) return;
      club.setTune({
        id: np.tune.plan.id, venue: np.tune.plan.venue, style: styleOf(np.tune), bpm: np.tune.plan.bpm,
        events: np.composed.events, markers: np.composed.markers, performance: np.score.performance,
      }).catch((e) => console.warn('[jazz] 3D club could not set the tune:', e));
    };
    if (!earRef.current && clubWanted() && clubHostRef.current) {
      const host = clubHostRef.current;
      void import('../../services/jazz/club/jazzClubStage')
        .then(({ JazzClubStage }) => {
          if (!alive) return;
          const club = new JazzClubStage(host);
          club.onReady = () => { if (alive) { clubReadyRef.current = true; setClubReady(true); } };
          clubRef.current = club;
          if (new URLSearchParams(location.search).has('clubDebug')) (window as unknown as { __jazzClub?: JazzClubStage }).__jazzClub = club;
          if (nowRef.current) {
            sendTune(nowRef.current);
          } else {
            void club.setTune(earlyClubTune).catch((e) => console.warn('[jazz] 3D club early room warm failed:', e));
          }
        })
        .catch((e) => console.warn('[jazz] 3D club unavailable, keeping the 2D picture:', e));
    }

    let finishedId = '';
    let kit: SampledChairs | undefined;
    const kitLoad = loadKit().then((k) => { kit = k; return k; });
    let first = true;
    let stemsNow: NonNullable<Parameters<typeof engine.transitionToScore>[1]>['stems'];
    const perform = async (tune: ScheduledTune, offsetSec: number, crossfadeSec: number, precomposed?: ComposedTune) => {
      const asked = performance.now();
      const joining = !nowRef.current;   // the viewer's first tune (tuned in mid-song: the singer is already on)
      try {
        if (first) {
          // Brief grace window for cached/fast drum samples; never stall initial startup 5 s when
          // the physical BANDSTAND kit can play immediately and recorded samples join the next tune.
          first = false;
          await Promise.race([kitLoad, new Promise((r) => setTimeout(r, 750))]);
          if (!alive) return;
        }
        engine.setSampledChairs(kit);
        const composed = precomposed ?? composeTune(tune.plan);
        // Vesper's tunes: her rendered vocal rides the score clock and the lead horn lays out under
        // her; if it isn't there (not rendered yet, offline), the tune plays as written
        const take = tune.plan.vocal ? await vesperTake(tune, composed, audio) : null;
        if (!alive) return;
        const perfSalt = (Date.now() ^ (tune.plan.seed >>> 0)) >>> 0;
        const score = tuneToOpusScore(tune.plan, composed, perfSalt);
        // sound only: join where the channel will be when the first bar is ready, not where it was when the room was opened
        if (earRef.current && joining && offsetSec >= 6) offsetSec += (performance.now() - asked) / 1000 + earReady();
        const joinAt = offsetSec < 6 ? 0 : Math.min(offsetSec, Math.max(0, score.durationSec - 6));
        finishedId = '';
        const sent = performance.now();
        await engine.transitionToScore(score, { offsetSec: joinAt, crossfadeSec, venue: score.venue, stems: take?.stems });
        if (!alive) return;
        startAudioRef.current = audio.currentTime - joinAt;
        prefetchApplause(audio, score.venue);
        const np = { tune, composed, score, sung: !!take };
        nowRef.current = np;
        setNow(np);
        sendTune(np);
        // the singer on the stand for her tunes (already walking on from the applause); off if her vocal didn't load
        clubRef.current?.cueSinger(np.sung, joining && joinAt > 0);
        setFailed(null);
        if (earRef.current && joining && joinAt > 0) keepReady((performance.now() - sent) / 1000);
        stemsNow = take?.stems;
      } catch (e) {
        console.warn('[jazz] could not play:', e);
        if (alive) setFailed(String((e as Error)?.message ?? e));
      }
    };

    engine.onApproachingEnd = () => {};
    engine.onWorkEnded = (ended) => {
      if (!alive || finishedId === ended.id) return;
      finishedId = ended.id;
      // through the applause the singer walks on for a sung tune coming up, or off after hers when the next isn't
      // (back-to-back songs: she stays at the mic). The same next tune the timer below will start.
      const after = jazzOnAir(clockRef.current() + 2600);
      clubRef.current?.cueSinger(!!(after.tune.plan.id === ended.id ? after.next : after.tune).plan.vocal);
      applaudUntilRef.current = performance.now() + 4800;
      if (!mutedRef.current && audio.state === 'running') {
        // a recorded audience for the room; the synthesized one only if no take could load
        const venue = nowRef.current?.score.venue;
        const low = earRef.current ? engine.master : undefined;   // in the booth the clapping is as low as the band
        void playJazzApplause(audio, venue, low).then((ok) => { if (!ok && !low) triggerHallApplause(audio, { durationSec: 3.4, level: 0.1 }); });
      }
      nextTimer = window.setTimeout(() => {
        if (!alive) return;
        const on = jazzOnAir(clockRef.current());
        // finished early (still the same tune on air): start the next one from the top
        if (on.tune.plan.id === ended.id) void perform(on.next, 0, 1.2);
        else void perform(on.tune, on.offsetSec, 1.2);
      }, 2600);
    };

    void perform(join.tune, join.offsetSec, 0.8, initialComposed);

    let lastUi = 0;
    let last2d = 0;
    let grain = 1;
    const frame = (ms: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const cur = nowRef.current;
      const tSec = cur ? Math.max(0, audio.currentTime - startAudioRef.current) : 0;
      const vis = engine.liveVisualState;
      const st = styleOf(cur?.tune ?? null);
      const club = clubRef.current;
      if (club) {
        club.frame(ms, {
          tSec, playing: !!cur && audio.state === 'running', applauding: ms < applaudUntilRef.current,
          energy: vis.dynamicEnergy, chairLevels: vis.chairLevels,
        });
      }
      const cv = canvasRef.current;
      const g = clubReadyRef.current ? null : cv?.getContext('2d');
      if (cv && g && ms - last2d >= 66) {
        last2d = ms;
        grain = (grain * 22695477 + 1) >>> 0;
        drawScene(g, cv.width, cv.height, st?.look ?? INTERMISSION_LOOK, ms / 1000, vis.dynamicEnergy, grain);
      }
      if (cur && ms - lastUi > 250) {
        lastUi = ms;
        setSection(markerAt(cur.composed.markers, tSec));
        const bar = Math.floor(tSec / ((60 / cur.tune.plan.bpm) * 4));
        setChord(cur.composed.chordNames[Math.min(cur.composed.chordNames.length - 1, Math.max(0, bar))] ?? '');
        // who is on the stand, by instrument, loudest first
        const byLabel = new Map<string, number>();
        for (const [rig, lvl] of Object.entries(vis.chairLevels) as Array<[OpusRigId, number]>) {
          const label = RIG_LABEL[rig] ?? rig;
          byLabel.set(label, Math.max(byLabel.get(label) ?? 0, lvl ?? 0));
        }
        setPlayers([...byLabel.entries()].map(([label, level]) => ({ label, level })).sort((a, b) => b.level - a.level).slice(0, 7));
        const soon = cur.score.durationSec - tSec < 40 ? jazzOnAir(clockRef.current() + 45_000).tune : null;
        if (soon && soon.plan.id !== cur.tune.plan.id) {
          prefetchVesper(soon, audio);
          club?.prewarm(soon.plan.venue);
        }
        setUpNext(cur.score.durationSec - tSec < 22 ? jazzOnAir(clockRef.current() + 25_000).tune : null);
      }
    };
    // sound only: no picture to draw; five times a second, which moment of the channel is in the room (the band on the stand is played at it)
    const say = () => {
      const cur = nowRef.current, e = earRef.current;
      if (!cur || !e || audio.state !== 'running') return;
      const tSec = Math.max(0, audio.currentTime - startAudioRef.current - (audio.outputLatency || 0)), st = styleOf(cur.tune), slot = cur.tune.plan.durationSec;
      e.onHeard({ at: tuneStartMs(cur.tune) + Math.min(tSec, slot - 0.05) * 1000, room: clubVenueFor(cur.tune.plan.venue).id, title: cur.tune.plan.title, band: cur.sung ? `${VESPER.name} with ${cur.tune.plan.band}` : cur.tune.plan.band, what: st ? `${st.stop} · ${cur.tune.plan.year}` : 'Intermission' });
    };
    // Sound only: keep with the channel. The first bars take as long as they take to render, and a busy machine can stall the stream later: when we are a good second off, join
    // again where the channel will be by the time that is ready (as measured), while what we have keeps playing. Seldom, so a slow machine is not kept busy with it.
    let offSince = 0, heldAt = 0, holding = false, holds = 0, heldTune = '';
    const hold = async () => {
      const cur = nowRef.current; if (!cur || holding || !alive || audio.state !== 'running') return;
      const now = performance.now(), on = jazzOnAir(clockRef.current()), at = audio.currentTime - startAudioRef.current;
      if (heldTune !== cur.tune.plan.id) { heldTune = cur.tune.plan.id; holds = 0; heldAt = 0; }
      // the channel is well into its next tune and ours still has a way to go (it ended while ours was being made ready): go along
      if (on.tune.plan.id !== cur.tune.plan.id && on.offsetSec > 6 && cur.score.durationSec - at > 10 && (!heldAt || now - heldAt > 12000)) {
        holding = true;
        await perform(on.tune, on.offsetSec + earReady(), 1.2);
        holding = false; heldAt = performance.now(); offSince = 0; return;
      }
      const same = on.tune.plan.id === cur.tune.plan.id && at < cur.score.durationSec - 1, off = on.offsetSec - at;
      if (!same || Math.abs(off) < 1.2) { offSince = 0; return; }
      if (!offSince) offSince = now;
      const took = earReady();
      if (now - offSince < 1500 || (heldAt && now - heldAt < 6000 * 2 ** Math.min(4, holds)) || cur.score.durationSec - on.offsetSec < took + 15) return;
      holding = true;
      try {
        const to = on.offsetSec + took;
        await engine.transitionToScore(cur.score, { offsetSec: to, crossfadeSec: 0.6, venue: cur.score.venue, stems: stemsNow });
        if (!alive || nowRef.current !== cur) return;
        startAudioRef.current = audio.currentTime - to;
        keepReady((performance.now() - now) / 1000);
      } catch (e) { console.warn('[jazz] could not catch the channel up:', e); } finally { holding = false; holds++; offSince = 0; heldAt = performance.now(); }
    };
    const earTimer = earRef.current ? window.setInterval(() => { say(); void hold(); }, 200) : 0;
    if (!earRef.current) raf = requestAnimationFrame(frame);

    return () => {
      alive = false;
      window.clearInterval(earTimer);
      cancelAnimationFrame(raf);
      window.clearTimeout(nextTimer);
      engine.dispose();
      engineRef.current = null;
      clubRef.current?.dispose();
      clubRef.current = null;
      void audio.close().catch(() => {});
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    const e = engineRef.current;
    if (e) e.master.gain.setTargetAtTime(muted ? 0 : ear?.level ?? 1, e.ctx.currentTime, ear ? 0.5 : 0.15);
  }, [muted, ear?.level]);

  if (ear) return null;
  const plan = now?.tune.plan;
  const st = styleOf(now?.tune ?? null);
  const look = st?.look ?? INTERMISSION_LOOK;
  const venue = plan ? ACOUSTIC_VENUES[plan.venue] : null;
  const hourTunes = now ? planHour(now.tune.hour) : [];
  const serif = '"Playfair Display", Georgia, "Times New Roman", serif';

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: look.bg, color: look.ink }}>
      <canvas ref={canvasRef} width={1280} height={720} className="absolute inset-0 w-full h-full object-cover" aria-hidden="true"
        style={{ opacity: clubReady ? 0 : 1, transition: 'opacity 1.2s' }} />
      {/* the 3D club fades in over the 2D picture once its first frame is drawn */}
      <div ref={clubHostRef} className="absolute inset-0" aria-hidden="true" style={{ opacity: clubReady ? 1 : 0, transition: 'opacity 1.2s' }} />

      {/* channel bug */}
      <div className="absolute top-5 left-6 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-black/55 border text-[10px] tracking-[0.18em] uppercase select-none"
        style={{ borderColor: look.glow + '66', color: look.glow }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: look.glow, boxShadow: `0 0 8px ${look.glow}` }} />
        8.9 Blue Lantern · live band
      </div>

      {/* the year and the stop */}
      {plan && (
        <div className="absolute top-5 right-7 z-20 text-right select-none pointer-events-none">
          <div className="text-[64px] leading-none font-bold tabular-nums" style={{ fontFamily: serif, color: look.glow, textShadow: `0 0 24px ${look.glow}88` }}>
            {plan.year || '—'}
          </div>
          <div className="mt-1 text-[12px] tracking-[0.22em] uppercase" style={{ color: look.ink + 'cc' }}>{st ? st.stop : 'Intermission'}</div>
          {st && <div className="text-[12px] italic" style={{ color: look.ink + '99', fontFamily: serif }}>{st.place}</div>}
        </div>
      )}

      {/* now playing */}
      {plan && (
        <div className="absolute left-7 bottom-24 z-20 max-w-[58%] select-none pointer-events-none">
          <div className="text-[11px] tracking-[0.24em] uppercase" style={{ color: look.glow }}>{section?.label ?? 'Now playing'}</div>
          <div className="mt-1 text-[38px] leading-tight" style={{ fontFamily: serif, textShadow: '0 2px 18px #000' }}>{plan.title}</div>
          <div className="text-[15px] mt-0.5" style={{ color: look.ink + 'cc' }}>{now?.sung ? `${VESPER.name} with ${plan.band}` : plan.band}</div>
          <div className="text-[12px] mt-1 flex gap-3 flex-wrap" style={{ color: look.ink + '88' }}>
            <span>{venue ? `${venue.name} · ${clubVenueFor(plan?.venue).district}` : ''}</span>
            <span>♩ = {Math.round(plan.bpm)}</span>
            {chord && <span style={{ color: look.glow + 'dd' }}>{chord}</span>}
          </div>
        </div>
      )}

      {/* who is playing */}
      {players.length > 0 && (
        <div className="absolute right-7 bottom-24 z-20 w-48 space-y-1 select-none pointer-events-none">
          {players.map((p) => (
            <div key={p.label} className="flex items-center gap-2 text-[11px]">
              <span className="w-24 text-right truncate" style={{ color: look.ink + 'bb' }}>{p.label}</span>
              <span className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.round(p.level * 260))}%`, background: look.glow, transition: 'width 0.25s' }} />
              </span>
            </div>
          ))}
        </div>
      )}

      {/* the trip: this hour's stops, 1920 → 2026 */}
      {hourTunes.length > 0 && (
        <div className="absolute inset-x-7 bottom-8 z-20 select-none pointer-events-none">
          <div className="relative h-1 rounded-full bg-white/12">
            {hourTunes.map((t) => (
              <span key={t.index} className="absolute top-0 h-1 rounded-full"
                style={{
                  left: `${(t.startSec / 3600) * 100}%`,
                  width: `${(t.plan.durationSec / 3600) * 100}%`,
                  background: t.index === now?.tune.index ? look.glow : (styleOf(t)?.look.accent ?? '#666') + 'aa',
                }} />
            ))}
          </div>
          <div className="flex justify-between mt-1.5 text-[10px] tracking-[0.16em] uppercase" style={{ color: look.ink + '77' }}>
            <span>1920 · New Orleans</span><span>Swing</span><span>Bebop</span><span>Hard Bop</span><span>Modal</span><span>Fusion</span><span>Modern</span><span>2026 · After hours</span>
          </div>
        </div>
      )}

      {upNext && upNext.plan.id !== plan?.id && (
        <div className="absolute left-1/2 -translate-x-1/2 top-24 z-20 px-4 py-2 rounded-lg bg-black/60 border text-center select-none pointer-events-none"
          style={{ borderColor: look.glow + '55' }}>
          <div className="text-[10px] tracking-[0.2em] uppercase" style={{ color: look.glow }}>Coming up</div>
          <div className="text-[15px]" style={{ fontFamily: serif }}>{upNext.plan.title}</div>
          <div className="text-[11px]" style={{ color: look.ink + '99' }}>{upNext.plan.band}{styleOf(upNext) ? ` · ${styleOf(upNext)!.stop}, ${upNext.plan.year}` : ''}</div>
        </div>
      )}

      <div className="absolute inset-x-7 bottom-2 z-20 text-[9px] text-center select-none pointer-events-none truncate" style={{ color: look.ink + '55' }}>
        {CREDITS}
      </div>

      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-1/2 text-center pointer-events-none z-30" role="status">
          <p className="text-[13px] text-white/80">{failed ? `The band could not start — ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default JazzPlayer;

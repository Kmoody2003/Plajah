// Pulse 8.3 — Flagship Procedural EDM Channel Lab (Beatmatched Dual-Deck DJ Sync + Smart TV Ready).
//
// Powered end-to-end by `services/pulse/`:
//   • Deterministic 24/7 broadcast clock & Camelot-mixed 1-hour sets (schedule.ts)
//   • Sample-accurate Dual-Deck DJ Beatmatching, Continuous Tempo-Sync Ramps & Bar-5 Bass Swaps
//     (`djSync.ts` + `djDeckMixer.ts`) — seamless automatic transitions AND live on-demand mixing!
//   • 10 EDM styles on Plajah's Chora stack (BAJO/ONDA/AURA/VOLTA/LYRA/VELA + MEKA + Chora chord
//     & progression library + Airwindows + The Pressing MasteringChain)
//   • Listener-Unique Sections ("Only on this screen") seeded from `deviceSeed()` + ephemeral entropy
//   • Zero-dropout Adaptive Audio Budget Ladder (`studio` → `tv-hybrid` → `tv-fast`) & Android Smart TV
//     D-pad remote / GPU optimizations

import './momentProbe';
import { deviceSeed } from '../../services/fast/deviceSignature';
import { getPerfTier, measurePerfTier, subscribePerfTier } from '../../services/tvPerformance';
import { getModule } from '../../services/melos/beats/engine/InstrumentHost';
import { downloadMidi } from '../../services/melos/beats/midiExport';
import {
  AUDIO_TIER_SPECS,
  PulseAudioBudget,
  detectDeviceAudioEnv,
  provisionalAudioTier,
  startingPulseTier,
  writeStoredPulseTier,
  type PulseAudioTier,
} from '../../services/pulse/audioBudget';
import { DjDeckMixer } from '../../services/pulse/djDeckMixer';
import {
  bpmAtRampSec,
  planDjTransition,
  secToRampBeat,
  type DjTransitionPlan,
} from '../../services/pulse/djSync';
import {
  FlashGovernor,
  buildPulsePalette,
  type PulsePalette,
} from '../../services/pulse/flashGovernor';
import {
  PHRASE_BEATS,
  renderPulsePhrase,
  type PhraseRenderStats,
  type RenderedPhrase,
} from '../../services/pulse/phraseRenderer';
import {
  formatTrackKeyBpm,
  positionAt,
  type PlannedSet,
  type TrackPlan,
} from '../../services/pulse/schedule';
import {
  PULSE_STYLES,
  type PulseSceneId,
  type PulseStyleId,
} from '../../services/pulse/styles';
import {
  exportPulseTrackMidi,
  serializePulseGrooveDoc,
} from '../../services/pulse/toGrooveDoc';
import {
  generatePulseTrack,
  kickEnvAt,
  makeStandalonePlan,
  riserAt,
  sectionAt,
  type PulseTrack,
} from '../../services/pulse/trackGenerator';
import {
  buildDevicePulseImprint,
  mintEphemeralSalt,
} from '../../services/pulse/uniqueMoment';
import { FRAG_SRC, SCENE_INDEX, SCENE_LABELS, VERT_SRC } from './shaders';
import { loadSampleLibrary } from '../../services/pulse/samples';
// The local sample library (pulse-lab.vite.config.mjs serves it): songs pick up vocals and FX once it loads.
void loadSampleLibrary('/pulse-samples/v1/manifest.json', '/pulse-samples/v1');

// ───────────────────────── Device Imprint & Smart TV Budget ─────────────────────────
const DEV_SEED = deviceSeed();
const IMPRINT = buildDevicePulseImprint(DEV_SEED);

void measurePerfTier();
const PERF_TIER = getPerfTier();
const DEVICE_ENV = detectDeviceAudioEnv(PERF_TIER);
const AUTO_DEFAULT_TIER = startingPulseTier(DEVICE_ENV);

// Pre-fetch & compile Plajah's Rust/WASM DSP core in the background on page load so clicking Play
// starts Chora WASM with ZERO cold-compile stall!
if (DEVICE_ENV.hasAudioWorklet && !DEVICE_ENV.isTV && !DEVICE_ENV.isAndroid) {
  void getModule().catch(() => { /* fallback handled safely by budget */ });
}

function tierFromUrl(): PulseAudioTier | null {
  const t = new URLSearchParams(location.search).get('tier');
  if (t === 'studio' || t === 'tv-hybrid' || t === 'tv-fast') return t;
  return null;
}

const URL_TIER = tierFromUrl();
const budget = new PulseAudioBudget(URL_TIER ?? AUTO_DEFAULT_TIER, {
  locked: URL_TIER !== null,
  onPersist: writeStoredPulseTier,
});

function applyBodyDeviceClasses() {
  document.body.classList.toggle('tv-lite', !budget.spec.allowBackdropBlur || DEVICE_ENV.isTV);
  document.body.classList.toggle('tv-overscan', DEVICE_ENV.isTV);
}
applyBodyDeviceClasses();

subscribePerfTier((measured) => {
  if (measured === 'low' && (DEVICE_ENV.isTV || DEVICE_ENV.isAndroid) && URL_TIER === null && budget.tier !== 'tv-fast') {
    budget.setManualTier('auto', 'tv-fast');
    applyBodyDeviceClasses();
    syncTierSelect();
    resize();
  }
});

// ───────────────────────── Broadcast Schedule & Track State ─────────────────────────
type Mode = 'live' | PulseStyleId;
let mode: Mode = modeFromUrl();
let sceneOverride: 'auto' | PulseSceneId = 'auto';
let calmVisuals = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
let currentSet: PlannedSet = positionAt(Date.now()).set;
let currentPlan: TrackPlan = initialPlan();
let nextPlan: TrackPlan = computeNextPlan();
let track: PulseTrack = buildTrack(currentPlan);

function modeFromUrl(): Mode {
  const s = new URLSearchParams(location.search).get('style');
  if (s && PULSE_STYLES.some((st) => st.id === s)) return s as PulseStyleId;
  return 'live';
}

function seedFromUrl(): number | null {
  const s = new URLSearchParams(location.search).get('seed');
  return s ? Number(s) >>> 0 : null;
}

function initialPlan(): TrackPlan {
  const urlSeed = seedFromUrl();
  if (mode !== 'live') {
    return makeStandalonePlan({ seed: urlSeed ?? ((Date.now() / 6e4) | 0), styleId: mode });
  }
  const pos = positionAt(Date.now());
  currentSet = pos.set;
  if (urlSeed !== null) return { ...pos.track, seed: urlSeed };
  return pos.track;
}

function computeNextPlan(fromPlan: TrackPlan = currentPlan): TrackPlan {
  if (mode === 'live') {
    const idx = currentSet.tracks.findIndex((t) => t.seed === fromPlan.seed);
    if (idx >= 0 && idx + 1 < currentSet.tracks.length) return currentSet.tracks[idx + 1];
    // Advance cleanly into the next broadcast hour & update `currentSet` so we NEVER loop Track 0!
    const curHourMs = Date.parse(`${currentSet.dateKey}T00:00:00Z`) + currentSet.utcHour * 3_600_000;
    const nextHourSet = positionAt(Number.isFinite(curHourMs) ? curHourMs + 3_600_000 : Date.now() + 3_600_000).set;
    currentSet = nextHourSet;
    const candidate = nextHourSet.tracks[0];
    if (candidate && candidate.seed !== fromPlan.seed) return candidate;
    return nextHourSet.tracks[1] ?? { ...fromPlan, seed: (Math.imul(fromPlan.seed, 2654435761) + 1013904223) >>> 0 };
  }
  const nextSeed = (Math.imul(fromPlan.seed, 2654435761) + 1013904223) >>> 0;
  return makeStandalonePlan({ seed: nextSeed, styleId: mode });
}

function buildTrack(plan: TrackPlan, freshEphemeral = true): PulseTrack {
  return generatePulseTrack(plan, {
    deviceSeed: DEV_SEED,
    enableUniqueSection: true,
    ephemeralSalt: freshEphemeral ? mintEphemeralSalt() : 0,
    unrepeatable: freshEphemeral,
  });
}

// ───────────────────────── Dual-Deck DJ Beatmatch State ─────────────────────────
interface ActiveDjMix {
  incomingTrack: PulseTrack;
  incomingPlan: TrackPlan;
  plan: DjTransitionPlan;
  mixStartBeatA: number;
  mixStartSliceA: number;
  mixStartCtx: number;
  mixEndCtx: number;
  deckBStartCtx: number;
  deckBBeatAtHandover: number;
  envelopeScheduled: boolean;
  onDemand: boolean;
}

let ctx: AudioContext | null = null;
let mixer: DjDeckMixer | null = null;
let playing = false;
let startCtx = 0;
let startBeat = 0;
let timer = 0;
let latePhrases = 0;
let lastStats: PhraseRenderStats | null = null;
let seekToken = 0;
let activeMix: ActiveDjMix | null = null;

const spb = (bpm = track.bpm) => 60 / bpm;
const beatAt = (t: number) => startBeat + (t - startCtx) / spb();
const timeOf = (beat: number) => startCtx + (beat - startBeat) * spb();

// ───────────────────────── Single-Lane Priority Render Queue ─────────────────────────
const printed = new Map<string, RenderedPhrase>();
const MAX_PRINTED_SLICES = 10;
const keyOf = (t: PulseTrack, k: number) => `${t.seed}:${t.uniqueMoment?.momentSeed ?? 0}:${k}`;

interface RenderJob {
  key: string;
  track: PulseTrack;
  k: number;
  urgent: boolean;
  forceTier?: PulseAudioTier;
  resolve: (r: RenderedPhrase) => void;
  reject: (e: unknown) => void;
}

const pendingMap = new Map<string, Promise<RenderedPhrase>>();
const renderQueue: RenderJob[] = [];
let workerBusy = false;

function clearQueuedBackgroundJobs() {
  while (renderQueue.length) {
    const job = renderQueue.pop()!;
    pendingMap.delete(job.key);
  }
}

let coldWasmSettled = false;

async function pumpRenderQueue() {
  if (workerBusy) return;
  workerBusy = true;
  try {
    while (renderQueue.length) {
      const urgentIdx = renderQueue.findIndex((j) => j.urgent);
      const job = renderQueue.splice(urgentIdx >= 0 ? urgentIdx : 0, 1)[0];
      if (!job) break;
      const existing = printed.get(job.key);
      if (existing) {
        pendingMap.delete(job.key);
        job.resolve(existing);
        continue;
      }
      try {
        const useTier = job.forceTier ?? budget.tier;
        const res = await renderPulsePhrase(job.track, job.k, { tier: useTier, lightPad: true });
        printed.set(job.key, res);
        pendingMap.delete(job.key);
        lastStats = res.stats;
        if (!job.forceTier) {
          // Never demote desktop on the very first cold WASM compilation/worklet warm-up slice!
          const isFirstWasmWarmup = !coldWasmSettled && useTier !== 'tv-fast';
          if (isFirstWasmWarmup) {
            coldWasmSettled = true;
          } else {
            const synthMs = Math.max(120, res.stats.ms - res.stats.drumWarmupMs);
            const check = budget.recordRender(synthMs, res.stats.audioSec);
            if (check.changed) {
              applyBodyDeviceClasses();
              syncTierSelect();
              resize();
            }
          }
        }
        if (printed.size > MAX_PRINTED_SLICES) {
          printed.delete(printed.keys().next().value!);
        }
        job.resolve(res);
      } catch (err) {
        pendingMap.delete(job.key);
        budget.reportWasmFailure();
        applyBodyDeviceClasses();
        syncTierSelect();
        job.reject(err);
      }
    }
  } finally {
    workerBusy = false;
  }
}

function requestPhrase(
  t: PulseTrack,
  k: number,
  opts: { urgent?: boolean; forceTier?: PulseAudioTier } = {},
): Promise<RenderedPhrase> {
  const key = keyOf(t, k);
  const hit = printed.get(key);
  if (hit) return Promise.resolve(hit);
  const inFlight = pendingMap.get(key);
  if (inFlight) return inFlight;

  const promise = new Promise<RenderedPhrase>((resolve, reject) => {
    renderQueue.push({
      key,
      track: t,
      k,
      urgent: Boolean(opts.urgent),
      forceTier: opts.forceTier,
      resolve,
      reject,
    });
    void pumpRenderQueue();
  });
  pendingMap.set(key, promise);
  return promise;
}

const emergencyInFlight = new Set<string>();
let emergencyBusy = false;
function triggerEmergencyFastRender(t: PulseTrack, k: number) {
  const key = keyOf(t, k);
  if (printed.has(key) || emergencyInFlight.has(key) || emergencyBusy) return;
  // Never fake-penalize `budget.recordRender` on a one-off seek/transition underrun — real measured
  // `renderPulsePhrase` timings in `pumpRenderQueue` decide whether the device should step down!
  emergencyInFlight.add(key);
  emergencyBusy = true;
  void renderPulsePhrase(t, k, { tier: 'tv-fast' })
    .then((res) => {
      printed.set(key, res);
      lastStats = res.stats;
      if (printed.size > MAX_PRINTED_SLICES) printed.delete(printed.keys().next().value!);
      if (playing && ctx) schedule();
    })
    .finally(() => {
      emergencyInFlight.delete(key);
      emergencyBusy = false;
    });
}

// ───────────────────────── Dual-Deck Synced Playback Scheduler ─────────────────────────
let cachedNextTrack: PulseTrack | null = null;
function ensureNextTrack(): PulseTrack {
  if (!cachedNextTrack || cachedNextTrack.seed !== nextPlan.seed) {
    cachedNextTrack = buildTrack(nextPlan);
  }
  return cachedNextTrack;
}

function schedulePlainSlice(t: PulseTrack, k: number, atCtx?: number): { started: boolean; expired?: boolean } {
  if (!mixer || !ctx) return { started: false };
  const key = keyOf(t, k);
  const pr = printed.get(key);
  if (!pr) return { started: false };
  const startAt = atCtx ?? timeOf(k * PHRASE_BEATS);
  const res = mixer.scheduleSlice({
    slot: mixer.activeDeck,
    sourceKey: key,
    buffer: pr.buffer,
    startCtx: startAt,
    rateStart: 1.0,
    rateEnd: 1.0,
  });
  if (res.lateSec > 0.08 && k * PHRASE_BEATS !== Math.floor(startBeat / PHRASE_BEATS) * PHRASE_BEATS) {
    latePhrases++;
  }
  return res;
}

function armDjTransition(targetPlan: TrackPlan, targetTrack: PulseTrack, mixStartSliceA: number, onDemand: boolean) {
  if (!ctx || !mixer) return;
  const plan = planDjTransition(track.bpm, targetTrack.bpm, PHRASE_BEATS);
  const mixStartBeatA = mixStartSliceA * PHRASE_BEATS;
  const mixStartCtx = timeOf(mixStartBeatA);
  const mixEndCtx = mixStartCtx + plan.durationSec;

  // Cancel any future flat-rate Deck A slices that fall inside the upcoming tempo-ramped mix!
  const totalSlicesA = Math.ceil((track.bars * 4) / PHRASE_BEATS);
  for (let j = mixStartSliceA; j < totalSlicesA; j++) {
    mixer.cancelSlice(mixer.activeDeck, keyOf(track, j));
  }
  // Clear incoming deck clean before scheduling new mix
  mixer.stopDeck(mixer.incomingDeck);
  mixer.resetDeck(mixer.incomingDeck, 0.0, mixStartCtx);

  const deckBStartCtx =
    plan.mode === 'filter-bridge'
      ? mixStartCtx + (plan.deckBSlices[0]?.startSec ?? 0)
      : mixEndCtx;
  const deckBBeatAtHandover =
    plan.mode === 'filter-bridge'
      ? 0
      : plan.mixBeats * plan.beatRatioB;

  activeMix = {
    incomingTrack: targetTrack,
    incomingPlan: targetPlan,
    plan,
    mixStartBeatA,
    mixStartSliceA,
    mixStartCtx,
    mixEndCtx,
    deckBStartCtx,
    deckBBeatAtHandover,
    envelopeScheduled: false,
    onDemand,
  };

  // Urgently pre-print Deck B's opening slices + Deck A's outgoing mix slices!
  if (onDemand) clearQueuedBackgroundJobs();
  for (const sl of plan.deckBSlices) {
    void requestPhrase(targetTrack, sl.sliceOffset, { urgent: true });
  }
  for (const sl of plan.deckASlices) {
    const sIdx = Math.min(totalSlicesA - 1, mixStartSliceA + sl.sliceOffset);
    void requestPhrase(track, sIdx, { urgent: sl.sliceOffset === 0 });
  }
  // Also pre-print Deck B's first post-mix slice so handover out of the mix is 100% seamless!
  const postMixSliceB = plan.mode === 'filter-bridge' ? 1 : plan.deckBSlices.length;
  void requestPhrase(targetTrack, postMixSliceB, { urgent: false });
}

function schedule() {
  if (!ctx || !mixer || !playing || startCtx > ctx.currentTime + 10) return;
  if (ctx.state === 'suspended') void ctx.resume();

  // 1. Check if an active Dual-Deck DJ Mix has completed its overlap → seamless deck promotion!
  if (activeMix && ctx.currentTime >= activeMix.mixEndCtx) {
    const finished = activeMix;
    mixer.promoteIncomingDeck(finished.mixEndCtx);
    currentPlan = finished.incomingPlan;
    track = finished.incomingTrack;
    nextPlan = computeNextPlan(currentPlan);
    cachedNextTrack = null;
    startBeat = finished.deckBBeatAtHandover;
    startCtx = finished.deckBStartCtx;
    activeMix = null;
    refreshTrackVisuals();
    buildStaticUi();
    setStatus('');
    return schedule();
  }

  const totalBeatsA = track.bars * 4;
  const totalSlicesA = Math.ceil(totalBeatsA / PHRASE_BEATS);
  const cur = beatAt(ctx.currentTime);
  const curSlice = Math.floor(Math.max(0, cur) / PHRASE_BEATS);

  // Safety net: if a track ever reaches its exact end without an active crossfade, advance seamlessly
  // so playback NEVER runs off the end of a track into silence!
  if (!activeMix && cur >= totalBeatsA - 0.2) {
    loadNewTrackImmediate(nextPlan, true);
    return;
  }

  // 2. Auto-arm natural end-of-track DJ beatmatch blend 8 bars before Track A's outro overlap!
  if (!activeMix) {
    const nt = ensureNextTrack();
    const previewPlan = planDjTransition(track.bpm, nt.bpm, PHRASE_BEATS);
    const naturalMixStartBeat = Math.max(PHRASE_BEATS, totalBeatsA - previewPlan.mixBeats);
    const naturalMixStartSlice = Math.floor(naturalMixStartBeat / PHRASE_BEATS);
    if (cur >= naturalMixStartBeat - PHRASE_BEATS * 2) {
      armDjTransition(nextPlan, nt, naturalMixStartSlice, false);
    }
  }

  // 3. Schedule normal flat-rate slices on Active Deck BEFORE any active mix window
  const flatLimitSlice = activeMix
    ? Math.min(totalSlicesA - 1, activeMix.mixStartSliceA - 1)
    : totalSlicesA - 1;
  const ahead = budget.spec.lookaheadSlices;

  for (let j = curSlice; j <= Math.min(flatLimitSlice, curSlice + ahead); j++) {
    void requestPhrase(track, j, { urgent: j === curSlice });
  }
  if (curSlice <= flatLimitSlice) {
    const curRes = schedulePlainSlice(track, curSlice);
    if (!curRes.started && !curRes.expired) {
      triggerEmergencyFastRender(track, curSlice);
    }
  }
  for (let j = curSlice + 1; j <= Math.min(flatLimitSlice, curSlice + ahead); j++) {
    const res = schedulePlainSlice(track, j);
    if (!res.started && !res.expired && j === curSlice + 1) {
      // Only fire tv-fast rescue on genuine imminent underrun (< 0.65s remaining) so 3-4s Chora WASM
      // renders always finish cleanly on time without premature demotion!
      if (timeOf(j * PHRASE_BEATS) - ctx.currentTime < 0.65) triggerEmergencyFastRender(track, j);
    }
  }

  // 4. Schedule Dual-Deck Tempo-Synced Mix Window (Deck A outgoing + Deck B incoming + Bass Swap!)
  if (activeMix) {
    const mix = activeMix;
    const { plan, incomingTrack } = mix;
    const firstBSliceIdx = plan.deckBSlices[0]?.sliceOffset ?? 0;
    const firstBReady = printed.has(keyOf(incomingTrack, firstBSliceIdx));

    // NEVER fade Deck A out into silence before Deck B's opening slice is actually printed!
    // If Deck B isn't printed yet as we approach mixStartCtx, slip the mix cleanly by +1 phrase (+4 bars)
    // when room remains so Deck A stays at full volume with zero dead air!
    if (!mix.envelopeScheduled && !firstBReady && ctx.currentTime >= mix.mixStartCtx - 0.18) {
      if (mix.mixStartSliceA + 1 < totalSlicesA) {
        armDjTransition(mix.incomingPlan, mix.incomingTrack, mix.mixStartSliceA + 1, mix.onDemand);
        return;
      }
      triggerEmergencyFastRender(incomingTrack, firstBSliceIdx);
    }

    if (!mix.envelopeScheduled && firstBReady) {
      mixer.scheduleTransition(plan, mix.mixStartCtx);
      mix.envelopeScheduled = true;
    }

    // Outgoing Deck A slices with continuous tempo ramp (rateStart -> rateEnd)
    for (const sl of plan.deckASlices) {
      const sIdx = Math.min(totalSlicesA - 1, mix.mixStartSliceA + sl.sliceOffset);
      const pr = printed.get(keyOf(track, sIdx));
      const sliceCtx = mix.mixStartCtx + sl.startSec;
      if (pr) {
        mixer.scheduleSlice({
          slot: mixer.activeDeck,
          sourceKey: `mixA:${mix.mixStartSliceA}:${sl.sliceOffset}`,
          buffer: pr.buffer,
          startCtx: sliceCtx,
          rateStart: sl.rateStart,
          rateEnd: sl.rateEnd,
          rampDurSec: sl.durSec,
        });
      } else {
        void requestPhrase(track, sIdx, { urgent: true });
        if (sliceCtx - ctx.currentTime < 2.0) triggerEmergencyFastRender(track, sIdx);
      }
    }

    // Incoming Deck B slices phase-locked to Deck A with continuous tempo ramp!
    for (const sl of plan.deckBSlices) {
      const pr = printed.get(keyOf(incomingTrack, sl.sliceOffset));
      const sliceCtx = mix.mixStartCtx + sl.startSec;
      if (pr) {
        mixer.scheduleSlice({
          slot: mixer.incomingDeck,
          sourceKey: `mixB:${incomingTrack.seed}:${sl.sliceOffset}`,
          buffer: pr.buffer,
          startCtx: sliceCtx,
          rateStart: sl.rateStart,
          rateEnd: sl.rateEnd,
          rampDurSec: sl.durSec,
        });
      } else {
        void requestPhrase(incomingTrack, sl.sliceOffset, { urgent: true });
        if (sliceCtx - ctx.currentTime < 2.2) triggerEmergencyFastRender(incomingTrack, sl.sliceOffset);
      }
    }

    // Pre-schedule Deck B's first post-mix slice at exact rate=1.0 so exit from blend is seamless!
    const postIdx = plan.mode === 'filter-bridge' ? 1 : plan.deckBSlices.length;
    const postCtx =
      plan.mode === 'filter-bridge'
        ? mix.deckBStartCtx + (PHRASE_BEATS * 60) / incomingTrack.bpm
        : mix.mixEndCtx;
    const postPr = printed.get(keyOf(incomingTrack, postIdx));
    if (postPr) {
      mixer.scheduleSlice({
        slot: mixer.incomingDeck,
        sourceKey: keyOf(incomingTrack, postIdx),
        buffer: postPr.buffer,
        startCtx: postCtx,
        rateStart: 1.0,
        rateEnd: 1.0,
      });
    } else if (postCtx - ctx.currentTime < 7.0) {
      void requestPhrase(incomingTrack, postIdx, { urgent: postCtx - ctx.currentTime < 3.0 });
      if (postCtx - ctx.currentTime < 2.0) triggerEmergencyFastRender(incomingTrack, postIdx);
    }
  }
}

/** Smoothly beatmatch into `targetPlan` at the very next 4-bar phrase boundary (zero hard cut!). */
function mixIntoPlanLive(targetPlan: TrackPlan) {
  wakeDock();
  if (!playing || !ctx || !mixer || startCtx > ctx.currentTime + 10) {
    loadNewTrackImmediate(targetPlan, true);
    return;
  }
  if (activeMix && ctx.currentTime >= activeMix.mixStartCtx) {
    setStatus(`🎛 Already blending into ${activeMix.incomingTrack.style.name}…`);
    setTimeout(() => setStatus(''), 1600);
    return;
  }
  const cur = beatAt(ctx.currentTime);
  const curSlice = Math.floor(Math.max(0, cur) / PHRASE_BEATS);
  const remSec = timeOf((curSlice + 1) * PHRASE_BEATS) - ctx.currentTime;
  const totalSlices = Math.ceil((track.bars * 4) / PHRASE_BEATS);
  // Ensure at least ~2.2s pre-print lead time so Deck B enters cleanly on the exact downbeat!
  const targetStartSlice = Math.min(totalSlices - 1, remSec >= 2.2 ? curSlice + 1 : curSlice + 2);

  nextPlan = targetPlan;
  const targetTrack = buildTrack(targetPlan, true);
  cachedNextTrack = targetTrack;
  armDjTransition(targetPlan, targetTrack, targetStartSlice, true);
  buildStaticUi();

  const waitBars = Math.max(1, targetStartSlice * 4 - Math.floor(cur / 4));
  setStatus(`🎛 Beatmatch queued in ${waitBars} bars → ${targetTrack.style.name} (${Math.round(targetTrack.bpm)} BPM)`);
  setTimeout(() => {
    if ($('status').textContent?.startsWith('🎛 Beatmatch')) setStatus('');
  }, 2600);
}

async function seek(beat: number) {
  if (!ctx || !mixer) return;
  const token = ++seekToken;
  activeMix = null;
  mixer.stopDeck();
  mixer.resetDeck(mixer.activeDeck, 1.0);
  mixer.resetDeck(mixer.incomingDeck, 0.0);
  clearQueuedBackgroundJobs();

  const clampedBeat = Math.max(0, Math.min(track.bars * 4 - 4, beat));
  startBeat = clampedBeat;
  startCtx = ctx.currentTime + 1e6;
  const k = Math.floor(clampedBeat / PHRASE_BEATS);
  const key = keyOf(track, k);
  if (!printed.has(key)) {
    setStatus(`Tuning ${track.style.name} · ${budget.spec.label}…`);
    // Queue k+1 immediately behind k so lookahead begins the exact millisecond k finishes!
    const totalSlices = Math.ceil((track.bars * 4) / PHRASE_BEATS);
    const pNow = requestPhrase(track, k, { urgent: true });
    if (k + 1 < totalSlices) void requestPhrase(track, k + 1, { urgent: true });
    await pNow;
  }
  if (token !== seekToken || !ctx) return;
  startBeat = clampedBeat;
  startCtx = ctx.currentTime + 0.05;
  setStatus('');
  schedule();
}

function startClock() {
  clearInterval(timer);
  timer = window.setInterval(schedule, 80);
}

async function play() {
  wakeDock();
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' });
    mixer = new DjDeckMixer(ctx);
  }
  await ctx.resume();
  playing = true;
  renderPlayBtn();
  startClock();
  await seek(Math.floor(Math.max(0, startBeat) / 4) * 4);
}

function pause() {
  wakeDock();
  if (!ctx || !mixer) return;
  startBeat = Math.max(0, currentVisualClock().beat);
  playing = false;
  activeMix = null;
  clearInterval(timer);
  seekToken++;
  mixer.stopDeck();
  mixer.resetDeck(mixer.activeDeck, 1.0);
  mixer.resetDeck(mixer.incomingDeck, 0.0);
  clearQueuedBackgroundJobs();
  void ctx.suspend();
  setStatus('');
  renderPlayBtn();
}

function jumpToSection(sectionIdx: number, leadInBars = 0) {
  wakeDock();
  const sec = track.sections[sectionIdx];
  if (!sec) return;
  const bar = Math.max(0, sec.startBar - leadInBars);
  startBeat = bar * 4;
  if (!playing) { void play(); return; }
  void seek(startBeat);
}

function loadNewTrackImmediate(plan: TrackPlan, freshEphemeral = true) {
  wakeDock();
  activeMix = null;
  clearQueuedBackgroundJobs();
  currentPlan = plan;
  nextPlan = computeNextPlan(plan);
  track = buildTrack(plan, freshEphemeral);
  cachedNextTrack = null;
  startBeat = 0;
  refreshTrackVisuals();
  buildStaticUi();
  if (playing && ctx) void seek(0);
}

function triggerPersonalMoment() {
  wakeDock();
  activeMix = null;
  clearQueuedBackgroundJobs();
  track = buildTrack(currentPlan, true);
  refreshTrackVisuals();
  buildStaticUi();
  const uIdx = track.sections.findIndex((s) => s.isUnique);
  if (uIdx >= 0) jumpToSection(uIdx, 0);
}

/** Exact beat, live synced BPM, and DJ mix telemetry for the current audio clock. */
function currentVisualClock(): {
  beat: number;
  liveBpm: number;
  inMix: boolean;
  mixArmed: boolean;
  mixProgress: number;
  bassSwapped: boolean;
} {
  if (!ctx || !playing || startCtx > ctx.currentTime + 10) {
    return { beat: startBeat, liveBpm: track.bpm, inMix: false, mixArmed: false, mixProgress: 0, bassSwapped: false };
  }
  const now = ctx.currentTime;
  if (activeMix && now >= activeMix.mixStartCtx && now < activeMix.mixEndCtx) {
    const elapsed = now - activeMix.mixStartCtx;
    const { plan } = activeMix;
    const mixProgress = Math.max(0, Math.min(1, elapsed / Math.max(0.01, plan.durationSec)));
    const bassSwapped = elapsed >= plan.bassSwapSec;
    if (plan.mode === 'beatmatch-blend' || plan.mode === 'halftime-sync') {
      const liveBpm = bpmAtRampSec(elapsed, plan.mixBeats, plan.bpmA, plan.syncBpmB);
      const beat = activeMix.mixStartBeatA + secToRampBeat(elapsed, plan.mixBeats, plan.bpmA, plan.syncBpmB);
      return { beat, liveBpm, inMix: true, mixArmed: true, mixProgress, bassSwapped };
    }
    const liveBpm = bassSwapped ? plan.bpmB : plan.bpmA;
    const beat = activeMix.mixStartBeatA + (elapsed * plan.bpmA) / 60;
    return { beat, liveBpm, inMix: true, mixArmed: true, mixProgress, bassSwapped };
  }
  return {
    beat: Math.max(0, beatAt(now)),
    liveBpm: track.bpm,
    inMix: false,
    mixArmed: Boolean(activeMix),
    mixProgress: 0,
    bassSwapped: false,
  };
}

// ───────────────────────── WebGL Visuals (+ Canvas 2D Smart TV Fallback) ─────────────────────────
const governor = new FlashGovernor({ calm: calmVisuals });
let palette: PulsePalette = buildPulsePalette(DEV_SEED, track.seed, {
  keyPc: track.keyPc,
  isVyra: track.isVyraSet,
  styleHueBias: track.style.hueBias,
});

function refreshTrackVisuals() {
  palette = buildPulsePalette(DEV_SEED, track.seed, {
    keyPc: track.keyPc,
    isVyra: track.isVyraSet,
    styleHueBias: track.style.hueBias,
  });
  document.documentElement.style.setProperty('--mag', palette.primaryHex);
  document.documentElement.style.setProperty('--cy', palette.secondaryHex);
  document.documentElement.style.setProperty('--gold', palette.uniqueHex);
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
const ctx2d = !gl ? canvas.getContext('2d') : null;

const UNIFORMS = [
  'res', 'time', 'beat', 'energy', 'kickM', 'kickL', 'drop', 'riser',
  'uniqueAmt', 'variant', 'sceneA', 'sceneB', 'sceneMix',
  'colA', 'colB', 'colDeep', 'colU',
] as const;
let U: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> | null = null;

if (gl) {
  const compileShader = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('[pulse-gl]', gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VERT_SRC));
  gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FRAG_SRC));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

function resize() {
  const dpr = Math.min(1.25, window.devicePixelRatio || 1);
  const scale = dpr * budget.spec.gpuScale;
  canvas.width = Math.max(1, Math.round(innerWidth * scale));
  canvas.height = Math.max(1, Math.round(innerHeight * scale));
  if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
}
addEventListener('resize', resize);
resize();

let curSceneA: PulseSceneId = track.style.scene;
let curSceneB: PulseSceneId = track.style.scene;
let sceneBlend = 1.0;
let lastFrameDrawMs = 0;

function drawFallback2d(energy: number, kickM: number, uniqueAmt: number) {
  if (!ctx2d) return;
  const w = canvas.width;
  const h = canvas.height;
  const g = ctx2d.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
  g.addColorStop(0, uniqueAmt > 0.3 ? palette.uniqueHex : palette.primaryHex);
  g.addColorStop(0.55, palette.secondaryHex);
  g.addColorStop(1, '#06040e');
  ctx2d.globalAlpha = 0.28 + 0.35 * energy;
  ctx2d.fillStyle = '#05030b';
  ctx2d.fillRect(0, 0, w, h);
  ctx2d.fillStyle = g;
  ctx2d.fillRect(0, 0, w, h);
  ctx2d.globalAlpha = 0.55;
  ctx2d.strokeStyle = uniqueAmt > 0.3 ? palette.uniqueHex : palette.secondaryHex;
  ctx2d.lineWidth = 2;
  ctx2d.beginPath();
  ctx2d.arc(w * 0.5, h * 0.5, Math.min(w, h) * (0.24 + 0.04 * kickM), 0, Math.PI * 2);
  ctx2d.stroke();
  ctx2d.globalAlpha = 1;
}

function frame(nowMs: number) {
  requestAnimationFrame(frame);
  const minInterval = 1000 / budget.spec.targetFps - 1.5;
  if (nowMs - lastFrameDrawMs < minInterval) return;
  lastFrameDrawMs = nowMs;

  const t = nowMs / 1000;
  const clock = currentVisualClock();
  const safeBeat = Math.max(0, clock.beat);
  const { span, energy } = sectionAt(track, safeBeat);
  const rawKick = ctx && playing ? kickEnvAt(track, safeBeat) : 0;
  const rawDrop = span.section === 'drop' ? 1 : 0;
  const rawRiser = riserAt(track, safeBeat);
  const rawUnique = span.isUnique && !clock.inMix ? 1 : 0;

  const safe = governor.step({
    timeSec: t,
    bpm: clock.liveBpm,
    beat: safeBeat,
    energy,
    kickEnv: rawKick,
    dropAmt: rawDrop,
    riser: rawRiser,
    uniqueAmt: rawUnique,
  });

  const wantedScene: PulseSceneId = sceneOverride === 'auto' ? span.scene : sceneOverride;
  if (wantedScene !== curSceneB) {
    curSceneA = curSceneB;
    curSceneB = wantedScene;
    sceneBlend = 0;
  }
  sceneBlend = Math.min(1, sceneBlend + (calmVisuals ? 0.015 : 0.032));

  if (gl && U) {
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.time, t);
    gl.uniform1f(U.beat, safe.beatVis);
    gl.uniform1f(U.energy, safe.energy);
    gl.uniform1f(U.kickM, safe.kickMotion);
    gl.uniform1f(U.kickL, safe.kickLuma);
    gl.uniform1f(U.drop, safe.drop);
    gl.uniform1f(U.riser, safe.riser);
    gl.uniform1f(U.uniqueAmt, safe.uniqueAura);
    gl.uniform1f(U.variant, IMPRINT.prismVariant);
    gl.uniform1f(U.sceneA, SCENE_INDEX[curSceneA]);
    gl.uniform1f(U.sceneB, SCENE_INDEX[curSceneB]);
    gl.uniform1f(U.sceneMix, sceneBlend);
    gl.uniform3fv(U.colA, palette.primary);
    gl.uniform3fv(U.colB, palette.secondary);
    gl.uniform3fv(U.colDeep, palette.deep);
    gl.uniform3fv(U.colU, palette.uniqueAccent);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  } else {
    drawFallback2d(safe.energy, safe.kickMotion, safe.uniqueAura);
  }

  tickUi(clock, span.label, span.isUnique, safe.flashesInLastSec, safe.kickMotion, curSceneB);
}

// ───────────────────────── Broadcast HUD & Android Smart TV Controls ─────────────────────────
const ui = document.getElementById('ui')!;
const styleOptions = [
  `<option value="live">📡 Live 8.3 (${currentSet.title})</option>`,
  ...PULSE_STYLES.map((s) => `<option value="${s.id}">${s.name} (${s.bpm[0]}–${s.bpm[1]})</option>`),
].join('');

const sceneOptions = [
  `<option value="auto">Scene: Auto</option>`,
  ...(Object.keys(SCENE_LABELS) as PulseSceneId[]).map((id) => `<option value="${id}">${SCENE_LABELS[id]}</option>`),
].join('');

const tierOptions = [
  `<option value="auto">DSP: Auto (${AUDIO_TIER_SPECS[budget.tier].label})</option>`,
  `<option value="tv-fast">DSP: TV Native</option>`,
  `<option value="tv-hybrid">DSP: Chora WASM</option>`,
  `<option value="studio">DSP: Studio Master</option>`,
].join('');

ui.innerHTML = `
  <div class="bug"><span class="ch">8.3</span><span class="nm">PULSE</span></div>
  <div class="live" id="liveBadge"><i></i><span id="liveText">LIVE · made on this screen</span></div>

  <div class="hour" id="hour"></div>

  <div class="unique-notice" id="uniqueNotice">
    <div class="un-open" id="unOpen">Only on this screen.</div>
    <div class="un-sub" id="unSub">Made for you, once</div>
  </div>

  <div class="caption" id="cap"><b id="capWho"></b><span id="capText"></span></div>
  <div class="upnext" id="upnext"></div>

  <div class="lower">
    <div class="np-head">
      <div>
        <div class="np-k" id="npKind">NOW PLAYING · PROCEDURAL CHORA ENGINE</div>
        <div class="np-t" id="title"></div>
      </div>
      <div class="np-prog" id="progLabel"></div>
    </div>
    <div class="np-c" id="credits"></div>
    <div class="bar" id="bar"></div>
    <div class="dev" id="dev"></div>
  </div>

  <div class="ctl" id="ctlDock" role="toolbar" aria-label="Pulse 8.3 controls">
    <button id="play" class="primary">▶ Play</button>
    <select id="styleSel" aria-label="Style or Live Schedule">${styleOptions}</select>
    <button id="dropBtn" title="Jump 4 bars before the drop (D)">⚡ Drop</button>
    <button id="uniqueBtn" class="unique-btn" title="Unrepeatable Listener-Unique section (U)">✨ Only Yours</button>
    <button id="nextBtn" title="Beatmatch & tempo-sync blend into next track (N)">🎛 Mix Next</button>
    <select id="tierSel" aria-label="Audio DSP Tier">${tierOptions}</select>
    <select id="sceneSel" aria-label="Visual Scene">${sceneOptions}</select>
    <button id="calmBtn" title="Toggle WCAG calm visuals mode">Calm</button>
    <button id="midiBtn" title="Export multi-track Standard MIDI (.mid)">🎹 .MID</button>
    <button id="choraBtn" title="Export editable Chora GrooveDoc (.chora.json)">🎛 Chora</button>
  </div>

  <div class="status" id="status"></div>
`;

const $ = (id: string) => document.getElementById(id)!;
const styleSel = $('styleSel') as HTMLSelectElement;
const sceneSel = $('sceneSel') as HTMLSelectElement;
const tierSel = $('tierSel') as HTMLSelectElement;
styleSel.value = mode;
sceneSel.value = sceneOverride;
tierSel.value = URL_TIER ?? 'auto';

function syncTierSelect() {
  const autoOpt = tierSel.options[0];
  if (autoOpt) autoOpt.text = `DSP: Auto (${AUDIO_TIER_SPECS[budget.tier].label})`;
}

let idleTimer = 0;
function wakeDock() {
  document.body.classList.remove('dock-idle');
  clearTimeout(idleTimer);
  if (playing) {
    idleTimer = window.setTimeout(() => {
      if (playing && document.activeElement?.tagName !== 'SELECT') {
        document.body.classList.add('dock-idle');
      }
    }, 9000);
  }
}
addEventListener('pointermove', wakeDock, { passive: true });
addEventListener('pointerdown', wakeDock, { passive: true });

$('play').onclick = () => (playing ? pause() : void play());
$('dropBtn').onclick = () => {
  const dropIdx = track.sections.findIndex((s) => s.section === 'drop');
  if (dropIdx >= 0) jumpToSection(dropIdx, 4);
};
$('uniqueBtn').onclick = () => triggerPersonalMoment();
$('nextBtn').onclick = () => mixIntoPlanLive(nextPlan);

styleSel.onchange = () => {
  wakeDock();
  mode = styleSel.value as Mode;
  let target: TrackPlan;
  if (mode === 'live') {
    const pos = positionAt(Date.now());
    currentSet = pos.set;
    target = pos.track;
  } else {
    target = makeStandalonePlan({ seed: ((Date.now() ^ (Math.random() * 0xffffff)) >>> 0), styleId: mode });
  }
  // Switch immediately to the chosen genre so auditing styles feels instant (Next & auto-end still beatmatch!)
  loadNewTrackImmediate(target, true);
};

tierSel.onchange = () => {
  wakeDock();
  const v = tierSel.value as PulseAudioTier | 'auto';
  budget.setManualTier(v, provisionalAudioTier(DEVICE_ENV));
  applyBodyDeviceClasses();
  syncTierSelect();
  resize();
  printed.clear();
  clearQueuedBackgroundJobs();
  setStatus(`Switched DSP → ${budget.spec.label}`);
  setTimeout(() => setStatus(''), 1800);
  if (playing && ctx) void seek(Math.floor(Math.max(0, currentVisualClock().beat) / 4) * 4);
};

sceneSel.onchange = () => {
  wakeDock();
  sceneOverride = sceneSel.value as 'auto' | PulseSceneId;
};

$('calmBtn').onclick = () => {
  wakeDock();
  calmVisuals = !calmVisuals;
  governor.setCalm(calmVisuals);
  $('calmBtn').classList.toggle('active-toggle', calmVisuals);
};
$('calmBtn').classList.toggle('active-toggle', calmVisuals);

$('midiBtn').onclick = () => {
  wakeDock();
  const bytes = exportPulseTrackMidi(track);
  downloadMidi(bytes, `${track.title} - ${track.style.name} ${Math.round(track.bpm)}bpm`);
  setStatus('Exported multi-track MIDI (.mid) from Plajah GrooveDoc!');
  setTimeout(() => setStatus(''), 2200);
};

$('choraBtn').onclick = () => {
  wakeDock();
  const json = serializePulseGrooveDoc(track);
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${track.title.replace(/[^a-zA-Z0-9._ -]/g, '')}.chora.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  setStatus('Exported editable Chora GrooveDoc (.chora.json)!');
  setTimeout(() => setStatus(''), 2200);
};

const dockFocusable = () =>
  Array.from($('ctlDock').querySelectorAll<HTMLElement>('button, select'));

addEventListener('keydown', (e) => {
  wakeDock();
  const inSelect = e.target instanceof HTMLSelectElement;

  if (e.key === 'MediaPlayPause' || (e.code === 'Space' && !inSelect)) {
    e.preventDefault();
    $('play').click();
  } else if (e.key === 'MediaPlay') {
    if (!playing) void play();
  } else if (e.key === 'MediaPause') {
    if (playing) pause();
  } else if (e.key === 'MediaTrackNext' || e.key === 'ChannelUp' || e.key === 'PageUp' || ((e.key === 'n' || e.key === 'N') && !inSelect)) {
    e.preventDefault();
    $('nextBtn').click();
  } else if (e.key === 'ColorF0Red' || ((e.key === 'd' || e.key === 'D') && !inSelect)) {
    $('dropBtn').click();
  } else if (e.key === 'ColorF1Green' || ((e.key === 'u' || e.key === 'U') && !inSelect)) {
    $('uniqueBtn').click();
  } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !inSelect) {
    e.preventDefault();
    const els = dockFocusable();
    const curIdx = els.indexOf(document.activeElement as HTMLElement);
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + els.length) % els.length;
    els[nextIdx]?.focus();
  }
});

$('play').focus();

function setStatus(s: string) {
  $('status').textContent = s;
  $('status').style.opacity = s ? '1' : '0';
}

function renderPlayBtn() {
  $('play').textContent = playing ? '❚❚ Pause' : '▶ Play';
}

function buildStaticUi() {
  const npKind = track.isVyraSet
    ? 'VYRA: LIGHTS ON · GENERATIVE MAINSTAGE SET'
    : `NOW PLAYING · ${track.style.name.toUpperCase()} · PROCEDURAL CHORA ENGINE`;
  $('npKind').textContent = npKind;
  $('title').textContent = `${track.title} — ${track.keyName} · ${Math.round(track.bpm)} BPM`;
  $('progLabel').textContent = `${track.progression.name} (${track.progression.romanDisplay})`;
  $('credits').textContent = track.creditsLine;

  $('bar').innerHTML =
    track.sections
      .map(
        (s, i) =>
          `<div class="seg s-${s.section}" data-i="${i}" style="flex:${s.bars}"><span>${s.isUnique ? '✨ ' : ''}${s.label}</span></div>`,
      )
      .join('') + '<div class="head" id="head"></div>';
  $('bar')
    .querySelectorAll<HTMLElement>('.seg')
    .forEach((el) => {
      el.onclick = () => jumpToSection(Number(el.dataset.i), 0);
    });

  const nextStyle = PULSE_STYLES.find((s) => s.id === nextPlan.styleId);
  const previewMix = planDjTransition(track.bpm, nextPlan.bpm, PHRASE_BEATS);
  $('upnext').innerHTML = `
    <div class="k">UP NEXT · ${previewMix.label}</div>
    <div><strong>${nextStyle?.name ?? nextPlan.styleId}</strong></div>
    <div class="s">${formatTrackKeyBpm(nextPlan)}</div>
  `;

  $('hour').innerHTML = `
    <div class="k">CHANNEL 8.3 · ${mode === 'live' ? 'LIVE DAYPART' : 'PRIVATE FORK'}</div>
    <div class="prog-title">
      <span>${mode === 'live' ? currentSet.title : track.style.name}</span>
      <span class="prog-badge" id="bpmBadge">${track.camelot.code} · ${Math.round(track.bpm)}</span>
    </div>
    <div class="mix">
      <span style="flex:4" class="real">40% real · Chora + Audius</span>
      <span style="flex:6" class="gen">60% procedural</span>
    </div>
    <div class="s">${currentSet.daypart.hosts}</div>
    <div class="imprint-row">
      <span>✨ Device ${IMPRINT.badge}</span>
      <span>${track.uniqueMoment ? track.uniqueMoment.soloist.credit : IMPRINT.signatureVoice.credit}</span>
    </div>
  `;

  if (track.uniqueMoment) {
    $('unOpen').textContent = track.uniqueMoment.openLine;
    $('unSub').textContent = track.uniqueMoment.subLine;
  }
}

let lastCapIdx = -1;
function tickUi(
  clock: ReturnType<typeof currentVisualClock>,
  secLabel: string,
  inUnique: boolean,
  flashesPerSec: number,
  kickMotion: number,
  activeScene: PulseSceneId,
) {
  const cur = clock.beat;
  const head = document.getElementById('head');
  if (head) head.style.left = `${Math.min(100, (cur / 4 / Math.max(1, track.bars)) * 100)}%`;

  // Live synced BPM display (smoothly glides during tempo-synced DJ blends!)
  const bpmBadge = document.getElementById('bpmBadge');
  if (bpmBadge) {
    bpmBadge.textContent = clock.inMix
      ? `SYNC ${clock.liveBpm.toFixed(1)} BPM`
      : `${track.camelot.code} · ${Math.round(track.bpm)}`;
  }

  $('liveBadge').classList.toggle('unique', inUnique && !clock.inMix);
  $('liveBadge').classList.toggle('mixing', clock.inMix || clock.mixArmed);
  if (clock.inMix && activeMix) {
    const pct = Math.round(clock.mixProgress * 100);
    const swapTag = clock.bassSwapped ? 'BASS SWAPPED' : 'LOCKING PHASE';
    $('liveText').textContent = `${activeMix.plan.label} · ${swapTag} (${pct}%)`;
  } else if (clock.mixArmed && activeMix) {
    const barsToGo = Math.max(0, Math.ceil((activeMix.mixStartBeatA - cur) / 4));
    $('liveText').textContent = `MIX ARMED IN ${barsToGo} BARS · ${activeMix.incomingTrack.style.name.toUpperCase()}`;
  } else if (inUnique) {
    $('liveText').textContent = 'ONLY ON THIS SCREEN · returning on drop';
  } else {
    $('liveText').textContent = mode === 'live'
      ? `LIVE · ${currentSet.title}`
      : `PRIVATE DECK · ${track.style.name}`;
  }
  $('uniqueNotice').classList.toggle('on', inUnique && playing && !clock.inMix);

  const cap = track.captions.find((c) => cur >= c.beat && cur < c.beat + c.len);
  const idx = cap ? track.captions.indexOf(cap) : -1;
  if (idx !== lastCapIdx) {
    lastCapIdx = idx;
    $('cap').classList.toggle('on', Boolean(cap));
    $('cap').classList.toggle('vyra', cap?.kind === 'vyra');
    $('cap').classList.toggle('unique-cap', cap?.kind === 'unique');
    if (cap) {
      $('capWho').textContent = cap.who;
      $('capText').textContent = cap.text;
    }
  }

  $('upnext').classList.toggle('on', clock.inMix || clock.mixArmed || cur > (track.bars - 10) * 4);

  const mixTag = clock.inMix && activeMix
    ? `DECK A+B SYNC ${clock.liveBpm.toFixed(1)} BPM`
    : clock.mixArmed
      ? 'DECK B CUED'
      : `DECK ${mixer?.activeDeck ?? 'A'}`;
  const fxTag = lastStats?.fxUsed?.length ? ` · FX:${lastStats.fxUsed.slice(0, 5).join(',')}` : '';
  const engTag = track.mixEngineer ? ` · ${track.mixEngineer.moniker}` : '';
  const dspInfo = lastStats
    ? `${AUDIO_TIER_SPECS[lastStats.tier].label}${engTag} · ${lastStats.enginesUsed.join('+')}${fxTag} · RMS ${lastStats.rmsDb} / Peak ${lastStats.peakDb} dBFS · ${(lastStats.ms / 1000).toFixed(2)}s/${lastStats.audioSec.toFixed(1)}s`
    : `${budget.spec.label}${engTag} · ready`;
  $('dev').textContent =
    `bar ${Math.floor(cur / 4) + 1}/${track.bars} · ${secLabel} · ${mixTag} · ${SCENE_LABELS[activeScene]} · flash ${flashesPerSec}/s (≤3) · late ${latePhrases} · ${dspInfo} · kick ${(kickMotion * 100).toFixed(0)}%`;
}

refreshTrackVisuals();
buildStaticUi();
renderPlayBtn();
requestAnimationFrame(frame);

(window as unknown as { pulse: unknown }).pulse = {
  get track() { return track; },
  get nextTrackPlan() { return nextPlan; },
  get activeMix() { return activeMix; },
  get set() { return currentSet; },
  get imprint() { return IMPRINT; },
  get budget() { return budget; },
  get mixer() { return mixer; },
  get ctx() { return ctx; },
  get stats() { return lastStats; },
  get latePhrases() { return latePhrases; },
  printed,
  play,
  pause,
  jumpToSection,
  triggerPersonalMoment,
  mixNext: () => mixIntoPlanLive(nextPlan),
  setStyle: (id: Mode) => { styleSel.value = id; styleSel.onchange?.(new Event('change')); },
  setTier: (t: PulseAudioTier | 'auto') => { tierSel.value = t; tierSel.onchange?.(new Event('change')); },
  exportMidi: () => exportPulseTrackMidi(track),
  exportGroove: () => serializePulseGrooveDoc(track),
};

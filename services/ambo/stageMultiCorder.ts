// services/ambo/stageMultiCorder.ts
// Stage Record Mode & MultiCorder Engine.
//
// Capabilities:
//   1. Secondary Record Bus ('ambo:record-bus') published onto Plajah's Virtual Video Bus
//      so the built-in switcher (`services/mediaEngine/engine.ts`) sees it directly.
//   2. True MultiCorder: records simultaneously on ONE shared master clock (`sessionEpochMs`):
//        · Stage Secondary Bus / Program Mix Feed (Stage assets + slides + scripture + mixed audio)
//        · Per-Output Mix Feeds for EVERY armed Stage output (PROGRAM, KEY, STAGE, AUX, STREAM, etc.)
//        · Clean Feeds for any incoming live video (raw live camera/NDI/OMT/SRT video WITHOUT
//          Stage overlays, alongside the Mix Feed WITH Stage assets composited!)
//        · Tied Built-In Switcher ISO Recorder Device (`MediaEngine.startIsoRecording` + BroadcastChannel)
//        · Authorized Live Stream Feeds (User Account, Reello, Plajah TV — strictly gated by
//          `canRecordLiveFeed`!)
//   3. Automatic Timecoded Transcription whenever incoming audio is present (Stage Program Audio,
//      incoming mic/line interface, or live stream audio), locked to `sessionEpochMs` and saved
//      alongside an isolated master audio recording.
//   4. Crash-safe durable persistence via `services/localRecordingStore.ts` + session history in IDB.

import { get as idbGet, set as idbSet } from 'idb-keyval';
import { getProgramBusCanvas, getProgramBusStream } from './programBus';
import { publishAppOutput, unpublishAppOutput, getAppOutputStream } from '../mediaEngine/bridge';
import { amboAudio } from './amboAudioEngine';
import { LayerRenderer } from './layerRenderer';
import { stackForOutput, type AmboOutput } from './outputRouter';
import type { LiveStack } from './showModel';
import { subscribeLiveFrames, isNativeLiveInput } from './liveInputs';
import { startSpeechTranscription, type TranscriberHandle } from './liveTranscriber';
import { ProgramRecorder } from '../mediaEngine/programRecorder';
import {
  startLocalRecording,
  assembleLocalRecording,
  type LiveRecordingSink,
} from '../localRecordingStore';
import {
  getActiveMediaEngine,
  broadcastIsoControl,
  type IsoSessionSummary,
} from '../mediaEngine/engine';
import {
  canRecordLiveFeed,
  openAuthorizedLiveFeedStream,
  type LiveFeedDescriptor,
  type LiveFeedRecordActor,
  type CapturedLiveFeedHandle,
} from '../productionWorkflow/liveFeedPermissions';
import type { TranscriptDocument, TranscriptSegment } from '../transcriptGraphics/types';

export type MultiCorderTrackKind =
  | 'secondary-bus-mix'
  | 'output-mix'
  | 'clean-feed'
  | 'switcher-iso'
  | 'live-stream'
  | 'audio-mix';

export interface MultiCorderTrackTarget {
  id: string;
  label: string;
  kind: MultiCorderTrackKind;
  outputId?: string;
  liveInputId?: string;
  liveFeed?: LiveFeedDescriptor;
  armed: boolean;
  alphaKey?: boolean;
}

export interface MultiCorderTrackRecord {
  id: string;
  label: string;
  kind: MultiCorderTrackKind;
  outputId?: string;
  liveInputId?: string;
  liveFeedId?: string;
  recordingId?: string;
  mime: string;
  bytes: number;
  durationSec: number;
  startedAt: number;
  active: boolean;
  error?: string;
  /** Held in memory for immediate Fabula handoff; also recoverable from `recordingId` in IDB. */
  blob?: Blob;
}

export interface StageMultiCorderSession {
  id: string;
  title: string;
  projectId?: string;
  startedAt: number;
  endedAt?: number;
  durationSec: number;
  tracks: MultiCorderTrackRecord[];
  transcript: TranscriptDocument | null;
  switcherIsoSession?: IsoSessionSummary | null;
  includedLiveFeeds: Array<{ feedId: string; title: string; origin: string; scope: string }>;
}

export interface StageMultiCorderState {
  active: boolean;
  sessionId: string | null;
  title: string;
  startedAt: number;
  durationSec: number;
  secondaryBusActive: boolean;
  tieSwitcherIso: boolean;
  autoTranscribe: boolean;
  transcribeAudioSource: 'program-mix' | 'mic' | 'device';
  transcribeDeviceId: string;
  transcriberStatus: string;
  liveHeard: string;
  tracks: MultiCorderTrackRecord[];
  transcriptSegments: TranscriptSegment[];
  lastSession: StageMultiCorderSession | null;
  recentSessions: StageMultiCorderSession[];
  error: string;
}

export interface StartStageRecordOptions {
  title: string;
  projectId?: string;
  targets: MultiCorderTrackTarget[];
  outputs: AmboOutput[];
  getLiveStack: () => LiveStack;
  tieSwitcherIso?: boolean;
  autoTranscribe?: boolean;
  transcribeAudioSource?: 'program-mix' | 'mic' | 'device';
  transcribeDeviceId?: string;
  actor?: LiveFeedRecordActor | null;
}

const SESSIONS_KEY = 'plajah:stageMultiCorder:sessions:v1';

interface ActiveTrackRunner {
  rec: ProgramRecorder;
  sink: LiveRecordingSink | null;
  cleanup: () => void;
  record: MultiCorderTrackRecord;
}

class StageMultiCorderController {
  private state: StageMultiCorderState = {
    active: false,
    sessionId: null,
    title: 'Stage Recording',
    startedAt: 0,
    durationSec: 0,
    secondaryBusActive: false,
    tieSwitcherIso: true,
    autoTranscribe: true,
    transcribeAudioSource: 'program-mix',
    transcribeDeviceId: '',
    transcriberStatus: 'Idle',
    liveHeard: '',
    tracks: [],
    transcriptSegments: [],
    lastSession: null,
    recentSessions: [],
    error: '',
  };

  private listeners = new Set<() => void>();
  private runners = new Map<string, ActiveTrackRunner>();
  private transcriber: TranscriberHandle | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private currentOpts: StartStageRecordOptions | null = null;
  private includedLiveFeedsMeta: StageMultiCorderSession['includedLiveFeeds'] = [];
  private secondaryCanvas: HTMLCanvasElement | null = null;
  private secondaryRaf = 0;

  constructor() {
    void this.loadRecentSessions();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getSnapshot = (): StageMultiCorderState => this.state;

  private commit(patch: Partial<StageMultiCorderState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => { try { fn(); } catch { /* */ } });
  }

  private async loadRecentSessions() {
    try {
      const saved = (await idbGet(SESSIONS_KEY)) as StageMultiCorderSession[] | undefined;
      if (Array.isArray(saved) && saved.length) {
        this.commit({ recentSessions: saved, lastSession: this.state.lastSession || saved[0] });
      }
    } catch { /* non-fatal */ }
  }

  private async persistSession(session: StageMultiCorderSession) {
    // Strip heavy blobs before writing metadata to IDB (raw bytes live in localRecordingStore by recordingId).
    const slim: StageMultiCorderSession = {
      ...session,
      tracks: session.tracks.map(({ blob: _b, ...rest }) => rest),
      switcherIsoSession: session.switcherIsoSession
        ? {
            ...session.switcherIsoSession,
            tracks: session.switcherIsoSession.tracks.map(({ blob: _b, ...rest }) => rest),
          }
        : null,
    };
    const next = [slim, ...this.state.recentSessions.filter((s) => s.id !== slim.id)].slice(0, 12);
    this.commit({ recentSessions: next, lastSession: session });
    try { await idbSet(SESSIONS_KEY, next); } catch { /* quota */ }
  }

  /**
   * Build the default list of MultiCorder recordable targets from Stage's outputs,
   * incoming live video inputs (Clean Feeds), and authorized Live Stream Feeds.
   */
  buildTargets(params: {
    outputs: AmboOutput[];
    liveVideoInputs?: Array<{ id: string; label: string }>;
    liveFeeds?: LiveFeedDescriptor[];
  }): MultiCorderTrackTarget[] {
    const targets: MultiCorderTrackTarget[] = [
      {
        id: 'stage:secondary-mix',
        label: 'Secondary Record Bus · Stage Mix Feed',
        kind: 'secondary-bus-mix',
        armed: true,
      },
    ];

    for (const out of params.outputs) {
      if (!out.enabled) continue;
      targets.push({
        id: `stage:out:${out.id}`,
        label: `Output · ${out.name} (${out.kind})`,
        kind: 'output-mix',
        outputId: out.id,
        alphaKey: out.kind === 'KEY' || !!out.alpha,
        armed: out.kind === 'PROGRAM' || out.kind === 'STREAM' || out.kind === 'KEY',
      });
    }

    for (const liveIn of params.liveVideoInputs || []) {
      targets.push({
        id: `stage:clean:${liveIn.id}`,
        label: `Clean Feed · ${liveIn.label} (Raw Video)`,
        kind: 'clean-feed',
        liveInputId: liveIn.id,
        armed: true,
      });
    }

    for (const feed of params.liveFeeds || []) {
      targets.push({
        id: `live:${feed.id}`,
        label: `Live Stream · ${feed.title}`,
        kind: 'live-stream',
        liveFeed: feed,
        armed: true,
      });
    }

    return targets;
  }

  /**
   * Publish Stage's dedicated Secondary Record Bus (`ambo:record-bus`) as an independent
   * canvas stream on the platform virtual bus (with mixed Stage audio attached) so both
   * Stage MultiCorder and the built-in Switcher ISO device can record it simultaneously.
   */
  private createSecondaryRecordBusStream(
    audioStream: MediaStream | null,
  ): { stream: MediaStream; stop: () => void } | null {
    const pgmCanvas = getProgramBusCanvas();
    if (!pgmCanvas || typeof document === 'undefined') {
      const existing = getProgramBusStream();
      if (!existing) return null;
      const tracks = [...existing.getVideoTracks(), ...(audioStream ? audioStream.getAudioTracks() : [])];
      const out = new MediaStream(tracks);
      publishAppOutput('ambo:record-bus', out, 'Stage Secondary Record Bus', 'ambo');
      return { stream: out, stop: () => unpublishAppOutput('ambo:record-bus') };
    }

    const c = document.createElement('canvas');
    c.width = Math.min(1920, pgmCanvas.width || 1920);
    c.height = Math.min(1080, pgmCanvas.height || 1080);
    const ctx = c.getContext('2d');
    if (!ctx || typeof (c as any).captureStream !== 'function') return null;
    this.secondaryCanvas = c;

    let alive = true;
    const pump = () => {
      if (!alive) return;
      const src = getProgramBusCanvas();
      if (src && src.width > 0 && src.height > 0) {
        if (c.width !== Math.min(1920, src.width) || c.height !== Math.min(1080, src.height)) {
          c.width = Math.min(1920, src.width);
          c.height = Math.min(1080, src.height);
        }
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(src, 0, 0, c.width, c.height);
      }
      this.secondaryRaf = requestAnimationFrame(pump);
    };
    pump();

    const videoStream = (c as any).captureStream(30) as MediaStream;
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...(audioStream ? audioStream.getAudioTracks() : []),
    ]);
    publishAppOutput('ambo:record-bus', combined, 'Stage Secondary Record Bus', 'ambo');

    return {
      stream: combined,
      stop: () => {
        alive = false;
        if (this.secondaryRaf) cancelAnimationFrame(this.secondaryRaf);
        this.secondaryRaf = 0;
        videoStream.getTracks().forEach((t) => t.stop());
        this.secondaryCanvas = null;
        unpublishAppOutput('ambo:record-bus');
      },
    };
  }

  /** Build an independent per-output bus canvas stream using Stage's LayerRenderer + stackForOutput. */
  private createOutputMixStream(
    output: AmboOutput,
    getLiveStack: () => LiveStack,
    audioStream: MediaStream | null,
  ): { stream: MediaStream; stop: () => void } | null {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = Math.min(1920, output.width || 1920);
    c.height = Math.min(1080, output.height || 1080);
    if (typeof (c as any).captureStream !== 'function') return null;

    const renderer = new LayerRenderer(c, { w: c.width, h: c.height });
    renderer.setOptions({ alpha: output.kind === 'KEY' || !!output.alpha, audioEnabled: false });
    renderer.setStack(stackForOutput(getLiveStack(), output));
    renderer.start();

    const syncInterval = setInterval(() => {
      try {
        renderer.setStack(stackForOutput(getLiveStack(), output));
      } catch { /* ignore */ }
    }, 150);

    const vs = (c as any).captureStream(30) as MediaStream;
    const includeAudio = output.kind !== 'KEY' && !!audioStream;
    const combined = new MediaStream([
      ...vs.getVideoTracks(),
      ...(includeAudio ? audioStream!.getAudioTracks() : []),
    ]);
    const busId = `ambo:out:${output.id}`;
    publishAppOutput(busId, combined, `Stage · ${output.name}`, 'ambo');

    return {
      stream: combined,
      stop: () => {
        clearInterval(syncInterval);
        renderer.dispose();
        vs.getTracks().forEach((t) => t.stop());
        unpublishAppOutput(busId);
      },
    };
  }

  /** Build a raw Clean Feed stream from an incoming live video source (no Stage overlays!). */
  private createCleanFeedStream(
    liveInputId: string,
    label: string,
  ): { stream: MediaStream; stop: () => void } | null {
    // 1. Check virtual bus first (e.g. switcher camera or webcam)
    const busStream = getAppOutputStream(liveInputId);
    if (busStream && busStream.active) {
      const cleanId = `ambo:clean:${liveInputId}`;
      publishAppOutput(cleanId, busStream, `Clean Feed · ${label}`, 'ambo');
      return { stream: busStream, stop: () => unpublishAppOutput(cleanId) };
    }

    // 2. Check Switcher engine live sources
    const eng = getActiveMediaEngine();
    const engSrc = eng?.getState().router.sources.find((s) => s.id === liveInputId);
    if (engSrc?.stream && engSrc.stream.active) {
      const cleanId = `ambo:clean:${liveInputId}`;
      publishAppOutput(cleanId, engSrc.stream, `Clean Feed · ${label}`, 'ambo');
      return { stream: engSrc.stream, stop: () => unpublishAppOutput(cleanId) };
    }

    // 3. Native NDI / OMT / SRT feed via `subscribeLiveFrames` (raw clean frames!)
    if (isNativeLiveInput(liveInputId) && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1080;
      const ctx = c.getContext('2d');
      if (!ctx || typeof (c as any).captureStream !== 'function') return null;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      const unsub = subscribeLiveFrames(liveInputId, 1920, (bmp) => {
        if (c.width !== bmp.width || c.height !== bmp.height) {
          c.width = bmp.width;
          c.height = bmp.height;
        }
        ctx.drawImage(bmp, 0, 0);
      });
      const vs = (c as any).captureStream(30) as MediaStream;
      const cleanId = `ambo:clean:${liveInputId}`;
      publishAppOutput(cleanId, vs, `Clean Feed · ${label}`, 'ambo');
      return {
        stream: vs,
        stop: () => {
          unsub();
          vs.getTracks().forEach((t) => t.stop());
          unpublishAppOutput(cleanId);
        },
      };
    }

    return null;
  }

  /**
   * Start Stage Record Mode & MultiCorder across all armed buses, outputs, clean feeds,
   * tied Switcher ISO devices, authorized Live Stream feeds, and auto-timecoded transcription.
   */
  async start(opts: StartStageRecordOptions): Promise<void> {
    if (this.state.active) return;
    this.currentOpts = opts;
    const startedAt = Date.now();
    const sessionId = `stage_rec_${startedAt.toString(36)}`;
    const tieSwitcherIso = opts.tieSwitcherIso !== false;
    const autoTranscribe = opts.autoTranscribe !== false;
    const transcribeSource = opts.transcribeAudioSource ?? 'program-mix';
    const transcribeDeviceId = opts.transcribeDeviceId ?? '';
    this.includedLiveFeedsMeta = [];
    this.runners.clear();

    // Build shared audio stream for Stage recordings (Stage program mix + optional mic/device)
    let mixedAudioStream: MediaStream | null = amboAudio.programStream();
    let micStream: MediaStream | null = null;
    if (transcribeSource === 'mic' || transcribeSource === 'device') {
      try {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: transcribeSource === 'device' && transcribeDeviceId
              ? { deviceId: { exact: transcribeDeviceId } }
              : true,
            video: false,
          });
          if (!mixedAudioStream) mixedAudioStream = micStream;
        }
      } catch { /* fall back to Stage program mix audio */ }
    }

    const armedTargets = opts.targets.filter((t) => t.armed);
    const records: MultiCorderTrackRecord[] = [];
    let secondaryBusActive = false;

    const launchTrack = async (
      id: string,
      label: string,
      kind: MultiCorderTrackKind,
      stream: MediaStream,
      cleanup: () => void,
      extra: Partial<MultiCorderTrackRecord> = {},
    ) => {
      try {
        const rec = new ProgramRecorder();
        let sink: LiveRecordingSink | null = null;
        try {
          sink = await startLocalRecording({ title: `${opts.title} · ${label}`, streamId: `stage:${sessionId}:${id}` });
        } catch { /* non-fatal */ }
        const record: MultiCorderTrackRecord = {
          id,
          label,
          kind,
          recordingId: sink?.id,
          mime: stream.getVideoTracks().length ? 'video/webm' : 'audio/webm',
          bytes: 0,
          durationSec: 0,
          startedAt,
          active: true,
          ...extra,
        };
        rec.start(stream, {
          timesliceMs: 1000,
          onData: (chunk) => {
            record.bytes += chunk.size;
            record.durationSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
            void sink?.write(chunk);
          },
        });
        this.runners.set(id, { rec, sink, cleanup, record });
        records.push(record);
      } catch (e: any) {
        cleanup();
        records.push({
          id,
          label,
          kind,
          mime: 'video/webm',
          bytes: 0,
          durationSec: 0,
          startedAt,
          active: false,
          error: e?.message || 'Recorder failed to start',
          ...extra,
        });
      }
    };

    for (const target of armedTargets) {
      if (target.kind === 'secondary-bus-mix') {
        const bus = this.createSecondaryRecordBusStream(mixedAudioStream);
        if (bus) {
          secondaryBusActive = true;
          await launchTrack(target.id, target.label, 'secondary-bus-mix', bus.stream, bus.stop);
        } else {
          records.push({
            id: target.id, label: target.label, kind: target.kind, mime: 'video/webm',
            bytes: 0, durationSec: 0, startedAt, active: false, error: 'Stage Program bus canvas not ready',
          });
        }
      } else if (target.kind === 'output-mix' && target.outputId) {
        const outDef = opts.outputs.find((o) => o.id === target.outputId);
        if (outDef) {
          const outStream = this.createOutputMixStream(outDef, opts.getLiveStack, mixedAudioStream);
          if (outStream) {
            await launchTrack(target.id, target.label, 'output-mix', outStream.stream, outStream.stop, {
              outputId: outDef.id,
            });
          }
        }
      } else if (target.kind === 'clean-feed' && target.liveInputId) {
        const clean = this.createCleanFeedStream(target.liveInputId, target.label);
        if (clean) {
          await launchTrack(target.id, target.label, 'clean-feed', clean.stream, clean.stop, {
            liveInputId: target.liveInputId,
          });
        } else {
          records.push({
            id: target.id, label: target.label, kind: 'clean-feed', liveInputId: target.liveInputId,
            mime: 'video/webm', bytes: 0, durationSec: 0, startedAt, active: false,
            error: 'Live video feed not currently connected',
          });
        }
      } else if (target.kind === 'live-stream' && target.liveFeed) {
        // STRICT PERMISSION CHECK BEFORE RECORDING ANY LIVE STREAM FEED!
        const verdict = canRecordLiveFeed(opts.actor, target.liveFeed);
        if (!verdict.allowed) {
          records.push({
            id: target.id, label: target.label, kind: 'live-stream', liveFeedId: target.liveFeed.id,
            mime: 'video/webm', bytes: 0, durationSec: 0, startedAt, active: false,
            error: verdict.reason,
          });
          continue;
        }
        try {
          const handle: CapturedLiveFeedHandle = await openAuthorizedLiveFeedStream(opts.actor!, target.liveFeed);
          this.includedLiveFeedsMeta.push({
            feedId: target.liveFeed.id,
            title: target.liveFeed.title,
            origin: target.liveFeed.origin,
            scope: verdict.scope,
          });
          await launchTrack(target.id, target.label, 'live-stream', handle.stream, handle.stop, {
            liveFeedId: target.liveFeed.id,
          });
        } catch (e: any) {
          records.push({
            id: target.id, label: target.label, kind: 'live-stream', liveFeedId: target.liveFeed.id,
            mime: 'video/webm', bytes: 0, durationSec: 0, startedAt, active: false,
            error: e?.message || 'Live stream capture unavailable',
          });
        }
      }
    }

    // Isolated Master Audio recording track whenever incoming audio exists
    const audioForRecording = micStream || mixedAudioStream;
    if (audioForRecording && audioForRecording.getAudioTracks().length > 0) {
      const audioOnly = new MediaStream(audioForRecording.getAudioTracks().map((t) => t.clone()));
      await launchTrack(
        'stage:audio-mix',
        micStream ? 'Master Audio · Live Input' : 'Master Audio · Stage Mix',
        'audio-mix',
        audioOnly,
        () => {
          audioOnly.getTracks().forEach((t) => t.stop());
          micStream?.getTracks().forEach((t) => t.stop());
        },
      );
    }

    // Tie to Built-In Switcher ISO Recorder Device
    if (tieSwitcherIso) {
      const eng = getActiveMediaEngine();
      if (eng && !eng.getState().outputs.iso.active) {
        void eng.startIsoRecording(undefined, { sessionId, epochMs: startedAt, includeProgram: true });
      }
      broadcastIsoControl({ type: 'START_ISO', sessionId, epochMs: startedAt, includeProgram: true });
    }

    // Automatic Timecoded Live Transcription whenever audio is coming in
    const transcriptSegments: TranscriptSegment[] = [];
    if (autoTranscribe) {
      const speechSource =
        transcribeSource === 'device' && transcribeDeviceId
          ? ({ kind: 'device', deviceId: transcribeDeviceId } as const)
          : transcribeSource === 'mic'
            ? ({ kind: 'mic' } as const)
            : audioForRecording && audioForRecording.getAudioTracks().length > 0
              ? ({ kind: 'stream', stream: audioForRecording } as const)
              : ({ kind: 'mic' } as const);

      let utterStartSec = 0;
      let utterActive = false;

      try {
        this.transcriber = await startSpeechTranscription(
          speechSource,
          {
            onWords: (text, isFinal) => {
              const clean = text.trim();
              if (!clean) return;
              const nowSec = Math.max(0, Math.round(((Date.now() - startedAt) / 1000) * 10) / 10);
              if (!utterActive) {
                utterStartSec = Math.max(0, Math.round((nowSec - 0.6) * 10) / 10);
                utterActive = true;
              }
              if (isFinal) {
                const seg: TranscriptSegment = {
                  id: `live_seg_${transcriptSegments.length + 1}`,
                  startSec: utterStartSec,
                  endSec: Math.max(utterStartSec + 0.5, nowSec),
                  text: clean,
                };
                transcriptSegments.push(seg);
                utterActive = false;
                this.commit({
                  transcriptSegments: [...transcriptSegments],
                  liveHeard: clean,
                });
              } else {
                this.commit({ liveHeard: clean });
              }
            },
            onStatus: (s) => this.commit({ transcriberStatus: s }),
            onError: (e) => this.commit({ transcriberStatus: `Audio transcription note: ${e}` }),
          },
          'speech',
        );
      } catch (e: any) {
        this.commit({ transcriberStatus: e?.message || 'Live audio transcription standby' });
      }
    }

    this.commit({
      active: true,
      sessionId,
      title: opts.title,
      startedAt,
      durationSec: 0,
      secondaryBusActive,
      tieSwitcherIso,
      autoTranscribe,
      transcribeAudioSource: transcribeSource,
      transcribeDeviceId,
      tracks: records,
      transcriptSegments,
      error: records.some((r) => r.active) ? '' : 'No armed tracks produced active media.',
    });

    this.tickTimer = setInterval(() => {
      if (!this.state.active) return;
      const elapsed = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      const updated = this.state.tracks.map((t) => {
        const runner = this.runners.get(t.id);
        return runner ? { ...runner.record, durationSec: elapsed } : t;
      });
      this.commit({ durationSec: elapsed, tracks: updated });
    }, 1000);
  }

  /** Stop Stage Record Mode, finalize all MultiCorder tracks + Switcher ISOs + Timecoded Transcript. */
  async stop(): Promise<StageMultiCorderSession | null> {
    if (!this.state.active) return null;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }

    const startedAt = this.state.startedAt;
    const sessionId = this.state.sessionId || `stage_rec_${startedAt.toString(36)}`;
    const title = this.state.title;

    // Stop live transcription cleanly
    try { this.transcriber?.stop(); } catch { /* ignore */ }
    this.transcriber = null;

    // Stop all Stage MultiCorder tracks in parallel
    const finishedTracks: MultiCorderTrackRecord[] = [];
    await Promise.all(
      [...this.runners.values()].map(async ({ rec, sink, cleanup, record }) => {
        const dur = rec.durationSec || Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const blob = await rec.stop().catch(() => null);
        await sink?.close(false).catch(() => {});
        try { cleanup(); } catch { /* ignore */ }
        finishedTracks.push({
          ...record,
          active: false,
          durationSec: dur,
          bytes: blob?.size ?? record.bytes,
          blob: blob ?? undefined,
        });
      }),
    );
    this.runners.clear();

    // Stop tied Built-In Switcher ISO Recorder
    let switcherIsoSession: IsoSessionSummary | null = null;
    if (this.state.tieSwitcherIso) {
      const eng = getActiveMediaEngine();
      if (eng && eng.getState().outputs.iso.active) {
        switcherIsoSession = await eng.stopIsoRecording().catch(() => null);
      }
      broadcastIsoControl({ type: 'STOP_ISO', sessionId, epochMs: startedAt });
    }

    const endedAt = Date.now();
    const durationSec = Math.max(1, Math.round((endedAt - startedAt) / 1000));
    const segments = [...this.state.transcriptSegments];
    const transcript: TranscriptDocument | null = segments.length
      ? {
          sourceName: `${title} (Stage Live Recording)`,
          sourceKind: 'video',
          durationSec,
          engine: this.state.transcriberStatus || 'Stage Live Auto-Transcribe',
          segments,
          fullText: segments.map((s) => s.text).join(' ').trim(),
        }
      : null;

    const session: StageMultiCorderSession = {
      id: sessionId,
      title,
      projectId: this.currentOpts?.projectId,
      startedAt,
      endedAt,
      durationSec,
      tracks: finishedTracks,
      transcript,
      switcherIsoSession,
      includedLiveFeeds: [...this.includedLiveFeedsMeta],
    };

    this.commit({
      active: false,
      sessionId: null,
      secondaryBusActive: false,
      transcriberStatus: segments.length ? `Saved ${segments.length} timecoded cues` : 'Idle',
      tracks: finishedTracks,
      lastSession: session,
    });

    await this.persistSession(session);
    return session;
  }

  /** Re-hydrate blobs for a persisted session from IndexedDB (`localRecordingStore`). */
  async hydrateSessionBlobs(session: StageMultiCorderSession): Promise<StageMultiCorderSession> {
    const tracks = await Promise.all(
      session.tracks.map(async (t) => {
        if (t.blob && t.blob.size > 0) return t;
        if (!t.recordingId) return t;
        const blob = await assembleLocalRecording(t.recordingId).catch(() => null);
        return blob ? { ...t, blob, bytes: blob.size } : t;
      }),
    );
    const isoTracks = session.switcherIsoSession
      ? await Promise.all(
          session.switcherIsoSession.tracks.map(async (t) => {
            if (t.blob && t.blob.size > 0) return t;
            if (!t.recordingId) return t;
            const blob = await assembleLocalRecording(t.recordingId).catch(() => null);
            return blob ? { ...t, blob, bytes: blob.size } : t;
          }),
        )
      : undefined;
    return {
      ...session,
      tracks,
      switcherIsoSession: session.switcherIsoSession && isoTracks
        ? { ...session.switcherIsoSession, tracks: isoTracks }
        : session.switcherIsoSession,
    };
  }
}

export const stageMultiCorder = new StageMultiCorderController();

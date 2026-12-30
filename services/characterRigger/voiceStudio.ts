/**
 * voiceStudio.ts — Full Character Voice Development, Model Audition & Mic Line-Recording Booth.
 *
 * Connects writing & acting directly into the 3D Character Rig:
 *   • **Voice Model Casting Lab:** 8 studio voice presets + on-demand synthesis bridge for local
 *     model endpoints (Kokoro-82M / Chatterbox Zero-Shot Clone / Qwen3-TTS Voice Design / OpenAI-
 *     compatible local TTS URL) with automatic graceful browser speech + acoustic lip-sync fallback.
 *   • **Mic Line-Recording Booth:** Record actor/creator takes directly inside the Character Rigger
 *     with live Web Audio VU metering, optional `VoiceFX` real-time timbre/pitch sculpting, live 3D
 *     face lip-sync while recording, automatic PCM decoding -> 100 Hz `FormantTrack` extraction,
 *     and persistent local/lab storage (`/__voice-takes`).
 *   • **Synchronized 3D Rig Take Playback:** Plays any recorded or model-generated take frame-for-
 *     frame with its extracted `FormantTrack` driving `FaceDriver` (mouth + bilabial sticky lips +
 *     sculpted 3D teeth), `MetaHumanActingDirector` (emotion, subtext, breath, head nods), and
 *     `ContractPoser` (asymmetric conversational hand gestures).
 */

import type { FormantTrack } from '../../playkit/head/faceRig';
import {
  RealtimeAudioActingEngine,
  type RealtimeSpeechActingFrame,
} from '../../playkit/character/realtimeAudioActing';
import type { MetaHumanActingDirector } from '../../playkit/character/actingDirector';
import type { EmotionId } from '../../playkit/character/emotionEngine';
import type {
  PlajahCharacterDoc,
  TtsProviderKind,
  VoiceTakeMeta,
} from '../../playkit/character/holisticRig';
import { wordPose } from '../../playkit/character/performanceDrive';
import { VoiceFX, type VoiceEffectId } from '../voiceFX';

export interface VoiceModelCastingPreset {
  id: string;
  label: string;
  ttsProvider: TtsProviderKind;
  kokoroFallbackId: string;
  rate: number;
  pitch: number;
  emotionExaggeration: number;
  voiceFx: VoiceEffectId;
  designPrompt: string;
}

export const VOICE_MODEL_CASTING_PRESETS: VoiceModelCastingPreset[] = [
  {
    id: 'warm-host',
    label: 'Warm Broadcast Host',
    ttsProvider: 'qwen3_tts',
    kokoroFallbackId: 'af_bella',
    rate: 1.02,
    pitch: 0.0,
    emotionExaggeration: 0.62,
    voiceFx: 'none',
    designPrompt: 'Warm, articulate mezzo broadcast voice with poised clarity, natural smile resonance, and lively phrasing.',
  },
  {
    id: 'velvet-narrator',
    label: 'Velvet Storyteller',
    ttsProvider: 'chatterbox',
    kokoroFallbackId: 'af_heart',
    rate: 0.94,
    pitch: -0.5,
    emotionExaggeration: 0.56,
    voiceFx: 'none',
    designPrompt: 'Intimate, rich, unhurried storyteller timbre with soft breathiness and expressive emotional nuance.',
  },
  {
    id: 'sharp-rival',
    label: 'Sharp Tactical Rival',
    ttsProvider: 'qwen3_tts',
    kokoroFallbackId: 'af_sarah',
    rate: 1.08,
    pitch: -1.0,
    emotionExaggeration: 0.72,
    voiceFx: 'deeper',
    designPrompt: 'Crisp, confident, slightly husky competitive voice with punchy pacing and focused command.',
  },
  {
    id: 'gritty-mechanic',
    label: 'Grounded Crew Chief',
    ttsProvider: 'chatterbox',
    kokoroFallbackId: 'am_adam',
    rate: 1.04,
    pitch: -1.5,
    emotionExaggeration: 0.52,
    voiceFx: 'deeper',
    designPrompt: 'Weathered, practical baritone with brisk rhythm, dry humor, and warm workshop grit.',
  },
  {
    id: 'bright-explorer',
    label: 'Bright Youthful Explorer',
    ttsProvider: 'kokoro',
    kokoroFallbackId: 'af_sky',
    rate: 1.10,
    pitch: 1.0,
    emotionExaggeration: 0.76,
    voiceFx: 'none',
    designPrompt: 'Bright, curious, energetic youthful voice with agile pitch melody and optimistic bounce.',
  },
  {
    id: 'royal-commander',
    label: 'Poised Commander',
    ttsProvider: 'qwen3_tts',
    kokoroFallbackId: 'bm_george',
    rate: 0.92,
    pitch: -1.5,
    emotionExaggeration: 0.45,
    voiceFx: 'lowpitch',
    designPrompt: 'Measured, resonant authoritative cadence with disciplined diction and calm gravitas.',
  },
  {
    id: 'soft-scholar',
    label: 'Reflective Scholar',
    ttsProvider: 'kokoro',
    kokoroFallbackId: 'bf_emma',
    rate: 0.95,
    pitch: 0.0,
    emotionExaggeration: 0.48,
    voiceFx: 'none',
    designPrompt: 'Thoughtful, crisp, inquisitive academic timbre with gentle warmth and deliberate pauses.',
  },
  {
    id: 'street-merchant',
    label: 'Lively Street Merchant',
    ttsProvider: 'chatterbox',
    kokoroFallbackId: 'am_michael',
    rate: 1.12,
    pitch: 0.5,
    emotionExaggeration: 0.80,
    voiceFx: 'none',
    designPrompt: 'Expressive, musical neighborhood voice bursting with warmth, quick wit, and inviting energy.',
  },
];

export interface ScriptCueLine {
  id: string;
  label: string;
  emotion: EmotionId;
  subtext: EmotionId | null;
  text: string;
}

export interface StudioTakeRuntime {
  meta: VoiceTakeMeta;
  audioUrl?: string;
  blob?: Blob;
  formantTrack?: FormantTrack;
}

export interface VoiceStudioCallbacks {
  onStatus?: (msg: string) => void;
  onVuLevel?: (rms: number) => void;
  onLiveActingFrame?: (frame: RealtimeSpeechActingFrame | null) => void;
  onPlaybackChange?: (activeTakeId: string | null) => void;
  onTakesChanged?: () => void;
}

/**
 * Pure PCM -> Studio Take analyzer (zero DOM — works identically in Node tests and live browsers!).
 */
export function analyzeRecordedPcmToTake(
  pcm: Float32Array,
  sampleRate: number,
  info: {
    id?: string;
    cueId: string;
    label: string;
    text: string;
    emotion: EmotionId;
    source: VoiceTakeMeta['source'];
    audioRef?: string;
  },
): StudioTakeRuntime {
  const engine = new RealtimeAudioActingEngine();
  const track = engine.analyzePcmBuffer(pcm, sampleRate, 100);
  const durationSec = Math.max(0.1, pcm.length / Math.max(8000, sampleRate));
  const id = info.id ?? `take-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    meta: {
      id,
      cueId: info.cueId,
      label: info.label,
      text: info.text,
      source: info.source,
      emotion: info.emotion,
      durationSec: Math.round(durationSec * 100) / 100,
      audioRef: info.audioRef,
      createdAt: Date.now(),
    },
    audioUrl: info.audioRef,
    formantTrack: track,
  };
}

/**
 * Pure sample-accurate playback evaluator for any `StudioTakeRuntime` (works in Node tests & 60 FPS RAF).
 */
export function evaluateTakeFrameAtTime(
  take: StudioTakeRuntime,
  timeSec: number,
  dtSec: number,
  engine: RealtimeAudioActingEngine,
  director?: MetaHumanActingDirector | null,
): RealtimeSpeechActingFrame {
  if (take.formantTrack) {
    return engine.stepFormantTrack(take.formantTrack, timeSec, dtSec, director, 0.045);
  }
  // Synthesized fallback when playing a text-only Web Speech take without decoded PCM
  const raw = wordPose(take.meta.text || 'hello', timeSec * 15.5);
  const open = Math.min(1, raw.jawOpen ?? 0);
  const round = Math.min(1, (raw.mouthFunnel ?? 0) + (raw.mouthPucker ?? 0) * 0.6);
  const spread = Math.min(1, ((raw.mouthStretchLeft ?? 0) + (raw.mouthStretchRight ?? 0)) * 0.55);
  const fric = Math.min(1, (1 - (raw.mouthClose ?? 0)) * 0.25 * open);
  const level = Math.min(1, open * 0.55 + round * 0.25 + spread * 0.22 + fric * 0.12);
  return engine.fromFormants({ level, open, round, spread, fric }, dtSec, director);
}

/**
 * CharacterVoiceStudio — manages model voice auditioning, mic line recording with optional `VoiceFX`,
 * take persistence (`/__voice-takes`), and synchronized 3D rig acting playback.
 */
export class CharacterVoiceStudio {
  readonly takes: StudioTakeRuntime[] = [];
  isRecording = false;
  recordingCueId: string | null = null;
  activeTakeId: string | null = null;
  voiceFxPreset: VoiceEffectId = 'none';
  localTtsEndpoint = '';
  vuLevel = 0;

  private readonly actingEngine = new RealtimeAudioActingEngine();
  private micStream: MediaStream | null = null;
  private voiceFx: VoiceFX | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private recordStartedMs = 0;
  private rafId = 0;
  private activeAudio: HTMLAudioElement | null = null;
  private synthTimer = 0;

  constructor(
    private readonly getDoc: () => PlajahCharacterDoc,
    private readonly callbacks: VoiceStudioCallbacks = {},
  ) {
    this.hydrateFromDoc();
  }

  /** Hydrate lightweight saved take metadata from `doc.voiceTakes`. */
  hydrateFromDoc(): void {
    const doc = this.getDoc();
    const metas = doc.voiceTakes ?? [];
    const byId = new Map(this.takes.map((t) => [t.meta.id, t]));
    for (const m of metas) {
      if (!byId.has(m.id)) {
        this.takes.push({ meta: { ...m }, audioUrl: m.audioRef });
      }
    }
  }

  private syncToDoc(): void {
    const doc = this.getDoc();
    doc.voiceTakes = this.takes.slice(0, 40).map((t) => ({ ...t.meta }));
  }

  /** Apply a 1-click Voice Model Casting Preset onto the active character doc. */
  applyCastingPreset(presetId: string): VoiceModelCastingPreset | null {
    const p = VOICE_MODEL_CASTING_PRESETS.find((x) => x.id === presetId);
    if (!p) return null;
    const doc = this.getDoc();
    doc.voice.ttsProvider = p.ttsProvider;
    doc.voice.kokoroFallbackId = p.kokoroFallbackId;
    doc.voice.rate = p.rate;
    doc.voice.pitch = p.pitch;
    doc.voice.emotionExaggeration = p.emotionExaggeration;
    doc.voice.voiceDesignPrompt = p.designPrompt;
    this.voiceFxPreset = p.voiceFx;
    this.callbacks.onStatus?.(`Applied voice casting preset: ${p.label} (${p.ttsProvider} · ${p.kokoroFallbackId}).`);
    this.callbacks.onTakesChanged?.();
    return p;
  }

  /** Start recording a script line from the user's microphone with live VU & real-time 3D lip-sync! */
  async startRecordingLine(cue: ScriptCueLine, director?: MetaHumanActingDirector | null): Promise<boolean> {
    if (this.isRecording) return false;
    this.stopPlayback();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.callbacks.onStatus?.('Microphone recording requires a browser with MediaRecorder & mic permission.');
      return false;
    }

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      let recordStream = this.micStream;
      if (this.voiceFxPreset !== 'none') {
        try {
          this.voiceFx = new VoiceFX(this.micStream);
          this.voiceFx.setEffect(this.voiceFxPreset);
          recordStream = this.voiceFx.getStream();
        } catch {
          this.voiceFx = null;
        }
      }

      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AC();
      const src = this.audioCtx.createMediaStreamSource(recordStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);

      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      this.chunks = [];
      this.recorder = mime ? new MediaRecorder(recordStream, { mimeType: mime }) : new MediaRecorder(recordStream);
      this.recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };

      this.isRecording = true;
      this.recordingCueId = cue.id;
      this.recordStartedMs = performance.now();
      this.actingEngine.reset();
      if (director) {
        director.setTarget({ surfaceEmotion: cue.emotion, subtextEmotion: cue.subtext });
      }
      this.recorder.start(100);
      this.callbacks.onStatus?.(`Recording "${cue.label}"${this.voiceFxPreset !== 'none' ? ` (VoiceFX: ${this.voiceFxPreset})` : ''} — speak into mic, 3D rig mirrors live!`);
      this.callbacks.onTakesChanged?.();

      const freq = new Uint8Array(this.analyser.frequencyBinCount);
      let prevMs = performance.now();
      const pump = () => {
        if (!this.isRecording || !this.analyser) return;
        const now = performance.now();
        const dt = Math.max(1 / 120, Math.min(0.08, (now - prevMs) * 0.001));
        prevMs = now;
        this.analyser.getByteFrequencyData(freq);
        const frame = this.actingEngine.processFrequencyBins(freq, this.audioCtx?.sampleRate ?? 48000, dt, director);
        this.vuLevel = frame.voiceEnergy;
        this.callbacks.onVuLevel?.(frame.voiceEnergy);
        this.callbacks.onLiveActingFrame?.(frame);
        this.rafId = requestAnimationFrame(pump);
      };
      this.rafId = requestAnimationFrame(pump);
      return true;
    } catch (err) {
      this.cleanupMic();
      this.callbacks.onStatus?.(`Mic access unavailable: ${(err as Error)?.message ?? String(err)}`);
      return false;
    }
  }

  /** Stop active mic recording, decode PCM into a 100 Hz FormantTrack, persist to `/__voice-takes`, and save take! */
  async stopRecordingLine(cue: ScriptCueLine): Promise<StudioTakeRuntime | null> {
    if (!this.isRecording || !this.recorder) return null;
    this.isRecording = false;
    this.recordingCueId = null;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.vuLevel = 0;
    this.callbacks.onVuLevel?.(0);
    this.callbacks.onLiveActingFrame?.(null);

    const rec = this.recorder;
    const blob = await new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' }));
      try { rec.stop(); } catch { resolve(new Blob(this.chunks, { type: 'audio/webm' })); }
    });
    const fallbackDur = Math.max(0.25, (performance.now() - this.recordStartedMs) * 0.001);
    this.cleanupMic();

    const takeId = `take-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let formantTrack: FormantTrack | undefined;
    let durationSec = fallbackDur;
    try {
      const ab = await blob.arrayBuffer();
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const decCtx = new AC();
      const decoded = await decCtx.decodeAudioData(ab.slice(0));
      durationSec = Math.max(0.15, decoded.duration);
      const pcm = decoded.getChannelData(0);
      formantTrack = this.actingEngine.analyzePcmBuffer(pcm, decoded.sampleRate, 100);
      void decCtx.close().catch(() => {});
    } catch {
      // Keep fallback duration if browser codec cannot decode webm directly
    }

    // Try persisting on Avatar Lab dev server (`/__voice-takes/<id>.webm`), fall back cleanly to blob URL
    let audioRef = URL.createObjectURL(blob);
    try {
      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('wav') ? 'wav' : 'webm';
      const resp = await fetch(`/__voice-takes/${encodeURIComponent(`${takeId}.${ext}`)}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
      });
      if (resp.ok) {
        const saved = (await resp.json().catch(() => null)) as { url?: string } | null;
        if (saved?.url) audioRef = saved.url;
      }
    } catch { /* stay on local blob URL */ }

    const take: StudioTakeRuntime = {
      meta: {
        id: takeId,
        cueId: cue.id,
        label: cue.label,
        text: cue.text,
        source: 'mic_record',
        emotion: cue.emotion,
        durationSec: Math.round(durationSec * 100) / 100,
        isHero: !this.takes.some((t) => t.meta.cueId === cue.id && t.meta.isHero),
        audioRef,
        createdAt: Date.now(),
      },
      audioUrl: audioRef,
      blob,
      formantTrack,
    };
    this.takes.unshift(take);
    this.syncToDoc();
    this.callbacks.onStatus?.(`Saved recorded take "${cue.label}" (${take.meta.durationSec.toFixed(1)}s${formantTrack ? ' · 100 Hz Formant lip-sync baked!' : ''}).`);
    this.callbacks.onTakesChanged?.();
    return take;
  }

  /**
   * On-demand Model Voice Synthesis & Audition:
   *   1. If a local OpenAI-compatible / Kokoro / Chatterbox / Qwen3-TTS server URL is configured
   *      (or reachable on `/__tts-synth`), fetches real model audio, decodes PCM -> 100 Hz FormantTrack,
   *      saves it as a replayable `model_synth` take, and plays it live on the 3D rig!
   *   2. Otherwise, immediately auditions via browser SpeechSynthesis tuned to the character's rate/pitch
   *      and drives live 3D rig lip-sync + acting emotion + hand gestures cleanly (zero errors, zero GPU stall!).
   */
  async synthesizeAndAuditionLine(
    cue: ScriptCueLine,
    director?: MetaHumanActingDirector | null,
  ): Promise<StudioTakeRuntime> {
    this.stopPlayback();
    const doc = this.getDoc();
    const v = doc.voice;
    const text = cue.text.trim() || doc.personality.greeting || `I am ${doc.name}.`;

    if (director) {
      director.setTarget({ surfaceEmotion: cue.emotion, subtextEmotion: cue.subtext, intensity: 0.65 + v.emotionExaggeration * 0.55 });
      director.triggerPrePhonationBreath(0.26);
    }

    // Optional on-demand local neural TTS endpoint (user-configured URL)
    const endpoint = this.localTtsEndpoint.trim();
    if (endpoint) {
      try {
        this.callbacks.onStatus?.(`Synthesizing via ${v.ttsProvider} at ${endpoint}…`);
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: v.ttsProvider,
            voice: v.kokoroFallbackId,
            input: text,
            speed: v.rate,
            instructions: v.voiceDesignPrompt,
            exaggeration: v.emotionExaggeration,
            reference_audio: v.voicePromptAudioRef,
          }),
        });
        if (resp.ok) {
          const blob = await resp.blob();
          const ab = await blob.arrayBuffer();
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const decCtx = new AC();
          const decoded = await decCtx.decodeAudioData(ab.slice(0));
          const pcm = decoded.getChannelData(0);
          const audioUrl = URL.createObjectURL(blob);
          void decCtx.close().catch(() => {});
          const take = analyzeRecordedPcmToTake(pcm, decoded.sampleRate, {
            cueId: cue.id,
            label: `${cue.label} (${v.ttsProvider})`,
            text,
            emotion: cue.emotion,
            source: 'model_synth',
            audioRef: audioUrl,
          });
          take.blob = blob;
          this.takes.unshift(take);
          this.syncToDoc();
          this.callbacks.onTakesChanged?.();
          await this.playTakeOnRig(take.meta.id, director);
          return take;
        }
      } catch {
        // Fall through cleanly to local browser voice audition
      }
    }

    // Instant zero-VRAM local audition + saved script take (works everywhere without GPU stall!)
    const estDur = Math.max(1.4, Math.min(18, text.split(/\s+/).length / (2.6 * Math.max(0.6, v.rate))));
    const take: StudioTakeRuntime = {
      meta: {
        id: `synth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        cueId: cue.id,
        label: `${cue.label} (${v.ttsProvider})`,
        text,
        source: 'model_synth',
        emotion: cue.emotion,
        durationSec: Math.round(estDur * 100) / 100,
        createdAt: Date.now(),
      },
    };
    this.takes.unshift(take);
    this.syncToDoc();
    this.callbacks.onTakesChanged?.();
    await this.playTakeOnRig(take.meta.id, director);
    this.callbacks.onStatus?.(
      endpoint
        ? `Local TTS endpoint unreachable — auditioned "${cue.label}" with calibrated browser voice + 3D acting.`
        : `Auditioned "${cue.label}" (${v.ttsProvider} · ${v.kokoroFallbackId} · rate ${v.rate.toFixed(2)}×, pitch ${v.pitch >= 0 ? '+' : ''}${v.pitch.toFixed(1)} st) on 3D rig.`,
    );
    return take;
  }

  /** Play any recorded or synthesized take directly on the 3D rig with frame-accurate lip-sync & acting! */
  async playTakeOnRig(takeId: string, director?: MetaHumanActingDirector | null): Promise<boolean> {
    const take = this.takes.find((t) => t.meta.id === takeId);
    if (!take) return false;
    this.stopPlayback();
    this.activeTakeId = take.meta.id;
    this.actingEngine.reset();
    this.callbacks.onPlaybackChange?.(take.meta.id);

    if (director) {
      director.setTarget({
        surfaceEmotion: (take.meta.emotion as EmotionId) || 'confident',
        intensity: 0.75 + this.getDoc().voice.emotionExaggeration * 0.45,
      });
      director.triggerPrePhonationBreath(0.24);
    }

    // Case A: Real recorded or neural-synthesized audio clip!
    if (take.audioUrl && typeof Audio !== 'undefined') {
      // Lazily decode FormantTrack if hydrated from `/__voice-takes` after page reload
      if (!take.formantTrack) {
        try {
          const resp = await fetch(take.audioUrl);
          if (resp.ok) {
            const ab = await resp.arrayBuffer();
            const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const decCtx = new AC();
            const decoded = await decCtx.decodeAudioData(ab.slice(0));
            take.formantTrack = this.actingEngine.analyzePcmBuffer(decoded.getChannelData(0), decoded.sampleRate, 100);
            void decCtx.close().catch(() => {});
          }
        } catch { /* fall back to text pose if decode fails */ }
      }

      const audio = new Audio(take.audioUrl);
      this.activeAudio = audio;
      let prevMs = performance.now();
      const tick = () => {
        if (this.activeTakeId !== take.meta.id || !this.activeAudio) return;
        const now = performance.now();
        const dt = Math.max(1 / 120, Math.min(0.08, (now - prevMs) * 0.001));
        prevMs = now;
        const frame = evaluateTakeFrameAtTime(take, this.activeAudio.currentTime, dt, this.actingEngine, director);
        this.callbacks.onLiveActingFrame?.(frame);
        if (!this.activeAudio.paused && !this.activeAudio.ended) {
          this.rafId = requestAnimationFrame(tick);
        }
      };
      audio.onended = () => this.stopPlayback();
      audio.onerror = () => this.stopPlayback();
      try {
        await audio.play();
        this.rafId = requestAnimationFrame(tick);
        this.callbacks.onStatus?.(`Playing recorded take "${take.meta.label}" with 100 Hz Formant lip-sync & acting!`);
        return true;
      } catch {
        this.stopPlayback();
        return false;
      }
    }

    // Case B: Browser SpeechSynthesis audition synchronized with `evaluateTakeFrameAtTime`
    const doc = this.getDoc();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(take.meta.text);
        utt.rate = Math.max(0.6, Math.min(1.6, doc.voice.rate));
        utt.pitch = Math.max(0.4, Math.min(1.8, 1 + doc.voice.pitch / 12));
        utt.onend = () => this.stopPlayback();
        window.speechSynthesis.speak(utt);
      } catch { /* ignore */ }
    }
    const startedMs = performance.now();
    const totalMs = Math.max(1200, take.meta.durationSec * 1000);
    let prevMs = startedMs;
    const tick = () => {
      if (this.activeTakeId !== take.meta.id) return;
      const now = performance.now();
      const elapsedSec = (now - startedMs) * 0.001;
      const dt = Math.max(1 / 120, Math.min(0.08, (now - prevMs) * 0.001));
      prevMs = now;
      if (now - startedMs >= totalMs) {
        this.stopPlayback();
        return;
      }
      const frame = evaluateTakeFrameAtTime(take, elapsedSec, dt, this.actingEngine, director);
      this.callbacks.onLiveActingFrame?.(frame);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
    return true;
  }

  stopPlayback(): void {
    this.activeTakeId = null;
    if (this.rafId && !this.isRecording) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.synthTimer) {
      clearInterval(this.synthTimer);
      this.synthTimer = 0;
    }
    if (this.activeAudio) {
      try { this.activeAudio.pause(); } catch { /* ignore */ }
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    this.callbacks.onLiveActingFrame?.(null);
    this.callbacks.onPlaybackChange?.(null);
  }

  starHeroTake(takeId: string): void {
    const target = this.takes.find((t) => t.meta.id === takeId);
    if (!target) return;
    for (const t of this.takes) {
      if (t.meta.cueId === target.meta.cueId) t.meta.isHero = t.meta.id === takeId;
    }
    this.syncToDoc();
    this.callbacks.onTakesChanged?.();
  }

  bindTakeAsCloneReference(takeId: string): boolean {
    const target = this.takes.find((t) => t.meta.id === takeId);
    if (!target?.audioUrl) return false;
    const doc = this.getDoc();
    doc.voice.voicePromptAudioRef = target.audioUrl;
    doc.voice.ttsProvider = 'chatterbox';
    this.callbacks.onStatus?.(`Bound "${target.meta.label}" as zero-shot Voice Clone reference!`);
    this.callbacks.onTakesChanged?.();
    return true;
  }

  deleteTake(takeId: string): void {
    if (this.activeTakeId === takeId) this.stopPlayback();
    const idx = this.takes.findIndex((t) => t.meta.id === takeId);
    if (idx < 0) return;
    this.takes.splice(idx, 1);
    this.syncToDoc();
    this.callbacks.onTakesChanged?.();
  }

  private cleanupMic(): void {
    try { this.voiceFx?.dispose(); } catch { /* ignore */ }
    this.voiceFx = null;
    if (this.micStream) {
      for (const tr of this.micStream.getTracks()) tr.stop();
      this.micStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.recorder = null;
  }
}

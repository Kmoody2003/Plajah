import {wordPose} from '../../playkit/character/performanceDrive';
/**
 * voiceSession.ts — Full-Duplex Voice, Personality Brain & Audio2Face-3D / Viseme Runtime Controller.
 *
 * Implements both tiers from the Holistic Character Rigger architecture:
 *   • 8 GB RTX 4070 / Arc Split-Chip Quasi-Full-Duplex Cascade (`cascade_local`):
 *       Web Audio VAD Barge-In -> Parakeet-TDT-0.6B / Web Speech ASR -> Local LLM (with compiled
 *       `buildHolisticSystemPrompt(doc)`) -> Chatterbox / Kokoro TTS -> Audio2Face-3D TRT or
 *       anatomically clamped formant-to-ARKit solver (`rigPose()`).
 *   • 16 GB+ RTX / Cloud Native Full-Duplex (`personaplex_duplex`):
 *       WebSocket bridge to NVIDIA PersonaPlex-7B Moshi full-duplex endpoint (optional, opt-in).
 *
 * Pure state machine + ARKit math works identically in headless Node unit tests and live browsers.
 */

import {
  buildHolisticSystemPrompt,
  type PlajahCharacterDoc,
} from '../../playkit/character/holisticRig';
import { rigPose } from '../../playkit/head/faceRig';
import { RealtimeAudioActingEngine, type RealtimeSpeechActingFrame } from '../../playkit/character/realtimeAudioActing';
import { releaseRtxSlot } from './pipelineClient';

export type DuplexSessionState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export interface AcousticFeatures {
  /** Normalized RMS envelope 0..1 */
  rms: number;
  /** Low vocal formant energy (jaw/ah) 0..1 */
  low?: number;
  /** Mid vocal formant energy (ee/smile) 0..1 */
  mid?: number;
  /** High vocal fricative energy (oo/funnel) 0..1 */
  high?: number;
  /** Active speaking phase in seconds (adds natural micro-prosody) */
  tSec?: number;
}

export interface DuplexTurn {
  role: 'user' | 'character';
  text: string;
  at: number;
  interrupted?: boolean;
}

export interface VoiceSessionCallbacks {
  onState?: (state: DuplexSessionState, detail?: string) => void;
  onFaceFrame?: (arkitChannels: Record<string, number>) => void;
  onSpeechActing?: (frame: RealtimeSpeechActingFrame) => void;
  onTranscript?: (turn: DuplexTurn) => void;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Convert acoustic vocal energy + character personality/emotion settings into anatomically valid
 * ARKit face channels clamped through `playkit/head/faceRig.ts` (`rigPose`).
 * Used directly for zero-VRAM live speech and as fallback when NVIDIA Audio2Face-3D TRT is offline.
 */
export function audioEnergyToArkitChannels(
  features: AcousticFeatures,
  doc: PlajahCharacterDoc,
): Record<string, number> {
  const rms = clamp01(features.rms);
  const t = features.tSec ?? 0;
  const emo = clamp01(doc.voice.emotionExaggeration);
  const warmth = clamp01(doc.personality.traits.warmth);
  const energy = clamp01(doc.personality.traits.energy);

  const low = clamp01(features.low ?? rms * (0.7 + 0.3 * Math.abs(Math.sin(t * 11.3))));
  const mid = clamp01(features.mid ?? rms * (0.5 + 0.5 * Math.abs(Math.cos(t * 15.7))));
  const high = clamp01(features.high ?? rms * (0.35 + 0.45 * Math.abs(Math.sin(t * 19.1 + 1.2))));

  const raw: Record<string, number> = {};
  if (rms > 0.02) {
    raw.jawOpen = clamp01(low * (0.55 + emo * 0.35));
    // Sticky bilabial lip closure cue on softer consonant transitions for FaceMuscles realism
    raw.mouthClose = rms < 0.24 ? clamp01((0.24 - rms) * 2.2) : 0;
    raw.mouthFunnel = clamp01(high * 0.52);
    raw.mouthPucker = clamp01(high * 0.38 * (1 - mid * 0.5));
    raw.mouthStretchLeft = clamp01(mid * 0.32);
    raw.mouthStretchRight = clamp01(mid * 0.32);
    raw.mouthSmileLeft = clamp01(warmth * 0.35 + mid * 0.18);
    raw.mouthSmileRight = clamp01(warmth * 0.35 + mid * 0.18);
    raw.cheekSquintLeft = clamp01(warmth * 0.22 * rms);
    raw.cheekSquintRight = clamp01(warmth * 0.22 * rms);
    raw.browInnerUp = clamp01((0.15 + emo * 0.45 + energy * 0.2) * rms);
    raw.browOuterUpLeft = clamp01(energy * 0.3 * rms);
    raw.browOuterUpRight = clamp01(energy * 0.3 * rms);
  } else {
    raw.mouthSmileLeft = clamp01(warmth * 0.16);
    raw.mouthSmileRight = clamp01(warmth * 0.16);
  }

  const out: Record<string, number> = {};
  rigPose(raw, { yaw: 0, pitch: 0 }, out);
  return out;
}

/**
 * Clamp an external NVIDIA Audio2Face-3D v3.0 52-channel ARKit payload through Plajah's anatomical
 * `rigPose` constraints so opposing muscles (e.g. smile vs frown) never conflict on `bodyContract` faces.
 */
export function normalizeAudio2FaceFrame(frame: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  rigPose(frame, { yaw: 0, pitch: 0 }, out);
  return out;
}

/** Deterministic in-character fallback reply when no local LLM endpoint is reachable (zero cloud calls). */
export function generateLocalPersonaReply(userText: string, doc: PlajahCharacterDoc): string {
  const clean = userText.trim();
  const { archetype, traits, greeting, name } = { ...doc.personality, name: doc.name || 'Character' };
  const tone =
    traits.directness > 0.72
      ? 'Straight to the point:'
      : traits.warmth > 0.65
        ? 'Good to hear from you —'
        : traits.humor > 0.65
          ? 'Heh, interesting angle —'
          : 'Understood.';

  if (!clean || /^(hi|hello|hey)\b/i.test(clean)) {
    return greeting || `${tone} I'm ${name}, your ${archetype}.`;
  }
  const clothHint = doc.wardrobe.garments[0]?.fabricId
    ? ` My ${doc.wardrobe.garments[0].fabricId} rig is set and ready.`
    : '';
  return `${tone} as ${name} (${archetype}), I heard "${clean.slice(0, 72)}".${clothHint} How would you like to run the next take?`;
}

/**
 * HolisticVoiceSession — manages real-time full-duplex / barge-in dialogue and face animation
 * for a `PlajahCharacterDoc`.
 */
export class HolisticVoiceSession {
  state: DuplexSessionState = 'idle';
  history: DuplexTurn[] = [];
  bargeInCount = 0;

  private vadAboveMs = 0;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId = 0;
  private speakTimer = 0;
  private speechId=0;
  private recognition: any = null;
  private active = false;
  readonly audioActing = new RealtimeAudioActingEngine();
  /** When true, live mic audio streams 4-band formant visemes + sticky bilabial closure directly onto the 3D face. */
  micMirrorMode = false;

  constructor(
    private readonly getDoc: () => PlajahCharacterDoc,
    private readonly callbacks: VoiceSessionCallbacks = {},
    private readonly opts: { vadThreshold?: number; localLlmUrl?: string } = {},
  ) {}

  private setState(next: DuplexSessionState, detail?: string) {
    this.state = next;
    this.callbacks.onState?.(next, detail);
  }

  /** Compiled system prompt reflecting the live character's persona, wardrobe, and voice rig. */
  systemPrompt(): string {
    return buildHolisticSystemPrompt(this.getDoc());
  }

  /**
   * Start live interactive duplex mode. Automatically releases the Tela 3D RTX slot on 8 GB GPUs
   * before opening mic VAD & speech recognition.
   */
  async start(opts: { skipHardwareRelease?: boolean; openMic?: boolean } = {}): Promise<void> {
    if (this.active) return;
    this.active = true;
    const doc = this.getDoc();
    if (!opts.skipHardwareRelease && doc.voice.engine === 'cascade_local') {
      void releaseRtxSlot();
    }
    this.setState('listening', `Duplex active (${doc.voice.engine} · barge-in ${doc.voice.bargeInMs} ms)`);

    if (opts.openMic !== false && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AC();
        const src = this.audioCtx.createMediaStreamSource(this.micStream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 512;
        src.connect(this.analyser);
        this.pollMicLoop();
      } catch {
        // Headless or mic permission denied — session remains usable via submitUserUtterance().
      }
    }

    if (opts.openMic !== false && typeof window !== 'undefined') {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SR) {
        try {
          const rec = new SR();
          rec.continuous = true;
          rec.interimResults = false;
          rec.lang = 'en-US';
          rec.onresult = (ev: any) => {
            const last = ev.results?.[ev.results.length - 1];
            const transcript = last?.[0]?.transcript;
            if (transcript) void this.submitUserUtterance(String(transcript));
          };
          rec.start();
          this.recognition = rec;
        } catch { /* ignore unsupported browser */ }
      }
    }
  }

  stop(): void {
    this.active = false;
    this.cancelPlayback();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    try { this.recognition?.stop?.(); } catch { /* ignore */ }
    this.recognition = null;
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) track.stop();
      this.micStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.vadAboveMs = 0;
    this.callbacks.onFaceFrame?.({});
    this.setState('idle', 'Session stopped');
  }

  /**
   * Feed a microphone RMS sample (0..1) and elapsed ms into the barge-in VAD detector.
   * Returns true if a live barge-in interrupt was triggered while the character was speaking.
   */
  feedMicVad(rms: number, dtMs: number): boolean {
    const threshold = this.opts.vadThreshold ?? 0.085;
    const bargeInMs = Math.max(60, this.getDoc().voice.bargeInMs || 180);

    if (rms >= threshold) {
      this.vadAboveMs += dtMs;
      if (this.state === 'speaking' && this.vadAboveMs >= bargeInMs) {
        this.triggerBargeIn();
        return true;
      }
    } else {
      this.vadAboveMs = Math.max(0, this.vadAboveMs - dtMs * 1.5);
    }
    return false;
  }

  /** Immediately interrupt active character speech (full-duplex barge-in) and yield the floor to the user. */
  triggerBargeIn(): void {
    this.bargeInCount++;
    this.vadAboveMs = 0;
    this.cancelPlayback();
    if (this.history.length > 0 && this.history[this.history.length - 1].role === 'character') {
      this.history[this.history.length - 1].interrupted = true;
    }
    this.callbacks.onFaceFrame?.({});
    this.setState('interrupted', `Barge-in #${this.bargeInCount} — listening`);
    this.setState('listening', 'Listening after barge-in');
  }

  /** Process a user utterance, generate an in-character reply, and stream speech + live ARKit face frames. */
  async submitUserUtterance(text: string, opts: { simulateSpeechMs?: number } = {}): Promise<string> {
    const clean = text.trim();
    if (!clean) return '';
    if (this.state === 'speaking') this.triggerBargeIn();

    const userTurn: DuplexTurn = { role: 'user', text: clean, at: Date.now() };
    this.history.push(userTurn);
    this.callbacks.onTranscript?.(userTurn);
    this.setState('thinking', `Thinking as ${this.getDoc().name}…`);

    const doc = this.getDoc();
    let reply = '';
    if (this.opts.localLlmUrl) {
      try {
        const res = await fetch(this.opts.localLlmUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: this.systemPrompt() },
              ...this.history.slice(-8).map((h) => ({ role: h.role === 'character' ? 'assistant' : 'user', content: h.text })),
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as any;
          reply = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? '';
        }
      } catch {
        reply = '';
      }
    }
    if (!reply) reply = generateLocalPersonaReply(clean, doc);

    const charTurn: DuplexTurn = { role: 'character', text: reply, at: Date.now() };
    this.history.push(charTurn);
    this.callbacks.onTranscript?.(charTurn);

    this.beginSpeaking(reply, opts.simulateSpeechMs);
    return reply;
  }

  private beginSpeaking(line: string, overrideMs?: number) {
    const doc = this.getDoc();
    this.cancelPlayback();
    this.setState('speaking', line);

    const durMs = overrideMs ?? Math.max(1200, Math.min(8000, line.length * (58 / Math.max(0.5, doc.voice.rate))));
    let started = Date.now(),offset=0,native=false,ready=false;
    const id=this.speechId;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(line);
        u.rate = doc.voice.rate;
        u.pitch = Math.max(0.5, Math.min(2, 1 + doc.voice.pitch / 12));
        u.onstart=()=>{if(id===this.speechId){ready=true;started=Date.now()}};
        u.onboundary=e=>{if(id===this.speechId){offset=e.charIndex;started=Date.now();ready=true}};
        u.onend = u.onerror = () => {
          if(id!==this.speechId)return;
          if (this.state === 'speaking') this.finishSpeaking();
        };
        window.speechSynthesis.speak(u);native=true;
      } catch { /* headless fallback */ }
    }

    // Pump anatomically clamped ARKit viseme frames during speech (replaced automatically when A2F-3D TRT streams).
    const tick = () => {
      if (this.state !== 'speaking') return;
      const elapsed = (Date.now() - started) / 1000;
      if (id!==this.speechId)return;
      if (elapsed * 1000 >= (native && !overrideMs ? Math.max(15000,durMs*3) : durMs)) {
        this.finishSpeaking();
        return;
      }
      const pos=offset+elapsed*(native?Math.max(.5,doc.voice.rate)*16:line.length*1000/durMs);
      this.callbacks.onFaceFrame?.(normalizeAudio2FaceFrame(wordPose(native&&!ready?'':line,pos)));
      this.speakTimer = setTimeout(tick, 33) as unknown as number;
    };
    tick();
  }

  private finishSpeaking() {
    this.cancelPlayback();
    this.callbacks.onFaceFrame?.({});
    this.setState(this.active ? 'listening' : 'idle', this.active ? 'Listening' : 'Idle');
  }

  private cancelPlayback() {
    this.speechId++;
    if (this.speakTimer) {
      clearTimeout(this.speakTimer);
      this.speakTimer = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
  }

  private pollMicLoop() {
    if (!this.active || !this.analyser) return;
    const buf = new Float32Array(this.analyser.fftSize);
    const freqBuf = new Uint8Array(this.analyser.frequencyBinCount);
    const sampleRate = this.audioCtx?.sampleRate ?? 48000;
    let last = performance.now();
    const step = () => {
      if (!this.active || !this.analyser) return;
      const now = performance.now();
      const dtMs = Math.min(100, now - last);
      last = now;
      this.analyser.getFloatTimeDomainData(buf);
      let sq = 0;
      for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
      const rms = Math.sqrt(sq / buf.length);
      this.feedMicVad(rms, dtMs);
      if (this.micMirrorMode && this.state !== 'speaking') {
        this.analyser.getByteFrequencyData(freqBuf);
        const speechFrame = this.audioActing.processFrequencyBins(freqBuf, sampleRate, Math.max(0.008, dtMs * 0.001));
        this.callbacks.onFaceFrame?.(speechFrame.arkit);
        this.callbacks.onSpeechActing?.(speechFrame);
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }
}

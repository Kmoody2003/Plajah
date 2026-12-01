// services/make/voice.ts — hold-to-talk for Make. Speech is turned into text ON THIS DEVICE with the same
// Whisper engine Ambo uses (services/ambo/asrEngine: WebGPU/WASM, works in the desktop app and in browsers),
// so nothing leaves the machine and it costs nothing. If on-device transcription ever fails here, later
// presses use the browser's own recognizer instead, and the UI says which one listened.

export type VoiceBy = 'device' | 'browser';
export interface Listening { stop(): void; by: VoiceBy }
export interface VoiceHandlers {
  onPartial?(text: string): void;
  onFinal(text: string): void;
  onError?(msg: string): void;
  onLevel?(level: number): void;
  /** "Listening…", "Transcribing on this device…", '' when done. */
  onStatus?(status: string): void;
}

const FALLBACK_KEY = 'plajah.make.voice.browser';
const browserRecognizer = () => { const w = globalThis as any; return w.SpeechRecognition || w.webkitSpeechRecognition || null; };
const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined' && typeof MediaRecorder !== 'undefined';
const usedFallback = () => { try { return localStorage.getItem(FALLBACK_KEY) === '1'; } catch { return false; } };

/** Which listener the next press will use, or null when this browser has neither. */
export function voiceSupport(): VoiceBy | null {
  if (canRecord() && !usedFallback()) return 'device';
  return browserRecognizer() ? 'browser' : canRecord() ? 'device' : null;
}

/** On-device speech-to-text is possible here (models load on first use). */
export async function deviceVoiceReady(): Promise<boolean> { return voiceSupport() === 'device'; }

/** Start loading the on-device model early (first press), so the transcript comes back quicker. */
export function warmDeviceVoice() {
  if (voiceSupport() !== 'device') return;
  void import('../ambo/asrEngine').then(m => m.ensureAsr()).catch(() => { /* reported on use */ });
}

export function startListening(h: VoiceHandlers): Listening | null {
  const by = voiceSupport();
  if (!by) { h.onError?.('Voice input needs a microphone and a browser that can record.'); return null; }
  return by === 'device' ? startDevice(h) : startBrowser(h);
}

// ── on-device (Whisper) ───────────────────────────────────────────────────────────────────────

function startDevice(h: VoiceHandlers): Listening {
  let stopped = false;
  let rec: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let level: { stop(): void } | null = null;
  const chunks: Blob[] = [];
  warmDeviceVoice();
  h.onStatus?.('Listening…');
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(s => {
    stream = s;
    if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
    rec = new MediaRecorder(s);
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { s.getTracks().forEach(t => t.stop()); level?.stop(); void finish(); };
    rec.start();
    if (h.onLevel) level = meterOn(s, h.onLevel);
  }).catch(() => { h.onStatus?.(''); h.onError?.('Microphone access was blocked.'); });

  const finish = async () => {
    if (!chunks.length) { h.onStatus?.(''); h.onFinal(''); return; }
    h.onStatus?.('Transcribing on this device…');
    try {
      const pcm = await toPcm16k(new Blob(chunks, { type: chunks[0].type }));
      if (pcm.length < 16000 * 0.3) { h.onStatus?.(''); h.onFinal(''); return; } // under 0.3 s: nothing said
      const [{ ensureAsr }, { isWhisperHallucination }] = await Promise.all([import('../ambo/asrEngine'), import('../ambo/liveTranscriber')]);
      const asr = await ensureAsr();
      const { text } = await asr.transcribe(pcm);
      const clean = text.trim();
      h.onStatus?.('');
      h.onFinal(clean && !isWhisperHallucination(clean) ? clean : '');
    } catch (e) {
      try { localStorage.setItem(FALLBACK_KEY, '1'); } catch { /* ignore */ }
      h.onStatus?.('');
      h.onError?.(`On-device transcription didn't work here (${e instanceof Error ? e.message : 'unknown error'}).${browserRecognizer() ? ' Next time your browser will listen instead.' : ''}`);
    }
  };

  return {
    by: 'device',
    stop() {
      if (stopped) return;
      stopped = true;
      if (rec && rec.state !== 'inactive') rec.stop();
      else { (stream as MediaStream | null)?.getTracks().forEach(t => t.stop()); level?.stop(); if (!rec) { h.onStatus?.(''); h.onFinal(''); } }
    },
  };
}

/** Decode any recorded blob and resample to 16 kHz mono for Whisper. */
async function toPcm16k(blob: Blob): Promise<Float32Array> {
  const ac = new AudioContext();
  try {
    const buf = await ac.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.ceil(buf.duration * 16000);
    const off = new OfflineAudioContext(1, Math.max(1, frames), 16000);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  } finally { void ac.close().catch(() => {}); }
}

// ── browser recognizer (fallback) ─────────────────────────────────────────────────────────────

type Recognizer = { start(): void; stop(): void; interimResults: boolean; continuous: boolean; lang: string; onresult: any; onerror: any; onend: any };

function startBrowser(h: VoiceHandlers): Listening {
  const Ctor = browserRecognizer();
  const rec: Recognizer = new Ctor();
  rec.interimResults = true; rec.continuous = true; rec.lang = (globalThis as any).navigator?.language || 'en-US';
  let finalText = '';
  let level: { stop(): void } | null = null;
  h.onStatus?.('Listening…');
  rec.onresult = (e: any) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    h.onPartial?.((finalText + interim).trim());
  };
  rec.onerror = (e: any) => h.onError?.(e?.error === 'not-allowed' ? 'Microphone access was blocked.' : 'Voice input stopped.');
  rec.onend = () => { level?.stop(); h.onStatus?.(''); h.onFinal(finalText.trim()); };
  rec.start();
  if (h.onLevel) navigator.mediaDevices?.getUserMedia({ audio: true }).then(s => { level = meterOn(s, h.onLevel!, true); }).catch(() => {});
  return { by: 'browser', stop: () => rec.stop() };
}

// ── level meter ───────────────────────────────────────────────────────────────────────────────

function meterOn(stream: MediaStream, onLevel: (l: number) => void, ownsStream = false): { stop(): void } {
  const ac = new AudioContext();
  const an = ac.createAnalyser(); an.fftSize = 256;
  ac.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.fftSize);
  let raf = 0;
  const tick = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    raf = requestAnimationFrame(tick);
  };
  tick();
  return { stop() { cancelAnimationFrame(raf); onLevel(0); if (ownsStream) stream.getTracks().forEach(t => t.stop()); void ac.close().catch(() => {}); } };
}

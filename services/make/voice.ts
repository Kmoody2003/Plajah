// services/make/voice.ts — hold-to-talk. Desktop native speech-to-text is the target (docs/plajah-make.md §7
// step 2); until that bridge exists, the browser's own recognizer is used and labelled as such.

export type VoiceBy = 'device' | 'browser';
export interface Listening { stop(): void; by: VoiceBy }
export interface VoiceHandlers { onPartial?(text: string): void; onFinal(text: string): void; onError?(msg: string): void; onLevel?(level: number): void }

type Recognizer = { start(): void; stop(): void; interimResults: boolean; continuous: boolean; lang: string; onresult: any; onerror: any; onend: any };

export function voiceSupport(): VoiceBy | null {
  const w = globalThis as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition ? 'browser' : null;
}

export function startListening(h: VoiceHandlers, lang = (globalThis as any).navigator?.language || 'en-US'): Listening | null {
  const w = globalThis as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) { h.onError?.('Voice input needs the Plajah desktop app or a browser with speech recognition.'); return null; }
  const rec: Recognizer = new Ctor();
  rec.interimResults = true; rec.continuous = true; rec.lang = lang;
  let finalText = '';
  let level: { stop(): void } | null = null;
  rec.onresult = (e: any) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    h.onPartial?.((finalText + interim).trim());
  };
  rec.onerror = (e: any) => h.onError?.(e?.error === 'not-allowed' ? 'Microphone access was blocked.' : 'Voice input stopped.');
  rec.onend = () => { level?.stop(); h.onFinal(finalText.trim()); };
  rec.start();
  if (h.onLevel) level = meter(h.onLevel);
  return { by: 'browser', stop: () => rec.stop() };
}

/** Mic level 0..1 for the hold-to-talk ring. */
function meter(onLevel: (l: number) => void): { stop(): void } {
  let stopped = false; let raf = 0; let stream: MediaStream | null = null; let ac: AudioContext | null = null;
  navigator.mediaDevices?.getUserMedia({ audio: true }).then(s => {
    if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; ac = new AudioContext();
    const an = ac.createAnalyser(); an.fftSize = 256;
    ac.createMediaStreamSource(s).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
      onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
      raf = requestAnimationFrame(tick);
    };
    tick();
  }).catch(() => { /* recognizer still works without the meter */ });
  return { stop() { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); ac?.close().catch(() => {}); } };
}

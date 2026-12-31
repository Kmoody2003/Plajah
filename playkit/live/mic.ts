// The player's microphone for party voice and streaming: one capture, the automatic gate, one mute that covers both.
import { makeGate } from './gate';

const PREFS = 'plajah.av.v1';
export interface AvPrefs { mic?: string; cam?: string; ready?: boolean }
export const avPrefs = (): AvPrefs => { try { return JSON.parse(localStorage.getItem(PREFS) || '{}') || {}; } catch { return {}; } };
export const saveAvPrefs = (p: AvPrefs): void => { try { localStorage.setItem(PREFS, JSON.stringify({ ...avPrefs(), ...p })); } catch { /* private window */ } };

export class MicChannel {
  /** Gated sound: silence while the gate is shut. */
  track!: MediaStreamTrack;
  muted = false; speaking = false;
  /** False only where the browser has no audio worklets: the sound then passes ungated (the browser's own noise removal still runs). */
  gated = false;
  onSpeaking: ((on: boolean) => void) | null = null;
  private raw!: MediaStream; private ctx!: AudioContext;

  static async open(): Promise<MicChannel> {
    const m = new MicChannel(), id = avPrefs().mic;
    m.raw = await navigator.mediaDevices.getUserMedia({ audio: { ...(id ? { deviceId: { ideal: id } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    m.ctx = new AudioContext({ latencyHint: 'interactive' });
    const src = m.ctx.createMediaStreamSource(m.raw), out = m.ctx.createMediaStreamDestination(); out.channelCount = 1;
    try {
      // (bundlers may wrap functions in a __name helper: the audio thread gets a stand-in for it)
      const code = `const __name=(f)=>f;const makeGate=${makeGate.toString()};
registerProcessor('plajah-gate',class extends AudioWorkletProcessor{constructor(){super();this.g=makeGate(sampleRate);this.was=false}
process(i,o){const a=i[0][0],b=o[0][0];if(a&&b){this.g.process(a,b);if(this.g.open!==this.was){this.was=this.g.open;this.port.postMessage(this.was)}}return true}});`;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try { await m.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const g = new AudioWorkletNode(m.ctx, 'plajah-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
      g.port.onmessage = e => { m.speaking = !!e.data && !m.muted; m.onSpeaking?.(m.speaking); };
      src.connect(g).connect(out); m.gated = true;
    } catch (e) { console.warn('[live] no automatic gate here', e); src.connect(out); }
    if (m.ctx.state !== 'running') void m.ctx.resume().catch(() => undefined);
    m.track = out.stream.getAudioTracks()[0];
    saveAvPrefs({ ready: true });
    return m;
  }
  setMuted(on: boolean): void {
    this.muted = on; this.track.enabled = !on;
    for (const t of this.raw.getAudioTracks()) t.enabled = !on;      // the microphone itself goes silent, not only the copy
    if (on && this.speaking) { this.speaking = false; this.onSpeaking?.(false); }
  }
  close(): void { for (const t of this.raw.getTracks()) t.stop(); this.track.stop(); void this.ctx.close().catch(() => undefined); }
}

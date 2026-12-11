// VOX live: the physical-model voice in the audio thread. One processor holds up to three singers
// (a solo, or the front of a group), each a LiveVoice, panned and mixed. The page sends note on/off
// and settings over the port and gets back the lead singer's body state about 40 times a second.
// Runs at the context's rate, which the panel opens at VOICE_SR (44.1 kHz) so no resampling is needed.

import { LiveVoice, type LiveOrnament, type LiveStyle } from './liveVoice';
import type { VoiceParams, Vowel } from './engine';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(); }

export interface LiveSinger { params: Partial<VoiceParams>; seed: number; gl: number; gr: number; accent?: string }
export type LiveMsg =
  | { type: 'config'; singers: LiveSinger[]; ornament: LiveOrnament; style: LiveStyle; gain: number }
  | { type: 'style'; ornament: LiveOrnament; style: LiveStyle }
  | { type: 'on'; cents: number; vel: number; vowel: Vowel }
  | { type: 'off' }
  | { type: 'vowel'; vowel: Vowel }
  | { type: 'panic' };

const OUT_GAIN = 0.2;

class VoxLiveProcessor extends AudioWorkletProcessor {
  private voices: { v: LiveVoice; gl: number; gr: number }[] = [];
  private buf = new Float32Array(128);
  private gain = 1;
  private tick = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<LiveMsg>) => {
      const m = e.data;
      if (m.type === 'config') {
        this.voices = m.singers.slice(0, 3).map((s) => {
          const v = new LiveVoice(s.params, s.seed, s.accent);
          v.ornament = m.ornament; v.style = m.style;
          return { v, gl: s.gl, gr: s.gr };
        });
        this.gain = m.gain;
      } else if (m.type === 'style') {
        for (const x of this.voices) { x.v.ornament = m.ornament; x.v.style = m.style; }
      } else if (m.type === 'on') {
        for (const x of this.voices) x.v.noteOn(m.cents, m.vel, m.vowel);
      } else if (m.type === 'off') {
        for (const x of this.voices) x.v.noteOff();
      } else if (m.type === 'vowel') {
        for (const x of this.voices) x.v.setVowel(m.vowel);
      } else if (m.type === 'panic') {
        this.voices = [];
      }
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const L = out[0], R = out[1] ?? out[0];
    const N = L.length;
    if (this.buf.length < N) this.buf = new Float32Array(N);
    let any = false;
    for (const x of this.voices) {
      if (!x.v.sounding) continue;
      any = true;
      x.v.render(this.buf, 0, N);
      for (let i = 0; i < N; i++) { const y = this.buf[i] * OUT_GAIN * this.gain; L[i] += y * x.gl; if (R !== L) R[i] += y * x.gr; }
    }
    if (any) for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i]); if (R !== L) R[i] = Math.tanh(R[i]); }
    // the lead singer's body, for the panel's diagram (~40 Hz)
    if (this.voices.length && (this.tick++ & 7) === 0) {
      const lead = this.voices[0].v;
      this.port.postMessage({ type: 'body', sounding: any, frame: lead.snapshot() });
    }
    return true;
  }
}

registerProcessor('vox-live', VoxLiveProcessor);

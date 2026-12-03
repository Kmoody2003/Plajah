// Channel 8.8 Vigor — workout beat, countdown beeps and a placeholder voice (the browser's speech synthesis;
// captions carry every line, so the channel works with no voice at all).

import type { HostId } from '../../../services/vigor/content';

const VOICE: Record<HostId, { pitch: number; rate: number; prefer: RegExp }> = {
  coach: { pitch: 1.05, rate: 1.05, prefer: /aria|jenny|samantha|zira|female/i },
  easier: { pitch: 0.9, rate: 1.0, prefer: /guy|david|mark|daniel|\bmale/i },
  anchor: { pitch: 1.0, rate: 0.98, prefer: /sonia|libby|michelle|female|zira/i },
  guide: { pitch: 0.92, rate: 0.94, prefer: /jane|susan|hazel|female|zira/i },
};

export class VigorAudio {
  readonly ctx = new AudioContext();
  private master = this.ctx.createGain();
  private noise: AudioBuffer;
  private nextBeat = 0;
  private beat = 0;
  private muted = false;

  constructor() {
    this.master.gain.value = 1;
    this.master.connect(this.ctx.destination);
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.1, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.1);
    if (m) window.speechSynthesis?.cancel();
  }

  private tone(freq: number, at: number, dur: number, gain: number, endFreq = freq): void {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(freq, at);
    o.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g).connect(this.master);
    o.start(at); o.stop(at + dur + 0.02);
  }

  private hat(at: number, gain: number): void {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7000; g.gain.value = gain;
    s.connect(f).connect(g).connect(this.master);
    s.start(at);
  }

  /** keep the beat scheduled a little ahead; call every frame. `drive` false is the quiet cool-down pulse */
  music(on: boolean, drive: boolean): void {
    const now = this.ctx.currentTime;
    if (!on || this.ctx.state !== 'running') { this.nextBeat = 0; return; }
    if (this.nextBeat < now) { this.nextBeat = now + 0.05; this.beat = 0; }
    const step = 60 / (drive ? 112 : 70) / 2;
    const bass = [55, 55, 65.4, 49];
    while (this.nextBeat < now + 0.2) {
      const t = this.nextBeat, i = this.beat++;
      if (drive) {
        if (i % 2 === 0) this.tone(120, t, 0.16, 0.22, 45);
        else this.hat(t, 0.09);
        if (i % 8 === 3 || i % 8 === 6) this.tone(bass[Math.floor(i / 16) % 4] * 2, t, 0.2, 0.07);
      } else if (i % 8 === 0) {
        for (const m of [1, 1.5, 2.5]) this.tone(bass[Math.floor(i / 16) % 4] * 2 * m, t, step * 7.5, 0.035);
      }
      this.nextBeat += step;
    }
  }

  beep(high = false): void {
    if (this.ctx.state === 'running') this.tone(high ? 1320 : 880, this.ctx.currentTime, high ? 0.35 : 0.12, 0.16);
  }

  say(who: HostId, text: string): void {
    const synth = window.speechSynthesis;
    if (!synth || this.muted) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = VOICE[who];
    const english = synth.getVoices().filter((x) => x.lang.startsWith('en'));
    u.voice = english.find((x) => v.prefer.test(x.name)) ?? english[0] ?? null;
    u.pitch = v.pitch; u.rate = v.rate; u.volume = 0.95;
    synth.speak(u);
  }

  dispose(): void {
    window.speechSynthesis?.cancel();
    void this.ctx.close();
  }
}

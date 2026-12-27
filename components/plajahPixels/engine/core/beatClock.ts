// beatClock — one steady count of beats for everything that must land on the music.
// Tempo comes from the audio (AudioDriverSampler) or from taps; each kick pulls the count a little toward the nearest beat,
// so it stays with a live band without ever jumping or running backwards.
export class BeatClock {
  beat = 0; bpm = 120;
  private last = 0; private pull = 0; private taps: number[] = []; private heldUntil = 0;

  /** Once a frame. `kick`: a drum hit was heard this frame. */
  update(now: number, bpm?: number, kick = false): number {
    const dt = this.last ? Math.min(.25, Math.max(0, (now - this.last) / 1000)) : 0; this.last = now;
    if (bpm && bpm >= 40 && bpm <= 240 && now > this.heldUntil) this.bpm += (bpm - this.bpm) * Math.min(1, dt * 1.5);
    const step = dt * this.bpm / 60;
    if (kick) { const off = this.beat - Math.round(this.beat); if (Math.abs(off) < .3) this.pull = -off * .3; }
    const p = Math.max(-step * .5, Math.min(step * .5, this.pull)); this.pull -= p;   // at most half as fast or half again
    return this.beat += step + p;
  }

  /** Tap along: from the second tap on, the taps set the tempo (and keep it for a minute) and where the beat falls. */
  tap(now: number) {
    if (this.taps.length && now - this.taps[this.taps.length - 1] > 2000) this.taps = [];
    this.taps.push(now); if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length > 1) { this.bpm = Math.min(240, Math.max(40, 60000 * (this.taps.length - 1) / (now - this.taps[0]))); this.heldUntil = now + 60000; }
    this.pull = Math.ceil(this.beat - .5) - this.beat;
  }
}
/** The clock of this page: every live view counts together. */
export const beatClock = new BeatClock();

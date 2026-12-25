// Even frames for replays. A machine that cannot hold the screen's full rate shows a replay at 45, 60, 40, 58 fps: every frame is a different length,
// and a panning TV camera makes that far more visible than the drive did. A replay has no controls to feel late, so it is shown at the fastest rate the
// machine holds every time: each frame lasts a whole number of screen refreshes (60 fps on a 60 Hz screen, else 30; 165 Hz: 82, 55, 41, 33).
const SLOWEST_MS = 34;

export class ReplayPacer {
  /** the screen's refresh, ms: the shortest gap seen between animation frames */
  refresh = 16.7;
  /** refreshes per drawn frame */
  every = 1;
  private last = 0; private drawn = 0; private n = 0; private late = 0; private easy = 0; private holdUp = 0; private gaps: number[] = [];

  private steps(): number { return Math.max(1, Math.floor(SLOWEST_MS / this.refresh)); }

  reset(): void { this.every = 1; this.last = this.drawn = this.n = this.late = this.easy = this.holdUp = 0; }

  /** call on every animation frame of a replay; false: leave the picture on screen as it is and do nothing this time */
  frame(now: number): boolean {
    if (this.last) {
      const g = now - this.last;
      if (g > 3 && g < 40) {
        this.gaps.push(g); if (this.gaps.length > 90) this.gaps.shift();
        if (this.gaps.length >= 20) { const s = [...this.gaps].sort((a, b) => a - b); this.refresh = Math.max(4, Math.min(16.9, s[2])); }
      }
    }
    this.last = now;
    this.every = Math.min(this.every, this.steps());
    const want = this.every * this.refresh;
    if (this.drawn && now - this.drawn < want - this.refresh * 0.5) return false;
    if (this.drawn) this.judge(now - this.drawn, want);
    this.drawn = now;
    return true;
  }

  /** the game thread's own work in the last drawn frame, ms: how much room there is to go faster */
  busy(ms: number): void { if (ms < (this.every - 1) * this.refresh * 0.7) this.easy++; }

  private judge(took: number, want: number): void {
    if (took > 250) return;                                       // a cut or a tab switch, not the pace
    this.n++;
    if (took > want + this.refresh * 0.5) this.late++;
    if (this.n < 45) return;
    if (this.late > this.n * 0.12 && this.every < this.steps()) { this.every++; this.holdUp = 8; }          // misses too often: slower but even
    else if (this.every > 1 && this.holdUp-- <= 0 && this.late === 0 && this.easy >= this.n * 0.98) { this.every--; this.holdUp = 0; }
    this.n = this.late = this.easy = 0;
  }
}

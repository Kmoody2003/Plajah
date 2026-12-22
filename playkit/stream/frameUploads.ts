/** One optional upload per frame. A slow frame defers work, bounded to prevent starvation. */
export class FrameUploads {
  private jobs: Array<{ run: () => void; queued: number }> = [];
  private completed = 0;
  private deferred = 0;
  private peakMs = 0;
  private cooldown = 0;
  private last = -Infinity;
  constructor(private targetMs = 16.67, private maxDelayMs = 750) {}

  enqueue(work: () => void, now = performance.now()): Promise<void> {
    return new Promise((resolve, reject) => {
      this.jobs.push({ queued: now, run() {
        try { work(); resolve(); } catch (e) { reject(e); }
      } });
    });
  }

  frame(frameMs: number, now = performance.now()) {
    const job = this.jobs[0];
    if (!job) return;
    // A backlog of expired jobs must not monopolize every struggling frame.
    if (frameMs > this.targetMs + 1 && this.cooldown > 0) {
      this.cooldown--;
      this.deferred++;
      return;
    }
    if (now - this.last < this.targetMs * 1.5 ||
        (frameMs > this.targetMs + 1 && now - job.queued < this.maxDelayMs)) {
      this.deferred++;
      return;
    }
    this.last = now;
    this.jobs.shift();
    const start = performance.now();
    job.run();
    const cost = performance.now() - start;
    this.peakMs = Math.max(this.peakMs, cost);
    this.cooldown = Math.min(8, Math.floor(cost / this.targetMs)) + (frameMs > 50 ? 2 : 0);
    this.completed++;
  }

  get stats() {
    return { pending: this.jobs.length, completed: this.completed, deferred: this.deferred, peakMs: this.peakMs };
  }
}

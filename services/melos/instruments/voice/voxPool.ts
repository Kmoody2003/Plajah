// Browser-side VOX rendering: a small pool of workers, one singer per job, mixed to stereo.
// A 48-voice choir is 48 independent renders, so it spreads across cores; one voice returns in a
// fraction of a second. Falls back to the main thread where workers are unavailable.

import { renderVoice, voiceMotion, VOICE_SR, type VoiceMotion } from './engine';
import { mixJob, type VoiceJob } from './ensemble';

interface Pending { id: number; job: VoiceJob; seconds: number; motion?: boolean; resolve: (x: any) => void; reject: (e: Error) => void } // eslint-disable-line @typescript-eslint/no-explicit-any

export class VoxPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private queue: Pending[] = [];
  private running = new Map<number, Pending>();
  private nextId = 1;
  private generation = 0;

  constructor(private size = Math.max(1, Math.min(4, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 2) - 1))) {}

  private spawn(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./voxWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; pcm?: Float32Array; motion?: VoiceMotion; error?: string }>) => {
        const p = this.running.get(e.data.id);
        this.running.delete(e.data.id);
        this.idle.push(w);
        if (p) {
          if (e.data.pcm || e.data.motion) p.resolve(e.data.pcm ?? e.data.motion);
          else p.reject(new Error(e.data.error ?? 'VOX render failed'));
        }
        this.pump();
      };
      this.workers.push(w);
      return w;
    } catch {
      return null;
    }
  }

  private pump(): void {
    while (this.queue.length) {
      let w = this.idle.pop();
      if (!w && this.workers.length < this.size) w = this.spawn() ?? undefined;
      if (!w) {
        if (this.workers.length === 0) {
          // no workers at all: render here, one job at a time
          const p = this.queue.shift()!;
          try { p.resolve(p.motion ? voiceMotion(p.job.notes, p.job.params, p.seconds, p.job.seed) : renderVoice(p.job.notes, p.job.params, p.seconds, p.job.seed)); } catch (e) { p.reject(e as Error); }
          continue;
        }
        return;
      }
      const p = this.queue.shift()!;
      this.running.set(p.id, p);
      w.postMessage({ id: p.id, notes: p.job.notes, params: p.job.params, seconds: p.seconds, seed: p.job.seed, motion: p.motion });
    }
  }

  renderJob(job: VoiceJob, seconds: number): Promise<Float32Array> {
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, job, seconds, resolve, reject });
      this.pump();
    });
  }

  /** The body's movements for one singer's render (throat, folds, breath), at 50 frames a second. */
  motion(job: VoiceJob, seconds: number): Promise<VoiceMotion> {
    return new Promise((resolve, reject) => {
      // ahead of the audio jobs, so the body view is ready when the sound starts
      this.queue.unshift({ id: this.nextId++, job, seconds, motion: true, resolve, reject });
      this.pump();
    });
  }

  /** Render and mix every singer. Starting a new render drops the queued jobs of the previous one. */
  async render(jobs: VoiceJob[], seconds: number, onProgress?: (done: number, total: number) => void): Promise<[Float32Array, Float32Array] | null> {
    const gen = ++this.generation;
    for (const p of this.queue) p.reject(new Error('superseded'));
    this.queue = [];
    const N = Math.floor(seconds * VOICE_SR);
    const L = new Float32Array(N), R = new Float32Array(N);
    let done = 0;
    onProgress?.(0, jobs.length);
    try {
      await Promise.all(jobs.map((j) => this.renderJob(j, seconds).then((mono) => {
        if (gen !== this.generation) return;
        mixJob(j, mono, L, R);
        onProgress?.(++done, jobs.length);
      })));
    } catch {
      return null;
    }
    if (gen !== this.generation) return null;
    // even level whatever the group size: peaks at −3 dBFS
    let m = 0;
    for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
    const g = m > 0 ? 0.7 / m : 1;
    for (let i = 0; i < N; i++) { L[i] *= g; R[i] *= g; }
    return [L, R];
  }

  dispose(): void {
    for (const w of this.workers) w.terminate();
    this.workers = []; this.idle = []; this.queue = []; this.running.clear();
  }
}

// VOX clips on the timeline. A singer sings phrases, not separate notes (the breath, the legato
// glides, the throat moving between vowels), so a VOX clip is rendered whole, in the background,
// and played back like an audio clip: the live transport (BeatsEngine) and the bounce (render.ts)
// both read this cache. A clip is re-rendered only when what it sings changes (its notes at their
// place in the tempo map, the singer, the phrase); renders run on their own worker pool, so the
// VOX panel's auditions never cancel them.

import { VOICE_SR } from './engine';
import { mixJob } from './ensemble';
import { VoxPool } from './voxPool';
import { clipRender, deserializeVoxPatch, newVoxPatch } from './voxStudio';
import type { ArrangeTrack, GrooveDoc, TimelineClip } from '../../beats/grooveDoc';

export interface VoxClipAudio { buffer: AudioBuffer; pre: number }

/** FNV-1a over a string: the cache key for what a clip sings. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

export const isVoxTrack = (t: ArrangeTrack) => t.kind === 'instrument' && t.instrument?.type === 'vox';

/** Fixed level for clips (not normalised per clip, so a quiet verse stays quieter than a loud one):
 *  one voice peaks around −9 dBFS at velocity 100 (measured in the browser, 12-10); a group is
 *  scaled by √voices; a render that would still clip is pulled down to −0.5 dBFS. */
const CLIP_GAIN = 0.12;

export class VoxClipCache {
  private pool: VoxPool | null = null;
  private done = new Map<string, VoxClipAudio>();
  private pending = new Map<string, Promise<VoxClipAudio | null>>();
  private order: string[] = [];

  constructor(private max = 48) {}

  /** What the clip would render, and its key. Cheap: builds the notes, renders nothing. */
  plan(track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number) {
    const patch = deserializeVoxPatch(track.instrument?.patch) ?? newVoxPatch();
    const r = clipRender(patch, clip, secOf);
    const key = hash(JSON.stringify([r.seconds, r.jobs.map((j) => [j.notes, j.params, j.seed, j.gl, j.gr])]));
    return { r, key };
  }

  /** The rendered clip if it is ready (null if not, and a render is started). */
  get(ctx: BaseAudioContext, track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number): VoxClipAudio | null {
    const { key } = this.plan(track, clip, secOf);
    const hit = this.done.get(key);
    if (hit) return hit;
    void this.ensure(ctx, track, clip, secOf);
    return null;
  }

  /** Render the clip (or return the render already made or under way). */
  ensure(ctx: BaseAudioContext, track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number): Promise<VoxClipAudio | null> {
    const { r, key } = this.plan(track, clip, secOf);
    const hit = this.done.get(key);
    if (hit) return Promise.resolve(hit);
    const run = this.pending.get(key);
    if (run) return run;
    if (!r.jobs.length || !r.jobs[0].notes.length) return Promise.resolve(null);
    const pool = (this.pool ??= new VoxPool(2));
    const N = Math.floor(r.seconds * VOICE_SR);
    const L = new Float32Array(N), R = new Float32Array(N);
    const p = Promise.all(r.jobs.map((j) => pool.renderJob(j, r.seconds).then((mono) => mixJob(j, mono, L, R))))
      .then(() => {
        let g = CLIP_GAIN / Math.sqrt(r.jobs.length), m = 0;
        for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
        if (m * g > 0.95) g = 0.95 / m; // never clip the bus
        const buffer = ctx.createBuffer(2, N, VOICE_SR);
        for (let i = 0; i < N; i++) { L[i] *= g; R[i] *= g; }
        buffer.copyToChannel(L, 0); buffer.copyToChannel(R, 1);
        const out = { buffer, pre: r.pre };
        this.done.set(key, out);
        this.order.push(key);
        while (this.order.length > this.max) this.done.delete(this.order.shift()!);
        return out;
      })
      .catch((e) => { console.warn('[vox] clip render failed', e); return null; })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, p);
    return p;
  }

  /** Render every VOX clip in the song that will be heard (unmuted, solo rules). */
  prepare(ctx: BaseAudioContext, doc: GrooveDoc, secOf: (beat: number) => number): Promise<void> {
    const anySolo = doc.arrangement.some((t) => t.solo);
    const jobs: Promise<unknown>[] = [];
    for (const t of doc.arrangement) {
      if (!isVoxTrack(t) || t.mute || (anySolo && !t.solo)) continue;
      for (const c of t.clips) if (c.notes?.length) jobs.push(this.ensure(ctx, t, c, secOf));
    }
    return Promise.all(jobs).then(() => undefined);
  }

  dispose(): void { this.pool?.dispose(); this.pool = null; this.done.clear(); this.pending.clear(); this.order = []; }
}

/**
 * Play a rendered clip into `dest`: the buffer's breath lead (`pre`) sounds just before the clip,
 * a mid-clip start enters at the right place, and the voice may ring up to `tail` seconds past the
 * clip's end (a release is not cut off by the clip edge). Edge fades keep trims click-free.
 */
export function startVoxClipSource(
  ctx: BaseAudioContext, dest: AudioNode, a: VoxClipAudio,
  when: number, offsetIntoClipSec: number, clipSeconds: number, tail = 1.1,
): { src: AudioBufferSourceNode; gain: GainNode } | null {
  let t0 = when, bufOff = a.pre + offsetIntoClipSec;
  if (offsetIntoClipSec <= 1e-6) { t0 = when - a.pre; bufOff = 0; }
  if (t0 < ctx.currentTime) { bufOff += ctx.currentTime - t0; t0 = ctx.currentTime; }
  const until = when + (clipSeconds - offsetIntoClipSec) + tail;
  const dur = Math.min(a.buffer.duration - bufOff, until - t0);
  if (dur <= 0.01) return null;
  const src = ctx.createBufferSource();
  src.buffer = a.buffer;
  const gain = ctx.createGain();
  src.connect(gain).connect(dest);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(1, t0 + (bufOff > 0.001 ? 0.01 : 0.002));
  gain.gain.setValueAtTime(1, Math.max(t0 + 0.01, t0 + dur - 0.03));
  gain.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  src.start(t0, bufOff, dur + 0.01);
  return { src, gain };
}

// FULGUR clips rendered ahead. A high-gain doubled guitar is two tube amps solved sample by sample
// — heavy for the one real-time audio thread, and nothing a GPU can split (every note of a chord
// goes through the same amp, and each sample depends on the one before). So a written FULGUR clip
// is rendered whole on the stem workers (services/pulse/stemPool.ts), its two takes on two cores,
// and played back like an audio clip into the track (BeatsEngine.startFulgurClip). The live audio
// thread then only plays a buffer, and the rig on the track's live instrument goes to sleep.
//
// The render replays exactly what the live path sends (BeatsEngine.startInstrumentNote): the same
// articulation gate and velocity, and the same MPE pressure ticks (the voice's vibrato reads them),
// frame-stamped. A clip whose sound the render can't reproduce (note FX, engine-side automation or
// modulators on the track) is never rendered: it plays live, as before. So does a clip whose render
// isn't ready yet: the scheduler decides per clip pass, and the next pass picks the buffer up.

import { Instrument } from '../../beats/engine/InstrumentHost';
import { renderStemInWorker, stemWorkersAvailable } from '../../../pulse/stemPool';
import { noteOccurrences } from '../../beats/clipContent';
import { effectiveLanesFor, sustainedEnd } from '../../beats/automation';
import { trackChain } from '../../beats/noteFx';
import { evaluateNoteMpeAtProgress, type ArrangeTrack, type GrooveDoc, type NoteEvent, type TimelineClip } from '../../beats/grooveDoc';
import { deserializeFulgurPatch, applyFulgurPatch } from './patch';
import { FG } from './params';

export interface FulgurClipAudio { buffer: AudioBuffer }

/** FULGUR_BASE + FG_TAKE (rust/plajah-audio/src/params.rs): 1 = take A alone, 2 = take B alone. */
const FG_TAKE_ID = 3143;
/** Seconds rendered past the clip end: the release, the amp and the room ringing out. */
export const FULGUR_CLIP_TAIL = 2.0;
const MAX_CACHE_FLOATS = 24 * 1024 * 1024; // 96 MB

/** The engine's output soft clip (rust filter::tanh_fast at ×0.85), applied once to summed takes. */
export function tanhFast(x: number): number {
  const v = Math.max(-4, Math.min(4, x * 0.85));
  const v2 = v * v;
  return (v * (27 + v2)) / (27 + 9 * v2);
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

export const isFulgurTrack = (t: ArrangeTrack) => t.kind === 'instrument' && t.instrument?.type === 'fulgur' && !t.padOwned;

/** Lanes the buffer still gets (they act on the track strip, or on note ends we compute here). */
const SAFE_LANES = new Set(['volume', 'pan', 'send', 'sustain']);

/** Whether this track's clips can be rendered ahead and sound exactly as they would live. */
export function fulgurRenderable(doc: GrooveDoc, track: ArrangeTrack): boolean {
  if (!isFulgurTrack(track) || trackChain(track)) return false;
  for (const lane of effectiveLanesFor(doc, track).values()) if (!SAFE_LANES.has(lane.target.kind)) return false;
  for (const m of doc.modulators ?? []) {
    if (!m.on) continue;
    const t = m.target;
    if (t.kind === 'param' && t.trackId === track.id) return false;
    if (t.kind === 'track' && t.trackId === track.id && !SAFE_LANES.has(t.target.kind)) return false;
  }
  return true;
}

interface PlannedNote { key: number; vel: number; on: number; off: number; expr: Array<[number, number, number, number]> }

/** The live path's gate and level for a clip note (BeatsEngine.startInstrumentNote). */
function liveShape(note: NoteEvent, durSec: number) {
  const art = note.articulation ?? 'legato';
  const gateScale = art === 'spiccato' || art === 'staccato' ? 0.42 : art === 'pizzicato' ? 0.35 : art === 'marcato' ? 0.85 : art === 'legato' || art === 'portamento' ? 1.04 : 0.96;
  const eff = Math.max(0.04, durSec * gateScale);
  const boost = art === 'marcato' || art === 'sfz-hairpin' ? 1.12 : art === 'con-sordino' || art === 'sul-tasto' ? 0.82 : 1.0;
  const ticks = !!note.expr || (!!note.articulation && note.articulation !== 'staccato' && note.articulation !== 'pizzicato') || eff >= 0.35;
  return { eff, vel: Math.max(0.05, Math.min(1, (note.vel / 127) * boost)), ticks };
}

export class FulgurClipCache {
  private done = new Map<string, FulgurClipAudio>();
  private pending = new Map<string, Promise<FulgurClipAudio | null>>();
  private floats = 0;

  /** The clip's notes as the live path would play them, frame-stamped from the clip start, and its key. */
  plan(doc: GrooveDoc, track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number, sr: number) {
    if (!clip.notes?.length || !fulgurRenderable(doc, track)) return null;
    const patch = deserializeFulgurPatch(track.instrument?.patch);
    const t0 = secOf(clip.startBeats);
    const clipEnd = clip.startBeats + clip.lengthBeats;
    const clipSec = secOf(clipEnd) - t0;
    const sustain = effectiveLanesFor(doc, track).get('sustain');
    const notes: PlannedNote[] = [];
    for (const occ of noteOccurrences(clip, clip.startBeats, clipEnd)) {
      const at = occ.songBeat;
      const end = sustainedEnd(sustain, at + Math.max(0.05, occ.lengthBeats), clipEnd);
      const durSec = secOf(end) - secOf(at);
      const { eff, vel, ticks } = liveShape(occ.note, durSec);
      const on = Math.round((secOf(at) - t0) * sr);
      const expr: PlannedNote['expr'] = [];
      // the first value lands with the note, as the live path's immediate setExpression does
      const first = evaluateNoteMpeAtProgress(occ.note, 0, 0);
      expr.push([on, first.bend, first.pressure, first.timbre]);
      if (ticks) {
        const steps = Math.min(18, Math.max(4, Math.round(eff / 0.065)));
        for (let s = 1; s <= steps; s++) {
          const p = s / steps;
          const m = evaluateNoteMpeAtProgress(occ.note, p, p * eff);
          expr.push([on + Math.round(p * eff * sr), m.bend, m.pressure, m.timbre]);
        }
      }
      notes.push({ key: occ.note.key, vel, on, off: on + Math.round(eff * sr), expr });
    }
    if (!notes.length) return null;
    const key = hash(JSON.stringify([sr, Math.round(clipSec * sr), patch.params, patch.macros, track.position ?? null, notes]));
    return { key, notes, patch, clipSec, frames: Math.ceil((clipSec + FULGUR_CLIP_TAIL) * sr) };
  }

  /** The rendered clip if it is ready (null if not; a render is started when it can be). */
  get(ctx: BaseAudioContext, doc: GrooveDoc, track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number): FulgurClipAudio | null {
    const plan = this.plan(doc, track, clip, secOf, ctx.sampleRate);
    if (!plan) return null;
    const hit = this.done.get(plan.key);
    if (hit) { this.done.delete(plan.key); this.done.set(plan.key, hit); return hit; }
    void this.ensure(ctx, doc, track, clip, secOf);
    return null;
  }

  ensure(ctx: BaseAudioContext, doc: GrooveDoc, track: ArrangeTrack, clip: TimelineClip, secOf: (beat: number) => number): Promise<FulgurClipAudio | null> {
    if (!stemWorkersAvailable()) return Promise.resolve(null);
    const sr = ctx.sampleRate;
    const plan = this.plan(doc, track, clip, secOf, sr);
    if (!plan) return Promise.resolve(null);
    const hit = this.done.get(plan.key);
    if (hit) return Promise.resolve(hit);
    const run = this.pending.get(plan.key);
    if (run) return run;
    const p = this.render(ctx, track, plan)
      .then((out) => { this.store(plan.key, out); return out; })
      .catch((e) => { console.warn('[fulgur] clip render failed; it plays live', e); return null; })
      .finally(() => this.pending.delete(plan.key));
    this.pending.set(plan.key, p);
    return p;
  }

  private async render(ctx: BaseAudioContext, track: ArrangeTrack, plan: NonNullable<ReturnType<FulgurClipCache['plan']>>): Promise<FulgurClipAudio> {
    const sr = ctx.sampleRate;
    const record = async (take: number) => {
      const { inst, messages } = Instrument.createRecorder(sr, { onError: (m) => console.warn('[fulgur] clip render:', m) });
      await inst.whenReady();
      applyFulgurPatch(inst, plan.patch);
      if (take) inst.setParams([[FG_TAKE_ID, take]]);
      if (track.position) inst.setSpatial({ position: track.position });
      for (const n of plan.notes) {
        const id = inst.scheduleNoteOn(n.key, n.vel, n.on);
        for (const [f, b, pr, tb] of n.expr) inst.expressionAt(id, f, b, pr, tb);
        inst.scheduleNoteOff(id, n.off);
      }
      await inst.flush();
      return messages;
    };
    // a doubled rig: its two takes on two cores (everything after the amps adds up)
    const probe = Instrument.createRecorder(sr);
    await probe.inst.whenReady();
    applyFulgurPatch(probe.inst, plan.patch);
    const doubled = (probe.inst.paramValue(FG.DOUBLE) ?? 0) > 0.5;
    let L: Float32Array, R: Float32Array;
    if (doubled) {
      const [a, b] = await Promise.all([record(1), record(2)].map((m) => m.then((msgs) => renderStemInWorker(msgs, plan.frames, sr))));
      L = a.L; R = a.R;
      for (let i = 0; i < L.length; i++) { L[i] = tanhFast(L[i] + b.L[i]); R[i] = tanhFast(R[i] + b.R[i]); }
    } else {
      ({ L, R } = await renderStemInWorker(await record(0), plan.frames, sr));
    }
    const buffer = ctx.createBuffer(2, plan.frames, sr);
    buffer.copyToChannel(L as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(R as Float32Array<ArrayBuffer>, 1);
    return { buffer };
  }

  private store(key: string, out: FulgurClipAudio): void {
    this.done.set(key, out);
    this.floats += 2 * out.buffer.length;
    while (this.floats > MAX_CACHE_FLOATS && this.done.size > 1) {
      const [k, v] = this.done.entries().next().value as [string, FulgurClipAudio];
      this.done.delete(k);
      this.floats -= 2 * v.buffer.length;
    }
  }

  /** Render every FULGUR clip that will be heard (unmuted, solo rules) and can be rendered. */
  prepare(ctx: BaseAudioContext, doc: GrooveDoc, secOf: (beat: number) => number): Promise<void> {
    const anySolo = doc.arrangement.some((t) => t.solo);
    const jobs: Promise<unknown>[] = [];
    for (const t of doc.arrangement) {
      if (!isFulgurTrack(t) || t.mute || (anySolo && !t.solo)) continue;
      for (const c of t.clips) if (c.notes?.length) jobs.push(this.ensure(ctx, doc, t, c, secOf));
    }
    return Promise.all(jobs).then(() => undefined);
  }

  dispose(): void { this.done.clear(); this.pending.clear(); this.floats = 0; }
}

/**
 * Play a rendered clip into the track: from `offsetIntoClipSec` (a mid-clip start), to the clip's
 * end plus the ring-out. Short edge fades keep a mid-clip entry click-free.
 */
export function startFulgurClipSource(
  ctx: BaseAudioContext, dest: AudioNode, a: FulgurClipAudio,
  when: number, offsetIntoClipSec: number, clipSeconds: number,
): { src: AudioBufferSourceNode; gain: GainNode } | null {
  let t0 = when, off = Math.max(0, offsetIntoClipSec);
  if (t0 < ctx.currentTime) { off += ctx.currentTime - t0; t0 = ctx.currentTime; }
  const dur = Math.min(a.buffer.duration - off, clipSeconds - offsetIntoClipSec + FULGUR_CLIP_TAIL);
  if (dur <= 0.01) return null;
  const src = ctx.createBufferSource();
  src.buffer = a.buffer;
  const gain = ctx.createGain();
  src.connect(gain).connect(dest);
  // from the top: the clip's first attack plays untouched; joined mid-clip: a 10 ms fade in
  gain.gain.setValueAtTime(off > 0.001 ? 0.0001 : 1, t0);
  if (off > 0.001) gain.gain.linearRampToValueAtTime(1, t0 + 0.01);
  gain.gain.setValueAtTime(1, Math.max(t0 + 0.01, t0 + dur - 0.03));
  gain.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  src.start(t0, off, dur + 0.01);
  return { src, gain };
}

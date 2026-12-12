// AI audio → Chora Studio. The pieces that put a live AI take onto the timeline:
//
//   TakeClock       audio-context time → song beat for one record pass. AI notes arrive up to a
//                   couple of seconds late (and lyrics later still), often after the transport has
//                   stopped, so the pass samples the transport while it runs and maps from that.
//   AudioTakeBuffer the captured (cleaned) vocal, kept by capture-clock sample index so a pass can
//                   be cut out sample-exact even across worker hiccups (gaps become silence).
//   writeAiNote     a sung note into the armed track (same clip rules as live MIDI recording),
//                   under a known id so its lyric can land on it later.
//   applyLyrics     syllables onto notes already written.
//
// Pure: no DOM, no audio — tests/aiAudio.test.ts covers it.

import { grooveUid, type GrooveDoc, type NoteEvent } from '../beats/grooveDoc';
import { songTime } from '../beats/tempoMap';
import { contentPosAt } from '../beats/clipContent';

export class TakeClock {
  private pts: { t: number; b: number }[] = [];
  constructor(private fallbackBps = 2) {}

  /** Record where the transport is at context time `t` (call every tick while the pass runs). */
  mark(t: number, b: number): void {
    const last = this.pts[this.pts.length - 1];
    if (last && t <= last.t + 1e-4) return;
    this.pts.push({ t, b });
  }
  get startTime(): number { return this.pts.length ? this.pts[0].t : NaN; }
  get endTime(): number { return this.pts.length ? this.pts[this.pts.length - 1].t : NaN; }
  get empty(): boolean { return !this.pts.length; }

  /** Song beat heard at context time `t`. Straight between marks; across a loop wrap or past the
   *  last mark it carries on at the tempo it was running at. */
  beatAt(t: number): number | null {
    const p = this.pts;
    if (!p.length) return null;
    let i = 0;
    while (i + 1 < p.length && p[i + 1].t <= t) i++;
    const a = p[i];
    if (t < a.t) return a.b - (a.t - t) * this.slope(0);
    const n = p[i + 1];
    if (n && n.b >= a.b) return a.b + ((t - a.t) / (n.t - a.t)) * (n.b - a.b);
    return a.b + (t - a.t) * this.slope(i);
  }

  /** Beats per second around mark `i` (the segment into it, else out of it). */
  private slope(i: number): number {
    const p = this.pts;
    for (const [x, y] of [[i - 1, i], [i, i + 1]]) {
      const a = p[x], b = p[y];
      if (a && b && b.t > a.t && b.b >= a.b) return (b.b - a.b) / (b.t - a.t);
    }
    return this.fallbackBps;
  }
}

export class AudioTakeBuffer {
  private blocks: { n0: number; data: Float32Array }[] = [];
  private samples = 0;
  constructor(private maxSamples = 48000 * 60 * 15) {}

  push(data: Float32Array, n0: number): void {
    this.blocks.push({ n0, data });
    this.samples += data.length;
    while (this.samples > this.maxSamples && this.blocks.length > 1) this.samples -= this.blocks.shift()!.data.length;
  }
  get firstIndex(): number { return this.blocks.length ? this.blocks[0].n0 : NaN; }
  get lastIndex(): number { const b = this.blocks[this.blocks.length - 1]; return b ? b.n0 + b.data.length : NaN; }

  /** Samples [from, to) on the capture clock; anything not captured reads as silence. */
  slice(from: number, to: number): Float32Array {
    const out = new Float32Array(Math.max(0, Math.round(to - from)));
    for (const { n0, data } of this.blocks) {
      const a = Math.max(from, n0), b = Math.min(to, n0 + data.length);
      if (b > a) out.set(data.subarray(a - n0, b - n0), a - from);
    }
    return out;
  }
  /** Forget everything before capture index `n` (a finished pass). */
  dropBefore(n: number): void {
    while (this.blocks.length && this.blocks[0].n0 + this.blocks[0].data.length <= n) this.samples -= this.blocks.shift()!.data.length;
  }
  clear(): void { this.blocks = []; this.samples = 0; }
}

export interface AiNoteWrite { id: string; startBeats: number; endBeats: number; key: number; vel: number; lyric?: string }

/** A sung note onto an instrument track — into the clip under it, else a new bar-aligned clip.
 *  Same rules as commitRecordedNote (midiRouting), with the caller's id. Returns false when the
 *  track is gone or the id is already there. Mutates `d`. */
export function writeAiNote(d: GrooveDoc, trackId: string, n: AiNoteWrite): boolean {
  const track = d.arrangement.find((t) => t.id === trackId);
  if (!track || track.kind !== 'instrument') return false;
  if (track.clips.some((c) => c.notes?.some((x) => x.id === n.id))) return false;
  const start = Math.max(0, n.startBeats);
  const lengthBeats = Math.max(0.0625, n.endBeats - start);
  let clip = track.clips.find((c) => !c.audio && start >= c.startBeats - 1e-9 && start < c.startBeats + c.lengthBeats);
  if (!clip) {
    const bar = songTime(d).meter.at(start);
    clip = { id: grooveUid(), startBeats: bar.startBeat, lengthBeats: bar.lenBeats, notes: [] };
    track.clips.push(clip);
  }
  if (!clip.notes) clip.notes = [];
  const note: NoteEvent = {
    id: n.id,
    startBeats: contentPosAt(clip, start) ?? start - clip.startBeats,
    lengthBeats,
    key: n.key,
    vel: Math.max(1, Math.min(127, Math.round(n.vel))),
    ...(n.lyric ? { lyric: n.lyric } : {}),
  };
  clip.notes.push(note);
  if (!clip.loop) {
    const relEnd = note.startBeats + lengthBeats;
    if (relEnd > clip.lengthBeats) {
      const barLen = songTime(d).meter.at(clip.startBeats).lenBeats;
      clip.lengthBeats = Math.ceil(relEnd / barLen) * barLen;
    }
  }
  return true;
}

/** Set (or clear) the lyric of notes by id on a track. Returns how many notes changed. Mutates `d`. */
export function applyLyrics(d: GrooveDoc, trackId: string, lyrics: Map<string, string>): number {
  const track = d.arrangement.find((t) => t.id === trackId);
  if (!track) return 0;
  let changed = 0;
  for (const c of track.clips) for (const n of c.notes ?? []) {
    if (!lyrics.has(n.id)) continue;
    const text = lyrics.get(n.id) || undefined;
    if (n.lyric === text) continue;
    if (text) n.lyric = text; else delete n.lyric;
    changed++;
  }
  return changed;
}

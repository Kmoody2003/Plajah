// Glass's playlist: patterns painted onto tracks as clips. It edits the same `doc.arrangement`
// the Timeline arranges and song mode plays, so a clip painted here IS a Timeline clip.
// Clips written by MEKA's song sections (`sectionId`) belong to the scenes: painting skips
// them and erasing leaves them alone (change the scene instead).

import type { ArrangeTrack, GrooveDoc, Pattern, TimelineClip } from './grooveDoc';
import { grooveUid } from './grooveDoc';
import { groupColor, patternGroup } from './songSections';

/** A pattern's length in beats (16 steps = one 4/4 bar). */
export function patternBeats(p: Pick<Pattern, 'length'>): number {
  return Math.max(1, (p.length || 16) / 4);
}

/** The clip covering a beat on a track, if any. */
export function clipAt(track: ArrangeTrack, beat: number): TimelineClip | undefined {
  return track.clips.find((c) => beat >= c.startBeats - 1e-9 && beat < c.startBeats + c.lengthBeats - 1e-9);
}

/** Tracks the playlist can paint patterns onto. */
export function paintableTracks(doc: GrooveDoc): ArrangeTrack[] {
  return doc.arrangement.filter((t) => t.kind === 'pattern' && !t.padOwned && !t.isFolder && !t.foreign);
}

/**
 * Paint one clip of `patternId` starting at `startBeats` (already snapped by the caller).
 * Returns the new clip, or null when something is already there or the track can't take it.
 * The clip is trimmed so it never runs into the next clip on the track.
 */
export function paintPatternClip(doc: GrooveDoc, trackId: string, startBeats: number, patternId: string): TimelineClip | null {
  const track = doc.arrangement.find((t) => t.id === trackId);
  const pat = doc.patterns.find((p) => p.id === patternId);
  if (!track || !pat || track.kind !== 'pattern' || track.padOwned || track.foreign) return null;
  const start = Math.max(0, startBeats);
  if (clipAt(track, start)) return null;
  const next = track.clips.filter((c) => c.startBeats > start).reduce((m, c) => Math.min(m, c.startBeats), Infinity);
  const len = Math.min(patternBeats(pat), next - start);
  if (len <= 0) return null;
  const clip: TimelineClip = { id: grooveUid(), startBeats: start, lengthBeats: len, patternId };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.startBeats - b.startBeats);
  return clip;
}

/** Remove a hand-painted clip. Scene-section clips stay: they follow the scenes. */
export function erasePlaylistClip(doc: GrooveDoc, trackId: string, clipId: string): boolean {
  const track = doc.arrangement.find((t) => t.id === trackId);
  const clip = track?.clips.find((c) => c.id === clipId);
  if (!track || !clip || clip.sectionId) return false;
  track.clips = track.clips.filter((c) => c.id !== clipId);
  return true;
}

/** A new empty pattern track, coloured for the pattern's Group, after the other pattern tracks. */
export function addPatternTrack(doc: GrooveDoc, forPattern?: Pattern): ArrangeTrack {
  const n = paintableTracks(doc).length + 1;
  const g = forPattern ? patternGroup(forPattern) : 0;
  const track: ArrangeTrack = {
    id: grooveUid(), kind: 'pattern', name: `Pattern ${n}`, color: groupColor(doc, g),
    mute: false, solo: false, gainDb: 0, pan: 0, clips: [],
  };
  const after = doc.arrangement.reduce((idx, t, i) => (t.kind === 'pattern' && !t.padOwned ? i + 1 : idx), 0);
  doc.arrangement.splice(after, 0, track);
  return track;
}

/** How many bars the playlist should show: the song's end plus room, at least `min`. */
export function playlistBars(doc: GrooveDoc, min = 16): number {
  let end = 0;
  for (const t of doc.arrangement) for (const c of t.clips) end = Math.max(end, c.startBeats + c.lengthBeats);
  const bars = Math.ceil(end / 4) + 4;
  return Math.max(min, Math.ceil(bars / 4) * 4);
}

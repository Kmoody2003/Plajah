// When Vesper sings on 8.9 Blue Lantern, and what. Deterministic from the broadcast clock like the
// rest of the channel: every screen, and the render worker hours ahead, agree on the same answer.
//
// She sings the head of a 32-bar tune and comes back for the last eight bars of the out chorus. The
// lead horn lays out under her, but only when her vocal is actually loaded; otherwise the tune plays
// as written (instrumental fallback), so the broadcast never breaks.

import type { ScheduledTune, TunePlan } from '../jazz/plan';
import { DEFAULT_VERSIONS, songsOnAir, type SongDoc, type SongVersion } from './songBank';
import type { VoiceId } from './voices';

/** Bump when the melody writer or the render changes, so every vocal is sung again. */
export const SINGER_REV = 1;


export interface VocalAssignment {
  song: SongDoc;
  version: SongVersion;
  voice: VoiceId;
  /** The rendition's frame seed: her melody is written from it, so every airing sings the same. */
  frameSeed: number;
  /** Score-time windows where she sings (seconds from the top of the tune). */
  windows: Array<[number, number]>;
  /** Bars where her lines start: the head, and the last A of the out chorus. */
  startBars: { head: number; reprise: number | null };
  /** Stable key for the rendered vocal (Storage singer/v1/<key>.mp3). */
  key: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function vocalWindows(plan: TunePlan): VocalAssignment['startBars'] & { windows: Array<[number, number]> } | null {
  if (plan.style === 'intermission' || plan.chorus.length !== 32) return null;
  if (plan.form !== 'ballad' && plan.form !== 'aaba') return null;
  const head = plan.sections.find((s) => s.kind === 'head');
  if (!head || head.bars < 32 || head.chartOffset) return null;
  const out = plan.sections.find((s) => s.kind === 'headOut' && s.bars >= 32);
  const barSec = (4 * 60) / plan.bpm;
  const windows: Array<[number, number]> = [[head.startBar * barSec, (head.startBar + 32) * barSec]];
  const reprise = out ? out.startBar + 24 : null;
  if (reprise != null) windows.push([reprise * barSec, (reprise + 8) * barSec]);
  return { head: head.startBar, reprise, windows };
}

/**
 * Her assignment for a scheduled tune: only tunes the planner gave her (plan.vocal, see rotation.ts).
 * The key names the rendition (song, style, mode, voice, frame), not the airing, so every airing of
 * a rendition in its week plays the same render over a new band.
 */
export function vocalFor(tune: ScheduledTune, songs: SongDoc[] = songsOnAir()): VocalAssignment | null {
  const v = tune.plan.vocal;
  if (!v) return null;
  const song = songs.find((s) => s.id === v.songId);
  if (!song) return null;
  const w = vocalWindows(tune.plan);
  if (!w) return null;
  const version = (song.versions.length ? song.versions : DEFAULT_VERSIONS).find((x) => x.style === v.style && x.mode === v.mode)
    ?? { style: v.style, mode: v.mode as SongVersion['mode'] };
  const voice = v.voice as VoiceId;
  const key = `v${SINGER_REV}-${hash(`${song.id}|${v.style}|${v.mode}|${voice}|${v.frameSeed}`).toString(36)}`;
  return { song, version, voice, frameSeed: v.frameSeed, windows: w.windows, startBars: { head: w.head, reprise: w.reprise }, key };
}

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
// Public download token for Vesper's rendered vocals only (set on each object at upload).
export const SINGER_TOKEN = 'vesper-singer-v1-3b8f1c2e';
export const vocalUrl = (key: string) => `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`singer/v1/${key}.mp3`)}?alt=media&token=${SINGER_TOKEN}`;

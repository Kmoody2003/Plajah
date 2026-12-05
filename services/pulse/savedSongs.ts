// Pulse 8.3 — songs a viewer saves to Chora, and their full-quality playback.
//
// Live, every screen plays a lighter print so it keeps up with the clock (a lighter ONDA pad always,
// and Hybrid or Fast on screens that can't render Studio in real time). When a viewer saves a song
// ("Save to Chora", components/tv/PulseRemixCard.tsx), two things land in their account:
//   • the full project in Chora Studio (routes/pulseRemix.ts writes it on the server), and
//   • a track in their private Chora playlist "Saved from Pulse 8.3".
// The playlist track holds no audio file. It holds the song's ticket, and the player rebuilds the
// exact song from it (services/pulse/remix.ts rebuildPulseSong) and prints it at Studio with the full
// pad as it plays (SavedSongPlayer: it starts once enough is printed to play straight through,
// and catches up if the device falls behind). No audio file is stored anywhere: the saved song is
// the project (raw music data). A WAV or MP3 exists only when the viewer opens the project in Chora
// Studio and bounces one. Songs nobody saves are gone after their claim window, as before.

import { doc, getDoc, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../firebase';
import { PHRASE_BEATS, renderPulsePhrase } from './phraseRenderer';
import { rebuildPulseSong, songWindow, type PulseRemixTicket } from './remix';
import type { PulseTrack } from './trackGenerator';
import { loadPulseTaste } from './tasteClient';

/** What a saved song's Chora track carries instead of an audio URL. */
export interface PulseSavedRef {
  ticket: PulseRemixTicket;
  /** Where the project lives in Chora Studio. */
  prodId: string;
  grooveId: string;
  styleId: string;
}

export const PULSE_SAVED_ARTIST = 'Pulse 8.3';
export const pulseSavedPlaylistId = (uid: string): string => `playlist_pulse_${uid}`;
export const pulseSavedTrackId = (uid: string, t: Pick<PulseRemixTicket, 'hourMs' | 'index'>): string =>
  `ptrack_pulse_${uid}_${t.hourMs}_${t.index}`;

const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o));

/** Put a saved song in the viewer's private "Saved from Pulse 8.3" playlist. Safe to call twice. */
export async function addSavedSongToChora(
  user: User,
  song: { ticket: PulseRemixTicket; title: string; prodId: string; grooveId: string },
): Promise<{ playlistId: string; trackId: string }> {
  const uid = user.uid;
  const win = songWindow(song.ticket.hourMs, song.ticket.index);
  const trackId = pulseSavedTrackId(uid, song.ticket);
  const playlistId = pulseSavedPlaylistId(uid);
  const now = Date.now();
  const pulseSong: PulseSavedRef = {
    ticket: song.ticket, prodId: song.prodId, grooveId: song.grooveId, styleId: win?.plan.styleId ?? '',
  };
  // `url` stays empty: the player prints the song from `pulseSong` (contexts/GlobalPlayerContext.tsx).
  await setDoc(doc(db, 'personal_tracks', trackId), clean({
    id: trackId,
    ownerId: uid,
    title: song.title,
    artist: PULSE_SAVED_ARTIST,
    url: '',
    duration: win ? Math.round(win.plan.durationSec) : undefined,
    albumTitle: 'Saved from Pulse 8.3',
    isPersonalMedia: true,
    isGlobalArchive: false,
    rightsOwnerId: uid,
    pulseSong,
    timestamp: now,
  }), { merge: true });

  const ref = doc(db, 'personal_playlists', playlistId);
  const snap = await getDoc(ref).catch(() => null);
  if (snap?.exists()) {
    await updateDoc(ref, { trackIds: arrayUnion(trackId), updatedAt: now });
  } else {
    await setDoc(ref, {
      id: playlistId,
      ownerId: uid,
      title: 'Saved from Pulse 8.3',
      description: 'Songs you saved from Pulse 8.3. Each one plays back at full quality from its project.',
      trackIds: [trackId],
      timestamp: now,
      updatedAt: now,
    });
  }
  return { playlistId, trackId };
}

// ── Full-quality playback, printed as it plays ─────────────────────────────────────────────────

/** Never start with less than this printed ahead (or the whole song, if it is shorter). */
const START_LEAD_SEC = 30;
/** Sources are scheduled this far ahead of the playhead. */
const SCHEDULE_AHEAD_SEC = 2;
/** A phrase that isn't printed this close to its start pauses playback until the print catches up. */
const STALL_MARGIN_SEC = 0.25;

/** How much must be printed ahead before playback can run to the end without stopping, given how
 *  long a phrase takes to print against how long it plays (`ratio`, print seconds per audio second).
 *  A print faster than real time needs only START_LEAD_SEC; a slower one needs the gap it loses
 *  over the rest of the song, plus a phrase of margin. */
export function startLeadSec(remainingSec: number, phraseSec: number, ratio: number): number {
  const lose = ratio > 1 ? remainingSec * (1 - 1 / ratio) + phraseSec : 0;
  return Math.min(remainingSec, Math.max(START_LEAD_SEC, lose));
}

export interface SavedSongPlayerHooks {
  /** 0..1 towards being able to start (or restart after catching up). */
  onPreparing?: (progress: number, reason: 'start' | 'catch-up') => void;
  /** Playback started or resumed after preparing. */
  onReady?: () => void;
  /** Paused while preparing, or stopped for good. */
  onIdle?: () => void;
}

/**
 * Plays a saved song straight from its project: phrases print at Studio with the full pad, in order,
 * and play as soon as enough is printed that the rest will keep up. Same shape as the decode
 * fallback player (services/audioFormatService.ts DecodedAudioPlayer), so the global player can
 * pause, resume, seek and stop it like any other source. The printed phrases live in memory for as
 * long as the song is loaded (seeking back is instant) and are dropped on stop. Nothing is written
 * to disk.
 */
export class SavedSongPlayer {
  readonly duration: number;
  private readonly phraseSec: number;
  private readonly total: number;
  private readonly printed: (AudioBuffer | undefined)[] = [];
  private printedUpTo = 0; // phrases 0..printedUpTo-1 are printed
  private ratio = 1; // print seconds per audio second, worst seen
  private stopped = false;
  private printing: Promise<void> | null = null;

  private playing = false; // audible now
  private want = false; // the listener wants it playing
  private pos = 0; // song seconds at `baseCtx`
  private baseCtx = 0;
  private sources = new Map<number, AudioBufferSourceNode>();
  private timer = 0;
  private endedCb: (() => void) | null = null;
  private waiters: Array<() => void> = [];
  private gen = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly dest: AudioNode,
    private readonly track: PulseTrack,
    private readonly hooks: SavedSongPlayerHooks = {},
  ) {
    this.phraseSec = (PHRASE_BEATS * 60) / track.bpm;
    this.total = Math.ceil((track.bars * 4) / PHRASE_BEATS);
    this.duration = (track.bars * 4 * 60) / track.bpm;
  }

  /** Prints every phrase in order, once. A failure stops the print and is raised to whoever waits. */
  private printAll(): void {
    if (this.printing) return;
    this.printing = (async () => {
      try {
        for (let k = 0; k < this.total && !this.stopped; k++) {
          const t0 = performance.now();
          const { buffer } = await renderPulsePhrase(this.track, k, { tier: 'studio' });
          if (this.stopped) return;
          const r = (performance.now() - t0) / 1000 / this.phraseSec;
          // The first phrase carries one-off warm-up, so it can't set the pace alone; after it, the
          // slowest phrase seen does.
          this.ratio = k === 0 ? Math.min(r, 3) : k === 1 ? r : Math.max(this.ratio, r);
          this.printed[k] = buffer;
          this.printedUpTo = k + 1;
          this.waiters.splice(0).forEach((w) => w());
        }
      } catch (e) {
        this.failed = e instanceof Error ? e : new Error(String(e));
        this.waiters.splice(0).forEach((w) => w());
      }
    })();
  }

  private failed: Error | null = null;

  /** Seconds printed ahead of song position `at`, without gaps. */
  private aheadOf(at: number): number {
    return Math.max(0, this.printedUpTo * this.phraseSec - at);
  }

  private leadNeeded(at: number): number {
    return startLeadSec(Math.max(0, this.duration - at), this.phraseSec, this.ratio);
  }

  /** Resolves when enough is printed ahead of `at` to play on without stopping. */
  private async waitForLead(at: number, reason: 'start' | 'catch-up'): Promise<void> {
    this.printAll();
    for (;;) {
      if (this.stopped) return;
      if (this.failed) throw this.failed;
      const need = this.leadNeeded(at);
      const have = this.aheadOf(at);
      if (have >= need - 1e-6 || this.printedUpTo >= this.total) return;
      this.hooks.onPreparing?.(Math.min(0.99, have / Math.max(1e-3, need)), reason);
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }

  async play(offsetSeconds?: number): Promise<void> {
    if (this.stopped) return;
    if (offsetSeconds !== undefined) this.pos = Math.max(0, Math.min(this.duration, offsetSeconds));
    this.halt();
    this.want = true;
    const gen = ++this.gen;
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    try { await this.waitForLead(this.pos, 'start'); } catch (e) { this.want = false; this.hooks.onIdle?.(); throw e; }
    // A later play, seek or pause took over while this one waited.
    if (gen !== this.gen || !this.want || this.stopped || this.playing) return;
    this.begin();
    this.hooks.onReady?.();
  }

  /** Move while paused, without starting. */
  seekTo(seconds: number): void {
    this.halt();
    this.pos = Math.max(0, Math.min(this.duration, seconds));
  }

  pause(): number {
    this.gen++;
    this.want = false;
    this.hooks.onIdle?.();
    this.halt();
    return this.pos;
  }

  stop(): void {
    this.hooks.onIdle?.();
    this.stopped = true;
    this.want = false;
    this.halt();
    this.printed.length = 0;
    this.waiters.splice(0).forEach((w) => w());
  }

  currentTime(): number {
    if (!this.playing) return this.pos;
    return Math.min(this.duration, this.pos + (this.ctx.currentTime - this.baseCtx));
  }

  onEnded(cb: () => void): void { this.endedCb = cb; }

  /** Stop every source and freeze the position. */
  private halt(): void {
    if (this.playing) this.pos = this.currentTime();
    this.playing = false;
    window.clearInterval(this.timer);
    this.timer = 0;
    this.sources.forEach((s) => { try { s.stop(); } catch { /* */ } });
    this.sources.clear();
  }

  private begin(): void {
    this.baseCtx = this.ctx.currentTime + 0.06;
    this.playing = true;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 100);
  }

  /** Schedule every printed phrase that sounds within the next SCHEDULE_AHEAD_SEC; stall if the
   *  next one isn't printed in time; end at the song's end. */
  private tick(): void {
    if (!this.playing || this.stopped) return;
    const now = this.currentTime();
    if (now >= this.duration - 1e-3) {
      this.halt();
      this.pos = this.duration;
      this.want = false;
      this.endedCb?.();
      return;
    }
    const horizon = now + SCHEDULE_AHEAD_SEC;
    const first = Math.max(0, Math.floor(now / this.phraseSec) - 2); // earlier phrases' tails still ring
    for (let k = first; k < this.total && k * this.phraseSec < horizon; k++) {
      if (this.sources.has(k)) continue;
      const buf = this.printed[k];
      const startAt = k * this.phraseSec; // song seconds
      if (!buf) {
        if (startAt - now < STALL_MARGIN_SEC) { void this.catchUp(); return; }
        continue;
      }
      const into = Math.max(0, this.pos - startAt);
      if (into >= buf.duration) continue; // already rung out
      const when = this.baseCtx + (startAt + into - this.pos);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.dest);
      src.start(Math.max(this.ctx.currentTime, when), into);
      src.onended = () => { if (this.sources.get(k) === src) this.sources.delete(k); };
      this.sources.set(k, src);
    }
  }

  /** The print fell behind: pause, wait for enough lead again, carry on from the same spot. */
  private async catchUp(): Promise<void> {
    if (!this.playing) return;
    this.halt();
    try {
      await this.waitForLead(this.pos, 'catch-up');
    } catch (e) {
      console.warn('[pulse] saved song print failed:', e);
      this.want = false;
      this.hooks.onIdle?.();
      return;
    }
    if (this.want && !this.stopped && !this.playing) {
      this.begin();
      this.hooks.onReady?.();
    }
  }
}

/** Rebuild a saved song exactly as it aired, ready to play through SavedSongPlayer. */
export async function rebuildSavedSong(ticket: PulseRemixTicket): Promise<PulseTrack> {
  const win = songWindow(ticket.hourMs, ticket.index);
  if (!win) throw new Error('That is not a Pulse song.');
  let taste = null;
  if (ticket.tasteDay) {
    taste = await loadPulseTaste(ticket.tasteDay, 10_000);
    if (!taste) throw new Error('Could not reach Plajah to rebuild this song. Try again.');
  }
  return rebuildPulseSong(ticket, win.plan, taste);
}

/** Open a saved song's Chora track for the global player (contexts/GlobalPlayerContext.tsx), with a
 *  small note while it gets ready. */
export async function openSavedPulseSong(ref: PulseSavedRef, title: string, ctx: AudioContext, dest: AudioNode): Promise<SavedSongPlayer> {
  const toast = prepToast(title);
  let track: PulseTrack;
  try {
    track = await rebuildSavedSong(ref.ticket);
  } catch (e) {
    toast.done();
    throw e;
  }
  return new SavedSongPlayer(ctx, dest, track, {
    onPreparing: (p, reason) => toast.set(p, reason),
    onReady: () => toast.hide(),
    onIdle: () => toast.hide(),
  });
}

// ── A small progress note, outside any React tree (the player can start a song from anywhere) ──

function prepToast(title: string): { set: (p: number, reason?: 'start' | 'catch-up') => void; hide: () => void; done: () => void } {
  const none = { set: () => {}, hide: () => {}, done: () => {} };
  if (typeof document === 'undefined') return none;
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText = [
    'position:fixed', 'left:50%', 'bottom:96px', 'transform:translateX(-50%)', 'z-index:2147483000',
    'max-width:min(360px,calc(100vw - 32px))', 'padding:10px 14px', 'border-radius:14px',
    'background:rgba(10,10,14,0.82)', 'backdrop-filter:blur(14px)', '-webkit-backdrop-filter:blur(14px)',
    'border:1px solid rgba(255,255,255,0.12)', 'color:rgba(255,255,255,0.9)',
    'font:500 12px/1.4 Outfit,system-ui,sans-serif', 'pointer-events:none',
  ].join(';');
  const line = document.createElement('div');
  const bar = document.createElement('div');
  bar.style.cssText = 'margin-top:8px;height:3px;border-radius:2px;background:rgba(255,255,255,0.12);overflow:hidden';
  const fill = document.createElement('div');
  fill.style.cssText = 'height:100%;width:0%;background:linear-gradient(90deg,#8B5CF6,#FF2BD6);transition:width .3s';
  bar.appendChild(fill);
  el.append(line, bar);
  let shown = false;
  const set = (p: number, reason: 'start' | 'catch-up' = 'start') => {
    line.textContent = reason === 'start'
      ? `Getting “${title}” ready at full quality · ${Math.round(p * 100)}%. It plays from its project, so it starts once enough is ready to play straight through.`
      : `Catching up so “${title}” keeps full quality · ${Math.round(p * 100)}%`;
    fill.style.width = `${Math.round(p * 100)}%`;
    if (!shown) { document.body.appendChild(el); shown = true; }
  };
  const hide = () => { if (shown) { el.remove(); shown = false; } };
  return { set, hide, done: hide };
}

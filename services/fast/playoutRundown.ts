// playoutRundown — a channel's schedule as the list the playout server follows (rust/plajah-playout, rundown.rs).
//
// The schedule says what airs in seconds and slots; the server wants files and frames. Every item carries its
// own absolute start, so a list written again later says the same about anything it already contained: the
// server keeps playing through the update.
import type { FastChannelSchedule, FastChannelSlot } from '../../types';
import { resolveSlotMedia, scheduleGrid } from '../fastChannelTimeline';

export interface RundownItem { id: string; title: string; path: string; start: number; frames: number; at: number; /** The ad break it belongs to. */ ad?: string; /** Its subtitle file. */ captions?: string }
/** Time set aside for adverts, sold or not: the server tells cable companies and TV platforms about it (cue.rs). */
export interface RundownBreak { id: string; at: number; frames: number }
export interface Rundown { rate: [number, number]; begins: number; repeat: false; filler: string | null; items: RundownItem[]; breaks?: RundownBreak[] }

/** One fixed point for all rundowns: frames are counted from here, so item names survive a rewrite. */
export const PLAYOUT_EPOCH = Date.UTC(2026, 0, 1);

export interface RundownOptions {
  fromMs: number;
  hours?: number;
  /** Frames per second as a fraction; 59.94 is [60000, 1001]. */
  rate?: [number, number];
  /** A checked file on the playout disk for this slot's video (or its address), or null while there is none. */
  file: (url: string, slot: FastChannelSlot) => { path: string; seconds: number; captions?: string } | null;
  /** The spots of a break, already chosen and placed (services/fast/breakPlan). Seconds from the break's start. */
  breakFiles?: (slot: FastChannelSlot, startMs: number, seconds: number) => Array<{ id: string; title: string; path: string; at: number; seconds: number }>;
  filler?: string | null;
  /** Set when the channel also goes out as a live feed for everybody: why a slot may not (services/fast/publicFeed). */
  keepOut?: (slot: FastChannelSlot) => string | null;
}

/** What could not be put in the list, and when it is due: this is the alarm the operator must see today, not tonight. */
export interface RundownGap { atMs: number; seconds: number; title: string; why: 'no file' | 'file too short' | 'live' | 'break' | 'off air' | 'held film' | 'members only' }

export function buildRundown(schedule: FastChannelSchedule, o: RundownOptions): { rundown: Rundown; gaps: RundownGap[] } {
  const rate = o.rate ?? [60000, 1001];
  const frames = (sec: number) => Math.round((sec * rate[0]) / rate[1]);
  const frameAt = (ms: number) => Number(((BigInt(Math.round(ms) - PLAYOUT_EPOCH) * 1000n + 500n) * BigInt(rate[0])) / (BigInt(rate[1]) * 1_000_000n));
  const items: RundownItem[] = [];
  const gaps: RundownGap[] = []; const breaks: RundownBreak[] = [];
  const add = (id: string, title: string, path: string, startSec: number, atMs: number, seconds: number, more: Pick<RundownItem, 'ad' | 'captions'> = {}) => {
    // Counted from one picture to the other, as the server does (rundown.rs, frame_at). A length rounded by itself leaves a
    // gap of one picture before the next item, and the server would then not open that one ahead of time.
    const n = frameAt(atMs + seconds * 1000) - frameAt(atMs);
    if (n > 0) items.push({ id, title, path, start: Math.max(0, frames(startSec)), frames: n, at: Math.round(atMs), ...more });
  };
  for (const { slot, startMs, stopMs } of scheduleGrid(schedule, o.fromMs, o.fromMs + (o.hours ?? 26) * 3_600_000)) {
    const seconds = (stopMs - startMs) / 1000;
    const gap = (why: RundownGap['why'], title: string, atMs = startMs, sec = seconds) => gaps.push({ atMs, seconds: sec, title, why });
    if (!slot) { gap('off air', 'Off air'); continue; }
    if (slot.type === 'AD_BREAK') {
      breaks.push({ id: slot.id, at: Math.round(startMs), frames: frameAt(stopMs) - frameAt(startMs) });
      const spots = o.breakFiles?.(slot, startMs, seconds) ?? [];
      for (const s of spots) if (s.at >= 0 && s.at < seconds) add(`${slot.id}/${s.id}`, s.title, s.path, 0, startMs + s.at * 1000, Math.min(s.seconds, seconds - s.at), { ad: slot.id });
      if (!spots.length) gap('break', 'Ad Break');
      continue;
    }
    const m = resolveSlotMedia(slot);
    if (m.kind === 'LIVE') { gap('live', m.title); continue; }
    const no = o.keepOut?.(slot); if (no) { gap(no as RundownGap['why'], m.title); continue; }
    const url = m.muxPlaybackId ? `https://stream.mux.com/${m.muxPlaybackId}.m3u8` : m.url || '';
    const f = o.file(url, slot);
    if (!f) { gap('no file', m.title); continue; }
    const from = m.startSec || 0;
    // Up to 2 s short: the server holds the last picture (air.rs), so it still counts as filled.
    const real = Math.min(seconds, f.seconds - from);
    const have = real > 0 && seconds - real <= 2 ? seconds : real;
    if (have > 0) add(slot.id, m.title, f.path, from, startMs, have, f.captions ? { captions: f.captions } : {});
    if (seconds - have > 0.5) gap('file too short', m.title, startMs + Math.max(0, have) * 1000, seconds - Math.max(0, have));
  }
  return { rundown: { rate, begins: PLAYOUT_EPOCH, repeat: false, filler: o.filler ?? null, items, breaks }, gaps };
}

/** What airs over the coming days and when, by library id: for the server's file mover, which looks further ahead than the rundown. */
export function comingAirings(schedule: FastChannelSchedule, fromMs: number, untilMs: number, id: (url: string, slot: FastChannelSlot) => string | null): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const { slot, startMs } of scheduleGrid(schedule, fromMs, untilMs)) {
    if (!slot || slot.type === 'AD_BREAK') continue;
    const m = resolveSlotMedia(slot); if (m.kind === 'LIVE') continue;
    const k = id(m.muxPlaybackId ? `https://stream.mux.com/${m.muxPlaybackId}.m3u8` : m.url || '', slot); if (k) out.push([k, Math.round(startMs)]);
  }
  return out;
}

/**
 * A rewritten list for a channel an operator has changed. Whatever started before now stays as it was, back to the
 * item that was on when the first change was made: the delay the channel runs with is counted from there, and a
 * different past would move what is on air this second.
 */
export function keepAired(old: Rundown, next: Rundown, firstEditMs: number, nowMs: number): RundownItem[] {
  if (old.begins !== next.begins || old.rate[0] !== next.rate[0] || old.rate[1] !== next.rate[1]) return next.items;
  const past = old.items.filter((i) => i.at <= nowMs);
  let first = past.length - 1;
  while (first > 0 && past[first].at > firstEditMs) first--;
  return [...past.slice(Math.max(0, first)), ...next.items.filter((i) => i.at > nowMs)];
}

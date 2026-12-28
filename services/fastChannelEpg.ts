// Plajah FAST — EPG + feed generation (pure, no Firebase). Turns a channel's looping slot schedule
// into wall-clock programming and emits the industry formats platform guides ingest: XMLTV (the
// EPG) and MRSS (the content feed). The times come from scheduleGrid, the same rules the player follows.

import { resolveSlotMedia, scheduleGrid } from './fastChannelTimeline';

export interface EpgProgramme { start: number; stop: number; title: string; desc?: string; }
export interface EpgChannel {
  id: string;          // stable guide id, e.g. plajah.<ownerId>
  name: string;
  number?: number;
  category?: string;
  logoUrl?: string;
}
export interface MrssItem { id: string; title: string; description?: string; url: string; thumbnailUrl?: string; durationSec?: number; }

/** A channel's guide from its schedule. Titles only; the times are the player's (services/fastChannelTimeline). */
export function buildProgramGuide(schedule: Parameters<typeof scheduleGrid>[0], fromMs: number, hoursAhead = 24): EpgProgramme[] {
  return scheduleGrid(schedule, fromMs, fromMs + hoursAhead * 3_600_000).map(({ slot, startMs, stopMs }) => ({
    start: startMs, stop: stopMs,
    title: !slot ? 'Schedule resumes at midnight' : slot.type === 'AD_BREAK' ? 'Ad Break' : resolveSlotMedia(slot).title,
  }));
}

/** The guide TV platforms want: every minute covered, adverts and short pieces between films part of what they are in, and a film cut up by breaks listed once. */
export function buildPlatformGuide(schedule: Parameters<typeof scheduleGrid>[0], fromMs: number, hoursAhead = 14 * 24): EpgProgramme[] {
  const out: EpgProgramme[] = []; const until = fromMs + hoursAhead * 3_600_000;
  for (const { slot, startMs, stopMs } of scheduleGrid(schedule, fromMs, until)) {
    const last = out[out.length - 1]; const small = slot && (slot.type === 'AD_BREAK' || slot.type === 'BUMPER'); const title = !slot ? 'To be announced' : resolveSlotMedia(slot).title; const start = last ? last.stop : fromMs;
    if (last && (small || title === last.title && startMs - last.stop < 1000)) last.stop = stopMs; else if (small) out.push({ start, stop: stopMs, title: '' }); else if (last && !last.title) { last.title = title; last.stop = stopMs; } else out.push({ start, stop: stopMs, title });
  }
  return out.filter((p) => p.title && p.stop > p.start);
}

/** What's on now + next, from the same guide. */
export function nowAndNext(schedule: Parameters<typeof scheduleGrid>[0], atMs = Date.now()): { now?: EpgProgramme; next?: EpgProgramme } {
  const g = buildProgramGuide(schedule, atMs, 25);
  const now = g.find(p => atMs >= p.start && atMs < p.stop);
  return { now, next: g.find(p => p.start >= (now?.stop ?? atMs)) };
}

const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmltvTime = (ms: number): string => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())} +0000`;
};

/** XMLTV document for one or more channels (each with its computed programmes). */
export function buildXmltv(entries: { channel: EpgChannel; programmes: EpgProgramme[] }[]): string {
  const channels = entries.map(({ channel: c }) => {
    const nums = c.number != null ? `\n    <display-name>${c.number}</display-name>` : '';
    const icon = c.logoUrl ? `\n    <icon src="${esc(c.logoUrl)}" />` : '';
    return `  <channel id="${esc(c.id)}">\n    <display-name>${esc(c.name)}</display-name>${nums}${icon}\n  </channel>`;
  }).join('\n');
  const programmes = entries.flatMap(({ channel: c, programmes: ps }) =>
    ps.map(p =>
      `  <programme start="${xmltvTime(p.start)}" stop="${xmltvTime(p.stop)}" channel="${esc(c.id)}">\n` +
      `    <title lang="en">${esc(p.title)}</title>` +
      (p.desc ? `\n    <desc lang="en">${esc(p.desc)}</desc>` : '') +
      (c.category ? `\n    <category lang="en">${esc(c.category)}</category>` : '') +
      `\n  </programme>`,
    ),
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n<tv generator-info-name="Plajah FAST" source-info-name="Plajah">\n${channels}\n${programmes}\n</tv>\n`;
}

/** MRSS content feed for one channel — the playable item catalogue platforms ingest. */
export function buildMrss(channel: EpgChannel, items: MrssItem[], link: string): string {
  const body = items.map(it => {
    const type = /\.m3u8($|\?)/i.test(it.url) ? 'application/x-mpegURL' : 'video/mp4';
    const dur = it.durationSec ? ` duration="${Math.round(it.durationSec)}"` : '';
    const thumb = it.thumbnailUrl ? `\n      <media:thumbnail url="${esc(it.thumbnailUrl)}" />` : '';
    return `    <item>\n      <title>${esc(it.title)}</title>\n      <guid isPermaLink="false">${esc(it.id)}</guid>` +
      (it.description ? `\n      <description>${esc(it.description)}</description>` : '') +
      `\n      <media:content url="${esc(it.url)}" type="${type}" medium="video"${dur} />${thumb}\n    </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">\n  <channel>\n    <title>${esc(channel.name)}</title>\n    <link>${esc(link)}</link>\n    <description>${esc(channel.category || 'FAST channel')} — Plajah</description>${channel.logoUrl ? `\n    <image><url>${esc(channel.logoUrl)}</url><title>${esc(channel.name)}</title><link>${esc(link)}</link></image>` : ''}\n${body}\n  </channel>\n</rss>\n`;
}

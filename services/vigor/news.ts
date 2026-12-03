// Channel 8.8 Vigor — health headlines. Official public-health feeds only (the same FDA, CDC and WHO feeds
// services/livingKnowledge/feeds.ts verifies). Headlines are shown and read exactly as published, with source
// and date; the hosts never rewrite, summarise or comment on them.

import { fetchFeedXml } from '../rssService';

export interface Headline { source: string; title: string; date: number; url: string }

export const NEWS_FEEDS = [
  { source: 'CDC', url: 'https://tools.cdc.gov/api/v2/resources/media/342778.rss' },
  { source: 'FDA MedWatch', url: 'https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/medwatch/rss.xml' },
  { source: 'WHO', url: 'https://www.who.int/rss-feeds/news-english.xml' },
];

/** Anything older than this is not news. */
export const MAX_AGE_MS = 45 * 24 * 3600_000;

/** Newest first, taking turns between sources, undated and stale items dropped. */
export function pickHeadlines(bySource: Headline[][], now: number, count = 4): Headline[] {
  const queues = bySource.map((list) => list.filter((h) => h.title && h.date && now - h.date <= MAX_AGE_MS && h.date <= now + 86400_000).sort((a, b) => b.date - a.date));
  const out: Headline[] = [];
  while (out.length < count && queues.some((q) => q.length)) for (const q of queues) { const h = q.shift(); if (h && out.length < count) out.push(h); }
  return out;
}

function parse(xml: string, source: string): Headline[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  // no slice here: CDC's feed is not newest-first, so pickHeadlines has to see every item
  return [...doc.querySelectorAll('item, entry')].map((it) => {
    const text = (sel: string) => it.querySelector(sel)?.textContent?.trim() ?? '';
    return {
      source,
      title: text('title').replace(/<[^>]+>/g, '').replace(/\s+/g, ' '),
      date: Date.parse(text('pubDate') || text('updated') || text('published')) || 0,
      url: text('link') || it.querySelector('link')?.getAttribute('href') || '',
    };
  });
}

let cache: { at: number; items: Promise<Headline[]> } | null = null;

export function healthHeadlines(now = Date.now()): Promise<Headline[]> {
  if (cache && now - cache.at < 30 * 60_000) return cache.items;
  const items = Promise.allSettled(NEWS_FEEDS.map((f) => fetchFeedXml(f.url).then((x) => parse(x, f.source))))
    .then((r) => {
      const found = pickHeadlines(r.map((s) => (s.status === 'fulfilled' ? s.value : [])), Date.now());
      if (!found.length) cache = null;   // try again next time rather than remembering a failure
      return found;
    });
  cache = { at: now, items };
  return items;
}

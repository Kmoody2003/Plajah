// The kids channels as broadcast: a fixed loop per age, so everyone who tunes in at the same moment sees the same programme.
import { SEGMENTS } from './segments';
import { STORY_LINES } from './storyLines';
import { bookSeconds, STORY_BOOKS, type StoryBookId } from './storyTime';
import { segmentSeconds, type Age } from './types';
import { DIALOGUE_SEED } from './voice';
import { showcaseById } from '../../data/showcase';

export type Programme =
  | { kind: 'segment'; id: string; seed: number; title: string; seconds: number }
  | { kind: 'story'; book: StoryBookId; title: string; seconds: number };

/** running order per age; segments by SEGMENTS key, books by id */
export const LINEUPS: Record<Age, string[]> = {
  toddler: ['colours'],
  prek: ['shapes', 'book:beep-block-street', 'samestart', 'kindwords', 'book:orbit-party', 'sharing'],
  k2: ['counting', 'book:little-fox-big-trees', 'atfamily', 'book:below-the-blue', 'spill', 'book:golden-thread'],
};
/** the bedtime handoff: airs once, closing the block */
export const BEDTIME: Partial<Record<Age, string[]>> = {
  toddler: ['book:moon-blanket', 'goodnight'],
};
/** one pass through the pilot */
export const BLOCK_SECONDS = 3 * 3600;
/** a fixed starting point for the clock (UTC) */
export const CHANNEL_EPOCH = Date.UTC(2026, 11, 3);

function programme(key: string): Programme {
  if (key.startsWith('book:')) {
    const book = STORY_BOOKS.find((b) => b.id === key.slice(5))!;
    return { kind: 'story', book: book.id, title: book.title, seconds: bookSeconds(showcaseById(book.id)!.spreads.filter((s) => s.beat !== 'back').map((s) => s.text), STORY_LINES[book.id]) };
  }
  // every airing uses the set of numbers the voices were recorded for
  const seed = DIALOGUE_SEED;
  const s = SEGMENTS[key](seed);
  return { kind: 'segment', id: key, seed, title: s.title, seconds: segmentSeconds(s) };
}

/** the programmes of one three-hour block */
export function block(age: Age, number: number): Programme[] {
  const list: Programme[] = [];
  const lineup = LINEUPS[age];
  const bedtime = (BEDTIME[age] ?? []).map(programme);
  const until = BLOCK_SECONDS - bedtime.reduce((total, p) => total + p.seconds, 0);
  for (let at = 0, i = 0; at < until; i++) {
    const p = programme(lineup[i % lineup.length]);
    list.push(p);
    at += p.seconds;
  }
  return [...list, ...bedtime];
}

/** what is on at this moment, and how far into it we are */
export function onAir(age: Age, now: number): { block: number; index: number; programme: Programme; offset: number } {
  const since = Math.max(0, (now - CHANNEL_EPOCH) / 1000);
  const number = Math.floor(since / BLOCK_SECONDS);
  const list = block(age, number);
  let at = since - number * BLOCK_SECONDS;
  for (let index = 0; index < list.length; index++) {
    if (at < list[index].seconds || index === list.length - 1) return { block: number, index, programme: list[index], offset: Math.min(at, list[index].seconds) };
    at -= list[index].seconds;
  }
  throw new Error('empty block');
}

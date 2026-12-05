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

// A visit is one complete sitting with a hello and a goodbye (docs/kids-channel/run-sheets-2h.md).
// Segments by SEGMENTS key, books by id.
const toddlerVisit = ['t-hello', 't-words', 't-move', 'book:beep-block-street', 't-pretend', 't-nowyou', 't-calm', 't-bye'];
const prekVisit = (feelings: string, bookA: string, bookB: string) =>
  ['p-hello', 'shapes', `book:${bookA}`, 'p-move', 'samestart', feelings, 'p-shadows', `book:${bookB}`, 'p-stopgo', 'p-bye'];
const k2Visit = (book: string) => ['k-hello', 'atfamily', 'k-move', 'counting', `book:${book}`, 'k-breathe', 'spill', 'k-read', 'k-bye'];

/** running order per age. No bedtime pictures: for toddlers that handoff is to be audio only. */
export const LINEUPS: Record<Age, string[]> = {
  toddler: toddlerVisit,
  prek: [
    ...prekVisit('kindwords', 'beep-block-street', 'orbit-party'),
    ...prekVisit('sharing', 'orbit-party', 'beep-block-street'),
  ],
  k2: [...k2Visit('little-fox-big-trees'), ...k2Visit('below-the-blue'), ...k2Visit('golden-thread')],
};
/** the demo loop */
export const BLOCK_SECONDS = 2 * 3600;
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

/** the programmes of one two-hour block */
export function block(age: Age, number: number): Programme[] {
  const list: Programme[] = [];
  const lineup = LINEUPS[age];
  for (let at = 0, i = 0; at < BLOCK_SECONDS; i++) {
    const p = programme(lineup[i % lineup.length]);
    list.push(p);
    at += p.seconds;
  }
  return list;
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

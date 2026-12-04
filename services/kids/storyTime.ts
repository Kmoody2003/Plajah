// Story time: the children's Living Books aired as TV. Same books as in Lorea; here the pages read, play and turn by themselves.
import type { Age } from './types';

export type StoryBookId = 'moon-blanket' | 'beep-block-street' | 'orbit-party' | 'little-fox-big-trees' | 'below-the-blue' | 'golden-thread';

export interface StoryBook { id: StoryBookId; title: string; age: Age; bedtime?: boolean }

export const STORY_BOOKS: StoryBook[] = [
  { id: 'moon-blanket', title: 'Moon Blanket', age: 'toddler', bedtime: true },
  { id: 'beep-block-street', title: 'Beep Block Street', age: 'prek' },
  { id: 'orbit-party', title: 'Orbit Party', age: 'prek' },
  { id: 'little-fox-big-trees', title: 'Little Fox, Big Trees', age: 'k2' },
  { id: 'below-the-blue', title: 'Below the Blue', age: 'k2' },
  { id: 'golden-thread', title: 'The Golden Thread', age: 'k2' },
];

export const TIMING = {
  /** page shown before the reading starts, for looking */
  settle: 1.4,
  /** after the reading, before anything moves */
  afterReading: 1.6,
  /** between the show-me touches */
  touchGap: 2.6,
  /** after the last thing, before the page turns */
  beforeTurn: 2.2,
  /** a page with no words */
  wordless: 6,
  maxTouches: 2,
};

/** longest a reading is waited for; a voice that never reports finishing must not freeze the channel */
export const readingLimit = (text: string) => 8 + text.split(/\s+/).filter(Boolean).length * 0.9;

/** rough running time of a book, for the schedule; recorded page lengths are used where there are any */
export const bookSeconds = (pageTexts: string[], recorded: Record<number, [number, number[]]> = {}) => pageTexts.reduce((total, text, i) => {
  const words = text.split(/\s+/).filter(Boolean).length;
  const reading = recorded[i + 1]?.[0] ?? (words ? words / 2.2 : TIMING.wordless);
  return total + TIMING.settle + reading + TIMING.afterReading + TIMING.touchGap + TIMING.beforeTurn;
}, 0);

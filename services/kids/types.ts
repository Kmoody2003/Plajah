// The segment format: a hand-written frame whose numbers, order and items are filled by seeded generators.

export type Who = 'tutto' | 'chora' | 'reello';
export type Scene = 'title' | 'garden' | 'butterflies' | 'drums' | 'move' | 'bye' | 'night';
export type Mood = 'happy' | 'think' | 'wow' | 'calm' | 'sad' | 'mad';
export type Age = 'toddler' | 'prek' | 'k2';
export type DayPart = 'morning' | 'day' | 'evening' | 'bedtime';

export type ColorName = 'red' | 'blue' | 'yellow' | 'green' | 'purple' | 'orange';
export type ItemKind = 'flower' | 'butterfly' | 'drum' | 'balloon' | 'star' | 'circle' | 'square' | 'triangle'
  | 'moon' | 'mug' | 'map' | 'sun' | 'sock' | 'ball' | 'book' | 'cat' | 'hat' | 'bat' | 'mat' | 'letter' | 'face' | 'painting';
export interface Item { kind: ItemKind; color?: ColorName; letter?: string; mood?: Mood; spoiled?: boolean }

/** what is on show above the cast */
export type Board =
  /** `shown` of `total` filled in, with numbers; items from index `addedFrom` were counted on; `pop` animates the newest */
  | { type: 'count'; thing: 'flower' | 'butterfly' | 'drum' | 'star'; shown: number; total: number; addedFrom?: number; pop?: boolean }
  | { type: 'row'; items: Item[]; lit?: number }
  | { type: 'big'; item: Item; label?: string };

export type Choice = { n: number } | { item: Item } | { word: string };
/** how the characters who are not speaking look */
export type Feel = Partial<Record<Who, Mood>>;

/** one sung line: words, their notes (semitones above middle C) and lengths in beats */
export interface SongLine { words: string[]; notes: number[]; beats: number[] }

export type Beat =
  | { k: 'title'; scene: Scene; dur: number; title: string; sub: string; fade?: boolean }
  | { k: 'say'; scene: Scene; who: Who; text: string; dur?: number; mood?: Mood; board?: Board; sound?: 'pop' | 'drum'; hop?: boolean; grownup?: string; feel?: Feel }
  /** `song` names the recorded track (songTakes.ts); without a usable take the notes are played by the synth */
  | { k: 'song'; scene: Scene; lines: SongLine[]; bpm: number; board?: Board; song?: string }
  | { k: 'ask'; scene: Scene; who: Who; text: string; dur: number; board: Board; choices: Choice[]; answer: number; praise: string; retry: string; feel?: Feel }
  | { k: 'move'; scene: Scene; text: string; dur: number; style: 'stretch' | 'hop' | 'wiggle' | 'breathe' };

export interface Segment { id: string; title: string; age: Age; dayPart: DayPart; goal: string; beats: Beat[] }

export const line = (text: string, notes: number[], beats: number[]): SongLine => ({ words: text.split(' '), notes, beats });

/** seconds a beat lasts when nobody interrupts it */
export function beatSeconds(b: Beat): number {
  if (b.k === 'say') return b.dur ?? Math.max(2.6, b.text.split(/\s+/).length * 0.42 + 1.2);
  if (b.k === 'song') return b.lines.reduce((s, l) => s + l.beats.reduce((x, y) => x + y, 0), 0) * (60 / b.bpm) + 1.5;
  return b.dur;
}
export const segmentSeconds = (s: Segment) => s.beats.reduce((t, b) => t + beatSeconds(b), 0);

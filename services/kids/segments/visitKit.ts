// Small builders for the short pieces that make up a visit (docs/kids-channel/run-sheets-2h.md).
import { line, type Age, type Beat, type Board, type DayPart, type Item, type ItemKind, type Mood, type Scene, type Segment, type SongLine, type Who } from '../types';

export const pic = (kind: ItemKind, color?: Item['color']): Item => ({ kind, color });
export const face = (mood: Mood): Item => ({ kind: 'face', mood });
export const big = (item: Item, label?: string): Board => ({ type: 'big', item, label });
export const row = (...items: Item[]): Board => ({ type: 'row', items });

export interface SayOpt { scene?: Scene; dur?: number; mood?: Mood; board?: Board; grownup?: string; sound?: 'pop' | 'drum'; hop?: boolean }
export const say = (who: Who, text: string, o: SayOpt = {}): Beat => ({ k: 'say', scene: 'garden', who, text, ...o });
export const move = (text: string, style: 'stretch' | 'hop' | 'wiggle' | 'breathe', dur = 10): Beat => ({ k: 'move', scene: 'move', text, dur, style });
export const title = (heading: string, sub: string, scene: Scene = 'title', dur = 5): Beat => ({ k: 'title', scene, dur, title: heading, sub });

const SHAPE = [0, 4, 7, 4, 5, 7, 4, 5, 4, 2, 0, 0];
/** one note and one beat per word, the last word held; every other line comes home to the first note */
const tune = (words: string, i: number): SongLine => {
  const n = words.split(' ').length;
  const notes = Array.from({ length: n }, (_, w) => (i % 2 ? (w === n - 1 ? 0 : SHAPE[(w + 4) % SHAPE.length]) : SHAPE[w % SHAPE.length]));
  return line(words, notes, notes.map((_, w) => (w === n - 1 ? 2 : 1)));
};
/** an original song: the recording when the segment has one (songTakes.ts), otherwise the synth */
export const song = (lyrics: string[], bpm = 92, scene: Scene = 'title', board?: Board): Beat => ({ k: 'song', scene, bpm, board, lines: lyrics.map(tune) });

export const segment = (id: string, heading: string, age: Age, goal: string, beats: Beat[], dayPart: DayPart = 'day'): Segment =>
  // each piece has at most one recorded song, named after it; a shorter reprise plays the same recording
  ({ id, title: heading, age, goal, dayPart, beats: beats.map((b) => (b.k === 'song' ? { ...b, song: `visit-${id}` } : b)) });

// Ties transcribed words to sung notes. Whisper gives each word a time span; the note tracker
// gives notes. Each note takes the word it overlaps most (or the nearest word within 250 ms);
// the first note of a word carries the word, later notes of the same word are a melisma ("_",
// the MIDI/MusicXML convention for a held syllable). Pure; unit-tested.

import type { SungNote } from './noteTracker';

export interface LyricWord { text: string; start: number; end: number }
export interface NoteLyric { noteId: number; text: string; wordIndex: number; melisma: boolean }

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export function alignLyrics(notes: SungNote[], words: LyricWord[], nearMs = 250): NoteLyric[] {
  const out: NoteLyric[] = [];
  const firstNoteOfWord = new Map<number, number>();
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  for (const n of sorted) {
    const n1 = n.end > n.start ? n.end : n.start + 0.05;
    let best = -1, bestOv = 0;
    for (let i = 0; i < words.length; i++) {
      const ov = overlap(n.start, n1, words[i].start, words[i].end);
      if (ov > bestOv) { bestOv = ov; best = i; }
    }
    if (best < 0) {
      let bestD = nearMs / 1000;
      for (let i = 0; i < words.length; i++) {
        const d = Math.min(Math.abs(words[i].start - n.start), Math.abs(words[i].end - n.start));
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    if (best < 0) continue;
    const melisma = firstNoteOfWord.has(best);
    if (!melisma) firstNoteOfWord.set(best, n.id);
    out.push({ noteId: n.id, text: melisma ? '_' : words[best].text.trim(), wordIndex: best, melisma });
  }
  return out;
}

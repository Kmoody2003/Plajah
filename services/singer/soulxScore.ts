// Sung notes → the score SoulX-Singer reads (its "metadata" JSON).
//
// The model sings segments of a few seconds. Each segment lists its notes in order with a word, a
// MIDI pitch, a type (1 rest, 2 a word's first note, 3 the word carrying on) and a length; rests are
// "<SP>". Phonemes are filled in by scripts/singer/soulx_sing.py (English g2p), so this file stays
// free of any dictionary. Segments break at breaths so every one starts and ends in silence.

import type { SungNote } from './lyricSetter';

export interface SoulxSegment {
  index: string;
  language: 'English';
  /** [start, end] in milliseconds from the top of the tune. */
  time: [number, number];
  duration: string;
  text: string;
  note_pitch: string;
  note_type: string;
}

const PAD = 0.25;
/** Shortest note the model can fit a syllable into (seconds). */
const MIN_NOTE = 0.07;

export function toSoulxSegments(notes: SungNote[], opts: { maxSec?: number; breathSec?: number } = {}): SoulxSegment[] {
  const maxSec = opts.maxSec ?? 12;
  const breath = opts.breathSec ?? 0.6;
  const sorted = [...notes].sort((a, b) => a.t - b.t);
  // group into phrases at breaths, then pack phrases into segments up to maxSec
  const phrases: SungNote[][] = [];
  for (const n of sorted) {
    const cur = phrases[phrases.length - 1];
    const last = cur?.[cur.length - 1];
    if (!cur || n.t - (last!.t + last!.dur) > breath) phrases.push([n]);
    else cur.push(n);
  }
  const groups: SungNote[][] = [];
  for (const p of phrases) {
    const g = groups[groups.length - 1];
    const span = g ? p[p.length - 1].t + p[p.length - 1].dur - g[0].t : 0;
    if (g && span <= maxSec) g.push(...p);
    else groups.push([...p]);
  }
  return groups.map((g) => {
    const start = Math.max(0, g[0].t - PAD);
    const end = g[g.length - 1].t + g[g.length - 1].dur + PAD;
    const dur: number[] = [], text: string[] = [], pitch: number[] = [], type: number[] = [];
    let cursor = start;
    const rest = (until: number) => {
      if (until - cursor > 0.02) { dur.push(until - cursor); text.push('<SP>'); pitch.push(0); type.push(1); }
      cursor = Math.max(cursor, until);
    };
    g.forEach((n, i) => {
      rest(n.t);
      const next = g[i + 1];
      // close tiny gaps: notes in a phrase run legato into each other
      let stop = next && next.t - (n.t + n.dur) < 0.08 ? next.t : n.t + n.dur;
      // a held note that runs into an early pickup is trimmed; every note keeps room for its sounds
      stop = Math.max(stop, cursor + MIN_NOTE);
      dur.push(stop - cursor); text.push(n.word); pitch.push(n.midi); type.push(n.onset ? 2 : 3);
      cursor = stop;
    });
    rest(end);
    return {
      index: `vocal_${Math.round(start * 1000)}_${Math.round(end * 1000)}`,
      language: 'English' as const,
      time: [Math.round(start * 1000), Math.round(end * 1000)] as [number, number],
      duration: dur.map((d) => d.toFixed(3)).join(' '),
      text: text.join(' '),
      note_pitch: pitch.join(' '),
      note_type: type.join(' '),
    };
  });
}

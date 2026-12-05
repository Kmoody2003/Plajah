// Vesper's sung notes for one scheduled 8.9 tune (Node side: the render worker and the demo).
// The browser only needs the windows (jazzVocals.ts); the notes need the pronouncing dictionary.

import type { ScheduledTune } from '../jazz/plan';
import { lyricsToSetterText, type SongLyrics } from './lyricGates';
import { setLyrics, type SungNote } from './lyricSetter';
import { wordlessLyrics } from './songBank';
import type { Pronouncer } from './pronounce';
import { VESPER } from './voices';
import type { VocalAssignment } from './jazzVocals';

export function vocalNotes(tune: ScheduledTune, a: VocalAssignment, pron: Pronouncer): SungNote[] {
  const plan = tune.plan;
  const style = VESPER.voices[a.voice].style;
  const lyrics: SongLyrics = a.version.mode === 'words' ? a.song.lyrics : wordlessLyrics(a.song.lyrics, a.version.mode, (w) => pron.syllables(w), a.frameSeed);
  const base = { chart: plan.chorus, keyPc: plan.keyPc, bpm: plan.bpm, swing: plan.swing, style, dict: pron };
  const notes = setLyrics({ ...base, lyrics: lyricsToSetterText(lyrics), startBar: a.startBars.head, seed: a.frameSeed });
  if (a.startBars.reprise != null) {
    const lastA = lyrics.sections[lyrics.sections.length - 1];
    notes.push(...setLyrics({ ...base, chart: plan.chorus.slice(24), lyrics: lastA.lines.join('\n'), startBar: a.startBars.reprise, seed: a.frameSeed + 1 }));
  }
  return notes;
}

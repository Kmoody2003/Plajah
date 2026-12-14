// Gate the Pulse seed songs (scripts/singer/pulseSeedSongs.json); --save writes services/singer/pulseSongs.ts.
import fs from 'node:fs';
import { loadPronouncer } from '../../services/singer/pronounce';
import { checkLyrics, DANCE_SONG, type SongLyrics } from '../../services/singer/lyricGates';
import { VESPER_SONGS } from '../../services/singer/vesperSongs';
const pron = loadPronouncer();
const songs = JSON.parse(fs.readFileSync('scripts/singer/pulseSeedSongs.json', 'utf8')) as Array<SongLyrics & { seat: string }>;
const bank: SongLyrics[] = VESPER_SONGS.map((s) => s.lyrics);
const out: unknown[] = [];
let pass = 0;
for (const s of songs) {
  const r = checkLyrics(s, DANCE_SONG, pron, bank);
  if (r.pass) pass++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.score}  ${s.title}  syl ${r.syllables.map((x) => x.join('/')).join(' | ')}`);
  for (const i of r.issues) console.log(`   - ${i.text}`);
  bank.push(s);
  out.push({ id: `ps-${s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, title: s.title, singer: 'vesper', lyrics: { title: s.title, sections: s.sections },
    form: 'dance-vcvb', genre: s.seat, gateScore: r.score, approved: r.pass, createdAt: new Date().toISOString() });
}
console.log(`${pass}/${songs.length} pass`);
if (process.argv.includes('--save')) {
  fs.writeFileSync('services/singer/pulseSongs.ts', `// Vesper's dance-floor songs for Pulse 8.3 (seed set 2026-12-13), gated by scripts/singer/gatePulseSeeds.ts.
// Each section is sung once; the Pulse arranger places verse/chorus/bridge stems over a new band each airing.
import type { SongLyrics } from './lyricGates';

export interface PulseSongDoc {
  id: string; title: string; singer: 'vesper'; lyrics: SongLyrics; form: 'dance-vcvb';
  /** The genre it was written for (any 4/4 style can carry it). */
  genre: string; gateScore: number; approved: boolean; createdAt: string;
}

export const PULSE_SONGS: PulseSongDoc[] = ${JSON.stringify(out, null, 2)};
`);
  console.log('saved services/singer/pulseSongs.ts');
}

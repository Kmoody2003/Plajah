// Gate the starter songs (scripts/singer/starterSongs.json) and, with --save, put them in the bank.
import fs from 'node:fs';
import { loadPronouncer } from '../../services/singer/pronounce';
import { checkLyrics, AABA_BALLAD, type SongLyrics } from '../../services/singer/lyricGates';
import { DEFAULT_VERSIONS, type SongDoc } from '../../services/singer/songBank';
const pron = loadPronouncer();
const songs = JSON.parse(fs.readFileSync('scripts/singer/starterSongs.json', 'utf8')) as Array<SongLyrics & { seat: string }>;
const docs: SongDoc[] = [];
for (const s of songs) {
  const r = checkLyrics(s, AABA_BALLAD, pron, docs.map((d) => d.lyrics));
  console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.score}  ${s.title}  syl ${r.syllables.map((x) => x.join('/')).join(' | ')}`);
  for (const i of r.issues) console.log(`   - ${i.text}`);
  docs.push({ id: `vs-${s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, title: s.title, singer: 'vesper', lyrics: { title: s.title, sections: s.sections },
    form: 'aaba32', seat: s.seat, gateScore: r.score, criticScore: 0, approved: r.pass, createdAt: new Date().toISOString(), versions: DEFAULT_VERSIONS });
}
if (process.argv.includes('--save')) {
  const file = 'services/singer/vesperSongs.ts';
  const head = fs.readFileSync(file, 'utf8').split('export const VESPER_SONGS')[0];
  fs.writeFileSync(file, `${head}export const VESPER_SONGS: SongDoc[] = ${JSON.stringify(docs, null, 2)};\n`);
  console.log(`saved ${docs.filter((d) => d.approved).length}/${docs.length} on air`);
}

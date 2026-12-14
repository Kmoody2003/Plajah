// Sing the Pulse seed songs (services/singer/pulseSongs.ts) with Vesper over each song's own chords.
//
//   tsx scripts/singer/renderPulseSeeds.ts [--song ps-id] [--max N] [--out D:/plajah-tmp/singer/pulse] [--dry]
//
// One stem per song: verse 1, chorus, verse 2, bridge, each sung once with two bars of air between,
// and a sections.json saying where each one sits (the Pulse arranger places them; the chorus comes
// back over the drops). One song at a time on the GPU, never a parallel batch.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PULSE_SONGS } from '../../services/singer/pulseSongs';
import { PULSE_SONG_MUSIC, stemLayout } from '../../services/singer/pulseSongMusic';
import { setLyrics, type SingerStyle, type SungNote } from '../../services/singer/lyricSetter';
import { toSoulxSegments } from '../../services/singer/soulxScore';
import { loadPronouncer } from '../../services/singer/pronounce';
import { parseChart } from '../../services/jazz/harmony';
import { VESPER } from '../../services/singer/voices';
import { backingVocals, BACKING_LAYERS } from '../../services/singer/backingVocals';

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const outRoot = arg('--out', 'D:/plajah-tmp/singer/pulse')!;
const only = arg('--song');
const max = Number(arg('--max', '999'));
const dry = process.argv.includes('--dry');
/** --layers: sing the backing parts (double, harmony, ooh choir, adlibs) for songs whose lead is done. */
const layers = process.argv.includes('--layers');
const PY = process.env.SOULX_PY ?? 'D:/plajah-tmp/soulx/venv/Scripts/python.exe';
const env = { ...process.env, HF_HOME: process.env.HF_HOME ?? 'D:/plajah-tmp/soulx/hf-cache', NLTK_DATA: process.env.NLTK_DATA ?? 'D:/plajah-tmp/soulx/nltk', PYTHONIOENCODING: 'utf-8' };
const pron = loadPronouncer();

/** Dance singing, but felt: close to the beat with a push ahead, scoops into the stressed words, falls
 *  off the line ends, and a two-note turn on the words that carry the feeling (see bends below). */
const danceStyle = (base: SingerStyle, lift: number): SingerStyle => ({ ...base, centre: base.centre + lift, layBack: 0.03, anticipate: 0.4, blues: false, scoop: 0.5, fall: 0.38 });

/** Where she bends a word over two notes: every chorus and bridge line end, and the answering lines
 *  (2 and 4) of a verse. Short function words are never bent. */
function withBends(lines: string[], section: string): string[] {
  return lines.map((l, i) => {
    if (section === 'verse' && i % 2 === 0) return l;
    const words = l.split(/\s+/);
    const last = words.length - 1;
    if (words[last].replace(/[^a-z]/gi, '').length < 3) return l;
    words[last] = words[last].replace(/[,.!?]*$/, '') + '~';
    return words.join(' ');
  });
}

export function pulseSongNotes(id: string): { notes: SungNote[]; layout: ReturnType<typeof stemLayout> } {
  const song = PULSE_SONGS.find((s) => s.id === id)!;
  const music = PULSE_SONG_MUSIC[id];
  const voice = VESPER.voices[music.voice];
  const layout = stemLayout(music);
  const notes: SungNote[] = [];
  layout.forEach((slot, i) => {
    const sec = song.lyrics.sections[i];
    const chart = parseChart(music.charts[slot.section], music.keyPc);
    // the chorus sits higher (the hook), the bridge a little higher, verses home
    const lift = slot.section === 'chorus' ? 4 : slot.section === 'bridge' ? 3 : 0;
    notes.push(...setLyrics({
      lyrics: withBends(sec.lines, slot.section).join('\n'), chart, keyPc: music.keyPc, bpm: music.bpm, swing: 0.5,
      startBar: slot.startBar, barsPerLine: music.barsPerLine, style: danceStyle(voice.style, lift),
      // both verses share a seed so they're sung to one tune
      seed: slot.section === 'verse' ? 11 : 23 + i, dict: pron,
    }));
  });
  return { notes, layout };
}

function singLayers(id: string): void {
  const dir = path.join(outRoot, id);
  if (!fs.existsSync(path.join(dir, 'notes.json'))) { console.log(`no lead yet  ${id}`); return; }
  if (fs.existsSync(path.join(dir, 'layer_adlib.wav'))) { console.log(`layers cached  ${id}`); return; }
  const music = PULSE_SONG_MUSIC[id];
  const lead = JSON.parse(fs.readFileSync(path.join(dir, 'notes.json'), 'utf8')) as SungNote[];
  const parts = backingVocals({ lead, music, layout: stemLayout(music), seed: id.length * 7919 });
  const pairs: string[] = [];
  for (const k of BACKING_LAYERS) {
    const score = path.join(dir, `layer_${k}.json`);
    fs.writeFileSync(score, JSON.stringify(toSoulxSegments(parts[k], { breathSec: 0.15 }), null, 1));
    pairs.push(score, path.join(dir, `layer_${k}.wav`));
  }
  console.log(`layers  ${id}  ${BACKING_LAYERS.map((k) => `${k} ${parts[k].length}`).join(' · ')}`);
  if (dry) return;
  const t0 = Date.now();
  const [s0, o0, ...rest] = pairs;
  const run = spawnSync(PY, ['scripts/singer/soulx_sing.py', VESPER.voices[music.voice].promptDir, s0, o0, '--also', ...rest], { env, stdio: 'inherit' });
  console.log(run.status === 0 ? `  layers done in ${((Date.now() - t0) / 1000) | 0} s` : `  layers failed (${run.status})`);
}

let n = 0;
if (layers) {
  for (const song of PULSE_SONGS.filter((s) => s.approved && (!only || s.id === only)).slice(0, max)) singLayers(song.id);
  process.exit(0);
}
for (const song of PULSE_SONGS.filter((s) => s.approved && (!only || s.id === only))) {
  if (n >= max) break;
  const music = PULSE_SONG_MUSIC[song.id];
  if (!music) { console.warn(`no music for ${song.id}`); continue; }
  const dir = path.join(outRoot, song.id);
  const out = path.join(dir, 'vocal.mp3');
  if (fs.existsSync(out)) { console.log(`cached  ${song.title}`); continue; }
  fs.mkdirSync(dir, { recursive: true });
  const { notes, layout } = pulseSongNotes(song.id);
  fs.writeFileSync(path.join(dir, 'vocal.json'), JSON.stringify(toSoulxSegments(notes), null, 1));
  fs.writeFileSync(path.join(dir, 'sections.json'), JSON.stringify({ id: song.id, title: song.title, ...music, layout, notes: notes.length }, null, 1));
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(notes));
  console.log(`sing    ${song.title}  (${music.bpm} bpm, key ${music.keyPc} ${music.mode}, ${music.voice}, ${notes.length} notes, ${layout.at(-1)!.startSec + layout.at(-1)!.durSec | 0} s)`);
  n++;
  if (dry) continue;
  const t0 = Date.now();
  const voice = VESPER.voices[music.voice];
  const sing = fs.existsSync(path.join(dir, 'vocal.wav')) ? { status: 0 } : spawnSync(PY, ['scripts/singer/soulx_sing.py', voice.promptDir, path.join(dir, 'vocal.json'), path.join(dir, 'vocal.wav')], { env, stdio: 'inherit' });
  if (sing.status !== 0) { console.warn(`  sing failed (${sing.status})`); continue; }
  const master = spawnSync(PY, ['scripts/singer/vocal_master.py', path.join(dir, 'vocal.wav'), out, '--smoke', String(voice.smoke * 0.6), '--room', '0.12'], { env, stdio: 'inherit' });
  if (master.status !== 0) { console.warn('  master failed'); continue; }
  console.log(`  done in ${((Date.now() - t0) / 1000) | 0} s`);
}

// Just-in-time vocals for 8.9 Blue Lantern: sing every Vesper tune airing in the next few hours.
//
//   tsx scripts/singer/renderAhead.ts [--hours 3] [--from <ISO time>] [--cache D:/plajah-tmp/singer/cache] [--song vs-id] [--max N] [--upload] [--dry]
//
// Walks the deterministic hour plans, finds the tunes she sings (services/singer/jazzVocals.ts),
// and for each one not already in the cache: writes her score, sings it (scripts/singer/soulx_sing.py,
// one model load per tune), masters it (vocal_master.py) and, with --upload, copies it to Storage at
// singer/v1/<key>.mp3 with the public singer token. Soonest first; tunes starting before a render
// could finish are skipped (they air as instrumentals). One job at a time: never a parallel batch.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { planHour, type ScheduledTune } from '../../services/jazz/plan';
import { vocalFor, SINGER_TOKEN } from '../../services/singer/jazzVocals';
import { vocalNotes } from '../../services/singer/jazzVocalNotes';
import { toSoulxSegments } from '../../services/singer/soulxScore';
import { loadPronouncer } from '../../services/singer/pronounce';
import { VESPER } from '../../services/singer/voices';

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const hours = Number(arg('--hours', '3'));
const cache = arg('--cache', 'D:/plajah-tmp/singer/cache')!;
const upload = process.argv.includes('--upload');
const dry = process.argv.includes('--dry');
const onlySong = arg('--song');
const maxRenders = Number(arg('--max', '999'));
const from = arg('--from') ? Date.parse(arg('--from')!) : Date.now();
const PY = process.env.SOULX_PY ?? 'D:/plajah-tmp/soulx/venv/Scripts/python.exe';
const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
/** Seconds of GPU time per second of tune, measured on the RTX 4070 laptop (~3.5 min for a 4.5 min tune). */
const RENDER_RATIO = 0.85;

fs.mkdirSync(cache, { recursive: true });
const pron = loadPronouncer();
const env = {
  ...process.env,
  HF_HOME: process.env.HF_HOME ?? 'D:/plajah-tmp/soulx/hf-cache',
  NLTK_DATA: process.env.NLTK_DATA ?? 'D:/plajah-tmp/soulx/nltk',
  PYTHONIOENCODING: 'utf-8',
};

const firstHour = Math.floor(from / 3_600_000);
const todo: Array<{ tune: ScheduledTune; startMs: number; a: NonNullable<ReturnType<typeof vocalFor>> }> = [];
for (let h = firstHour; h < firstHour + hours; h++) {
  for (const tune of planHour(h)) {
    const a = vocalFor(tune);
    if (!a || (onlySong && a.song.id !== onlySong)) continue;
    const startMs = tune.hour * 3_600_000 + tune.startSec * 1000;
    if (startMs + tune.plan.durationSec * 1000 < from) continue;
    todo.push({ tune, startMs, a });
  }
}
todo.sort((x, y) => x.startMs - y.startMs);
console.log(`${todo.length} Vesper tunes in the next ${hours} h`);

function push(out: string, key: string): void {
  if (!upload || fs.existsSync(`${out}.uploaded`)) return;
  const up = spawnSync('gcloud', ['storage', 'cp', out, `gs://${BUCKET}/singer/v1/${key}.mp3`, '--content-type=audio/mpeg',
    `--custom-metadata=firebaseStorageDownloadTokens=${SINGER_TOKEN}`, '--cache-control=public,max-age=31536000'], { stdio: 'inherit', shell: true });
  if (up.status === 0) fs.writeFileSync(`${out}.uploaded`, new Date().toISOString());
  else console.warn('  upload failed: it stays in the cache and is tried next run');
}

// one render per rendition: later airings of the same rendition (same key) reuse it with a new band
let clock = Date.now();
const seen = new Set<string>();
let rendered = 0;
for (const { tune, startMs, a } of todo) {
  if (seen.has(a.key)) continue;
  const out = path.join(cache, `${a.key}.mp3`);
  const when = new Date(startMs).toISOString().slice(11, 16);
  const label = `${when} UTC  ${tune.plan.title} (${tune.plan.style}, ${tune.plan.bpm} bpm) — "${a.song.title}" ${a.version.mode}, ${a.voice}`;
  if (fs.existsSync(out)) { seen.add(a.key); console.log(`cached  ${label}`); push(out, a.key); continue; }
  const needSec = tune.plan.durationSec * RENDER_RATIO + 30;
  if (startMs - clock < needSec * 1000) { console.log(`too late ${label} (airs as instrumental)`); continue; }
  seen.add(a.key);
  if (rendered >= maxRenders) { console.log(`later   ${label}`); continue; }
  console.log(`sing    ${label}`);
  rendered++;
  if (dry) continue;
  const work = path.join(cache, 'work', a.key);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'vocal.json'), JSON.stringify(toSoulxSegments(vocalNotes(tune, a, pron)), null, 1));
  const voice = VESPER.voices[a.voice];
  const sing = spawnSync(PY, ['scripts/singer/soulx_sing.py', voice.promptDir, path.join(work, 'vocal.json'), path.join(work, 'vocal.wav')], { env, stdio: 'inherit' });
  if (sing.status !== 0) { console.warn(`  sing failed (${sing.status}); skipping`); continue; }
  const master = spawnSync(PY, ['scripts/singer/vocal_master.py', path.join(work, 'vocal.wav'), out, '--smoke', String(voice.smoke)], { env, stdio: 'inherit' });
  if (master.status !== 0) { console.warn('  master failed; skipping'); continue; }
  push(out, a.key);
  clock = Date.now();
}

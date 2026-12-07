// Render the Endless Hour vocal stems (docs/endless-hour/vocal-stems.md) with SoulX-Singer.
//
//   tsx scripts/singer/renderStems.ts --sample            the listening set (STEM_SAMPLE_SET)
//   tsx scripts/singer/renderStems.ts --ids om-c-6,hum-e-12
//   tsx scripts/singer/renderStems.ts --all
//   tsx scripts/singer/renderStems.ts --upload [--ids ...]  copy passed stems to Storage (only after Kenne's OK)
//   [--out D:/plajah-tmp/singer/stems/v1] [--dry]
//
// Steps: build the monk prompt if missing (make_monk_prompt.py), write every stem's SoulX score,
// sing them in ONE sequential GPU job (soulx_stems.py: one model load, one stem at a time, pauses
// or stops if the GPU reaches 85 °C), then pitch-check + master each (stem_master.py, ≥90 % of
// frames within ½ semitone, −20 LUFS). A stem that fails the pitch check is never uploaded.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { VOCAL_STEMS, STEM_SAMPLE_SET, STEM_TOKEN, STEM_STORAGE_PREFIX, type StemDef } from '../../services/ora/stillness/vocalStems';
import { toSoulxSegments } from '../../services/singer/soulxScore';
import type { SungNote } from '../../services/singer/lyricSetter';
import { VESPER } from '../../services/singer/voices';

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const has = (k: string) => process.argv.includes(k);
const OUT = arg('--out', 'D:/plajah-tmp/singer/stems/v1')!;
const PY = process.env.SOULX_PY ?? 'D:/plajah-tmp/soulx/venv/Scripts/python.exe';
const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
const MONK_DIR = 'D:/plajah-tmp/singer/voice-monk';
const PROMPTS: Record<StemDef['voice'], string> = { monk: MONK_DIR, 'vesper-smoke': VESPER.voices['vesper-smoke'].promptDir };
const env = {
  ...process.env,
  HF_HOME: process.env.HF_HOME ?? 'D:/plajah-tmp/soulx/hf-cache',
  NLTK_DATA: process.env.NLTK_DATA ?? 'D:/plajah-tmp/soulx/nltk',
  PYTHONIOENCODING: 'utf-8',
};
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const py = (script: string, args: string[]) => spawnSync(PY, [path.join(here, script), ...args], { stdio: 'inherit', env });

const ids = has('--all') ? VOCAL_STEMS.map((s) => s.id) : has('--sample') ? STEM_SAMPLE_SET : (arg('--ids') ?? '').split(',').filter(Boolean);
const stems = ids.map((id) => {
  const s = VOCAL_STEMS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown stem ${id}`);
  return s;
});
if (!stems.length) { console.log('nothing chosen: --sample, --ids a,b or --all'); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });

const sung = (s: StemDef): SungNote[] => s.notes.map((n) => ({ t: n.t, dur: n.dur, midi: s.rootMidi + n.semi, word: n.word, onset: n.onset, line: 0 }));
const wavOf = (s: StemDef) => path.join(OUT, `${s.id}.wav`);
const mp3Of = (s: StemDef) => path.join(OUT, `${s.id}.mp3`);
const reportPath = path.join(OUT, 'report.json');
const report: Record<string, { pitchOk: boolean; within: number; voiced: number; at: string }> = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : {};

if (has('--upload')) {
  // Uploading publishes the files: run only after Kenne has listened and said OK.
  for (const s of stems) {
    const r = report[s.id];
    if (!r?.pitchOk || !fs.existsSync(mp3Of(s))) { console.log(`skip ${s.id}: not rendered or failed the pitch check`); continue; }
    if (fs.existsSync(`${mp3Of(s)}.uploaded`)) continue;
    const up = spawnSync('gcloud', ['storage', 'cp', mp3Of(s), `gs://${BUCKET}/${STEM_STORAGE_PREFIX}/${s.id}.mp3`, '--content-type=audio/mpeg',
      `--custom-metadata=firebaseStorageDownloadTokens=${STEM_TOKEN}`, '--cache-control=public,max-age=31536000'], { stdio: 'inherit', shell: true });
    if (up.status === 0) fs.writeFileSync(`${mp3Of(s)}.uploaded`, new Date().toISOString());
  }
  process.exit(0);
}

// 1. the monk voice (derived from a prompt Plajah owns)
if (stems.some((s) => s.voice === 'monk') && !fs.existsSync(path.join(MONK_DIR, 'prompt.json')) && !has('--dry')) {
  py('make_monk_prompt.py', [PROMPTS['vesper-smoke'], MONK_DIR, '--semis', arg('--monk-semis', '-12')!]);
}

// 2. scores + one sequential GPU job
const jobs = stems.map((s) => ({ id: s.id, prompt_dir: PROMPTS[s.voice], segments: toSoulxSegments(sung(s), { maxSec: 13, breathSec: 0.4 }), out: wavOf(s) }));
const jobsPath = path.join(OUT, 'jobs.json');
fs.writeFileSync(jobsPath, JSON.stringify(jobs, null, 1));
for (const s of stems) fs.writeFileSync(path.join(OUT, `${s.id}.notes.json`), JSON.stringify(sung(s).map((n) => ({ t: n.t, dur: n.dur, midi: n.midi }))));
if (has('--dry')) { console.log(`wrote ${jobs.length} scores to ${jobsPath}`); process.exit(0); }
const sing = py('soulx_stems.py', [jobsPath, '--max-temp', arg('--max-temp', '85')!, '--cool-to', arg('--cool-to', '78')!, '--cool-wait', arg('--cool-wait', '600')!]);
if (sing.status === 3) console.warn('GPU too hot: stopped early; rerun later to finish (finished stems are kept)');
else if (sing.status !== 0) { console.error('singing failed'); process.exit(1); }

// 3. pitch check + master
for (const s of stems) {
  if (!fs.existsSync(wavOf(s))) continue;
  const r = spawnSync(PY, [path.join(here, 'stem_master.py'), wavOf(s), path.join(OUT, `${s.id}.notes.json`), mp3Of(s), '--len', String(s.len), '--voice', s.voice, '--id', s.id], { encoding: 'utf8', env });
  const line = (r.stdout ?? '').trim().split('\n').pop() ?? '';
  try {
    const j = JSON.parse(line);
    report[s.id] = { pitchOk: j.pitchOk, within: j.within, voiced: j.voiced, at: new Date().toISOString() };
    console.log(`${s.id}: ${j.pitchOk ? 'PASS' : 'FAIL'}  ${(j.within * 100).toFixed(0)}% within ½ st, voiced ${(j.voiced * 100).toFixed(0)}%`);
  } catch {
    console.error(`${s.id}: master failed\n${r.stderr}`);
  }
}
fs.writeFileSync(reportPath, JSON.stringify(report, null, 1));

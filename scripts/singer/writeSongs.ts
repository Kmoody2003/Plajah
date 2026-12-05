// The Songwriter Council writes songs for Vesper Hale.
//
//   tsx scripts/singer/writeSongs.ts [--count 3] [--seat ida-fairweather] [--style cool] [--save]
//
// Each song goes through the council loop (draft → gates → editor → rewrite). Accepted songs are
// printed with their scores; with --save they're added to services/singer/vesperSongs.ts with
// approved: false, so nothing airs until a person reads them and flips the flag.
// Uses the platform's default text lane (Pokee, Gemini fallback); keys from .env.local.

import fs from 'node:fs';
import path from 'node:path';
import { loadPronouncer } from '../../services/singer/pronounce';
import { writeSong, type LaneFn, type SongBrief } from '../../services/singer/songwriterCouncil';
import { DEFAULT_VERSIONS, type SongDoc } from '../../services/singer/songBank';
import { VESPER_SONGS } from '../../services/singer/vesperSongs';

for (const f of ['.env.local', '.env']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const count = Number(arg('--count', '3'));
const save = process.argv.includes('--save');

// themes for a supper-club singer: small, concrete, night-time, all ages
const THEMES = [
  'the last bus home and the driver who always waits for her',
  'a letter kept in a coat pocket for years, finally answered',
  'a neighbour who plays the same piano tune every night through the wall',
  'the first warm evening of spring after a long winter',
  'an old dance hall about to close, one more song',
  'a lighthouse keeper who sings to the ships',
  'saving a seat for someone who is running late',
  'the city at dawn when the night shift goes home',
  'a coat, a hat and a train ticket to somewhere new',
  'a grandmother teaching a child to waltz in the kitchen',
];
const MOODS = ['tender, late-night', 'wistful, smoky', 'warm and hopeful', 'bittersweet, unhurried', 'gently swinging, glad'];

// Gemini over plain REST (no SDK), so the script runs even mid-reinstall; owner-run only.
const MODEL = process.env.AI_COUNCIL_MODEL || 'gemini-3.5-flash-lite';
const usage = { calls: 0, inTokens: 0, outTokens: 0 };
const lane: LaneFn = async (system, user, maxTokens = 1000, o = {}) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: o.temperature ?? 0.7, ...(o.json ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
    const j = await res.json() as any;
    if (!res.ok) throw new Error(`gemini ${res.status}: ${JSON.stringify(j).slice(0, 200)}`);
    usage.calls++; usage.inTokens += j.usageMetadata?.promptTokenCount ?? 0; usage.outTokens += j.usageMetadata?.candidatesTokenCount ?? 0;
    const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('');
    if (!text) throw new Error('gemini: empty answer');
    return text;
  }
  throw new Error('gemini: busy after retries');
};
const pron = loadPronouncer();
const started = Date.now();
const made: SongDoc[] = [];
const bank = VESPER_SONGS.map((s) => s.lyrics);

for (let i = 0; i < count; i++) {
  const seed = (Date.now() / 1000 + i * 7) | 0;
  const brief: SongBrief = {
    style: arg('--style', 'cool')!,
    mood: MOODS[seed % MOODS.length],
    theme: THEMES[(seed >> 3) % THEMES.length],
    voice: 'Vesper Hale, a low, smoky contralto in a small supper club',
    avoidTitles: [...VESPER_SONGS, ...made].map((s) => s.title),
  };
  const r = await writeSong(brief, lane, pron, { bank: [...bank, ...made.map((m) => m.lyrics)], seatId: arg('--seat') });
  console.log(`\n=== ${r.song.title} — ${r.seat}, ${r.rounds} round(s), gates ${r.gates.score}, editor ${r.critic.score}/10 ${r.accepted ? 'ACCEPTED' : 'not accepted'}`);
  console.log(`brief: ${brief.mood}; ${brief.theme}`);
  for (const s of r.song.sections) console.log(`[${s.label}]\n  ${s.lines.join('\n  ')}`);
  for (const iss of r.gates.issues) console.log(`  gate: ${iss.text}`);
  for (const n of r.critic.notes) console.log(`  editor: ${n}`);
  if (!r.accepted) continue;
  made.push({
    id: `vs-${r.song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${seed.toString(36)}`,
    title: r.song.title, singer: 'vesper', lyrics: r.song, form: 'aaba32', seat: r.seat,
    gateScore: r.gates.score, criticScore: r.critic.score, approved: false, createdAt: new Date().toISOString(),
    versions: DEFAULT_VERSIONS,
  });
}

console.log(`\n${made.length}/${count} accepted. ${usage.calls} model calls, ${usage.inTokens} in / ${usage.outTokens} out tokens, ${((Date.now() - started) / 1000).toFixed(0)} s`);
if (save && made.length) {
  const file = path.resolve('services/singer/vesperSongs.ts');
  const all = [...VESPER_SONGS, ...made];
  const head = fs.readFileSync(file, 'utf8').split('export const VESPER_SONGS')[0];
  fs.writeFileSync(file, `${head}export const VESPER_SONGS: SongDoc[] = ${JSON.stringify(all, null, 2)};\n`);
  console.log(`saved to ${file} (approved: false — read them, then set approved: true to put them on air)`);
}

/**
 * Kith Quest score on the FAST-channel engine: render every cue offline through ScoreRendererCore
 * (the same code the FAST channels' worker runs), then master with buildKithQuestAudio.ts.
 *
 *   npx tsx scripts/games/renderKithQuestFast.ts --cal                 (measure every chair's level once)
 *   npx tsx scripts/games/renderKithQuestFast.ts [cue ...]             (render → <cache>/bounce/<cue>.f32)
 *   KITHQUEST_AUDIO_CACHE=<cache> KITHQUEST_AUDIO_OUT=public/kith-party/quest-music/fast \
 *     npx tsx scripts/games/buildKithQuestAudio.ts [cue ...]           (loop wrap, LUFS master, MP3 + manifest)
 *
 * Cache: KITHQUEST_FAST_CACHE or D:/plajah-tmp/kq-fast. Calibration: data/gameScores/kithQuestFastCal.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { QUEST_CUES } from '../../data/gameScores/kithQuest';
import { buildFastCue, chairKey, chairFor, type Calibration } from '../../services/melos/kithQuestFastScore';
import { partNotes } from '../../services/melos/kithQuestChoraProjects';
import { ScoreRendererCore, registerScoreRigs } from '../../services/ora/stillness/scoreRendererCore';
import type { ChannelRigId } from '../../services/ora/stillness/channelInstruments';

const SR = 48000, ANCHOR = 0.05;
const CACHE = process.env.KITHQUEST_FAST_CACHE || 'D:/plajah-tmp/kq-fast';
const CAL_FILE = path.resolve('data/gameScores/kithQuestFastCal.json');
const mod = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
fs.mkdirSync(path.join(CACHE, 'bounce'), { recursive: true });

function render(score: ConstructorParameters<typeof ScoreRendererCore>[1], sec: number): { L: Float32Array; R: Float32Array; ms: number } {
  const core = new ScoreRendererCore(mod, score, SR, 0);
  const n = Math.round(sec * SR), L = new Float32Array(n), R = new Float32Array(n);
  const t0 = Date.now();
  let w = 0;
  while (w < n) {
    const c = core.renderChunk(Math.min(4, (n - w) / SR));
    const k = Math.min(c.frames, n - w);
    L.set(c.left.subarray(0, k), w); R.set(c.right.subarray(0, k), w);
    w += c.frames;
  }
  core.dispose();
  return { L, R, ms: Date.now() - t0 };
}

const args = process.argv.slice(2);
if (args.includes('--cal')) {
  // every distinct chair alone: a short phrase at the median pitch its parts play, velocity 0.7
  const chairs = new Map<string, { cue: string; key: string; notes: number[] }>();
  for (const c of QUEST_CUES) for (const p of c.parts) {
    const k = chairKey(c, p), e = chairs.get(k) ?? { cue: c.id, key: p.key, notes: [] };
    for (const n of partNotes(c, p)) e.notes.push(n.key);
    chairs.set(k, e);
  }
  const cal: Calibration = {};
  for (const [k, e] of chairs) {
    const c = QUEST_CUES.find((x) => x.id === e.cue)!, p = c.parts.find((x) => x.key === e.key)!;
    const sorted = e.notes.sort((a, b) => a - b), mid = sorted[Math.floor(sorted.length / 2)] ?? 60;
    const fc = buildFastCue(c.id, {}, 0);
    const id = `kq:${c.id}:${p.key}`;
    const rig = { ...fc.rigs[id], gain: 1, reverbSend: 0, echoSend: 0, pan: 0 };
    registerScoreRigs({ [id]: rig });
    const perc = p.inst === 'soma';
    const events = [0, 1, 2, 3, 4, 5].map((i) => ({ at: 0.2 + i * 0.75, rig: id as ChannelRigId, note: perc ? mid : mid + [0, 4, 7, 4, 0, -5][i], velocity: 0.7, holdSec: perc ? 0.3 : 0.7, pan: 0, role: 'melody' as const }));
    const score = { ...fc.score, durationSec: 6, movements: [{ ...fc.score.movements[0], end: 6, reverbRt60: 0.3 }], events };
    const { L, R } = render(score, 5.5);
    // the first 350 ms of each note, attack included: a spiccato or pizzicato note is gone by 0.1 s, so measuring
    // only the body boosted those desks ~20 dB and they jumped out of the gallops
    let s = 0, cnt = 0;
    for (const ev of events) for (let i = Math.round(ev.at * SR); i < Math.round((ev.at + 0.35) * SR); i++) { s += L[i] * L[i] + R[i] * R[i]; cnt += 2; }
    const rms = 10 * Math.log10(s / Math.max(1, cnt) + 1e-12);
    cal[k] = +Math.max(-24, Math.min(15, -20 - rms)).toFixed(1);
    console.log(`${k.padEnd(40)} ${chairFor(c, p).engine.padEnd(5)} mid ${mid}  ${rms.toFixed(1)} dBFS → ${cal[k] >= 0 ? '+' : ''}${cal[k]} dB`);
  }
  fs.writeFileSync(CAL_FILE, JSON.stringify(cal, null, 1));
  console.log(`calibration: ${Object.keys(cal).length} chairs → ${CAL_FILE}`);
  process.exit(0);
}

const cal: Calibration = fs.existsSync(CAL_FILE) ? JSON.parse(fs.readFileSync(CAL_FILE, 'utf8')) : {};
const ids = args.length ? args : QUEST_CUES.map((c) => c.id);
for (const id of ids) {
  const fc = buildFastCue(id, cal, 2);
  registerScoreRigs(fc.rigs);
  const { L, R, ms } = render(fc.score, fc.totalSec);
  // the bounce format buildKithQuestAudio reads: interleaved f32 with a short lead-in before beat 0
  const a = Math.round(ANCHOR * SR), out = new Float32Array((L.length + a) * 2);
  for (let i = 0; i < L.length; i++) { out[2 * (i + a)] = L[i]; out[2 * (i + a) + 1] = R[i]; }
  fs.writeFileSync(path.join(CACHE, 'bounce', `${id}.f32`), Buffer.from(out.buffer));
  fs.writeFileSync(path.join(CACHE, 'bounce', `${id}.json`), JSON.stringify({ sampleRate: SR, engine: 'fast', council: fc.council }));
  let pk = 0; for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  console.log(`${id.padEnd(18)} ${fc.totalSec.toFixed(1)}s in ${(ms / 1000).toFixed(1)}s (×${(fc.totalSec * 1000 / ms).toFixed(2)} RT) peak ${pk.toFixed(2)}  · ${Object.keys(fc.rigs).length} chairs · council: ${fc.council.slice(0, 2).join(' | ')}`);
}

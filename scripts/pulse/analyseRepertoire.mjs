// Analyse the game soundtracks for the Pulse repertoire: duration, tempo, loudness, energy.
// node analyseRepertoire.mjs <out.json>
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire('C:/Users/Kenne/plajah/package.json');
const { chromium } = require('playwright');
const ROOT = 'C:/Users/Kenne/plajah/public';
const labUrl = process.env.PULSE_LAB_URL ?? 'http://127.0.0.1:3318';

const apex = JSON.parse(readFileSync(`${ROOT}/games/apex/music/music.json`, 'utf8'));
const score = JSON.parse(readFileSync(`${ROOT}/games/rift-realm/assets/audio/score.json`, 'utf8'));
const songs = [
  ...[...(apex.menu ?? []), ...(apex.drive ?? [])].map((t) => ({ source: 'apex', file: t.file, title: t.title, url: `/games/apex/music/${t.file}` })),
  ...(score.tracks ?? score).map((t) => ({ source: 'vesselbound', file: t.file, title: t.title, url: `/games/rift-realm/assets/audio/${t.file}`, gameBpm: t.bpm, gameEnergy: t.energy, roles: t.roles })),
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(`${labUrl}/services/trackAnalysisCore.ts`);
const out = [];
for (const s of songs) {
  const r = await page.evaluate(async (s) => {
    const core = await import('/services/trackAnalysisCore.ts');
    const buf = await (await fetch('/public' + s.url)).arrayBuffer();
    const ctx = new OfflineAudioContext(2, 44100, 44100);
    const ab = await ctx.decodeAudioData(buf);
    const n = ab.length;
    const mono = new Float32Array(n);
    for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ab.numberOfChannels; }
    const a = core.analysisFromMono(mono, ab.sampleRate, ab.duration);
    // Loudness per 1 s block; energy = loud share + onset density (spectral-flux proxy via first difference).
    const blk = ab.sampleRate; const rms = []; const flux = [];
    for (let i = 0; i + blk <= n; i += blk) {
      let s2 = 0, d2 = 0;
      for (let j = i + 1; j < i + blk; j++) { const v = mono[j]; s2 += v * v; const dv = v - mono[j - 1]; d2 += dv * dv; }
      rms.push(Math.sqrt(s2 / blk)); flux.push(Math.sqrt(d2 / blk));
    }
    const sorted = [...rms].sort((x, y) => x - y);
    const p80 = sorted[Math.floor(sorted.length * 0.8)] || 1e-6;
    const loudDb = 20 * Math.log10(p80 + 1e-9);
    const bright = flux.reduce((x, y) => x + y, 0) / Math.max(1, rms.reduce((x, y) => x + y, 0));
    // Fade-in / fade-out: first and last second where the block is within 12 dB of p80.
    const thr = p80 / 4;
    const firstLoud = rms.findIndex((v) => v >= thr);
    let lastLoud = rms.length - 1; while (lastLoud > 0 && rms[lastLoud] < thr) lastLoud--;
    return { durationSec: +ab.duration.toFixed(2), bpm: a.bpm, bpmConfidence: +a.confidence.toFixed(2), downbeatSec: +(a.downbeatSec ?? a.firstBeatSec).toFixed(3), loudDb: +loudDb.toFixed(1), bright: +bright.toFixed(3), firstLoudSec: Math.max(0, firstLoud), lastLoudSec: lastLoud + 1 };
  }, s);
  const row = { ...s, ...r };
  out.push(row);
  console.log(JSON.stringify({ title: s.title, ...r, gameBpm: s.gameBpm, gameEnergy: s.gameEnergy }));
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
await browser.close();

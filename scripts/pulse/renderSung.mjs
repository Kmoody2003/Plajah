// Pulse 8.3: render a sung song (Vesper over a new Pulse band) headless, for listening.
//
// Pass --offline for a self-contained studio bounce, or use the Pulse lab dev server (npm run lab:pulse -> http://127.0.0.1:3318) and the song's vocal
// stem from scripts/singer/renderPulseSeeds.ts. Writes <out>/<song>-seed<N>-band.wav plus a
// placements JSON; scripts/singer/mix_sung.py lays the stem over the band.
//
// Usage: node scripts/pulse/renderSung.mjs <outDir> <songId> [seed=1] [styleId]

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [outDir = 'pulse-sung', songId = 'ps-hold-the-light', seedArg = '1', styleArg] = process.argv.slice(2).filter(arg => arg !== '--offline');
const scorePath = join(process.env.PULSE_STEMS_DIR || 'D:/plajah-tmp/singer/pulse', songId, 'notes.json');
const score = existsSync(scorePath) ? JSON.parse(readFileSync(scorePath, 'utf8')) : [];
const labUrl = process.env.PULSE_LAB_URL || 'http://127.0.0.1:3318';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[page]', e.message));
if (process.argv.includes('--offline')) await (await import('./offlineSungPage.mjs')).offlineSungPage(page);
await page.goto(`${labUrl}/services/pulse/index.ts`);
const t0 = Date.now();
const res = await page.evaluate(async ({ songId, seed, styleArg, score, offline }) => {
  const pr = await import(offline ? '/render.js' : '/services/pulse/phraseRenderer.ts');
  const { arrangeVesperSong } = await import(offline ? '/arrange.js' : '/services/singer/vesperSession.ts');
  const track = arrangeVesperSong(songId, seed, styleArg, score);
  const spb = 60 / track.bpm, sr = 44100;
  const phraseFrames = Math.round(pr.PHRASE_BEATS * spb * sr);
  const phrases = Math.ceil((track.bars * 4) / pr.PHRASE_BEATS);
  const total = phraseFrames * phrases + Math.round(2 * sr);
  const L = new Float32Array(total), R = new Float32Array(total);
  for (let k = 0; k < phrases; k++) {
    const { buffer } = await pr.renderPulsePhrase(track, k, { tier: 'studio' });
    const off = k * phraseFrames;
    const l = buffer.getChannelData(0), r = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
    for (let i = 0; i < buffer.length && off + i < total; i++) { L[off + i] += l[i]; R[off + i] += r[i]; }
  }
  const bytes = new Uint8Array(44 + total * 4);
  const dv = new DataView(bytes.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + total * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, total * 4, true);
  for (let i = 0; i < total; i++) {
    dv.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    dv.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), info: { title: track.title, song: track.title, vocalist: track.vocalist, session: track.session, style: track.style.name, bpm: track.bpm, key: track.keyName, bars: track.bars,
    progression: track.progression.romanDisplay, sections: track.sections.map((s) => `${s.label}@${s.startBar}`), vocal: track.vocal,
    council: track.council?.changes?.map((c) => c.what) } };
}, { songId, seed: Number(seedArg), styleArg, score, offline: process.argv.includes('--offline') });
const name = `${songId}-seed${seedArg}`;
writeFileSync(join(outDir, `${name}-band.wav`), Buffer.from(res.b64, 'base64'));
writeFileSync(join(outDir, `${name}.json`), JSON.stringify(res.info, null, 1));
console.log(`${name}  ${((Date.now() - t0) / 1000).toFixed(0)} s  ${res.info.song} · ${res.info.style} · ${res.info.key} · ${res.info.bpm} BPM · ${res.info.bars} bars`);
console.log(`  sung: ${res.info.vocal.map((p) => `${p.section}@${p.bar}`).join(' ')}`);
await browser.close();

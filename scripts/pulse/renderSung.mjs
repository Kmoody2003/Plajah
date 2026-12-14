// Pulse 8.3: render a sung song (Vesper over a new Pulse band) headless, for listening.
//
// Needs the Pulse lab dev server (npm run lab:pulse -> http://127.0.0.1:3318) and the song's vocal
// stem from scripts/singer/renderPulseSeeds.ts. Writes <out>/<song>-seed<N>-band.wav plus a
// placements JSON; scripts/singer/mix_sung.py lays the stem over the band.
//
// Usage: node scripts/pulse/renderSung.mjs <outDir> <songId> [seed=1] [styleId]

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [outDir = 'pulse-sung', songId = 'ps-hold-the-light', seedArg = '1', styleArg] = process.argv.slice(2);
const labUrl = process.env.PULSE_LAB_URL || 'http://127.0.0.1:3318';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[page]', e.message));
await page.goto(`${labUrl}/services/pulse/index.ts`);
const t0 = Date.now();
const res = await page.evaluate(async ({ songId, seed, styleArg }) => {
  const tg = await import('/services/pulse/trackGenerator.ts');
  const pr = await import('/services/pulse/phraseRenderer.ts');
  const { PULSE_SONGS } = await import('/services/singer/pulseSongs.ts');
  const mu = await import('/services/singer/pulseSongMusic.ts');
  const song = PULSE_SONGS.find((s) => s.id === songId);
  const m = mu.PULSE_SONG_MUSIC[songId];
  const styleId = styleArg || mu.GENRE_TO_STYLES[song.genre][0];
  const base = tg.makeStandalonePlan({ seed, styleId, bpm: m.bpm, keyPc: m.keyPc });
  const track = tg.generatePulseTrack({ ...base, scaleId: m.mode === 'major' ? 'major' : 'minor' }, { vocalSong: { charts: m.charts, stem: mu.stemLayout(m) } });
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
  return { b64: btoa(bin), info: { title: track.title, song: song.title, style: track.style.name, bpm: track.bpm, key: track.keyName, bars: track.bars,
    progression: track.progression.romanDisplay, sections: track.sections.map((s) => `${s.label}@${s.startBar}`), vocal: track.vocal,
    council: track.council?.changes?.map((c) => c.what) } };
}, { songId, seed: Number(seedArg), styleArg });
const name = `${songId}-seed${seedArg}`;
writeFileSync(join(outDir, `${name}-band.wav`), Buffer.from(res.b64, 'base64'));
writeFileSync(join(outDir, `${name}.json`), JSON.stringify(res.info, null, 1));
console.log(`${name}  ${((Date.now() - t0) / 1000).toFixed(0)} s  ${res.info.song} · ${res.info.style} · ${res.info.key} · ${res.info.bpm} BPM · ${res.info.bars} bars`);
console.log(`  sung: ${res.info.vocal.map((p) => `${p.section}@${p.bar}`).join(' ')}`);
await browser.close();

// Render the VOX prototype listening set and its measured checks.
//
//   npx tsx scripts/voice/renderVoxListen.ts [--ids kargyraa,sygyt] [--world] [--body] [--phys] [--out D:/plajah-tmp/endless-hour-listen]
//
// One WAV per preset plus a small group and a massive choir, each with a light room (the AetherHall
// is the real room on air). Checks are measured on the dry render and written to vox-checks.json.
// CPU only, single thread, a few seconds per file.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderVoice, VOICE_SR, VOX_OVERRIDE } from '../../services/melos/instruments/voice/engine';
import { renderEnsemble } from '../../services/melos/instruments/voice/ensemble';
import { VOX_PRESETS, VOX_GROUPS, type VoxPreset } from '../../services/melos/instruments/voice/presets';
import { VOX_WORLD } from '../../services/melos/instruments/voice/presetsWorld';
import { VOX_TEXT } from '../../services/melos/instruments/voice/presetsText';
import { VOX_BODY } from '../../services/melos/instruments/voice/presetsBody';
import { checkVoice, type VoiceCheck } from '../../services/melos/instruments/voice/analysis';
import { room, wav16 } from '../../services/melos/instruments/voice/room';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const out = arg('--out') ?? 'D:/plajah-tmp/endless-hour-listen';
const ids = arg('--ids')?.split(',') ?? (process.argv.includes('--world') ? VOX_WORLD.map((p) => p.id) : process.argv.includes('--text') ? VOX_TEXT.map((p) => p.id) : process.argv.includes('--body') ? VOX_BODY.map((p) => p.id) : undefined);
mkdirSync(out, { recursive: true });
// --phys: same presets through the physical core (folds + air + waveguide throat), files end in -phys
const phys = process.argv.includes('--phys');
if (phys) VOX_OVERRIDE.phys = 1;
// --artic 0|1: force the articulated throat (jaw, tongue, lips, nose branch) off or on; files end in -artic / -noartic
const articArg = arg('--artic');
if (articArg !== undefined) VOX_OVERRIDE.artic = Number(articArg);
const tag = (phys ? '-phys' : '') + (articArg === undefined ? '' : articArg === '0' ? '-noartic' : '-artic');

function scale(chs: Float32Array[], peak: number) {
  let m = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i]));
  const g = m > 0 ? peak / m : 1;
  for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g;
}

const report: Record<string, VoiceCheck & { file: string; voices: number; renderSec: number }> = {};
const all: VoxPreset[] = [...VOX_PRESETS, ...VOX_GROUPS, ...VOX_WORLD, ...VOX_TEXT, ...VOX_BODY].filter((p) => !ids || ids.includes(p.id));
for (const p of all) {
  const t0 = Date.now();
  let L: Float32Array, R: Float32Array, voices = 1;
  if (p.ensemble) {
    const secs = p.ensemble();
    voices = secs.reduce((a, s) => a + s.voices, 0);
    [L, R] = renderEnsemble(secs, p.seconds, 11);
  } else {
    L = renderVoice(p.notes(), p.params, p.seconds, 3);
    R = L.slice();
  }
  scale([L, R], 0.6);
  const mono = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) mono[i] = 0.5 * (L[i] + R[i]);
  const [wl, wr] = room(L, R, p.id.startsWith('hymn') || p.id === 'gospodi-pomiluj' || p.id === 'kyrie-byzantine' ? 0.45 : p.id === 'whisper' || p.id === 'sultry' || p.id === 'katajjaq' ? 0.22 : 0.3, p.id.startsWith('hymn') || p.id === 'gospodi-pomiluj' || p.id === 'kyrie-byzantine' ? 0.9 : 0.86);
  scale([wl, wr], 0.89); // −1 dBFS
  const file = `vox-${p.id}${tag}.wav`;
  writeFileSync(join(out, file), wav16(wl, wr));
  const chk = checkVoice(mono, p.probe, [wl, wr]);
  report[p.id] = { file, voices, renderSec: +((Date.now() - t0) / 1000).toFixed(1), ...chk };
  console.log(`${p.id.padEnd(14)} ${voices}v  ${report[p.id].renderSec}s  pitch ${chk.pitchHz} (want ${chk.expectedHz}, ${chk.centsOff}¢)  per ${chk.periodicity}`
    + (chk.subharmonicDb !== undefined ? `  sub ${chk.subharmonicDb} dB` : '')
    + (chk.overtone ? `  OT h${chk.overtone.h}@${chk.overtone.hz} +${chk.overtone.aboveNeighboursDb} dB` : '')
    + `  F ${chk.formantsHz.join('/')}  H ${chk.harmonicsDb.slice(0, 8).join(',')}  peak ${chk.peakDb} rms ${chk.rmsDb} clip ${chk.clipped}`);
}
writeFileSync(join(out, (ids ? 'vox-checks-partial' : 'vox-checks') + (phys ? '-phys' : '') + '.json'), JSON.stringify({ sr: VOICE_SR, rendered: new Date().toISOString(), report }, null, 2));
console.log(`wrote ${all.length} files to ${out}`);

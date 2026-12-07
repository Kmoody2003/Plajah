// Listening render of a deep Endless Hour movement with the vocal stems sung from local files.
//
//   tsx scripts/singer/previewStems.ts [--seed 4242] [--daypart dusk] [--sec 180] [--stems D:/plajah-tmp/singer/stems/v1]
//                                      [--out D:/plajah-tmp/singer/stems/preview]
//
// Composes an hour, picks the first sound bath / sacred chorale movement that sings stems, renders
// `--sec` seconds of it through ScoreRendererCore (the same code the channel's worker runs) with
// every stem found in --stems (<id>.master.wav from stem_master.py) loaded; any stem not on disk
// sings on its CANTUS fallback, exactly as on air. Writes preview-<seed>.wav (+ .mp3 if possible).

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createSession } from '../../services/ora/stillness/emotionalEngine';
import { composeEndlessScore, type Daypart } from '../../services/ora/stillness/scoreComposer';
import { ScoreRendererCore, type StemBuffer } from '../../services/ora/stillness/scoreRendererCore';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const seed = Number(arg('--seed', '4242'));
const daypart = arg('--daypart', 'dusk') as Daypart;
const sec = Number(arg('--sec', '180'));
const stemDir = arg('--stems', 'D:/plajah-tmp/singer/stems/v1');
const outDir = arg('--out', 'D:/plajah-tmp/singer/stems/preview');
const SR = 48000;

function readWav(file: string): { sampleRate: number; data: Float32Array } {
  const b = fs.readFileSync(file);
  let off = 12, sr = 24000, ch = 1, bits = 16, fmt = 1;
  while (off < b.length - 8) {
    const id = b.toString('ascii', off, off + 4), len = b.readUInt32LE(off + 4);
    if (id === 'fmt ') { fmt = b.readUInt16LE(off + 8); ch = b.readUInt16LE(off + 10); sr = b.readUInt32LE(off + 12); bits = b.readUInt16LE(off + 22); }
    if (id === 'data') {
      const n = Math.floor(len / (bits / 8) / ch), data = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = off + 8 + i * ch * (bits / 8);
        data[i] = fmt === 3 ? b.readFloatLE(p) : b.readInt16LE(p) / 32768;
      }
      return { sampleRate: sr, data };
    }
    off += 8 + len + (len % 2);
  }
  throw new Error(`no data chunk in ${file}`);
}

function writeWav(file: string, l: Float32Array, r: Float32Array): void {
  const n = l.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i])) * 32767), 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

const sess = createSession({ seed, durationSec: 3600, arrival: 3 });
const score = composeEndlessScore({ seed, durationSec: 3600, stateAt: (t) => sess.at(t), daypart });
const mov = score.movements.find((m) => (m.archetype === 'sound_bath' || m.archetype === 'sacred_chorale') && score.events.some((e) => e.rig === 'vocalStem' && e.at >= m.at && e.at < m.end));
if (!mov) { console.error('no deep movement with stems in this hour; try another --seed'); process.exit(1); }
const sung = score.events.filter((e) => e.rig === 'vocalStem' && e.at >= mov.at && e.at < mov.at + sec);
const stems: StemBuffer[] = [];
for (const id of new Set(sung.map((e) => e.stem!))) {
  const f = path.join(stemDir, `${id}.master.wav`);
  if (fs.existsSync(f)) stems.push({ id, ...readWav(f) });
}
console.log(`${mov.label}  (${mov.at.toFixed(0)}–${mov.end.toFixed(0)} s)`);
console.log(`stems in window: ${sung.map((e) => `${e.stem}${e.stemSemis ? (e.stemSemis > 0 ? '+' : '') + e.stemSemis : ''}@${(e.at - mov.at).toFixed(0)}s`).join(', ')}`);
console.log(`loaded ${stems.length} of ${new Set(sung.map((e) => e.stem)).size} (the rest sing on CANTUS)`);

const mod = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
const core = new ScoreRendererCore(mod, score, SR, mov.at);
core.setStems(stems);
const L = new Float32Array(Math.round(sec * SR)), R = new Float32Array(L.length);
let w = 0;
while (w < L.length) {
  const c = core.renderChunk(Math.min(10, (L.length - w) / SR));
  L.set(c.left.subarray(0, Math.min(c.frames, L.length - w)), w);
  R.set(c.right.subarray(0, Math.min(c.frames, R.length - w)), w);
  w += c.frames;
}
core.dispose();
fs.mkdirSync(outDir, { recursive: true });
const wav = path.join(outDir, `preview-${seed}.wav`);
writeWav(wav, L, R);
console.log(`-> ${wav}`);
const py = process.env.SOULX_PY ?? 'D:/plajah-tmp/soulx/venv/Scripts/python.exe';
const mp3 = wav.replace(/\.wav$/, '.mp3');
const enc = spawnSync(py, ['-c', `import soundfile as sf,lameenc,numpy as np,sys
y,sr=sf.read(sys.argv[1],dtype='int16');e=lameenc.Encoder();e.set_bit_rate(192);e.set_in_sample_rate(sr);e.set_channels(2);e.set_quality(2)
open(sys.argv[2],'wb').write(e.encode(y.tobytes())+e.flush())`, wav, mp3], { encoding: 'utf8' });
if (enc.status === 0) console.log(`-> ${mp3}`);

// Hear one Vesper airing the way a screen plays it: the band written for that slot, the lead horn
// laid out, and her mastered vocal mixed as a stem on the score clock (same path as JazzPlayer).
//
//   tsx scripts/singer/previewAiring.ts <song-id> <decoded vocal.wav (float, from the MP3)> <out.wav> [--hours 24]
import fs from 'node:fs';
import path from 'node:path';
import { composeTune, planHour, tuneToOpusScore, JAZZ_STYLES } from '../../services/jazz';
import { OpusRendererCore } from '../../services/opus/opusRendererCore';
import { vocalFor } from '../../services/singer/jazzVocals';

const [songId, vocalWav, outWav] = process.argv.slice(2);
const h0 = Math.floor(Date.now() / 3_600_000);
let found: { tune: ReturnType<typeof planHour>[number]; a: NonNullable<ReturnType<typeof vocalFor>> } | null = null;
for (let h = h0; h < h0 + 48 && !found; h++) for (const tune of planHour(h)) { const a = vocalFor(tune); if (a?.song.id === songId) { found = { tune, a }; break; } }
if (!found) throw new Error('no airing found');
const { tune, a } = found;
console.log(`${new Date(tune.hour * 3.6e6 + tune.startSec * 1000).toISOString()} ${tune.plan.title} — ${tune.plan.band}, ${tune.plan.style} ${tune.plan.bpm} bpm, key ${a.key}`);

// read a float32 WAV (mono)
const buf = fs.readFileSync(vocalWav);
let off = 12, sr = 24000, data: Float32Array | null = null;
while (off < buf.length) {
  const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
  if (id === 'fmt ') sr = buf.readUInt32LE(off + 12);
  if (id === 'data') data = new Float32Array(buf.buffer.slice(buf.byteOffset + off + 8, buf.byteOffset + off + 8 + size));
  off += 8 + size + (size & 1);
}
const composed = composeTune(tune.plan);
const lead = JAZZ_STYLES[tune.plan.style as keyof typeof JAZZ_STYLES].lead;
composed.events = composed.events.filter((e) => !(e.rig === lead && a.windows.some(([s, t]) => e.at >= s - 0.05 && e.at < t)));
const score = tuneToOpusScore(tune.plan, composed);
const SR = 44100;
const mod = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
const core = new OpusRendererCore(mod, score, SR, 0, { venue: score.venue, stems: [{ startSec: -0.048, sampleRate: sr, channels: [data!], gain: 1 }] });
const total = Math.ceil((tune.plan.durationSec + 1) * SR);
const L = new Float32Array(total), R = new Float32Array(total);
for (let pos = 0; pos < total;) { const c = core.renderChunk(4); const n = Math.min(c.frames, total - pos); L.set(c.left.subarray(0, n), pos); R.set(c.right.subarray(0, n), pos); pos += n; }
core.dispose();
const n = total, out = Buffer.alloc(44 + n * 4);
out.write('RIFF', 0); out.writeUInt32LE(36 + n * 4, 4); out.write('WAVE', 8); out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4); out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4); }
fs.writeFileSync(outWav, out);
console.log(`wrote ${outWav} (${(n / SR).toFixed(0)} s); vocal windows ${a.windows.map(([s, t]) => `${s.toFixed(0)}–${t.toFixed(0)} s`).join(', ')}`);

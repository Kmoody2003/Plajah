// Blue Lantern 8.9 vocal demo: the band plays a cool-era ballad, the singer takes the head.
//
//   npx tsx scripts/singer/jazzVocalDemo.ts <outDir> [seed]
//
// Writes <outDir>/band.wav (the band with the lead horn laid out wherever she sings),
// <outDir>/vocal.json (the score for scripts/singer/soulx_sing.py) and <outDir>/plan.json.
// Original lyrics; the chords are the channel's own chart for the tune.

import fs from 'node:fs';
import path from 'node:path';
import { composeTune, planTune, tuneToOpusScore, JAZZ_STYLES } from '../../services/jazz';
import { OpusRendererCore } from '../../services/opus/opusRendererCore';
import { setLyrics, SMOKY_CONTRALTO, type SungNote } from '../../services/singer/lyricSetter';
import { toSoulxSegments } from '../../services/singer/soulxScore';

const LANTERN_LOW = `
The lamps are low on Mer-cer Street
the rain is keep-ing time
I hum the tune you used to know
and pour a-'noth-er rhyme~

The pi-an-o plays a mi-nor prayer
the smoke is curl-ing blue
I save the cor-ner ta-ble dear
the way I used to do~

Oh the ci-ty sleeps with-out a sound
the bridg-es hold their breath
but I keep sing-ing low my love
I'm not through sing-ing yet~

So leave a light in your win-dow dear
wher-'ev-er you may roam
the lan-tern's low the night is slow
and I will sing you home~
`;

const REPRISE = `
So leave a light in your win-dow dear
wher-'ev-er you may roam
the lan-tern's low the night is slow
and I will sing you home~
`;

const outDir = process.argv[2] ?? 'D:/plajah-tmp/singer/demo';
const seed = Number(process.argv[3] ?? 1);
fs.mkdirSync(outDir, { recursive: true });

const plan = planTune(seed, 'cool');
if (plan.form !== 'ballad') throw new Error(`seed ${seed} is not a ballad (${plan.form})`);
const head = plan.sections.find((s) => s.kind === 'head')!;
const out = plan.sections.find((s) => s.kind === 'headOut')!;
const barSec = (4 * 60) / plan.bpm;
const lead = JAZZ_STYLES.cool.lead;

const voice = { ...SMOKY_CONTRALTO };
const sung: SungNote[] = [
  ...setLyrics({ lyrics: LANTERN_LOW, chart: plan.chorus, keyPc: plan.keyPc, bpm: plan.bpm, swing: plan.swing, startBar: head.startBar, style: voice, seed }),
  // she comes back for the last eight of the out chorus
  ...setLyrics({ lyrics: REPRISE, chart: plan.chorus.slice(24), keyPc: plan.keyPc, bpm: plan.bpm, swing: plan.swing, startBar: out.startBar + 24, style: voice, seed: seed + 1 }),
];
const vocalWindows: Array<[number, number]> = [
  [head.startBar * barSec, (head.startBar + head.bars) * barSec],
  [(out.startBar + 24) * barSec, (out.startBar + out.bars) * barSec],
];

const composed = composeTune(plan);
composed.events = composed.events.filter((e) => !(e.rig === lead && vocalWindows.some(([a, b]) => e.at >= a - 0.05 && e.at < b)));
const score = tuneToOpusScore(plan, composed);

fs.writeFileSync(path.join(outDir, 'vocal.json'), JSON.stringify(toSoulxSegments(sung), null, 1));
fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify({ title: plan.title, band: plan.band, bpm: plan.bpm, keyPc: plan.keyPc, swing: plan.swing, durationSec: plan.durationSec, sections: plan.sections, lead, notes: sung.length }, null, 1));
console.log(`${plan.title} — ${plan.band}; ${plan.bpm} bpm, key pc ${plan.keyPc}, ${plan.durationSec.toFixed(0)} s, ${sung.length} sung notes, lead ${lead} out under the voice`);

if (process.argv.includes('--no-band')) process.exit(0);

// band render
const SR = 44100;
const mod = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
const core = new OpusRendererCore(mod, score, SR, 0, { venue: score.venue });
const total = Math.ceil((plan.durationSec + 1) * SR);
const L = new Float32Array(total), R = new Float32Array(total);
let pos = 0;
const t0 = Date.now();
while (pos < total) {
  const c = core.renderChunk(4);
  const n = Math.min(c.frames, total - pos);
  L.set(c.left.subarray(0, n), pos); R.set(c.right.subarray(0, n), pos);
  pos += n;
}
core.dispose();
console.log(`band rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

function writeWav(file: string, l: Float32Array, r: Float32Array, sr: number) {
  const n = l.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767))), 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}
writeWav(path.join(outDir, 'band.wav'), L, R, SR);

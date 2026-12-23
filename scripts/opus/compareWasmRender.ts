/**
 * Does an engine change alter how a chair sounds outside the jazz renderer's "player at the horn"
 * mode? Renders the same phrase on each chair with two builds of the DSP core, WITHOUT the horn
 * feel (so the engine's guarded jazz paths stay off), and reports the largest sample difference.
 * 0 means the two builds are sample-identical for that chair.
 *
 *   npx tsx scripts/opus/compareWasmRender.ts <a.wasm> <b.wasm> [chair,chair,...]
 */
import fs from 'node:fs';
import type { OpusNoteEvent, OpusRigId } from '../../services/opus/types';
import { OPUS_RIGS } from '../../services/opus/orchestraRigs';
import { renderChair } from './measureJazzChairs';

const [a, b, list] = process.argv.slice(2);
if (!a || !b) {
  console.error('usage: compareWasmRender.ts <a.wasm> <b.wasm> [chairs]');
  process.exit(1);
}
const ids = (list ? list.split(',') : ['jzAlto', 'jzTenor', 'jzBari', 'jzSoprano', 'jzSaxes', 'jzClarinet', 'jzCornet', 'jzTrumpet', 'jzHarmon', 'jzTrumpets', 'jzTrombone', 'jzTuba', 'trumpet', 'trombone', 'frenchHorn', 'violin1', 'cello']) as OpusRigId[];
const modA = new WebAssembly.Module(fs.readFileSync(a));
const modB = new WebAssembly.Module(fs.readFileSync(b));
let worst = 0;
for (const id of ids) {
  const spec = OPUS_RIGS[id];
  if (!spec) { console.log(`${id}\tno such rig`); continue; }
  const span = spec.ceiling - spec.floor;
  const events: OpusNoteEvent[] = [];
  let at = 0.1;
  // tongued notes low, middle and high at three dynamics, then a slurred run
  for (const [frac, vel] of [[0.15, 0.3], [0.5, 0.6], [0.85, 0.9], [0.35, 0.9], [0.7, 0.3]] as const) {
    events.push({ at, rig: id, note: Math.round(spec.floor + span * frac), velocity: vel, holdSec: 0.5, role: 'melody', movementIndex: 0 });
    at += 0.7;
  }
  for (let k = 0; k < 6; k++) {
    events.push({ at, rig: id, note: Math.round(spec.floor + span * 0.4) + [0, 2, 4, 5, 7, 4][k], velocity: 0.62, holdSec: 0.26, role: 'melody', movementIndex: 0 });
    at += 0.25;
  }
  const dur = at + 1.0;
  const x = renderChair(modA, id, events, dur, null as never);
  const y = renderChair(modB, id, events, dur, null as never);
  let d = 0, pk = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    d = Math.max(d, Math.abs(x[i] - y[i]));
    pk = Math.max(pk, Math.abs(x[i]));
  }
  worst = Math.max(worst, d);
  console.log(`${id}\tpeak ${pk.toExponential(2)}\tmax difference ${d === 0 ? '0 (identical)' : d.toExponential(2)}`);
}
console.log(worst === 0 ? 'identical on every chair' : `largest difference ${worst.toExponential(2)}`);

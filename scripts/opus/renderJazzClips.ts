/**
 * Short solo listening clips of the Blue Lantern (8.9) chairs, as the channel renders them (mic
 * chain, club room, the style's horn feel): a ballad tenor phrase, a medium-swing alto line, a
 * trumpet line, a trombone line, a clarinet line and a walking bass chorus. Mono 48 kHz wav, not
 * normalised, so two builds can be compared at their true levels.
 *
 *   npx tsx scripts/opus/renderJazzClips.ts <outDir> [--prefix=after-] [--wasm=path/to/plajah_audio.wasm]
 */
import fs from 'node:fs';
import path from 'node:path';
import type { OpusNoteEvent, OpusRigId } from '../../services/opus/types';
import { JAZZ_HORN_FEEL } from '../../services/opus/hornExpression';
import { renderChair, wav } from './measureJazzChairs';

const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const outDir = args.find((a) => !a.startsWith('--'));
if (!outDir) {
  console.error('usage: renderJazzClips.ts <outDir> [--prefix=] [--wasm=]');
  process.exit(1);
}
const prefix = flag('prefix') ?? '';
const mod = new WebAssembly.Module(fs.readFileSync(flag('wasm') ?? path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));

/** [beats, midi (0 = rest), velocity, slur into the next note]. Offbeat eighths are swung. */
type N = [number, number, number, boolean?];
function line(rig: OpusRigId, bpm: number, swing: number, notes: N[], gap = 0.86): { events: OpusNoteEvent[]; dur: number } {
  const beat = 60 / bpm;
  const events: OpusNoteEvent[] = [];
  let b = 0;
  const when = (x: number) => {
    const whole = Math.floor(x + 1e-6);
    const frac = x - whole;
    // an offbeat eighth sits at `swing` of the beat (0.5 straight, 0.667 triplet feel)
    return (whole + (Math.abs(frac - 0.5) < 1e-3 ? swing : frac)) * beat;
  };
  for (const [len, note, vel, slur] of notes) {
    if (note > 0) {
      const at = 0.3 + when(b);
      const end = 0.3 + when(b + len);
      events.push({ at, rig, note, velocity: vel, holdSec: (end - at) * (slur ? 1.04 : gap), role: 'melody', movementIndex: 0 });
    }
    b += len;
  }
  return { events, dur: 0.3 + b * beat + 2.2 };
}

const clips: Array<{ name: string; rig: OpusRigId; style: string; bpm: number; swing: number; notes: N[]; gap?: number }> = [
  {
    // Bb major ballad: long tones, soft entrances, one swell to forte and back
    name: 'ballad-tenor', rig: 'jzTenor', style: 'after-hours', bpm: 62, swing: 0.6, gap: 0.94,
    notes: [
      [1.5, 58, 0.42], [0.5, 62, 0.4, true], [2, 65, 0.5], [1, 0, 0], [0.5, 63, 0.44, true], [0.5, 62, 0.44, true], [2, 60, 0.5],
      [1, 0, 0], [1, 53, 0.36], [1, 58, 0.5, true], [0.5, 62, 0.6, true], [0.5, 65, 0.68, true], [3, 70, 0.82], [1, 0, 0],
      [0.5, 68, 0.6, true], [0.5, 67, 0.55, true], [1, 65, 0.5], [0.5, 62, 0.44, true], [0.5, 60, 0.42, true], [4, 58, 0.4],
    ],
  },
  {
    // medium swing in F: bebop eighths with accents on the peaks, a few slurred pairs
    name: 'swing-alto', rig: 'jzAlto', style: 'bebop', bpm: 152, swing: 0.62,
    notes: [
      [0.5, 0, 0], [0.5, 65, 0.6, true], [0.5, 69, 0.62], [0.5, 72, 0.7, true], [0.5, 76, 0.78], [0.5, 74, 0.6, true], [0.5, 72, 0.58], [0.5, 70, 0.62, true],
      [0.5, 69, 0.6], [0.5, 67, 0.56, true], [0.5, 65, 0.58], [0.5, 64, 0.6, true], [1, 62, 0.66], [1, 0, 0],
      [0.5, 0, 0], [0.5, 60, 0.58, true], [0.5, 62, 0.6], [0.5, 64, 0.62, true], [0.5, 65, 0.66], [0.5, 67, 0.64, true], [0.5, 69, 0.7], [0.5, 72, 0.76, true],
      [0.5, 77, 0.86], [0.5, 76, 0.66, true], [0.5, 74, 0.62], [0.5, 72, 0.6, true], [0.5, 70, 0.6], [0.5, 69, 0.58, true], [2, 65, 0.64],
      [1, 0, 0], [0.5, 57, 0.5], [0.5, 60, 0.54, true], [0.5, 65, 0.62], [0.5, 64, 0.56, true], [3, 60, 0.52],
    ],
  },
  {
    // swing-era trumpet in Bb: tongued quarters and eighths, a held high note, a soft answer
    name: 'trumpet', rig: 'jzTrumpet', style: 'kc', bpm: 132, swing: 0.64,
    notes: [
      [1, 65, 0.66], [0.5, 70, 0.68], [0.5, 72, 0.66, true], [1, 74, 0.74], [1, 0, 0],
      [0.5, 74, 0.66], [0.5, 72, 0.6, true], [0.5, 70, 0.62], [0.5, 67, 0.6], [2, 65, 0.64],
      [0.5, 0, 0], [0.5, 70, 0.7], [0.5, 74, 0.74, true], [0.5, 77, 0.8], [3, 82, 0.9], [1, 0, 0],
      [0.5, 77, 0.6], [0.5, 75, 0.56, true], [0.5, 74, 0.56], [0.5, 72, 0.52, true], [1, 70, 0.5], [1, 65, 0.44], [3, 58, 0.4],
    ],
  },
  {
    // tailgate trombone in F: low tongued notes, slurred climbs, short punches
    name: 'trombone', rig: 'jzTrombone', style: 'nola', bpm: 118, swing: 0.66,
    notes: [
      [1, 41, 0.66], [1, 45, 0.64], [0.5, 48, 0.66, true], [0.5, 50, 0.66, true], [1, 53, 0.72],
      [0.5, 0, 0], [0.5, 53, 0.7], [0.5, 53, 0.62], [0.5, 57, 0.72], [2, 60, 0.78],
      [0.5, 58, 0.62, true], [0.5, 57, 0.6, true], [0.5, 55, 0.6, true], [0.5, 53, 0.6], [1, 50, 0.56], [1, 48, 0.54],
      [0.5, 0, 0], [0.5, 60, 0.82], [1, 65, 0.86], [1, 0, 0], [1, 46, 0.46], [3, 41, 0.42],
    ],
  },
  {
    // New Orleans clarinet in Bb: running eighths across the break, a long chalumeau note
    name: 'clarinet', rig: 'jzClarinet', style: 'nola', bpm: 128, swing: 0.64,
    notes: [
      [0.5, 70, 0.6, true], [0.5, 74, 0.62, true], [0.5, 77, 0.66, true], [0.5, 82, 0.72], [0.5, 81, 0.62, true], [0.5, 79, 0.6, true], [0.5, 77, 0.6, true], [0.5, 74, 0.58],
      [1, 75, 0.66], [0.5, 74, 0.58, true], [0.5, 72, 0.56], [2, 70, 0.62],
      [0.5, 0, 0], [0.5, 58, 0.5], [0.5, 62, 0.54, true], [0.5, 65, 0.56, true], [0.5, 70, 0.6, true], [0.5, 74, 0.66, true], [0.5, 77, 0.7, true], [0.5, 82, 0.78],
      [2, 86, 0.84], [0.5, 84, 0.62, true], [0.5, 82, 0.6, true], [0.5, 79, 0.58, true], [0.5, 77, 0.56], [1, 0, 0], [4, 53, 0.42],
    ],
  },
  {
    // one chorus of walking bass, 12-bar blues in F
    name: 'walking-bass', rig: 'jzBass', style: 'hard-bop', bpm: 126, swing: 0.64, gap: 0.92,
    notes: ([
      41, 45, 48, 50, 46, 50, 53, 52, 41, 43, 45, 48, 41, 45, 48, 39,
      46, 50, 53, 55, 46, 44, 43, 42, 41, 45, 48, 50, 45, 49, 52, 50,
      43, 47, 50, 53, 48, 46, 45, 43, 41, 45, 50, 48, 43, 47, 48, 36,
    ] as number[]).map((n, i): N => [1, n, i % 2 === 1 ? 0.7 : 0.62]).concat([[4, 41, 0.66]]),
  },
];

fs.mkdirSync(outDir, { recursive: true });
for (const c of clips) {
  const { events, dur } = line(c.rig, c.bpm, c.swing, c.notes, c.gap);
  const x = renderChair(mod, c.rig, events, dur, JAZZ_HORN_FEEL[c.style], 0.2);
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  const file = path.join(outDir, `${prefix}${c.name}.wav`);
  wav(file, x, false);
  console.log(`${file}\t${dur.toFixed(1)} s\tpeak ${(20 * Math.log10(pk)).toFixed(1)} dBFS`);
}

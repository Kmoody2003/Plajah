/**
 * Short solo listening clips of the Blue Lantern (8.9) chairs, as the channel renders them (mic
 * chain, club room, the style's horn feel): a ballad tenor phrase, a medium-swing alto line, a
 * trumpet line, a trombone line, a clarinet line, a walking bass chorus, a Harmon ballad, a cup
 * section riff, a two-beat tuba, soft soprano and baritone entrances, a banjo chorus and a violin
 * line that climbs past Eb6. Mono 48 kHz wav, not normalised, so two builds can be compared at
 * their true levels.
 *
 *   npx tsx scripts/opus/renderJazzClips.ts <outDir> [--prefix=after-] [--wasm=path/to/plajah_audio.wasm]
 *     [--only=name,name] [--set=rig:param:value,...]   (--set: hear a rig with an older setting)
 */
import fs from 'node:fs';
import path from 'node:path';
import type { OpusNoteEvent, OpusRigId } from '../../services/opus/types';
import { JAZZ_HORN_FEEL } from '../../services/opus/hornExpression';
import { OPUS_RIGS } from '../../services/opus/orchestraRigs';
import { renderChair, wav } from './measureJazzChairs';

const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const outDir = args.find((a) => !a.startsWith('--'));
if (!outDir) {
  console.error('usage: renderJazzClips.ts <outDir> [--prefix=] [--wasm=]');
  process.exit(1);
}
const prefix = flag('prefix') ?? '';
const only = flag('only')?.split(',');
for (const one of flag('set')?.split(',') ?? []) {
  const [id, k, v] = one.split(':');
  const spec = (OPUS_RIGS as Record<string, { buildParams: (o: never) => Array<[number, number]> }>)[id];
  const base = spec.buildParams;
  (OPUS_RIGS as Record<string, unknown>)[id] = { ...spec, buildParams: (o: never) => { const m = new Map(base(o)); m.set(Number(k), Number(v)); return [...m.entries()]; } };
}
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
  {
    // Harmon ballad in F minor: close-miked soft long tones down to G3 and Ab3, one rise to C6
    name: 'harmon', rig: 'jzHarmon', style: 'after-hours', bpm: 66, swing: 0.6, gap: 0.94,
    notes: [
      [2, 56, 0.36], [1, 55, 0.36], [1, 60, 0.42, true], [3, 63, 0.46], [1, 0, 0],
      [0.5, 65, 0.48, true], [0.5, 68, 0.52, true], [2, 72, 0.56], [1, 70, 0.5, true], [2, 67, 0.46], [1, 0, 0],
      [0.5, 72, 0.6, true], [0.5, 75, 0.66, true], [0.5, 79, 0.74, true], [2.5, 84, 0.86], [1, 0, 0],
      [1, 68, 0.44, true], [1, 65, 0.4, true], [1, 63, 0.4], [1, 56, 0.36], [3, 55, 0.34],
    ],
  },
  {
    // cup-muted section riff in Bb: soft answers from E5 to A5, a loud Eb5, a C6 hit
    name: 'cup-section', rig: 'jzTrumpets', style: 'big-band', bpm: 138, swing: 0.64,
    notes: [
      [0.5, 0, 0], [0.5, 70, 0.6], [0.5, 74, 0.62], [0.5, 77, 0.66], [1, 75, 0.86], [1, 0, 0],
      [0.5, 76, 0.4], [0.5, 77, 0.4], [0.5, 79, 0.42], [0.5, 81, 0.42], [2, 79, 0.4],
      [0.5, 0, 0], [0.5, 70, 0.66], [0.5, 75, 0.84], [0.5, 77, 0.7], [0.5, 79, 0.72], [0.5, 82, 0.8], [2, 84, 0.88], [1, 0, 0],
      [1, 77, 0.44], [1, 76, 0.4], [1, 74, 0.44], [3, 70, 0.5],
    ],
  },
  {
    // New Orleans two-beat tuba in F: short notes on one and three, a walk-up, a long last note
    name: 'tuba', rig: 'jzTuba', style: 'nola', bpm: 112, swing: 0.66, gap: 0.55,
    notes: ([
      [41, 0.66], [36, 0.62], [41, 0.66], [36, 0.62], [34, 0.66], [29, 0.6], [34, 0.66], [38, 0.64],
      [36, 0.66], [31, 0.6], [36, 0.66], [40, 0.66], [41, 0.7], [43, 0.7], [45, 0.72], [48, 0.76],
      [46, 0.66], [41, 0.6], [36, 0.66], [31, 0.62],
    ] as Array<[number, number]>).map(([n, v]): N => [1, n, v]).concat([[3, 29, 0.56], [1, 0, 0], [0.5, 50, 0.84], [0.5, 53, 0.86], [3, 41, 0.5]]),
  },
  {
    // soprano: soft entrances on C#5 and around it, then the same notes at mezzo-forte
    name: 'soprano-soft', rig: 'jzSoprano', style: 'after-hours', bpm: 72, swing: 0.6, gap: 0.9,
    notes: [
      [2, 73, 0.36], [1, 0, 0], [1, 73, 0.38], [1, 76, 0.4, true], [2, 73, 0.38], [1, 0, 0],
      [0.5, 73, 0.4], [0.5, 73, 0.4], [1, 71, 0.4], [2, 73, 0.62], [1, 0, 0], [3, 73, 0.84],
    ],
  },
  {
    // baritone: soft and loud G3 entrances, short low notes around C#3, a low register line
    name: 'bari-low', rig: 'jzBari', style: 'big-band', bpm: 100, swing: 0.64, gap: 0.8,
    notes: [
      [2, 55, 0.36], [1, 0, 0], [1, 55, 0.4], [0.5, 49, 0.62], [0.5, 49, 0.62], [1, 49, 0.7], [1, 0, 0],
      [0.5, 37, 0.66], [0.5, 41, 0.66], [0.5, 44, 0.68], [0.5, 49, 0.7], [2, 55, 0.84], [1, 0, 0], [1, 39, 0.6], [1, 42, 0.6], [3, 37, 0.56],
    ],
  },
  {
    // alto and tenor low notes: held Ab3, short B3s, A3-B3 entrances at mezzo-forte and forte
    name: 'alto-low', rig: 'jzAlto', style: 'bebop', bpm: 108, swing: 0.62, gap: 0.8,
    notes: [
      [3, 56, 0.6], [1, 0, 0], [0.5, 59, 0.62], [0.5, 59, 0.62], [0.5, 59, 0.84], [0.5, 59, 0.4], [1, 57, 0.62], [1, 58, 0.84], [2, 59, 0.62], [1, 0, 0],
      [3, 56, 0.84], [1, 0, 0], [0.5, 57, 0.84], [0.5, 59, 0.84], [3, 56, 0.4],
    ],
  },
  {
    name: 'tenor-low', rig: 'jzTenor', style: 'hard-bop', bpm: 108, swing: 0.62, gap: 0.8,
    notes: [
      [2, 45, 0.86], [1, 0, 0], [0.5, 54, 0.62], [0.5, 54, 0.62], [0.5, 54, 0.84], [0.5, 54, 0.4], [2, 45, 0.6], [1, 0, 0],
      [1, 58, 0.62], [1, 62, 0.74], [1, 65, 0.84], [3, 70, 0.92], [1, 0, 0], [3, 58, 0.86],
    ],
  },
  {
    // tenor banjo: four-to-the-bar single notes and a ringing last note
    name: 'banjo', rig: 'jzBanjo', style: 'nola', bpm: 120, swing: 0.5, gap: 0.9,
    notes: ([60, 64, 67, 72, 65, 69, 72, 77, 67, 71, 74, 79, 72, 67, 64, 60] as number[]).map((n): N => [1, n, 0.66]).concat([[4, 60, 0.7]]),
  },
  {
    // first violins (the jazz strings): a slow line climbing through C6 to E6 and back
    name: 'violin-above-eb6', rig: 'violin1', style: 'after-hours', bpm: 66, swing: 0.5, gap: 0.98,
    notes: [
      [2, 76, 0.56], [2, 79, 0.6], [2, 84, 0.64], [2, 86, 0.66], [2, 87, 0.7], [2, 88, 0.72], [2, 87, 0.62], [2, 84, 0.58], [4, 79, 0.5],
    ],
  },
];

fs.mkdirSync(outDir, { recursive: true });
for (const c of clips) {
  if (only && !only.includes(c.name)) continue;
  const { events, dur } = line(c.rig, c.bpm, c.swing, c.notes, c.gap);
  const x = renderChair(mod, c.rig, events, dur, JAZZ_HORN_FEEL[c.style], 0.2);
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  const file = path.join(outDir, `${prefix}${c.name}.wav`);
  wav(file, x, false);
  console.log(`${file}\t${dur.toFixed(1)} s\tpeak ${(20 * Math.log10(pk)).toFixed(1)} dBFS`);
}

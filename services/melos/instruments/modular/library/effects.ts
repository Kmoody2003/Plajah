// Chora Modular — the effects preset library (docs/chora-modular-spec.md §6): creative effects,
// heavy amp rigs, house/EDM tools, psychedelic and meditation spaces, neo-soul colour, and the
// vocal suite (polish, space and doubles, vocoders built from the modular filter bank, character,
// genre chains). Every preset is a real FX ensemble: Pressing devices placed as modules, wired
// with core modules (filters, followers, LFOs, sample & hold, VCAs) the devices alone can't do.
//
// Order is permanent: an FX instance stores its ensemble as an index (the Ensemble knob), so new
// presets are appended to a shelf's end and FX_LIBRARY_ORDER below, never inserted.

import { P, st, type MacroTarget } from '../builder';
import type { Ensemble } from '../patch';
import type { PresetGroup } from './instruments';

type Step = [id: string, kind: string, params?: Record<string, number>];
/** A knob: a label then one flat target (`'mod.param', min, max, curve?`) or several tuples. */
type Knob = [label: string, ...rest: Array<string | number | MacroTarget | undefined>];

function applyKnobs(p: P, knobs: Knob[]): void {
  for (const [label, ...rest] of knobs.slice(0, 8)) {
    const targets = typeof rest[0] === 'string' ? [rest.filter((x) => x !== undefined) as unknown as MacroTarget] : (rest as MacroTarget[]);
    p.knob(label, ...targets);
  }
}

interface Meta { id: string; name: string; desc: string; tags: string[]; color: string }

const fxMeta = ({ desc, ...m }: Meta) => ({ ...m, description: desc, mode: 'fx' as const });

/** in → steps (stereo) → out, with knobs. */
function chain(m: Meta, steps: Step[], knobs: Knob[], level = 0.6): Ensemble {
  const p = new P().mod('in', 'audioIn');
  let tail = 'in';
  for (const [id, kind, params] of steps) { p.mod(id, kind, params ?? {}).stereo(tail, id); tail = id; }
  p.mod('out', 'out', { gain: level }).stereo(tail, 'out');
  applyKnobs(p, knobs);
  return p.build(fxMeta(m));
}

/** Build freely: `body` gets the builder with 'in' placed and returns the stereo tail (a module, or two port refs). */
function custom(m: Meta, body: (p: P) => string | [string, string], knobs: Knob[], level = 0.6): Ensemble {
  const p = new P().mod('in', 'audioIn');
  const tail = body(p);
  const [l, r] = typeof tail === 'string' ? [`${tail}.l`, `${tail}.r`] : tail;
  p.mod('out', 'out', { gain: level }).wire(l, 'out.l').wire(r, 'out.r');
  applyKnobs(p, knobs);
  return p.build(fxMeta(m));
}

/** A dry/wet pair of mixers: returns 'mxL'/'mxR' ids; wire wet into .b of each. */
function dryWet(p: P, dry = 1, wet = 1): void {
  p.mod('mxL', 'mixer', { ga: dry, gb: wet }).mod('mxR', 'mixer', { ga: dry, gb: wet }).wire('in.l', 'mxL.a').wire('in.r', 'mxR.a');
}

// ── vocoder: the modular filter bank ─────────────────────────────────────────
interface Vocoder {
  bands: number; lo?: number; hi?: number; q?: number; attack?: number; release?: number;
  carrier: Array<{ w: 0 | 1 | 2 | 3; tune: number; fine?: number; pw?: number; lvl?: number }>;
  /** Band-sum trim: narrow-band or noise carriers come out quieter. */
  trim?: number;
  noise?: number; sib?: number; drive?: number; chorus?: number; delay?: { sync: number; fb: number; mix: number }; reverb?: { decay: number; mix: number }; pump?: number;
}

/** Voice in → N band-pass analysis filters → envelope followers → VCAs on the same bands of a
 *  synth carrier (a chord of oscillators, plus noise for breath) → sum. Consonants pass straight
 *  through a high-pass so the words stay intelligible. */
function vocoder(m: Meta, o: Vocoder): Ensemble {
  const p = new P().mod('in', 'audioIn').mod('vin', 'mixer', { ga: 0.7, gb: 0.7 }).wire('in.l', 'vin.a').wire('in.r', 'vin.b');
  p.mod('car', 'mixer', { master: 1 / Math.sqrt(o.carrier.length + (o.noise ? 1 : 0)) });
  o.carrier.forEach((c, i) => {
    p.mod(`co${i}`, 'osc', { wave: c.w, tune: c.tune, fine: c.fine ?? 0, pw: c.pw ?? 0.5, level: c.lvl ?? 0.8 });
    if (i < 3) p.wire(`co${i}.out`, `car.${'abc'[i]}`);
  });
  if (o.carrier.length > 3) {
    p.mod('car2', 'mixer');
    o.carrier.slice(3).forEach((_, j) => p.wire(`co${j + 3}.out`, `car2.${'abc'[j]}`));
    p.wire('car2.out', 'car.d');
  } else if (o.noise) {
    p.mod('cn', 'noise', { level: o.noise }).wire('cn.white', 'car.d');
  }
  let carrier = 'car.out';
  if (o.drive) { p.mod('cdrv', 'shaper', { type: 1, drive: o.drive }).wire(carrier, 'cdrv.in'); carrier = 'cdrv.out'; }
  const lo = o.lo ?? 110, hi = o.hi ?? 7000, n = o.bands, q = o.q ?? 0.72;
  const groups = Math.ceil(n / 4);
  for (let g = 0; g < groups; g++) p.mod(`g${g}`, 'mixer', { master: 1.6 });
  p.mod('tot', 'mixer', { master: 0.05 * (o.trim ?? 1) }); // band VCAs run ~35 dB hot: back to voice level so Articulation balances
  for (let g = 0; g < groups; g++) p.wire(`g${g}.out`, `tot.${'abcd'[g]}`);
  for (let i = 0; i < n; i++) {
    const f = lo * Math.pow(hi / lo, i / (n - 1));
    p.mod(`a${i}`, 'filter', { cutoff: st(f), res: q, mode: 1, slope: 1 })
      .mod(`f${i}`, 'follower', { attack: o.attack ?? 4, release: o.release ?? 60, gain: 10 })
      .mod(`b${i}`, 'filter', { cutoff: st(f), res: q, mode: 1, slope: 1 })
      .mod(`v${i}`, 'amp', { level: 1.5 })
      .wire('vin.out', `a${i}.in`).wire(`a${i}.out`, `f${i}.in`)
      .wire(carrier, `b${i}.in`).wire(`b${i}.out`, `v${i}.in`).wire(`f${i}.env`, `v${i}.cv`)
      .wire(`v${i}.out`, `g${Math.floor(i / 4)}.${'abcd'[i % 4]}`);
  }
  p.mod('sib', 'filter', { cutoff: st(6500), res: 0.1, mode: 2, slope: 1 }).mod('sibl', 'amp', { level: o.sib ?? 0.35 })
    .mod('mono', 'mixer').wire('vin.out', 'sib.in').wire('sib.out', 'sibl.in').wire('tot.out', 'mono.a').wire('sibl.out', 'mono.b');
  let tail = 'mono';
  p.mod('ch', 'delay', { time: 11, feedback: 0.1, mix: o.chorus ?? 0, tone: 125 }).mod('chl', 'lfo', { rate: 0.5, shape: 1 })
    .wire('mono.out', 'ch.l').wire('chl.out', 'ch.timeMod', 3);
  tail = 'ch';
  if (o.delay) { p.mod('dl', 'delay', { sync: o.delay.sync, feedback: o.delay.fb, mix: o.delay.mix, pingpong: 1, tone: 105 }).stereo(tail, 'dl'); tail = 'dl'; }
  p.mod('rv', 'reverb', { size: 0.75, decay: o.reverb?.decay ?? 1.8, mix: o.reverb?.mix ?? 0.12, predelay: 20 }).stereo(tail, 'rv'); tail = 'rv';
  if (o.pump) {
    p.mod('pl', 'lfo', { shape: 2, sync: 1 }).mod('pc', 'shaper', { type: 0, drive: 6 }).mod('pd', 'math', { op: 0, scale: o.pump, offset: 1 - o.pump })
      .mod('pL', 'amp').mod('pR', 'amp').wire('pl.uni', 'pc.in').wire('pc.out', 'pd.a').wire('pd.out', 'pL.cv').wire('pd.out', 'pR.cv')
      .wire('rv.l', 'pL.in').wire('rv.r', 'pR.in');
    p.mod('out', 'out', { gain: 0.6 }).wire('pL.out', 'out.l').wire('pR.out', 'out.r');
  } else p.mod('out', 'out', { gain: 0.6 }).stereo(tail, 'out');

  const all = (key: string, f: (i: number) => [number, number]): MacroTarget[] =>
    Array.from({ length: n }, (_, i) => [`${key}${i}.cutoff`, ...f(i)] as MacroTarget);
  const fc = (i: number) => st(lo * Math.pow(hi / lo, i / (n - 1)));
  p.knob('Pitch', ...o.carrier.map((c, i) => [`co${i}.tune`, c.tune - 12, c.tune + 12, 'step'] as MacroTarget));
  p.knob('Formant', ...all('b', (i) => [fc(i) - 7, fc(i) + 7]));
  p.knob('Articulation', ['sibl.level', 0, 1]);
  p.knob('Response', ...Array.from({ length: n }, (_, i) => [`f${i}.release`, 15, 400, 'exp'] as MacroTarget));
  p.knob('Resonance', ...Array.from({ length: n }, (_, i) => [`b${i}.res`, 0.3, 0.95] as MacroTarget));
  p.knob('Chorus', ['ch.mix', 0, 0.6]);
  p.knob('Space', ['rv.mix', 0, 0.6]);
  if (o.delay) p.knob('Echo', ['dl.mix', 0, 0.6]);
  return p.build(fxMeta(m));
}

// ── colours per shelf ────────────────────────────────────────────────────────
const CRE = '#22D3EE', AMP = '#EF4444', CLUB = '#F59E0B', PSY = '#C084FC', SOUL = '#D97706';
const VPOL = '#F472B6', VSPC = '#FB7185', VCOD = '#A3E635', VCHR = '#FACC15', VGEN = '#E879F9';

// ── creative effects ─────────────────────────────────────────────────────────
const creative: Ensemble[] = [
  chain({ id: 'fx-shimmer-heaven', name: 'Shimmer Heaven', color: CRE, tags: ['reverb', 'shimmer', 'ambient'], desc: 'An octave-up shimmer cloud in a huge space, with a soft chorus going in.' },
    [['ch', 'fx:chorus', { rate: 0.3, depth: 0.4, mix: 30 }], ['cos', 'fx:cosmos', { shimmer: 70, feedback: 70, size: 1.8, mix: 55 }]],
    [['Shimmer', 'cos.shimmer', 0, 90], ['Bloom', 'cos.feedback', 20, 90], ['Size', 'cos.size', 0.5, 2], ['Mix', 'cos.mix', 0, 100]]),
  chain({ id: 'fx-freeze-cloud', name: 'Granular Freeze Cloud', color: CRE, tags: ['granular', 'freeze', 'texture'], desc: 'Grains sprayed from the input and held as a cloud, then sent into a long hall.' },
    [['fz', 'fx:freeze', { size: 320, spray: 0.6, rate: 0.6, freeze: 0.6, mix: 70 }], ['rv', 'reverb', { size: 0.9, decay: 8, mix: 0.4 }]],
    [['Freeze', 'fz.freeze', 0, 1], ['Grain', 'fz.size', 20, 1500, 'exp'], ['Spray', 'fz.spray', 0, 1], ['Tone', 'fz.tone', 500, 16000, 'exp'], ['Space', 'rv.mix', 0, 0.8]]),
  chain({ id: 'fx-barberpole', name: 'Barberpole Shifter', color: CRE, tags: ['frequency shifter', 'endless', 'psychedelic'], desc: 'A frequency shifter feeding back on itself: an endlessly rising (or falling) spiral.' },
    [['fs', 'fx:freqshift', { shift: 6, feedback: 0.75, mix: 60 }], ['rv', 'reverb', { size: 0.7, decay: 3, mix: 0.25 }]],
    [['Shift', 'fs.shift', -60, 60], ['Spiral', 'fs.feedback', 0, 0.9], ['Mix', 'fs.mix', 0, 100], ['Space', 'rv.mix', 0, 0.6]]),
  chain({ id: 'fx-comb-resonator', name: 'Comb Resonator', color: CRE, tags: ['resonator', 'comb', 'metallic'], desc: 'A tuned comb that makes anything ring at a pitch — drums become notes.' },
    [['cb', 'fx:comb', { freq: 220, feedback: 85, mix: 60 }], ['rv', 'reverb', { size: 0.6, decay: 2.5, mix: 0.2 }]],
    [['Pitch', 'cb.freq', 25, 2000, 'exp'], ['Ring', 'cb.feedback', 0, 95], ['Mix', 'cb.mix', 0, 100], ['Space', 'rv.mix', 0, 0.6]]),
  chain({ id: 'fx-reverse-bloom', name: 'Reverse Bloom', color: CRE, tags: ['reverse', 'reverb', 'swell'], desc: 'A reversed reverb that swells up into every sound instead of trailing after it.' },
    [['cos', 'fx:cosmos', { reverse: 1, size: 1.5, time: 400, feedback: 60, shimmer: 0, mix: 50 }]],
    [['Swell', 'cos.time', 100, 900], ['Size', 'cos.size', 0.5, 2], ['Feedback', 'cos.feedback', 0, 90], ['Mix', 'cos.mix', 0, 100]]),
  custom({ id: 'fx-sh-filter', name: 'Random Filter S&H', color: CRE, tags: ['filter', 'sample and hold', 'rhythmic'], desc: 'A resonant low-pass jumping to a new random cutoff every sixteenth note — the classic synth burble.' },
    (p) => {
      p.mod('rnd', 'lfo', { shape: 4, sync: 0.25 }).mod('fL', 'filter', { cutoff: 88, res: 0.65, slope: 0 }).mod('fR', 'filter', { cutoff: 88, res: 0.65, slope: 0 })
        .wire('in.l', 'fL.in').wire('in.r', 'fR.in').wire('rnd.out', 'fL.cutMod', 24).wire('rnd.out', 'fR.cutMod', 24)
;
      return ['fL.out', 'fR.out'];
    }, [['Cutoff', ['fL.cutoff', 50, 120], ['fR.cutoff', 50, 120]], ['Resonance', ['fL.res', 0, 0.95], ['fR.res', 0, 0.95]], ['Rate', 'rnd.sync', 0.125, 1, 'exp']]),
  custom({ id: 'fx-glitch-chop', name: 'Glitch Chopper', color: CRE, tags: ['glitch', 'gate', 'rhythmic'], desc: 'Random sixteenth-note gating: a sample-and-hold decides which slices play.' },
    (p) => {
      p.mod('rnd', 'lfo', { shape: 4, sync: 0.25 }).mod('thr', 'math', { op: 5, scale: 1 }).mod('th', 'const', { value: -0.2 }).mod('sm', 'slew', { rise: 2, fall: 4 })
        .mod('gL', 'amp').mod('gR', 'amp')
        .wire('rnd.out', 'thr.a').wire('th.out', 'thr.b').wire('thr.out', 'sm.in').wire('sm.out', 'gL.cv').wire('sm.out', 'gR.cv')
        .wire('in.l', 'gL.in').wire('in.r', 'gR.in');
      return ['gL.out', 'gR.out'];
    }, [['Density', 'th.value', 0.9, -0.9], ['Rate', 'rnd.sync', 0.125, 1, 'exp'], ['Smooth', 'sm.fall', 1, 60, 'exp']], 0.8),
  custom({ id: 'fx-ducking-delay', name: 'Ducking Delay', color: CRE, tags: ['delay', 'ducking', 'mix'], desc: 'Echoes that get out of the way while you play and bloom in the gaps.' },
    (p) => {
      dryWet(p);
      p.mod('dl', 'delay', { sync: 0.75, feedback: 0.45, mix: 1, pingpong: 1, tone: 100 }).mod('sum', 'mixer', { ga: 0.5, gb: 0.5 }).mod('fol', 'follower', { attack: 5, release: 300, gain: 6 })
        .mod('inv', 'math', { op: 0, scale: -0.9, offset: 1 }).mod('dL', 'amp').mod('dR', 'amp')
        .stereo('in', 'dl').wire('in.l', 'sum.a').wire('in.r', 'sum.b').wire('sum.out', 'fol.in').wire('fol.env', 'inv.a').wire('inv.out', 'dL.cv').wire('inv.out', 'dR.cv')
        .wire('dl.l', 'dL.in').wire('dl.r', 'dR.in').wire('dL.out', 'mxL.b').wire('dR.out', 'mxR.b')
        ;
      return ['mxL.out', 'mxR.out'];
    }, [['Time', 'dl.sync', 0.25, 1.5], ['Feedback', 'dl.feedback', 0, 0.9], ['Duck', 'inv.scale', 0, -1], ['Echo', ['mxL.gb', 0, 1.5], ['mxR.gb', 0, 1.5]], ['Tone', 'dl.tone', 70, 130]]),
  custom({ id: 'fx-fold-lfo', name: 'Breathing Wavefolder', color: CRE, tags: ['distortion', 'wavefold', 'movement'], desc: 'A wavefolder whose depth rises and falls with a slow LFO — distortion that breathes.' },
    (p) => {
      p.mod('lfo', 'lfo', { rate: 0.3 }).mod('sL', 'shaper', { type: 1, drive: 10, mix: 0.8 }).mod('sR', 'shaper', { type: 1, drive: 10, mix: 0.8 })
        .wire('in.l', 'sL.in').wire('in.r', 'sR.in').wire('lfo.uni', 'sL.driveMod', 12).wire('lfo.uni', 'sR.driveMod', 12)
        .mod('tone', 'fx:eq', { lp: 9000 }).wire('sL.out', 'tone.l').wire('sR.out', 'tone.r');
      return 'tone';
    }, [['Fold', ['sL.drive', 0, 30], ['sR.drive', 0, 30]], ['Rate', 'lfo.rate', 0.03, 8, 'exp'], ['Mix', ['sL.mix', 0, 1], ['sR.mix', 0, 1]]], 0.5),
  chain({ id: 'fx-infinite-drone', name: 'Infinite Drone Machine', color: CRE, tags: ['drone', 'feedback', 'ambient'], desc: 'Near-endless feedback echo into a thirty-second hall — feed it a chord and walk away.' },
    [['dl', 'delay', { time: 1700, feedback: 0.94, mix: 0.6, tone: 84 }], ['rv', 'reverb', { size: 1, decay: 30, damp: 0.6, mix: 0.6 }]],
    [['Sustain', 'dl.feedback', 0.5, 0.97], ['Time', 'dl.time', 200, 2500, 'exp'], ['Darkness', 'dl.tone', 120, 60], ['Space', 'rv.mix', 0, 1]]),
  chain({ id: 'fx-underwater', name: 'Underwater', color: CRE, tags: ['filter', 'chorus', 'muffled'], desc: 'Muffled, wobbling and far away — like listening from under the surface.' },
    [['af', 'fx:autofilter', { mode: 0, cutoff: 700, res: 4, rate: 0.25, depth: 0.4 }], ['ch', 'fx:chorus', { rate: 0.4, depth: 0.8, mix: 60 }], ['rv', 'reverb', { size: 0.8, decay: 4, damp: 0.85, mix: 0.4 }]],
    [['Depth', 'af.cutoff', 2500, 250, 'exp'], ['Wobble', 'ch.depth', 0, 1], ['Murk', 'rv.mix', 0, 0.8]]),
  chain({ id: 'fx-bit-rot', name: 'Bit Rot', color: CRE, tags: ['bitcrush', 'lofi', 'digital'], desc: 'Bit-crushed and sample-rate-starved, then filtered: broken-console grit.' },
    [['bc', 'fx:bitcrush', { bits: 6, rateHz: 6000, mix: 80 }], ['af', 'fx:autofilter', { mode: 0, cutoff: 5000, res: 2, rate: 0.2, depth: 0.3 }]],
    [['Bits', 'bc.bits', 16, 2], ['Rate', 'bc.rateHz', 20000, 800, 'exp'], ['Mix', 'bc.mix', 0, 100], ['Tone', 'af.cutoff', 800, 16000, 'exp']]),
  chain({ id: 'fx-jet-flanger', name: 'Jet Flanger', color: CRE, tags: ['flanger', 'jet', 'classic'], desc: 'A deep, high-feedback flanger sweeping slowly — the jet plane takeoff.' },
    [['fl', 'fx:flanger', { rate: 0.12, depth: 0.85, feedback: 80, mix: 55 }]],
    [['Rate', 'fl.rate', 0.02, 2, 'exp'], ['Depth', 'fl.depth', 0, 1], ['Feedback', 'fl.feedback', -92, 92], ['Mix', 'fl.mix', 0, 100]]),
  chain({ id: 'fx-swirl-phaser', name: 'Swirl Phaser', color: CRE, tags: ['phaser', 'swirl', 'classic'], desc: 'A twelve-stage phaser with resonance, turning slowly under everything.' },
    [['ph', 'fx:phaser', { rate: 0.25, depth: 0.8, stages: 12, feedback: 60, mix: 55 }]],
    [['Rate', 'ph.rate', 0.02, 6, 'exp'], ['Depth', 'ph.depth', 0, 1], ['Resonance', 'ph.feedback', 0, 85], ['Mix', 'ph.mix', 0, 100]]),
  chain({ id: 'fx-canyon-echo', name: 'Canyon Echo', color: CRE, tags: ['echo', 'space', 'western'], desc: 'Long diffuse echoes bouncing off rock walls into a canyon-sized space.' },
    [['ec', 'fx:echo', { time: 620, feedback: 45, mode: 3, pingpong: 60, mix: 35 }], ['sp', 'fx:spaces', { space: 10, mix: 35 }]],
    [['Time', 'ec.time', 100, 1500, 'exp'], ['Repeats', 'ec.feedback', 0, 90], ['Echo', 'ec.mix', 0, 100], ['Canyon', 'sp.mix', 0, 100]]),
  chain({ id: 'fx-gothic-cathedral', name: 'Gothic Cathedral', color: CRE, tags: ['reverb', 'cathedral', 'sacred'], desc: 'Stone, height and a seven-second bloom: the modelled gothic cathedral.' },
    [['sp', 'fx:spaces', { space: 6, size: 1.6, preDelay: 40, mix: 45 }]],
    [['Size', 'sp.size', 0.25, 2], ['Pre-delay', 'sp.preDelay', 0, 250], ['Damp', 'sp.damp', 0, 1], ['Mix', 'sp.mix', 0, 100]]),
  chain({ id: 'fx-space-radio', name: 'Space Station Radio', color: CRE, tags: ['radio', 'sci-fi', 'lofi'], desc: 'Radio grit, a slight frequency shift and an echo across the void — mission control.' },
    [['rd', 'fx:radio', { bandwidth: 2600, grit: 0.5, static: 0.4, whistle: 0.3 }], ['fs', 'fx:freqshift', { shift: 30, feedback: 0.2, mix: 40 }], ['ec', 'fx:echo', { time: 480, feedback: 40, mode: 2, mix: 30 }]],
    [['Grit', 'rd.grit', 0, 1], ['Static', 'rd.static', 0, 1], ['Drift', 'fs.shift', -200, 200], ['Echo', 'ec.mix', 0, 100]]),
  chain({ id: 'fx-cassette', name: 'Worn Cassette', color: CRE, tags: ['lofi', 'tape', 'nostalgic'], desc: 'A tired cassette: wow, flutter, crackle and the highs gone soft.' },
    [['lf', 'fx:lofi', { filter: 5000, wow: 0.5, flutter: 0.4, crackle: 0.35, drive: 0.4 }]],
    [['Age', 'lf.wow', 0, 1], ['Flutter', 'lf.flutter', 0, 1], ['Crackle', 'lf.crackle', 0, 1], ['Tone', 'lf.filter', 800, 16000, 'exp'], ['Mix', 'lf.mix', 0, 1]]),
  custom({ id: 'fx-noise-riser', name: 'Noise Riser', color: CRE, tags: ['riser', 'build', 'noise'], desc: 'Turn up Build: white noise sweeps up through a resonant high-pass on top of the input, for transitions.' },
    (p) => {
      dryWet(p);
      p.mod('nz', 'noise', { level: 1 }).mod('hp', 'filter', { cutoff: 70, res: 0.5, mode: 2, slope: 1 }).mod('nl', 'amp', { level: 0 }).mod('pan', 'pan')
        .mod('lfo', 'lfo', { rate: 0.4 }).wire('lfo.out', 'pan.panMod', 0.5)
        .wire('nz.white', 'hp.in').wire('hp.out', 'nl.in').wire('nl.out', 'pan.in').wire('pan.l', 'mxL.b').wire('pan.r', 'mxR.b')
        ;
      return ['mxL.out', 'mxR.out'];
    }, [['Build', 'hp.cutoff', 50, 130], ['Noise', 'nl.level', 0, 0.4], ['Resonance', 'hp.res', 0, 0.9]]),
  chain({ id: 'fx-ring-scifi', name: 'Ring Mod Sci-Fi', color: CRE, tags: ['ring mod', 'metallic', 'sci-fi'], desc: 'Ring modulation into a flanger: clangorous robot-planet metal.' },
    [['rm', 'fx:ringmod', { freq: 180, mix: 70 }], ['fl', 'fx:flanger', { rate: 0.3, depth: 0.6, feedback: 50, mix: 40 }]],
    [['Frequency', 'rm.freq', 1, 2000, 'exp'], ['Ring', 'rm.mix', 0, 100], ['Flange', 'fl.mix', 0, 100]]),
  chain({ id: 'fx-wide-haas', name: 'Huge Stereo Widener', color: CRE, tags: ['stereo', 'width', 'mix'], desc: 'Ensemble doubling, imaging and a short room: a mono source becomes a wall.' },
    [['en', 'fx:ensemble', { rate: 0.4, depth: 0.4, width: 100, mix: 40 }], ['im', 'fx:imager', { width: 170, monoBelow: 120 }], ['rv', 'reverb', { size: 0.4, decay: 0.8, mix: 0.12 }]],
    [['Width', 'im.width', 100, 200], ['Thickness', 'en.mix', 0, 100], ['Room', 'rv.mix', 0, 0.4]]),
  chain({ id: 'fx-stutter-pad', name: 'Beat Repeat', color: CRE, tags: ['stutter', 'repeat', 'glitch'], desc: 'Hold the Repeat knob up: the last beat slice loops in time with the song.' },
    [['bm', 'fx:beatmasher', { mash: 0, length: 1 }], ['af', 'fx:autofilter', { mode: 0, cutoff: 16000, res: 1, depth: 0 }]],
    [['Repeat', 'bm.mash', 0, 1, 'step'], ['Length', 'bm.length', 0, 3, 'step'], ['Filter', 'af.cutoff', 600, 18000, 'exp']]),
  chain({ id: 'fx-rotary-cab', name: 'Rotary Cabinet', color: CRE, tags: ['rotary', 'leslie', 'organ'], desc: 'A spinning speaker cabinet with a little tube grit going in.' },
    [['sat', 'fx:saturator', { drive: 0.35, mode: 1, mix: 0.6 }], ['ro', 'fx:rotary', { speed: 0.6, depth: 0.7 }]],
    [['Speed', 'ro.speed', 0, 1], ['Depth', 'ro.depth', 0, 1], ['Drive', 'sat.drive', 0, 1]]),
  custom({ id: 'fx-envelope-tremolo', name: 'Dynamic Tremolo', color: CRE, tags: ['tremolo', 'dynamic', 'guitar'], desc: 'A tremolo that speeds up the harder you play.' },
    (p) => {
      p.mod('sum', 'mixer', { ga: 0.5, gb: 0.5 }).mod('fol', 'follower', { attack: 10, release: 250, gain: 8 }).mod('lfo', 'lfo', { rate: 3, shape: 1 })
        .mod('dep', 'math', { op: 0, scale: -0.7, offset: 1 }).mod('gL', 'amp').mod('gR', 'amp')
        .wire('in.l', 'sum.a').wire('in.r', 'sum.b').wire('sum.out', 'fol.in').wire('fol.env', 'lfo.rateMod', 6)
        .wire('lfo.uni', 'dep.a').wire('dep.out', 'gL.cv').wire('dep.out', 'gR.cv').wire('in.l', 'gL.in').wire('in.r', 'gR.in')
        ;
      return ['gL.out', 'gR.out'];
    }, [['Depth', 'dep.scale', 0, -1], ['Rate', 'lfo.rate', 0.5, 12, 'exp'], ['Sensitivity', 'fol.gain', 0, 20]], 0.8),
];

// ── amp rigs: metal, nu metal, post-grunge ───────────────────────────────────
const rig = (o: Record<string, number>) => ({ micEdge: 0.4, master: 0.6, ...o });
const amps: Ensemble[] = [
  chain({ id: 'amp-numetal-wall', name: 'Nu Metal Wall', color: AMP, tags: ['nu metal', 'amp', 'rhythm'], desc: 'Gate, a Screamer into a rectified high-gain head, scooped mids, dark 4×12 — doubled wide.' },
    [['gt', 'fx:gate', { threshold: -48, range: 50, release: 60 }], ['rg', 'fx:amprig', rig({ amp: 6, gain: 0.85, bass: 0.7, mid: 0.3, treble: 0.6, cab: 7, pedal1On: 1, pedal1: 0, pedal1Drive: 0.2 })],
      ['dbl', 'fx:ensemble', { rate: 0.3, depth: 0.2, width: 100, mix: 30 }]],
    [['Gain', 'rg.gain', 0, 1], ['Low', 'rg.bass', 0, 1], ['Mid', 'rg.mid', 0, 1], ['High', 'rg.treble', 0, 1], ['Gate', 'gt.threshold', -80, -20], ['Double', 'dbl.mix', 0, 100]]),
  chain({ id: 'amp-thrash-tight', name: 'Thrash Tight', color: AMP, tags: ['thrash', 'metal', 'amp'], desc: 'A tight British stack pushed by an overdrive, into a modern 2×12 — fast picking stays defined.' },
    [['gt', 'fx:gate', { threshold: -50, range: 45, release: 40 }], ['rg', 'fx:amprig', rig({ amp: 4, gain: 0.8, bass: 0.55, mid: 0.55, treble: 0.65, presence: 0.65, cab: 6, pedal1On: 1, pedal1: 0, pedal1Drive: 0.1 })]],
    [['Gain', 'rg.gain', 0, 1], ['Low', 'rg.bass', 0, 1], ['Mid', 'rg.mid', 0, 1], ['High', 'rg.treble', 0, 1], ['Presence', 'rg.presence', 0, 1], ['Gate', 'gt.threshold', -80, -20]]),
  chain({ id: 'amp-doom-sludge', name: 'Doom Sludge', color: AMP, tags: ['doom', 'sludge', 'stoner'], desc: 'A big fuzz into the Doom Matriarch and a dark oversize cab, in a slow-decaying room.' },
    [['rg', 'fx:amprig', rig({ amp: 9, gain: 0.75, bass: 0.8, mid: 0.6, treble: 0.4, cab: 7, sagAmt: 0.7, pedal1On: 1, pedal1: 2, pedal1Drive: 0.7 })], ['rv', 'reverb', { size: 0.7, decay: 3, damp: 0.8, mix: 0.18 }]],
    [['Fuzz', 'rg.pedal1Drive', 0, 1], ['Gain', 'rg.gain', 0, 1], ['Low', 'rg.bass', 0, 1], ['Sag', 'rg.sagAmt', 0, 1], ['Room', 'rv.mix', 0, 0.5]]),
  chain({ id: 'amp-post-grunge', name: 'Post-Grunge Crunch', color: AMP, tags: ['post-grunge', 'alt rock', 'amp'], desc: 'A Plexi with a rodent-style drive in front: thick, mid-forward crunch for big choruses.' },
    [['rg', 'fx:amprig', rig({ amp: 3, gain: 0.65, bass: 0.55, mid: 0.65, treble: 0.55, cab: 3, pedal1On: 1, pedal1: 4, pedal1Drive: 0.5 })], ['dbl', 'fx:chorus', { rate: 0.2, depth: 0.15, mix: 20 }], ['rv', 'reverb', { size: 0.5, decay: 1.2, mix: 0.12 }]],
    [['Gain', 'rg.gain', 0, 1], ['Drive', 'rg.pedal1Drive', 0, 1], ['Mid', 'rg.mid', 0, 1], ['Double', 'dbl.mix', 0, 100], ['Room', 'rv.mix', 0, 0.4]]),
  chain({ id: 'amp-grunge-fuzz', name: 'Grunge Fuzz', color: AMP, tags: ['grunge', 'fuzz', '90s'], desc: 'A woolly big-muff fuzz into a tweed combo — loose, loud and Seattle-shaped.' },
    [['rg', 'fx:amprig', rig({ amp: 1, gain: 0.6, bass: 0.6, mid: 0.5, treble: 0.5, cab: 4, pedal1On: 1, pedal1: 2, pedal1Drive: 0.65 })], ['rv', 'reverb', { size: 0.5, decay: 1.5, mix: 0.12 }]],
    [['Fuzz', 'rg.pedal1Drive', 0, 1], ['Gain', 'rg.gain', 0, 1], ['Tone', 'rg.treble', 0, 1], ['Room', 'rv.mix', 0, 0.4]]),
  chain({ id: 'amp-djent', name: 'Djent Precision', color: AMP, tags: ['djent', 'progressive metal', 'amp'], desc: 'Hard gate, a clean boost slamming a rectified head, tight low end and a compressor for even chugs.' },
    [['gt', 'fx:gate', { threshold: -42, range: 60, attack: 0.5, release: 25 }], ['rg', 'fx:amprig', rig({ amp: 6, gain: 0.75, bass: 0.45, mid: 0.6, treble: 0.65, presence: 0.7, cab: 6, pedal1On: 1, pedal1: 3, pedal1Drive: 0.6 })],
      ['cp', 'fx:comp', { threshold: -16, ratio: 4, attack: 5, release: 80, character: 1 }]],
    [['Gain', 'rg.gain', 0, 1], ['Tight', 'rg.bass', 0.8, 0.2], ['Mid', 'rg.mid', 0, 1], ['Gate', 'gt.threshold', -80, -20], ['Squash', 'cp.threshold', 0, -40]]),
  custom({ id: 'amp-bass-grind', name: 'Drop-Tuned Bass Grind', color: AMP, tags: ['bass', 'metal', 'parallel'], desc: 'Parallel bass: a clean low end under a bass-driver-and-amp grind, blended to taste.' },
    (p) => {
      p.mod('lo', 'fx:eq', { lp: 180, hp: 25 }).mod('rg', 'fx:amprig', rig({ amp: 4, gain: 0.7, bass: 0.4, mid: 0.7, treble: 0.6, cab: 5, pedal1On: 1, pedal1: 6, pedal1Drive: 0.6 }))
        .mod('hp', 'fx:eq', { hp: 200 }).stereo('in', 'lo').stereo('in', 'rg').stereo('rg', 'hp')
        .mod('mxL', 'mixer', { ga: 1, gb: 0.7 }).mod('mxR', 'mixer', { ga: 1, gb: 0.7 })
        .wire('lo.l', 'mxL.a').wire('lo.r', 'mxR.a').wire('hp.l', 'mxL.b').wire('hp.r', 'mxR.b')
        ;
      return ['mxL.out', 'mxR.out'];
    }, [['Grind', ['mxL.gb', 0, 1.5], ['mxR.gb', 0, 1.5]], ['Drive', 'rg.pedal1Drive', 0, 1], ['Low', ['mxL.ga', 0, 1.5], ['mxR.ga', 0, 1.5]], ['Gain', 'rg.gain', 0, 1]]),
  chain({ id: 'amp-metalcore-lead', name: 'Metalcore Lead', color: AMP, tags: ['metalcore', 'lead', 'amp'], desc: 'A saturated stack with a screamer, then a dotted delay and a hall for soaring leads.' },
    [['rg', 'fx:amprig', rig({ amp: 4, gain: 0.8, mid: 0.65, treble: 0.6, cab: 3, pedal1On: 1, pedal1: 0, pedal1Drive: 0.4 })], ['ec', 'fx:echo', { time: 450, feedback: 35, mix: 22, duck: 40 }], ['rv', 'reverb', { size: 0.8, decay: 3, mix: 0.2 }]],
    [['Gain', 'rg.gain', 0, 1], ['Mid', 'rg.mid', 0, 1], ['Echo', 'ec.mix', 0, 100], ['Hall', 'rv.mix', 0, 0.6]]),
  chain({ id: 'amp-alt-chorus', name: 'Alt Rock Clean Chorus', color: AMP, tags: ['alt rock', 'clean', 'chorus'], desc: 'A chiming top-boost combo with chorus and a slap echo — the 90s clean verse.' },
    [['rg', 'fx:amprig', rig({ amp: 5, gain: 0.3, treble: 0.6, cab: 2 })], ['ch', 'fx:chorus', { rate: 0.7, depth: 0.5, mix: 45 }], ['ec', 'fx:echo', { time: 120, feedback: 15, mix: 18 }], ['rv', 'reverb', { size: 0.6, decay: 1.8, mix: 0.18 }]],
    [['Gain', 'rg.gain', 0, 1], ['Chorus', 'ch.mix', 0, 100], ['Slap', 'ec.mix', 0, 100], ['Room', 'rv.mix', 0, 0.5]]),
  custom({ id: 'amp-stoner-wah', name: 'Stoner Wah Fuzz', color: AMP, tags: ['stoner', 'wah', 'fuzz'], desc: 'An envelope wah into an octave fuzz and a tweed amp — desert-rock leads.' },
    (p) => {
      p.mod('sum', 'mixer', { ga: 0.5, gb: 0.5 }).mod('fol', 'follower', { attack: 3, release: 140, gain: 5 })
        .mod('wL', 'filter', { cutoff: 64, res: 0.75, mode: 1, slope: 0 }).mod('wR', 'filter', { cutoff: 64, res: 0.75, mode: 1, slope: 0 })
        .wire('in.l', 'sum.a').wire('in.r', 'sum.b').wire('sum.out', 'fol.in').wire('fol.env', 'wL.cutMod', 30).wire('fol.env', 'wR.cutMod', 30)
        .wire('in.l', 'wL.in').wire('in.r', 'wR.in')
        .mod('rg', 'fx:amprig', rig({ amp: 1, gain: 0.6, cab: 4, pedal1On: 1, pedal1: 5, pedal1Drive: 0.6 })).wire('wL.out', 'rg.l').wire('wR.out', 'rg.r');
      return 'rg';
    }, [['Wah', 'fol.gain', 0, 14], ['Fuzz', 'rg.pedal1Drive', 0, 1], ['Gain', 'rg.gain', 0, 1], ['Resonance', ['wL.res', 0.3, 0.95], ['wR.res', 0.3, 0.95]]]),
];

// ── house and EDM tools ──────────────────────────────────────────────────────
const club: Ensemble[] = [
  chain({ id: 'club-filter-rise', name: 'Filter Rise', color: CLUB, tags: ['edm', 'filter', 'build'], desc: 'A resonant high-pass for the build: ride Rise up to thin the mix out before the drop.' },
    [['af', 'fx:autofilter', { mode: 1, cutoff: 40, res: 4, drive: 0.2 }], ['rv', 'reverb', { size: 0.7, decay: 2.5, mix: 0.1 }]],
    [['Rise', 'af.cutoff', 40, 6000, 'exp'], ['Resonance', 'af.res', 0.3, 12], ['Wash', 'rv.mix', 0, 0.7]]),
  chain({ id: 'club-trance-gate', name: 'Trance Gate 1/16', color: CLUB, tags: ['trance', 'gate', 'rhythmic'], desc: 'Sixteenth-note gating locked to the song, with a ping-pong to fill the gaps.' },
    [['gt', 'fx:gater', { division: 2, depth: 0.9 }], ['dl', 'delay', { sync: 0.75, feedback: 0.35, mix: 0.2, pingpong: 1 }]],
    [['Depth', 'gt.depth', 0, 1], ['Division', 'gt.division', 0, 3, 'step'], ['Echo', 'dl.mix', 0, 0.6]]),
  chain({ id: 'club-big-room-hall', name: 'Big Room Hall', color: CLUB, tags: ['edm', 'reverb', 'festival'], desc: 'A bright arena hall glued by a bus compressor — festival-size from a dry synth.' },
    [['rv', 'fx:reverb', { size: 4, decay: 4, mix: 35, lowCut: 250 }], ['gl', 'fx:gluecomp', { threshold: -18, ratio: 4, attack: 10, release: 300, makeup: 3 }]],
    [['Size', 'rv.size', 0.5, 6], ['Mix', 'rv.mix', 0, 100], ['Glue', 'gl.threshold', 0, -40]]),
  chain({ id: 'club-dub-techno', name: 'Dub Techno Chord Echo', color: CLUB, tags: ['dub techno', 'echo', 'chord'], desc: 'Dotted echoes that darken and drift through a slow filter into a deep space.' },
    [['ec', 'fx:echo', { time: 562, feedback: 65, mode: 1, tone: 2800, lowcut: 250, mix: 40 }], ['af', 'fx:autofilter', { mode: 2, cutoff: 1100, res: 2.5, rate: 0.07, depth: 0.6 }], ['rv', 'reverb', { size: 0.9, decay: 6, damp: 0.7, mix: 0.3 }]],
    [['Repeats', 'ec.feedback', 0, 95], ['Echo', 'ec.mix', 0, 100], ['Filter', 'af.cutoff', 200, 6000, 'exp'], ['Space', 'rv.mix', 0, 0.8]]),
  chain({ id: 'club-bitcrush-build', name: 'Bitcrush Build', color: CLUB, tags: ['edm', 'bitcrush', 'build'], desc: 'One knob takes it from clean to eight-bit chaos with a rising filter.' },
    [['bc', 'fx:bitcrush', { bits: 16, rateHz: 20000, mix: 100 }], ['af', 'fx:autofilter', { mode: 1, cutoff: 40, res: 3 }]],
    [['Crush', 'bc.bits', 16, 3, 'step'], ['Downsample', 'bc.rateHz', 20000, 1500, 'exp'], ['Rise', 'af.cutoff', 40, 4000, 'exp']]),
  chain({ id: 'club-phone-drop', name: 'Telephone Drop', color: CLUB, tags: ['edm', 'telephone', 'transition'], desc: 'Squeeze the mix into a tiny speaker before the drop — then switch it off.' },
    [['rd', 'fx:radio', { bandwidth: 2400, grit: 0.3, static: 0.05, whistle: 0, mix: 1 }]],
    [['Squeeze', 'rd.mix', 0, 1], ['Bandwidth', 'rd.bandwidth', 4800, 1800], ['Grit', 'rd.grit', 0, 1]]),
  chain({ id: 'club-sidechain-8th', name: 'Pump 1/8 Bounce', color: CLUB, tags: ['house', 'pump', 'bounce'], desc: 'Eighth-note gate pumping with a soft curve — bouncy French-house movement.' },
    [['gt', 'fx:gater', { division: 1, depth: 0.6 }], ['gl', 'fx:gluecomp', { threshold: -16, ratio: 3, attack: 3, release: 120, makeup: 2 }]],
    [['Depth', 'gt.depth', 0, 1], ['Glue', 'gl.threshold', 0, -40]]),
  chain({ id: 'club-house-chord', name: 'House Chord Space', color: CLUB, tags: ['house', 'chord', 'plate'], desc: 'Chorus, a quarter-dotted echo and a plate: a dry stab becomes a classic house chord.' },
    [['ch', 'fx:chorus', { rate: 0.6, depth: 0.4, mix: 35 }], ['dl', 'delay', { sync: 0.75, feedback: 0.4, mix: 0.25, pingpong: 1, tone: 105 }], ['pl', 'fx:spaces', { space: 2, mix: 25 }]],
    [['Chorus', 'ch.mix', 0, 100], ['Echo', 'dl.mix', 0, 0.7], ['Plate', 'pl.mix', 0, 100]]),
  chain({ id: 'club-maximize', name: 'Club Loudness', color: CLUB, tags: ['mastering', 'loud', 'club'], desc: 'Punch, air and a brickwall: makes a loop hit like it does on the big system.' },
    [['bo', 'fx:boost', { punch: 0.6, air: 0.5, drive: 0.4 }], ['lm', 'fx:limiter', { gain: 3, ceiling: -0.8, character: 2 }]],
    [['Punch', 'bo.punch', 0, 1], ['Air', 'bo.air', 0, 1], ['Loudness', 'lm.gain', 0, 12]], 0.8),
  custom({ id: 'club-acid-filter', name: 'Acid Squelch Filter', color: CLUB, tags: ['acid', 'filter', 'envelope'], desc: 'Any bassline goes acid: an envelope follower snaps a screaming resonant low-pass open.' },
    (p) => {
      p.mod('sum', 'mixer', { ga: 0.5, gb: 0.5 }).mod('fol', 'follower', { attack: 1, release: 120, gain: 6 })
        .mod('fL', 'filter', { cutoff: 56, res: 0.88, slope: 1, drive: 0.4 }).mod('fR', 'filter', { cutoff: 56, res: 0.88, slope: 1, drive: 0.4 })
        .wire('in.l', 'sum.a').wire('in.r', 'sum.b').wire('sum.out', 'fol.in').wire('fol.env', 'fL.cutMod', 40).wire('fol.env', 'fR.cutMod', 40)
        .wire('in.l', 'fL.in').wire('in.r', 'fR.in').mod('sat', 'fx:saturator', { drive: 0.4, mode: 3, mix: 0.6 }).wire('fL.out', 'sat.l').wire('fR.out', 'sat.r');
      return 'sat';
    }, [['Cutoff', ['fL.cutoff', 30, 100], ['fR.cutoff', 30, 100]], ['Resonance', ['fL.res', 0.2, 0.97], ['fR.res', 0.2, 0.97]], ['Env', 'fol.gain', 0, 14], ['Decay', 'fol.release', 20, 600, 'exp'], ['Drive', 'sat.drive', 0, 1]]),
];

// ── psychedelic and meditation spaces ────────────────────────────────────────
const psych: Ensemble[] = [
  chain({ id: 'psy-kaleidoscope', name: 'Kaleidoscope', color: PSY, tags: ['psychedelic', 'phaser', 'echo'], desc: 'Phaser into flanger into ping-pong echo — colours folding into colours.' },
    [['ph', 'fx:phaser', { rate: 0.2, depth: 0.8, stages: 8, feedback: 50, mix: 50 }], ['fl', 'fx:flanger', { rate: 0.07, depth: 0.6, feedback: 40, mix: 35 }], ['ec', 'fx:echo', { time: 450, feedback: 50, pingpong: 100, mix: 30 }]],
    [['Phase', 'ph.mix', 0, 100], ['Flange', 'fl.mix', 0, 100], ['Echo', 'ec.mix', 0, 100], ['Rate', 'ph.rate', 0.02, 4, 'exp']]),
  chain({ id: 'psy-tibetan-hall', name: 'Tibetan Hall', color: PSY, tags: ['meditation', 'reverb', 'shimmer'], desc: 'A vast stone hall with a faint shimmer above it — bowls and voices hang for ever.' },
    [['sp', 'fx:spaces', { space: 8, size: 1.8, mix: 45 }], ['cos', 'fx:cosmos', { shimmer: 35, feedback: 55, mix: 25 }]],
    [['Hall', 'sp.mix', 0, 100], ['Shimmer', 'cos.shimmer', 0, 90], ['Size', 'sp.size', 0.25, 2], ['Halo', 'cos.mix', 0, 100]]),
  chain({ id: 'psy-breath-space', name: 'Breath Space', color: PSY, tags: ['meditation', 'freeze', 'ambient'], desc: 'A slow granular haze held under a long reverb — every breath becomes a cloud.' },
    [['fz', 'fx:freeze', { size: 600, spray: 0.4, rate: 0.2, freeze: 0.4, tone: 4000, mix: 50 }], ['rv', 'reverb', { size: 1, decay: 14, mix: 0.45 }]],
    [['Haze', 'fz.mix', 0, 100], ['Hold', 'fz.freeze', 0, 1], ['Space', 'rv.mix', 0, 0.9]]),
  chain({ id: 'psy-lotus-bloom', name: 'Lotus Bloom', color: PSY, tags: ['psychedelic', 'chorus', 'shimmer'], desc: 'A slow chorus opens into a shimmering bloom an octave up.' },
    [['ch', 'fx:chorus', { rate: 0.15, depth: 0.7, mix: 50 }], ['cos', 'fx:cosmos', { shimmer: 55, feedback: 60, size: 1.6, mix: 40 }]],
    [['Chorus', 'ch.mix', 0, 100], ['Bloom', 'cos.mix', 0, 100], ['Shimmer', 'cos.shimmer', 0, 90]]),
  chain({ id: 'psy-astral-drift', name: 'Astral Drift', color: PSY, tags: ['psychedelic', 'shifter', 'echo'], desc: 'A tiny frequency shift on a long echo, so every repeat drifts a little further out.' },
    [['fs', 'fx:freqshift', { shift: 3, feedback: 0.5, mix: 50 }], ['dl', 'delay', { time: 900, feedback: 0.65, mix: 0.4, tone: 100, pingpong: 1 }], ['rv', 'reverb', { size: 0.9, decay: 8, mix: 0.35 }]],
    [['Drift', 'fs.shift', -20, 20], ['Echo', 'dl.mix', 0, 0.8], ['Repeats', 'dl.feedback', 0, 0.9], ['Space', 'rv.mix', 0, 0.8]]),
  chain({ id: 'psy-ocean-mind', name: 'Ocean Mind', color: PSY, tags: ['meditation', 'autopan', 'reverb'], desc: 'The sound slowly circling left and right, like waves, in a soft hall.' },
    [['ap', 'fx:autopan', { rate: 0.08, depth: 0.7 }], ['rv', 'reverb', { size: 0.9, decay: 9, damp: 0.6, mix: 0.4 }]],
    [['Tide', 'ap.rate', 0.05, 1, 'exp'], ['Swing', 'ap.depth', 0, 1], ['Space', 'rv.mix', 0, 0.9]]),
  chain({ id: 'psy-om-resonance', name: 'Om Resonance', color: PSY, tags: ['meditation', 'resonator', 'om'], desc: 'A comb tuned to 136.1 Hz — the “Om” frequency — so everything hums with it.' },
    [['cb', 'fx:comb', { freq: 136.1, feedback: 80, mix: 45 }], ['rv', 'reverb', { size: 1, decay: 10, mix: 0.4 }]],
    [['Hum', 'cb.feedback', 0, 95], ['Mix', 'cb.mix', 0, 100], ['Tuning', 'cb.freq', 68, 272, 'exp'], ['Space', 'rv.mix', 0, 0.9]]),
  chain({ id: 'psy-third-eye', name: 'Third Eye', color: PSY, tags: ['psychedelic', 'ring mod', 'phaser'], desc: 'A slow sub-audio ring mod pulsing through a deep phaser — hypnotic and strange.' },
    [['rm', 'fx:ringmod', { freq: 3, mix: 50 }], ['ph', 'fx:phaser', { rate: 0.1, depth: 0.9, stages: 10, feedback: 70, mix: 50 }], ['rv', 'reverb', { size: 0.8, decay: 5, mix: 0.3 }]],
    [['Pulse', 'rm.freq', 0.5, 40, 'exp'], ['Depth', 'rm.mix', 0, 100], ['Phase', 'ph.mix', 0, 100], ['Space', 'rv.mix', 0, 0.8]]),
];

// ── neo soul colour ──────────────────────────────────────────────────────────
const soulFx: Ensemble[] = [
  chain({ id: 'soul-rhodes-room', name: 'Rhodes Tremolo Room', color: SOUL, tags: ['neo soul', 'tremolo', 'keys'], desc: 'Stereo auto-pan tremolo and a warm small room for electric piano.' },
    [['ap', 'fx:autopan', { rate: 4, depth: 0.5 }], ['tp', 'fx:tape', { drive: 0.25, wow: 0.1, flutter: 0.1, tone: 9000 }], ['sp', 'fx:spaces', { space: 0, mix: 20 }]],
    [['Tremolo', 'ap.depth', 0, 1], ['Speed', 'ap.rate', 0.5, 8, 'exp'], ['Warmth', 'tp.drive', 0, 1], ['Room', 'sp.mix', 0, 100]]),
  chain({ id: 'soul-warm-tape', name: 'Warm Tape Bus', color: SOUL, tags: ['neo soul', 'tape', 'glue'], desc: 'Console EQ, a glue compressor and tape saturation — the warm bus of a soul record.' },
    [['ce', 'fx:consoleeq', { lowBoost: 3, high: -2, drive: 0.3 }], ['gl', 'fx:gluecomp', { threshold: -18, ratio: 2, attack: 30, release: 300, makeup: 2 }], ['tp', 'fx:tape', { drive: 0.4, bump: 4, wow: 0.15, flutter: 0.1, tone: 11000 }]],
    [['Warmth', 'tp.drive', 0, 1], ['Glue', 'gl.threshold', 0, -40], ['Low', 'ce.lowBoost', 0, 12], ['Top', 'ce.high', -10, 6]]),
  chain({ id: 'soul-dusty-vinyl', name: 'Dusty Vinyl', color: SOUL, tags: ['lofi', 'vinyl', 'hip hop'], desc: 'Crackle, wobble and a rolled-off top — the sample sounds like it came off a record.' },
    [['lf', 'fx:lofi', { filter: 6500, wow: 0.25, flutter: 0.15, crackle: 0.5, drive: 0.3 }], ['eq', 'fx:eq', { hp: 70, g4: -3 }]],
    [['Crackle', 'lf.crackle', 0, 1], ['Wobble', 'lf.wow', 0, 1], ['Tone', 'lf.filter', 1500, 16000, 'exp'], ['Mix', 'lf.mix', 0, 1]]),
  chain({ id: 'soul-slow-phase', name: 'Soulful Phase', color: SOUL, tags: ['neo soul', 'phaser', 'keys'], desc: 'A gentle four-stage phaser turning very slowly — 70s soul keys and guitar.' },
    [['ph', 'fx:phaser', { rate: 0.15, depth: 0.6, stages: 4, feedback: 25, mix: 45 }], ['sp', 'fx:spaces', { space: 2, mix: 15 }]],
    [['Rate', 'ph.rate', 0.02, 2, 'exp'], ['Depth', 'ph.depth', 0, 1], ['Mix', 'ph.mix', 0, 100], ['Plate', 'sp.mix', 0, 100]]),
  chain({ id: 'soul-late-plate', name: 'Late Night Plate', color: SOUL, tags: ['neo soul', 'plate', 'reverb'], desc: 'A dark studio plate with a little pre-delay, for keys, horns and voices.' },
    [['sp', 'fx:spaces', { space: 2, preDelay: 35, damp: 0.5, mix: 30 }]],
    [['Plate', 'sp.mix', 0, 100], ['Pre-delay', 'sp.preDelay', 0, 120], ['Dark', 'sp.damp', 0, 1]]),
  chain({ id: 'soul-leslie-organ', name: 'Leslie Organ', color: SOUL, tags: ['gospel', 'organ', 'rotary'], desc: 'A driven tube preamp into a rotary speaker: gospel organ swirl.' },
    [['sat', 'fx:saturator', { drive: 0.45, mode: 1, mix: 0.7 }], ['ro', 'fx:rotary', { speed: 0.35, depth: 0.7 }], ['sp', 'fx:spaces', { space: 1, mix: 15 }]],
    [['Speed', 'ro.speed', 0, 1], ['Drive', 'sat.drive', 0, 1], ['Room', 'sp.mix', 0, 100]]),
];

// ── the vocal suite ──────────────────────────────────────────────────────────
// Polish: EQ → compression → de-ess → exciter/air → a touch of space. Knobs: Air, Body, Squash,
// De-ess, Presence, Space — the moves a mix engineer makes on every vocal.
interface Polish { hp?: number; body?: number; mud?: number; presence?: number; air?: number; thr?: number; ratio?: number; att?: number; rel?: number; char?: number; mk?: number;
  ess?: number; essF?: number; excite?: number; exF?: number; space?: number; spaceKind?: number; tape?: number; sat?: number; doubler?: number; delay?: number }
function polish(m: Meta, o: Polish): Ensemble {
  const steps: Step[] = [
    ['eq', 'fx:eq', { hp: o.hp ?? 90, f1: 180, g1: o.body ?? 0, f2: 320, g2: o.mud ?? -2, q2: 1.2, f3: 3200, g3: o.presence ?? 2, q3: 0.8, f4: 12000, g4: o.air ?? 3 }],
    ['cp', 'fx:comp', { threshold: o.thr ?? -22, ratio: o.ratio ?? 3, attack: o.att ?? 8, release: o.rel ?? 120, knee: 10, makeup: o.mk ?? 4, character: o.char ?? 0 }],
    ['ds', 'fx:deess', { frequency: o.essF ?? 6500, threshold: o.ess ?? -30, amount: 6 }],
    ['ex', 'fx:exciter', { freq: o.exF ?? 5000, amount: o.excite ?? 0.3, blend: 0.25 }],
  ];
  if (o.tape) steps.push(['tp', 'fx:tape', { drive: o.tape, wow: 0.05, flutter: 0.05, tone: 15000, hiss: 0 }]);
  if (o.sat) steps.push(['st', 'fx:saturator', { drive: o.sat, mode: 1, mix: 0.4 }]);
  if (o.doubler) steps.push(['db', 'fx:ensemble', { rate: 0.35, depth: 0.25, width: 100, mix: o.doubler }]);
  if (o.delay) steps.push(['dl', 'fx:echo', { time: 375, feedback: 25, lowcut: 300, tone: 5000, duck: 60, mix: o.delay }]);
  steps.push(['sp', 'fx:spaces', { space: o.spaceKind ?? 2, preDelay: 25, mix: o.space ?? 14 }]);
  const knobs: Knob[] = [
    ['Air', 'eq.g4', -3, 9], ['Body', 'eq.g1', -6, 6], ['Squash', 'cp.threshold', -6, -40], ['De-ess', 'ds.threshold', -10, -50],
    ['Presence', 'eq.g3', -4, 8], ['Sparkle', 'ex.amount', 0, 1], ['Space', 'sp.mix', 0, 60],
  ];
  if (o.delay) knobs.push(['Throw', 'dl.mix', 0, 60]);
  else if (o.doubler) knobs.push(['Double', 'db.mix', 0, 100]);
  return chain(m, steps, knobs);
}

const vocalPolish: Ensemble[] = [
  polish({ id: 'vox-pop-sheen', name: 'Pop Sheen', color: VPOL, tags: ['vocal', 'pop', 'polish'], desc: 'The modern pop vocal: controlled, bright, airy and sitting right on top of the mix.' },
    { air: 5, presence: 2.5, thr: -24, ratio: 4, excite: 0.35, space: 14 }),
  polish({ id: 'vox-radio-ready', name: 'Radio Ready', color: VPOL, tags: ['vocal', 'radio', 'loud'], desc: 'Heavier compression and forward mids so the voice holds up on phone speakers and car radios.' },
    { presence: 4, air: 3, thr: -30, ratio: 6, att: 4, rel: 80, mk: 7, char: 1, excite: 0.4, space: 10 }),
  polish({ id: 'vox-silky-rnb', name: 'Silky R&B', color: VPOL, tags: ['vocal', 'r&b', 'smooth'], desc: 'An opto compressor, a soft top and a warm plate — smooth enough for long runs.' },
    { body: 2, presence: 1, air: 4, thr: -22, ratio: 3, att: 15, rel: 250, char: 2, excite: 0.2, space: 22, doubler: 15 }),
  polish({ id: 'vox-intimate', name: 'Intimate Close Mic', color: VPOL, tags: ['vocal', 'intimate', 'acoustic'], desc: 'Gentle, close and natural: just enough control and almost no space.' },
    { body: 2, mud: -1, presence: 1, air: 2, thr: -18, ratio: 2, att: 20, rel: 200, char: 2, excite: 0.1, space: 6, spaceKind: 0 }),
  polish({ id: 'vox-breathy-air', name: 'Breathy Air', color: VPOL, tags: ['vocal', 'air', 'breathy'], desc: 'Lifts the breath and shimmer of a soft voice without making it harsh.' },
    { air: 8, presence: 1, thr: -24, ratio: 3, excite: 0.5, exF: 8000, ess: -34, space: 18 }),
  polish({ id: 'vox-rap-upfront', name: 'Rap Upfront', color: VPOL, tags: ['vocal', 'rap', 'hip hop'], desc: 'Punchy and dry in your face: fast FET compression, bite in the mids, tight low end.' },
    { hp: 110, body: 1, presence: 4, air: 2, thr: -28, ratio: 5, att: 3, rel: 70, char: 1, mk: 6, excite: 0.3, space: 6, spaceKind: 0 }),
  polish({ id: 'vox-trap-polish', name: 'Trap Vocal Polish', color: VPOL, tags: ['vocal', 'trap', 'modern'], desc: 'Bright, compressed and wide with a dark eighth-note throw on the ends of lines.' },
    { presence: 3, air: 6, thr: -28, ratio: 5, att: 4, rel: 90, char: 1, excite: 0.4, space: 12, doubler: 20, delay: 18 }),
  polish({ id: 'vox-gospel-lead', name: 'Gospel Lead', color: VPOL, tags: ['vocal', 'gospel', 'powerful'], desc: 'Handles huge dynamics: big body, strong compression and a church-sized plate.' },
    { body: 3, presence: 2, air: 4, thr: -26, ratio: 4, att: 10, rel: 180, char: 2, mk: 5, excite: 0.25, space: 28, spaceKind: 3 }),
  polish({ id: 'vox-backing-glue', name: 'Backing Vocal Glue', color: VPOL, tags: ['vocal', 'backing', 'stack'], desc: 'Tucks harmonies behind the lead: thinner, smoother, wider and further back.' },
    { hp: 160, body: -2, presence: -1, air: 4, thr: -26, ratio: 4, char: 2, excite: 0.2, space: 30, doubler: 40 }),
  polish({ id: 'vox-podcast', name: 'Podcast Clear', color: VPOL, tags: ['voice', 'podcast', 'speech'], desc: 'Clear spoken word: rumble gone, steady level, presence for intelligibility, no reverb.' },
    { hp: 80, body: 1, mud: -3, presence: 3, air: 1, thr: -26, ratio: 4, att: 6, rel: 150, mk: 6, excite: 0.1, ess: -32, space: 0 }),
  polish({ id: 'vox-rock-grit', name: 'Rock Lead Grit', color: VPOL, tags: ['vocal', 'rock', 'grit'], desc: 'FET-squashed and saturated for a lead that cuts through loud guitars.' },
    { hp: 120, presence: 5, air: 2, thr: -30, ratio: 6, att: 2, rel: 60, char: 1, mk: 7, sat: 0.4, excite: 0.3, space: 12, delay: 12 }),
  polish({ id: 'vox-neo-soul-warm', name: 'Neo Soul Warm', color: VPOL, tags: ['vocal', 'neo soul', 'warm'], desc: 'Tape warmth, a soft opto squeeze and a dark plate — vintage soul at home.' },
    { body: 3, mud: -1, presence: 1, air: 1, thr: -22, ratio: 3, att: 20, rel: 300, char: 2, tape: 0.35, excite: 0.15, space: 20 }),
  polish({ id: 'vox-edm-topline', name: 'EDM Topline', color: VPOL, tags: ['vocal', 'edm', 'topline'], desc: 'Bright, glossy and wide with a ping-pong throw — the festival topline.' },
    { hp: 140, presence: 3, air: 7, thr: -28, ratio: 5, att: 5, rel: 100, char: 1, excite: 0.45, space: 22, spaceKind: 4, doubler: 25, delay: 22 }),
  polish({ id: 'vox-indie-vintage', name: 'Indie Vintage', color: VPOL, tags: ['vocal', 'indie', 'vintage'], desc: 'Slightly lo-fi and saturated with a slap-back room — bedroom indie with character.' },
    { hp: 150, body: -1, presence: 2, air: -1, thr: -24, ratio: 4, char: 1, tape: 0.5, sat: 0.3, excite: 0.1, space: 18, spaceKind: 1 }),
  polish({ id: 'vox-metal-scream', name: 'Metal Scream Chain', color: VPOL, tags: ['vocal', 'metal', 'scream'], desc: 'Brutal control for screams and growls: heavy compression, grit and a tight short room.' },
    { hp: 130, body: 2, presence: 6, air: 1, thr: -34, ratio: 8, att: 1, rel: 50, char: 1, mk: 8, sat: 0.6, excite: 0.2, space: 8, spaceKind: 0 }),
  chain({ id: 'vox-pristine-restore', name: 'Pristine Restore', color: VPOL, tags: ['vocal', 'restore', 'repair'], desc: 'Rebuilds a dull or compressed recording: de-hiss, lost top end, transients and width.' },
    [['pr', 'fx:pristine', { dehiss: 0.4, rebuild: 0.6, shimmer: 0.5, transients: 0.4 }], ['ds', 'fx:deess', { threshold: -30 }]],
    [['Rebuild', 'pr.rebuild', 0, 1], ['Shimmer', 'pr.shimmer', 0, 1], ['De-hiss', 'pr.dehiss', 0, 1], ['Transients', 'pr.transients', 0, 1], ['Width', 'pr.width', 60, 160]]),
];

// Space & doubles: where the voice sits — doubles, slaps, throws, plates, halos.
const vocalSpace: Ensemble[] = [
  chain({ id: 'vox-wide-double', name: 'Wide Double', color: VSPC, tags: ['vocal', 'double', 'width'], desc: 'A fake double-track: two slightly detuned, slightly late copies spread hard left and right.' },
    [['db', 'fx:ensemble', { rate: 0.4, depth: 0.3, width: 100, mix: 45 }], ['im', 'fx:imager', { width: 150, monoBelow: 150 }]],
    [['Double', 'db.mix', 0, 100], ['Width', 'im.width', 100, 200], ['Wobble', 'db.depth', 0, 1]]),
  chain({ id: 'vox-slapback', name: 'Slapback 50s', color: VSPC, tags: ['vocal', 'slapback', 'rockabilly'], desc: 'A single quick tape slap — Elvis, Sun Studio and every rockabilly vocal.' },
    [['ec', 'fx:echo', { time: 110, feedback: 8, mode: 1, tone: 4500, mix: 30 }], ['sp', 'fx:spaces', { space: 0, mix: 10 }]],
    [['Slap', 'ec.mix', 0, 80], ['Time', 'ec.time', 60, 200], ['Room', 'sp.mix', 0, 50]]),
  chain({ id: 'vox-throw-delay', name: 'Throw Delay 1/4.', color: VSPC, tags: ['vocal', 'delay', 'throw'], desc: 'A dotted-quarter echo that ducks under the singing and blooms at the end of each line.' },
    [['ec', 'fx:echo', { time: 562, feedback: 35, lowcut: 400, tone: 4500, duck: 80, pingpong: 50, mix: 35 }], ['sp', 'fx:spaces', { space: 2, mix: 14 }]],
    [['Throw', 'ec.mix', 0, 100], ['Repeats', 'ec.feedback', 0, 80], ['Duck', 'ec.duck', 0, 100], ['Plate', 'sp.mix', 0, 60]]),
  chain({ id: 'vox-plate-classic', name: 'Classic Vocal Plate', color: VSPC, tags: ['vocal', 'plate', 'classic'], desc: 'The studio plate every record used: bright, dense and smooth, with 30 ms pre-delay.' },
    [['sp', 'fx:spaces', { space: 2, preDelay: 30, damp: 0.25, mix: 25 }]],
    [['Plate', 'sp.mix', 0, 100], ['Pre-delay', 'sp.preDelay', 0, 120], ['Size', 'sp.size', 0.25, 2], ['Damp', 'sp.damp', 0, 1]]),
  chain({ id: 'vox-ballad-hall', name: 'Ballad Hall', color: VSPC, tags: ['vocal', 'hall', 'ballad'], desc: 'A long concert hall with a quarter-note echo underneath — for the big slow song.' },
    [['dl', 'delay', { sync: 1, feedback: 0.25, mix: 0.12, tone: 100 }], ['sp', 'fx:spaces', { space: 4, preDelay: 40, mix: 32 }]],
    [['Hall', 'sp.mix', 0, 100], ['Echo', 'dl.mix', 0, 0.5], ['Size', 'sp.size', 0.25, 2]]),
  chain({ id: 'vox-shimmer-halo', name: 'Shimmer Halo', color: VSPC, tags: ['vocal', 'shimmer', 'ethereal'], desc: 'An octave-up halo above the voice — angelic, ethereal, worship-ready.' },
    [['cos', 'fx:cosmos', { shimmer: 60, feedback: 55, size: 1.6, mix: 30 }]],
    [['Halo', 'cos.mix', 0, 100], ['Shimmer', 'cos.shimmer', 0, 90], ['Bloom', 'cos.feedback', 0, 90]]),
  chain({ id: 'vox-reverse-swell', name: 'Reverse Swell', color: VSPC, tags: ['vocal', 'reverse', 'transition'], desc: 'The reverb comes in backwards, swelling into each word — the pre-chorus trick.' },
    [['cos', 'fx:cosmos', { reverse: 1, time: 500, size: 1.4, feedback: 50, shimmer: 10, mix: 40 }]],
    [['Swell', 'cos.mix', 0, 100], ['Length', 'cos.time', 100, 900], ['Size', 'cos.size', 0.5, 2]]),
  chain({ id: 'vox-choir-stack', name: 'Choir Stack', color: VSPC, tags: ['vocal', 'choir', 'stack'], desc: 'Chorus, ensemble and a big hall turn one voice into a small choir.' },
    [['en', 'fx:ensemble', { rate: 0.6, depth: 0.6, mix: 60 }], ['ch', 'fx:chorus', { rate: 0.25, depth: 0.5, spread: 1, mix: 40 }], ['sp', 'fx:spaces', { space: 5, mix: 35 }]],
    [['Voices', 'en.mix', 0, 100], ['Spread', 'ch.mix', 0, 100], ['Chapel', 'sp.mix', 0, 100]]),
  chain({ id: 'vox-pingpong-8th', name: 'Ping-Pong 1/8', color: VSPC, tags: ['vocal', 'delay', 'stereo'], desc: 'Eighth-note echoes bouncing between the speakers, filtered so they never cloud the words.' },
    [['ec', 'fx:echo', { time: 250, feedback: 40, pingpong: 100, lowcut: 350, tone: 4000, duck: 50, mix: 28 }]],
    [['Echo', 'ec.mix', 0, 100], ['Repeats', 'ec.feedback', 0, 85], ['Duck', 'ec.duck', 0, 100]]),
  chain({ id: 'vox-dub-echo', name: 'Dub Vocal Echo', color: VSPC, tags: ['vocal', 'dub', 'reggae'], desc: 'A tape echo with a high-pass in the loop and high feedback — King Tubby on the send.' },
    [['ec', 'fx:echo', { time: 375, feedback: 70, mode: 1, lowcut: 600, tone: 3000, wow: 0.3, mix: 40 }], ['sp', 'fx:spaces', { space: 0, mix: 12, irMode: 0 }]],
    [['Echo', 'ec.mix', 0, 100], ['Feedback', 'ec.feedback', 0, 95], ['Wobble', 'ec.wow', 0, 1], ['Spring', 'sp.mix', 0, 60]]),
  chain({ id: 'vox-octave-ghost', name: 'Octave Ghost', color: VSPC, tags: ['vocal', 'octave', 'eerie'], desc: 'A faint shifted copy far behind the voice, drifting in a dark room — haunted harmonies.' },
    [['cos', 'fx:cosmos', { shimmer: 80, shimmerFreq: 600, feedback: 30, size: 1.2, mix: 25 }], ['rv', 'reverb', { size: 0.8, decay: 4, damp: 0.7, mix: 0.25 }]],
    [['Ghost', 'cos.mix', 0, 100], ['Room', 'rv.mix', 0, 0.7]]),
];

// Vocoders: the modular filter bank in genre colours. Pitch/Formant/Articulation/Response.
const vocoders: Ensemble[] = [
  vocoder({ id: 'voc-classic-robot', name: 'Classic Robot Vocoder', color: VCOD, tags: ['vocoder', 'robot', 'classic'], desc: 'Twelve bands on a single saw — the 1978 robot voice.' },
    { bands: 12, carrier: [{ w: 0, tune: -12 }], noise: 0.1 }),
  vocoder({ id: 'voc-daft-disco', name: 'Disco Talkbox Vocoder', color: VCOD, tags: ['vocoder', 'french house', 'disco'], desc: 'Fourteen tight bands on a saw-and-pulse fifth with chorus: robot funk on the dancefloor.' },
    { bands: 14, q: 0.78, trim: 0.4, carrier: [{ w: 0, tune: -5 }, { w: 1, tune: 2, pw: 0.35, lvl: 0.6 }], noise: 0.06, chorus: 0.35, reverb: { decay: 1.5, mix: 0.12 } }),
  vocoder({ id: 'voc-choir', name: 'Choir Vocoder', color: VCOD, tags: ['vocoder', 'choir', 'ambient'], desc: 'A minor chord of detuned saws as the carrier, so one voice sings as a whole choir.' },
    { bands: 12, carrier: [{ w: 0, tune: -12, fine: -8 }, { w: 0, tune: -9, fine: 6 }, { w: 0, tune: -5, fine: -4 }, { w: 0, tune: 0, fine: 9 }], chorus: 0.4, reverb: { decay: 5, mix: 0.35 } }),
  vocoder({ id: 'voc-synthwave-talkbox', name: 'Synthwave Talkbox', color: VCOD, tags: ['vocoder', 'talkbox', 'synthwave'], desc: 'Ten broad bands on a wide pulse with a ping-pong echo: 80s talkbox nights.' },
    { bands: 10, q: 0.62, trim: 2, carrier: [{ w: 1, tune: -12, pw: 0.3 }, { w: 0, tune: -12, fine: 7, lvl: 0.5 }], noise: 0.05, chorus: 0.3, delay: { sync: 0.75, fb: 0.4, mix: 0.2 } }),
  vocoder({ id: 'voc-house-diva', name: 'House Diva Vocoder', color: VCOD, tags: ['vocoder', 'house', 'chord'], desc: 'A major-seventh saw chord carrier, pumping on the beat — vocal chops become chords.' },
    { bands: 12, carrier: [{ w: 0, tune: -12 }, { w: 0, tune: -8 }, { w: 0, tune: -5 }, { w: 0, tune: -1 }], noise: 0, reverb: { decay: 2.5, mix: 0.2 }, pump: 0.6 }),
  vocoder({ id: 'voc-trap-robot', name: 'Trap Robot', color: VCOD, tags: ['vocoder', 'trap', 'dark'], desc: 'A narrow pulse over a sub, folded a little — the dark robotic trap hook.' },
    { bands: 12, carrier: [{ w: 1, tune: -12, pw: 0.15 }, { w: 3, tune: -24, lvl: 0.7 }], drive: 6, noise: 0.05, delay: { sync: 0.5, fb: 0.35, mix: 0.18 } }),
  vocoder({ id: 'voc-dark-techno', name: 'Dark Techno Vocoder', color: VCOD, tags: ['vocoder', 'techno', 'industrial'], desc: 'A low distorted saw with noise and a dub echo: warehouse announcements from another planet.' },
    { bands: 10, carrier: [{ w: 0, tune: -24 }, { w: 0, tune: -17, lvl: 0.4 }], noise: 0.15, drive: 12, delay: { sync: 0.75, fb: 0.6, mix: 0.3 }, reverb: { decay: 4, mix: 0.25 } }),
  vocoder({ id: 'voc-gospel-organ', name: 'Gospel Organ Vocoder', color: VCOD, tags: ['vocoder', 'gospel', 'organ'], desc: 'Drawbar-organ sines as the carrier: the voice sings through a church organ.' },
    { bands: 12, carrier: [{ w: 3, tune: -12 }, { w: 3, tune: 0, lvl: 0.7 }, { w: 3, tune: 7, lvl: 0.5 }, { w: 1, tune: 12, lvl: 0.3 }], chorus: 0.3, reverb: { decay: 2.5, mix: 0.2 } }),
  vocoder({ id: 'voc-whisper', name: 'Whisper Vocoder', color: VCOD, tags: ['vocoder', 'whisper', 'eerie'], desc: 'Noise as the only carrier: words with no pitch at all, a breathy ghost.' },
    { bands: 14, trim: 2, carrier: [{ w: 0, tune: 0, lvl: 0 }], noise: 1, sib: 0.5, reverb: { decay: 3, mix: 0.3 } }),
  vocoder({ id: 'voc-alien-ring', name: 'Alien Tritone Vocoder', color: VCOD, tags: ['vocoder', 'alien', 'sci-fi'], desc: 'A tritone-and-detune carrier: unsettling, inhuman, extraterrestrial.' },
    { bands: 12, carrier: [{ w: 0, tune: -12 }, { w: 1, tune: -6, fine: 37, pw: 0.2 }], noise: 0.08, chorus: 0.5, reverb: { decay: 3.5, mix: 0.3 } }),
  vocoder({ id: 'voc-neo-soul', name: 'Neo Soul Vocoder', color: VCOD, tags: ['vocoder', 'neo soul', 'warm'], desc: 'A dominant-ninth chord of soft waves: warm, jazzy robot harmonies.' },
    { bands: 12, carrier: [{ w: 2, tune: -12 }, { w: 0, tune: -8, lvl: 0.4 }, { w: 2, tune: -2 }, { w: 2, tune: 2, lvl: 0.6 }], chorus: 0.35, reverb: { decay: 2, mix: 0.18 } }),
  vocoder({ id: 'voc-hiphop-talkbox', name: 'Hip-Hop Talkbox', color: VCOD, tags: ['vocoder', 'talkbox', 'g-funk'], desc: 'Eight wide bands on a saw fifth: the West Coast talkbox hook.' },
    { bands: 8, q: 0.55, trim: 4, carrier: [{ w: 0, tune: -12 }, { w: 0, tune: -5, lvl: 0.6 }], noise: 0.04, chorus: 0.2, reverb: { decay: 1.2, mix: 0.1 } }),
  chain({ id: 'voc-monotone-robot', name: 'Monotone Robot', color: VCOD, tags: ['vocoder', 'robot', 'monotone'], desc: 'The built-in vocoder on one fixed pitch with a metallic comb: announcements from the machine.' },
    [['vc', 'fx:vocoder', { carrier: 110, detune: 6, mix: 100 }], ['cb', 'fx:comb', { freq: 110, feedback: 40, mix: 25 }]],
    [['Pitch', 'vc.carrier', 40, 400, 'exp'], ['Detune', 'vc.detune', 0, 40], ['Breath', 'vc.breath', 0, 0.5], ['Metal', 'cb.mix', 0, 100]]),
];

// Character: telephones, megaphones, monsters, chipmunks, glitches.
const vocalCharacter: Ensemble[] = [
  chain({ id: 'vox-telephone', name: 'Telephone', color: VCHR, tags: ['vocal', 'telephone', 'lofi'], desc: 'A narrow band-limited phone line with a touch of grit.' },
    [['rd', 'fx:radio', { bandwidth: 2200, grit: 0.25, static: 0.05, whistle: 0 }], ['eq', 'fx:eq', { hp: 400, lp: 3800 }]],
    [['Grit', 'rd.grit', 0, 1], ['Line', 'rd.static', 0, 1], ['Mix', 'rd.mix', 0, 1]]),
  chain({ id: 'vox-megaphone', name: 'Megaphone', color: VCHR, tags: ['vocal', 'megaphone', 'distorted'], desc: 'A small horn speaker driven into distortion — protest-march loud.' },
    [['eq', 'fx:eq', { hp: 600, f3: 2000, g3: 8, q3: 1.5, lp: 5000 }], ['st', 'fx:saturator', { drive: 0.7, mode: 3, mix: 0.8 }], ['sp', 'fx:spaces', { space: 0, mix: 10 }]],
    [['Drive', 'st.drive', 0, 1], ['Honk', 'eq.g3', 0, 14], ['Room', 'sp.mix', 0, 50]]),
  chain({ id: 'vox-walkie', name: 'Walkie-Talkie', color: VCHR, tags: ['vocal', 'radio', 'film'], desc: 'Squelchy two-way radio with static and a whistle — for film and game dialogue.' },
    [['rd', 'fx:radio', { bandwidth: 1900, grit: 0.6, static: 0.45, whistle: 0.3 }]],
    [['Grit', 'rd.grit', 0, 1], ['Static', 'rd.static', 0, 1], ['Whistle', 'rd.whistle', 0, 1]]),
  chain({ id: 'vox-chipmunk', name: 'Chipmunk', color: VCHR, tags: ['vocal', 'chipmunk', 'pitch'], desc: 'Sped-up squeaky voice for chopped vocal hooks and comedy.' },
    [['cm', 'fx:chipmunk', { shift: 560, formant: 3600, mix: 1 }]],
    [['Squeak', 'cm.shift', 150, 850], ['Formant', 'cm.formant', 1500, 5000], ['Mix', 'cm.mix', 0, 1]]),
  chain({ id: 'vox-demon', name: 'Demon', color: VCHR, tags: ['vocal', 'monster', 'horror'], desc: 'Shifted down, ring-modulated and saturated in a dark cave: the voice from below.' },
    [['fs', 'fx:freqshift', { shift: -140, feedback: 0.2, mix: 70 }], ['rm', 'fx:ringmod', { freq: 45, mix: 35 }], ['st', 'fx:saturator', { drive: 0.5, mode: 1, mix: 0.6 }], ['sp', 'fx:spaces', { space: 11, mix: 25 }]],
    [['Depth', 'fs.shift', 0, -400], ['Growl', 'rm.mix', 0, 100], ['Drive', 'st.drive', 0, 1], ['Cave', 'sp.mix', 0, 100]]),
  chain({ id: 'vox-robot-ring', name: 'Robot Ring', color: VCHR, tags: ['vocal', 'robot', 'ring mod'], desc: 'Ring modulation and a tuned comb: the classic sci-fi robot without a carrier synth.' },
    [['rm', 'fx:ringmod', { freq: 80, mix: 85 }], ['cb', 'fx:comb', { freq: 160, feedback: 50, mix: 35 }]],
    [['Pitch', 'rm.freq', 20, 600, 'exp'], ['Robot', 'rm.mix', 0, 100], ['Metal', 'cb.mix', 0, 100]]),
  chain({ id: 'vox-underwater', name: 'Underwater Voice', color: VCHR, tags: ['vocal', 'underwater', 'muffled'], desc: 'Muffled and wobbling as if sung from beneath the surface.' },
    [['af', 'fx:autofilter', { mode: 0, cutoff: 600, res: 3, rate: 0.3, depth: 0.4 }], ['vb', 'fx:vibrato', { rate: 1.2, depth: 0.35 }], ['rv', 'reverb', { size: 0.8, decay: 3, damp: 0.85, mix: 0.35 }]],
    [['Depth', 'af.cutoff', 2000, 250, 'exp'], ['Wobble', 'vb.depth', 0, 1], ['Murk', 'rv.mix', 0, 0.8]]),
  chain({ id: 'vox-radio-ghost', name: 'Radio Ghost', color: VCHR, tags: ['vocal', 'radio', 'haunted'], desc: 'An old broadcast frozen into a grainy cloud: voices from a past century.' },
    [['rd', 'fx:radio', { bandwidth: 2800, grit: 0.4, static: 0.3, whistle: 0.2 }], ['fz', 'fx:freeze', { size: 400, spray: 0.5, freeze: 0.3, mix: 35 }], ['rv', 'reverb', { size: 0.9, decay: 6, mix: 0.35 }]],
    [['Radio', 'rd.mix', 0, 1], ['Haunt', 'fz.mix', 0, 100], ['Space', 'rv.mix', 0, 0.8]]),
  chain({ id: 'vox-stutter-chop', name: 'Stutter Chop', color: VCHR, tags: ['vocal', 'gate', 'chop'], desc: 'Tempo-locked gating that chops a sustained vocal into a rhythmic hook.' },
    [['gt', 'fx:gater', { division: 2, depth: 1 }], ['dl', 'delay', { sync: 0.25, feedback: 0.2, mix: 0.15 }]],
    [['Chop', 'gt.depth', 0, 1], ['Division', 'gt.division', 0, 3, 'step'], ['Echo', 'dl.mix', 0, 0.5]]),
  custom({ id: 'vox-glitch', name: 'Glitch Vox', color: VCHR, tags: ['vocal', 'glitch', 'hyperpop'], desc: 'Random slices dropped out and bit-crushed in time — hyperpop vocal glitching.' },
    (p) => {
      p.mod('rnd', 'lfo', { shape: 4, sync: 0.125 }).mod('thr', 'math', { op: 5 }).mod('th', 'const', { value: -0.4 }).mod('sm', 'slew', { rise: 1, fall: 3 })
        .mod('gL', 'amp').mod('gR', 'amp').mod('bc', 'fx:bitcrush', { bits: 8, rateHz: 9000, mix: 50 })
        .wire('rnd.out', 'thr.a').wire('th.out', 'thr.b').wire('thr.out', 'sm.in').wire('sm.out', 'gL.cv').wire('sm.out', 'gR.cv')
        .wire('in.l', 'gL.in').wire('in.r', 'gR.in').wire('gL.out', 'bc.l').wire('gR.out', 'bc.r');
      return 'bc';
    }, [['Glitch', 'th.value', 0.9, -0.9], ['Crush', 'bc.mix', 0, 100], ['Rate', 'rnd.sync', 0.0625, 0.5, 'exp']], 0.8),
  chain({ id: 'vox-formant-comb', name: 'Formant Comb', color: VCHR, tags: ['vocal', 'comb', 'resonant'], desc: 'A tuned comb and a flanger make the voice ring like it is sung down a metal pipe.' },
    [['cb', 'fx:comb', { freq: 340, feedback: 70, mix: 50 }], ['fl', 'fx:flanger', { rate: 0.1, depth: 0.4, feedback: 30, mix: 30 }]],
    [['Pipe', 'cb.freq', 100, 1200, 'exp'], ['Ring', 'cb.feedback', 0, 95], ['Mix', 'cb.mix', 0, 100]]),
  chain({ id: 'vox-alien', name: 'Alien Shift', color: VCHR, tags: ['vocal', 'alien', 'sci-fi'], desc: 'An upward frequency shift with feedback and a flanger — clearly not from here.' },
    [['fs', 'fx:freqshift', { shift: 90, feedback: 0.4, mix: 70 }], ['fl', 'fx:flanger', { rate: 0.4, depth: 0.7, feedback: 60, mix: 40 }]],
    [['Shift', 'fs.shift', -400, 400], ['Warble', 'fs.feedback', 0, 0.9], ['Flange', 'fl.mix', 0, 100]]),
  chain({ id: 'vox-lofi-bedroom', name: 'Lo-Fi Bedroom', color: VCHR, tags: ['vocal', 'lofi', 'bedroom'], desc: 'Cassette softness and a tiny room: diary-entry vocals.' },
    [['lf', 'fx:lofi', { filter: 5500, wow: 0.2, flutter: 0.15, crackle: 0.1, drive: 0.3 }], ['sp', 'fx:spaces', { space: 0, mix: 15 }]],
    [['Tape', 'lf.mix', 0, 1], ['Wobble', 'lf.wow', 0, 1], ['Tone', 'lf.filter', 1500, 16000, 'exp'], ['Room', 'sp.mix', 0, 60]]),
];

// Genre chains: polish + character + space in one move, per style.
const vocalGenre: Ensemble[] = [
  polish({ id: 'vox-house-diva', name: 'House Diva', color: VGEN, tags: ['vocal', 'house', 'diva'], desc: 'Big, bright and soulful with a quarter-dotted throw and a hall — classic house vocal.' },
    { presence: 3, air: 5, thr: -26, ratio: 4, char: 2, excite: 0.35, space: 28, spaceKind: 4, delay: 20 }),
  chain({ id: 'vox-hyperpop', name: 'Hyperpop Gloss', color: VGEN, tags: ['vocal', 'hyperpop', 'bright'], desc: 'Chipmunk-bright, compressed to the ceiling and wide — glossy, maximal, online.' },
    [['cm', 'fx:chipmunk', { shift: 300, formant: 3800, mix: 0.35 }], ['cp', 'fx:comp', { threshold: -32, ratio: 8, attack: 2, release: 60, makeup: 3, character: 1 }], ['ex', 'fx:exciter', { amount: 0.6, blend: 0.4 }], ['db', 'fx:ensemble', { mix: 40 }], ['sp', 'fx:spaces', { space: 2, mix: 15 }]],
    [['Squeak', 'cm.mix', 0, 1], ['Squash', 'cp.threshold', -10, -45], ['Sparkle', 'ex.amount', 0, 1], ['Width', 'db.mix', 0, 100], ['Space', 'sp.mix', 0, 60]]),
  polish({ id: 'vox-drill-dark', name: 'Drill Dark', color: VGEN, tags: ['vocal', 'drill', 'uk'], desc: 'Hard, dry and gritty with a short dark slap — UK and NY drill.' },
    { hp: 120, body: 2, presence: 3, air: 0, thr: -30, ratio: 6, att: 3, rel: 60, char: 1, mk: 7, sat: 0.35, excite: 0.15, space: 5, spaceKind: 0, delay: 10 }),
  polish({ id: 'vox-reggae-dub', name: 'Reggae Roots', color: VGEN, tags: ['vocal', 'reggae', 'roots'], desc: 'Warm and present with a spring room and a dub echo ready to throw.' },
    { body: 2, presence: 2, air: 1, thr: -22, ratio: 3, char: 2, tape: 0.3, excite: 0.1, space: 18, spaceKind: 0, delay: 25 }),
  polish({ id: 'vox-country-twang', name: 'Country Twang', color: VGEN, tags: ['vocal', 'country', 'nashville'], desc: 'Upper-mid twang and a short Nashville slap with a warm plate.' },
    { hp: 100, presence: 4, air: 3, thr: -22, ratio: 3, char: 2, excite: 0.25, space: 16, delay: 14 }),
  polish({ id: 'vox-lofi-hiphop', name: 'Lo-Fi Hip-Hop Vocal', color: VGEN, tags: ['vocal', 'lofi', 'hip hop'], desc: 'Tape-warm and slightly dull with a soft room — sits inside a dusty beat.' },
    { hp: 140, body: 1, presence: 1, air: -4, thr: -24, ratio: 4, char: 2, tape: 0.55, excite: 0, space: 14, spaceKind: 0 }),
  polish({ id: 'vox-worship', name: 'Worship Lead', color: VGEN, tags: ['vocal', 'worship', 'ccm'], desc: 'Clear and heartfelt with a big hall and a soft dotted echo — the worship-team lead.' },
    { body: 2, presence: 2, air: 5, thr: -24, ratio: 3, char: 2, excite: 0.3, space: 32, spaceKind: 4, delay: 14 }),
  polish({ id: 'vox-emo-alt', name: 'Emo / Alt Double', color: VGEN, tags: ['vocal', 'emo', 'pop punk'], desc: 'Doubled, compressed and gritty — the pop-punk and emo chorus vocal.' },
    { hp: 130, presence: 4, air: 3, thr: -28, ratio: 5, att: 3, rel: 70, char: 1, sat: 0.3, excite: 0.3, space: 12, doubler: 45 }),
  chain({ id: 'vox-nu-metal-verse', name: 'Nu Metal Verse', color: VGEN, tags: ['vocal', 'nu metal', 'rap rock'], desc: 'The whispered-then-shouted verse: telephone squeeze, distortion and a tight slap.' },
    [['eq', 'fx:eq', { hp: 300, lp: 6000, f3: 1800, g3: 6 }], ['st', 'fx:saturator', { drive: 0.55, mode: 3, mix: 0.6 }], ['cp', 'fx:comp', { threshold: -30, ratio: 6, attack: 2, release: 60, makeup: 6, character: 1 }], ['ec', 'fx:echo', { time: 100, feedback: 10, mix: 20 }]],
    [['Squeeze', 'eq.hp', 20, 800, 'exp'], ['Distortion', 'st.drive', 0, 1], ['Squash', 'cp.threshold', -10, -45], ['Slap', 'ec.mix', 0, 80]]),
  chain({ id: 'vox-psych-60s', name: 'Psychedelic 60s', color: VGEN, tags: ['vocal', 'psychedelic', '60s'], desc: 'A tape slap, a rotating speaker and a plate — the Abbey Road treatment.' },
    [['tp', 'fx:tape', { drive: 0.35, wow: 0.2, flutter: 0.15, tone: 10000 }], ['ro', 'fx:rotary', { speed: 0.4, depth: 0.5 }], ['ec', 'fx:echo', { time: 130, feedback: 20, mode: 1, mix: 25 }], ['sp', 'fx:spaces', { space: 2, mix: 22 }]],
    [['Leslie', 'ro.depth', 0, 1], ['Slap', 'ec.mix', 0, 80], ['Tape', 'tp.drive', 0, 1], ['Plate', 'sp.mix', 0, 80]]),
  chain({ id: 'vox-meditation-guide', name: 'Meditation Guide Voice', color: VGEN, tags: ['voice', 'meditation', 'calm'], desc: 'A soft, warm guiding voice: gentle control, low air, a calm long hall far behind.' },
    [['eq', 'fx:eq', { hp: 70, g1: 2, f1: 160, g3: -1, g4: 1 }], ['cp', 'fx:comp', { threshold: -24, ratio: 2.5, attack: 25, release: 300, makeup: 3, character: 2 }], ['ds', 'fx:deess', { threshold: -34 }], ['sp', 'fx:spaces', { space: 4, preDelay: 60, mix: 18 }]],
    [['Warmth', 'eq.g1', 0, 6], ['Calm', 'cp.threshold', -10, -40], ['Space', 'sp.mix', 0, 60]]),
];

export const FX_LIBRARY: PresetGroup[] = [
  { label: 'Vocal — Polish & Shine', ensembles: vocalPolish },
  { label: 'Vocal — Space & Doubles', ensembles: vocalSpace },
  { label: 'Vocal — Vocoders', ensembles: vocoders },
  { label: 'Vocal — Character', ensembles: vocalCharacter },
  { label: 'Vocal — Genre Chains', ensembles: vocalGenre },
  { label: 'Creative Effects', ensembles: creative },
  { label: 'Amp Rigs — Metal · Nu Metal · Grunge', ensembles: amps },
  { label: 'House & EDM Tools', ensembles: club },
  { label: 'Psychedelic & Meditation Spaces', ensembles: psych },
  { label: 'Neo Soul Colour', ensembles: soulFx },
];

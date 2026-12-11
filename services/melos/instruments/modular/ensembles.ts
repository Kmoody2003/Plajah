// Chora Modular — the starter ensembles: five instruments and five effects, each a real patch
// the user can open on the canvas, take apart and save as their own (docs/chora-modular-spec.md).

import { EXTERNAL_BASE, KIND, kindSpec } from './catalog';
import { FX_LIBRARY } from './library/effects';
import { INSTRUMENT_LIBRARY, type PresetGroup } from './library/instruments';
import { LIBRARY_LEVELS } from './library/levels.generated';
import { ENSEMBLE_FORMAT, ENSEMBLE_VERSION, type Cable, type Ensemble, type EnsembleMode, type Macro, type MacroBinding, type ModuleNode } from './patch';

type ParamMap = Record<number, number>;

/** Little builder: modules by readable id, cables as 'a.port → b.port'. */
class B {
  modules: ModuleNode[] = [];
  cables: Cable[] = [];
  macros: Macro[] = [];
  private col = 0;
  m(id: string, kind: number, params: ParamMap = {}, at?: [number, number], extra: Partial<ModuleNode> = {}): this {
    // Every value written out (catalog defaults where not given), so a stored ensemble never
    // depends on a later change of a default.
    const defs = kindSpec(kind)?.params.map((x) => x.default) ?? [];
    const len = Math.max(defs.length, ...Object.keys(params).map((k) => Number(k) + 1));
    const values = Array.from({ length: len }, (_, i) => params[i] ?? defs[i] ?? 0);
    const [x, y] = at ?? [40 + (this.col % 5) * 170, 40 + Math.floor(this.col / 5) * 170];
    this.col++;
    this.modules.push({ id, kind, x, y, params: values, ...extra });
    return this;
  }
  c(from: string, fromPort: number, to: string, toPort: number, amount = 1): this {
    this.cables.push({ id: `${from}.${fromPort}-${to}.${toPort}`, from: { module: from, port: fromPort }, to: { module: to, port: toPort }, amount });
    return this;
  }
  /** Stereo pair: ports 0,1 → 0,1. */
  st(from: string, to: string, fromBase = 0, toBase = 0): this {
    return this.c(from, fromBase, to, toBase).c(from, fromBase + 1, to, toBase + 1);
  }
  mac(label: string, value: number, ...bindings: Array<[string, number, number, number, MacroBinding['curve']?]>): this {
    this.macros.push({ label, value, bindings: bindings.map(([module, param, min, max, curve]) => ({ module, param, min, max, ...(curve ? { curve } : {}) })) });
    return this;
  }
  build(id: string, name: string, mode: EnsembleMode, voices: number, description: string, color: string, tags: string[]): Ensemble {
    return { format: ENSEMBLE_FORMAT, version: ENSEMBLE_VERSION, id, name, mode, voices, description, color, tags, author: 'Plajah', modules: this.modules, cables: this.cables, macros: this.macros };
  }
}

const K = KIND;

// ── instruments ──────────────────────────────────────────────────────────────

/** Two oscillators an octave apart, a glide, a 24 dB filter with its own envelope, a drive. */
const monoBass = new B()
  .m('keys', K.noteIn, {}, [20, 140])
  .m('glide', K.slew, { 0: 40, 1: 40 }, [180, 60])
  .m('saw', K.osc, { 0: 0 }, [340, 20])
  .m('sub', K.osc, { 0: 1, 1: -12, 4: 0.7 }, [340, 180])
  .m('mix', K.mixer, { 0: 0.6, 1: 0.6 }, [500, 100])
  .m('fenv', K.env, { 0: 0.002, 1: 0.25, 2: 0.15, 3: 0.12 }, [340, 340])
  .m('fenvAmt', K.amp, { 0: 36 }, [500, 340])
  .m('vcf', K.filter, { 0: 52, 1: 0.45, 4: 1 }, [660, 100])
  .m('aenv', K.env, { 0: 0.002, 1: 0.4, 2: 0.8, 3: 0.08, 4: 0.5 }, [660, 340])
  .m('vca', K.amp, {}, [820, 100])
  .m('drive', K.shaper, { 0: 0, 1: 6, 4: 0.8 }, [980, 100])
  .m('out', K.out, { 0: 0.8 }, [1140, 100])
  .c('keys', 0, 'glide', 0).c('glide', 0, 'saw', 0).c('glide', 0, 'sub', 0)
  .c('saw', 0, 'mix', 0).c('sub', 0, 'mix', 1).c('mix', 0, 'vcf', 0)
  .c('keys', 1, 'fenv', 0).c('keys', 1, 'aenv', 0).c('keys', 2, 'aenv', 1)
  .c('fenv', 0, 'fenvAmt', 0).c('fenvAmt', 0, 'vcf', 1).c('keys', 0, 'vcf', 1, 0.5)
  .c('vcf', 0, 'vca', 0).c('aenv', 0, 'vca', 1).c('vca', 0, 'drive', 0).c('drive', 0, 'out', 0)
  .mac('Cutoff', 0.35, ['vcf', 0, 30, 100])
  .mac('Resonance', 0.45, ['vcf', 1, 0, 0.95])
  .mac('Env Amount', 0.5, ['fenvAmt', 0, 0, 64])
  .mac('Glide', 0.2, ['glide', 0, 1, 400, 'exp'], ['glide', 1, 1, 400, 'exp'])
  .mac('Drive', 0.25, ['drive', 1, 0, 24])
  .build('ens-mono-bass', 'Mono Bass', 'instrument', 1, 'Two oscillators an octave apart with glide, a 24 dB filter with its own envelope, and drive.', '#F97316', ['bass', 'mono', 'analog']);

/** Detuned saws per voice, a slow LFO on the filter, panned voices into delay and reverb. */
const polyPad = new B()
  .m('keys', K.noteIn, {}, [20, 160])
  .m('osc1', K.osc, { 0: 0, 2: -7, 4: 0.5 }, [200, 40])
  .m('osc2', K.osc, { 0: 0, 2: 7, 4: 0.5 }, [200, 200])
  .m('osc3', K.osc, { 0: 1, 1: 12, 3: 0.3, 4: 0.18 }, [200, 360])
  .m('mix', K.mixer, {}, [380, 160])
  .m('lfo', K.lfo, { 0: 0.15 }, [380, 360])
  .m('vcf', K.filter, { 0: 80, 1: 0.25 }, [560, 160])
  .m('env', K.env, { 0: 0.8, 1: 1.5, 2: 0.8, 3: 2.2 }, [560, 360])
  .m('vca', K.amp, { 0: 0.7 }, [740, 160])
  .m('spread', K.noise, { 0: 0 }, [740, 360])
  .m('pan', K.pan, {}, [900, 160])
  .m('echo', K.delay, { 1: 0.75, 2: 0.35, 3: 0.2, 4: 1, 5: 96 }, [1060, 160])
  .m('hall', K.reverb, { 0: 0.85, 1: 4.5, 2: 0.45, 3: 25, 4: 0.35 }, [1220, 160])
  .m('out', K.out, { 0: 0.7 }, [1380, 160])
  .c('keys', 0, 'osc1', 0).c('keys', 0, 'osc2', 0).c('keys', 0, 'osc3', 0)
  .c('osc1', 0, 'mix', 0).c('osc2', 0, 'mix', 1).c('osc3', 0, 'mix', 2)
  .c('mix', 0, 'vcf', 0).c('lfo', 0, 'vcf', 1, 10).c('keys', 0, 'vcf', 1, 0.3)
  .c('keys', 1, 'env', 0).c('vcf', 0, 'vca', 0).c('env', 0, 'vca', 1)
  .c('vca', 0, 'pan', 0).c('keys', 2, 'pan', 1, 0.6).c('keys', 0, 'pan', 1, -0.012)
  .st('pan', 'echo').st('echo', 'hall').st('hall', 'out')
  .mac('Brightness', 0.55, ['vcf', 0, 55, 115])
  .mac('Motion', 0.4, ['lfo', 0, 0.03, 2, 'exp'])
  .mac('Attack', 0.35, ['env', 0, 0.01, 4, 'exp'])
  .mac('Release', 0.5, ['env', 3, 0.2, 8, 'exp'])
  .mac('Space', 0.45, ['hall', 4, 0, 0.8], ['echo', 3, 0, 0.45])
  .build('ens-poly-pad', 'Glass Pad', 'instrument', 8, 'Detuned saws per voice, a slow filter drift, voices spread across the stereo field into echo and hall.', '#38BDF8', ['pad', 'poly', 'ambient']);

/** Two-operator FM: a modulator with its own decay into a carrier. Bells, keys, mallets. */
const fmBells = new B()
  .m('keys', K.noteIn, {}, [20, 160])
  .m('modEnv', K.env, { 0: 0.001, 1: 0.9, 2: 0.1, 3: 0.8, 4: 0.6 }, [200, 300])
  .m('mod', K.fmOp, { 0: 3.5, 2: 0.15 }, [200, 60])
  .m('car', K.fmOp, { 0: 1 }, [420, 60])
  .m('env', K.env, { 0: 0.001, 1: 2.5, 2: 0, 3: 1.6, 4: 0.5 }, [420, 300])
  .m('vca', K.amp, { 0: 0.6 }, [620, 60])
  .m('pan', K.pan, {}, [800, 60])
  .m('room', K.reverb, { 0: 0.6, 1: 2.8, 2: 0.3, 4: 0.28 }, [980, 60])
  .m('out', K.out, { 0: 0.8 }, [1160, 60])
  .c('keys', 0, 'mod', 0).c('keys', 0, 'car', 0)
  .c('keys', 1, 'modEnv', 0).c('keys', 2, 'modEnv', 1).c('modEnv', 0, 'mod', 2)
  .c('mod', 0, 'car', 1, 0.6)
  .c('keys', 1, 'env', 0).c('keys', 2, 'env', 1)
  .c('car', 0, 'vca', 0).c('env', 0, 'vca', 1)
  .c('vca', 0, 'pan', 0).c('keys', 0, 'pan', 1, 0.015)
  .st('pan', 'room').st('room', 'out')
  .mac('Index', 0.45, ['mod', 3, 0, 2])
  .mac('Ratio', 0.4, ['mod', 0, 1, 7, 'step'])
  .mac('Decay', 0.5, ['env', 1, 0.3, 8, 'exp'], ['modEnv', 1, 0.1, 3, 'exp'])
  .mac('Feedback', 0.15, ['mod', 2, 0, 0.9])
  .mac('Space', 0.35, ['room', 4, 0, 0.7])
  .build('ens-fm-bells', 'FM Bells', 'instrument', 8, 'Two-operator FM with a decaying modulator: bells, glass, mallets and digital keys.', '#E5E7EB', ['keys', 'fm', 'bell']);

/** Hold a key: a 16-step pattern runs from it, transposed — a chord runs one pattern per note. */
const stepArp = new B()
  .m('keys', K.noteIn, {}, [20, 160])
  .m('xpose', K.math, { 0: 0, 2: -60 }, [200, 60])
  .m('seq', K.stepSeq, {
    0: 0.25, 1: 16, 2: 0.45, 3: 60,
    6: 0, 7: 12, 8: 7, 9: 3, 10: 0, 11: 12, 12: 10, 13: 7, 14: 0, 15: 15, 16: 12, 17: 7, 18: 3, 19: 5, 20: 7, 21: 10,
    22: 1, 23: 0.6, 24: 0.8, 25: 0.6, 26: 1, 27: 0, 28: 0.8, 29: 0.6, 30: 1, 31: 0.6, 32: 0.8, 33: 0, 34: 1, 35: 0.6, 36: 0.8, 37: 0.7,
  }, [380, 60])
  .m('hold', K.math, { 0: 2 }, [560, 220])
  .m('osc', K.osc, { 0: 1, 3: 0.35 }, [560, 60])
  .m('env', K.env, { 0: 0.001, 1: 0.18, 2: 0.0, 3: 0.12 }, [740, 220])
  .m('vcf', K.filter, { 0: 62, 1: 0.55 }, [740, 60])
  .m('vca', K.amp, { 0: 0.45 }, [920, 60]) // voices run phase-locked patterns: a held chord stacks coherently
  .m('echo', K.delay, { 1: 0.75, 2: 0.45, 3: 0.3, 4: 1, 5: 100 }, [1100, 60])
  .m('out', K.out, { 0: 0.6 }, [1280, 60])
  .c('keys', 0, 'xpose', 0).c('xpose', 0, 'seq', 2)
  .c('seq', 1, 'hold', 0).c('keys', 1, 'hold', 1)
  .c('seq', 0, 'osc', 0).c('hold', 0, 'env', 0).c('seq', 2, 'env', 1)
  .c('osc', 0, 'vcf', 0).c('env', 0, 'vcf', 1, 40)
  .c('vcf', 0, 'vca', 0).c('env', 0, 'vca', 1)
  .c('vca', 0, 'echo', 0).st('echo', 'out')
  .mac('Cutoff', 0.4, ['vcf', 0, 40, 100])
  .mac('Decay', 0.35, ['env', 1, 0.04, 0.8, 'exp'])
  .mac('Gate', 0.45, ['seq', 2, 0.05, 1])
  .mac('Swing', 0, ['seq', 4, 0, 0.5])
  .mac('Echo', 0.4, ['echo', 3, 0, 0.6])
  .build('ens-step-arp', 'Step Arp', 'instrument', 4, 'Hold a key and a 16-step pattern runs from it on the song clock; hold a chord and each note runs its own.', '#A3E635', ['sequence', 'arp', 'pluck']);

/** Triangle into a wavefolder whose depth follows an envelope; vibrato on the mod wheel. */
const foldLead = new B()
  .m('keys', K.noteIn, {}, [20, 160])
  .m('vib', K.lfo, { 0: 5.5 }, [200, 300])
  .m('vibAmt', K.math, { 0: 2, 1: 0.6 }, [380, 300])
  .m('glide', K.slew, { 0: 25, 1: 25 }, [200, 60])
  .m('osc', K.osc, { 0: 2 }, [380, 60])
  .m('foldEnv', K.env, { 0: 0.01, 1: 0.6, 2: 0.4, 3: 0.4 }, [560, 300])
  .m('fold', K.shaper, { 0: 1, 1: 8 }, [560, 60])
  .m('vcf', K.filter, { 0: 96, 1: 0.15 }, [740, 60])
  .m('env', K.env, { 0: 0.005, 1: 0.3, 2: 0.85, 3: 0.35, 4: 0.4 }, [740, 300])
  .m('vca', K.amp, { 0: 0.7 }, [920, 60])
  .m('echo', K.delay, { 1: 0.375, 2: 0.3, 3: 0.22, 4: 1, 5: 105 }, [1100, 60])
  .m('out', K.out, { 0: 0.7 }, [1280, 60])
  .c('keys', 0, 'glide', 0).c('glide', 0, 'osc', 0)
  .c('vib', 0, 'vibAmt', 0).c('keys', 3, 'vibAmt', 1).c('vibAmt', 0, 'osc', 1)
  .c('osc', 0, 'fold', 0).c('keys', 1, 'foldEnv', 0).c('foldEnv', 0, 'fold', 1, 14)
  .c('fold', 0, 'vcf', 0).c('keys', 1, 'env', 0).c('keys', 2, 'env', 1)
  .c('vcf', 0, 'vca', 0).c('env', 0, 'vca', 1).c('vca', 0, 'echo', 0).st('echo', 'out')
  .mac('Fold', 0.4, ['fold', 1, 0, 24])
  .mac('Color', 0.6, ['vcf', 0, 60, 125])
  .mac('Vibrato', 0.5, ['vibAmt', 1, 0, 1.2])
  .mac('Release', 0.3, ['env', 3, 0.05, 3, 'exp'])
  .mac('Echo', 0.35, ['echo', 3, 0, 0.6])
  .build('ens-fold-lead', 'Fold Lead', 'instrument', 6, 'A triangle through a wavefolder that opens with each note; vibrato on the mod wheel; a dotted echo.', '#F472B6', ['lead', 'wavefold', 'west-coast']);

// ── effects ──────────────────────────────────────────────────────────────────

/** A dark, wobbling tape echo: the delay time drifts, the repeats saturate and lose their top. */
const tapeEcho = new B()
  .m('in', K.audioIn, {}, [20, 120])
  .m('wow', K.lfo, { 0: 0.6 }, [200, 280])
  .m('flutter', K.lfo, { 0: 7.5, 1: 1 }, [380, 280])
  .m('wf', K.mixer, { 0: 2, 1: 0.35 }, [560, 280])
  .m('echo', K.delay, { 0: 380, 2: 0.55, 3: 1, 5: 82 }, [380, 120])
  .m('sat', K.shaper, { 0: 0, 1: 4, 4: 0.85 }, [560, 60])
  .m('satR', K.shaper, { 0: 0, 1: 4, 4: 0.85 }, [560, 160])
  .m('blend', K.mixer, {}, [740, 60])
  .m('blendR', K.mixer, {}, [740, 160])
  .m('out', K.out, { 0: 1 }, [920, 120])
  .c('in', 0, 'echo', 0).c('in', 1, 'echo', 1)
  .c('wow', 0, 'wf', 0).c('flutter', 0, 'wf', 1).c('wf', 0, 'echo', 2)
  .c('echo', 0, 'sat', 0).c('echo', 1, 'satR', 0)
  .c('in', 0, 'blend', 0).c('sat', 0, 'blend', 1).c('in', 1, 'blendR', 0).c('satR', 0, 'blendR', 1)
  .c('blend', 0, 'out', 0).c('blendR', 0, 'out', 1)
  .mac('Time', 0.35, ['echo', 0, 60, 1200, 'exp'])
  .mac('Feedback', 0.55, ['echo', 2, 0, 0.92])
  .mac('Wow', 0.4, ['wf', 0, 0, 6])
  .mac('Tone', 0.45, ['echo', 5, 70, 125])
  .mac('Echo Level', 0.5, ['blend', 1, 0, 1], ['blendR', 1, 0, 1])
  .build('ens-tape-echo', 'Tape Echo', 'fx', 1, 'A worn tape loop: drifting time, saturated repeats that darken as they fade.', '#E59A38', ['delay', 'tape', 'lofi']);

/** The input's own loudness sweeps a resonant band-pass: an envelope-following wah. */
const autoWah = new B()
  .m('in', K.audioIn, {}, [20, 120])
  .m('sum', K.mixer, { 0: 0.5, 1: 0.5 }, [200, 280])
  .m('follow', K.follower, { 0: 3, 1: 140, 2: 4 }, [380, 280])
  .m('wahL', K.filter, { 0: 58, 1: 0.8, 2: 1, 3: 0.2 }, [560, 60])
  .m('wahR', K.filter, { 0: 58, 1: 0.8, 2: 1, 3: 0.2 }, [560, 180])
  .m('out', K.out, { 0: 1.4 }, [740, 120])
  .c('in', 0, 'sum', 0).c('in', 1, 'sum', 1).c('sum', 0, 'follow', 0)
  .c('in', 0, 'wahL', 0).c('in', 1, 'wahR', 0)
  .c('follow', 0, 'wahL', 1, 40).c('follow', 0, 'wahR', 1, 40)
  .c('wahL', 0, 'out', 0).c('wahR', 0, 'out', 1)
  .mac('Sensitivity', 0.45, ['follow', 2, 0.5, 14, 'exp'])
  .mac('Range', 0.35, ['wahL', 0, 40, 80], ['wahR', 0, 40, 80])
  .mac('Resonance', 0.75, ['wahL', 1, 0.3, 0.97], ['wahR', 1, 0.3, 0.97])
  .mac('Speed', 0.4, ['follow', 1, 30, 600, 'exp'])
  .build('ens-auto-wah', 'Auto-Wah', 'fx', 1, 'An envelope follower opens a resonant band-pass as you play harder — funk guitar, clav, bass.', '#EAB308', ['filter', 'wah', 'funk']);

/** Tempo-locked ducking without a kick: a synced ramp shapes the gain. */
const pump = new B()
  .m('in', K.audioIn, {}, [20, 120])
  .m('ramp', K.lfo, { 1: 2, 2: 1 }, [200, 280])
  .m('curve', K.shaper, { 0: 0, 1: 6, 4: 1 }, [560, 280])
  .m('depth', K.math, { 0: 0, 1: 0.8, 2: 0.2 }, [740, 280])
  .m('vcaL', K.amp, {}, [560, 60])
  .m('vcaR', K.amp, {}, [560, 160])
  .m('out', K.out, { 0: 1 }, [920, 120])
  .c('ramp', 1, 'curve', 0).c('curve', 0, 'depth', 0)
  .c('in', 0, 'vcaL', 0).c('in', 1, 'vcaR', 0).c('depth', 0, 'vcaL', 1).c('depth', 0, 'vcaR', 1)
  .c('vcaL', 0, 'out', 0).c('vcaR', 0, 'out', 1)
  .mac('Depth', 0.7, ['depth', 1, 0, 1], ['depth', 2, 1, 0])
  .mac('Rate', 0.5, ['ramp', 2, 0.25, 2, 'exp'])
  .mac('Snap', 0.4, ['curve', 1, 0, 18])
  .build('ens-pump', 'Tempo Pump', 'fx', 1, 'Sidechain-style pumping locked to the song tempo, no kick needed: depth, rate and how hard it snaps back.', '#A78BFA', ['dynamics', 'sidechain', 'edm']);

/** A modulated short delay as chorus into a big hall, glued with a gentle compressor. */
const chorusHall = new B()
  .m('in', K.audioIn, {}, [20, 120])
  .m('lfo', K.lfo, { 0: 0.45, 1: 1 }, [200, 280])
  .m('chorus', K.delay, { 0: 14, 2: 0.15, 3: 0.5, 5: 130 }, [200, 120])
  .m('hall', K.reverb, { 0: 0.9, 1: 5, 2: 0.4, 3: 30, 4: 0.45 }, [380, 120])
  .m('glue', K.comp, { 0: -20, 1: 2.5, 2: 20, 3: 250, 4: 3 }, [560, 120])
  .m('out', K.out, { 0: 1 }, [740, 120])
  .st('in', 'chorus').c('lfo', 0, 'chorus', 2, 4)
  .st('chorus', 'hall').st('hall', 'glue').st('glue', 'out')
  .mac('Chorus', 0.45, ['chorus', 3, 0, 0.7])
  .mac('Size', 0.7, ['hall', 0, 0.2, 1])
  .mac('Decay', 0.5, ['hall', 1, 0.6, 12, 'exp'])
  .mac('Damp', 0.4, ['hall', 2, 0, 0.9])
  .mac('Space', 0.45, ['hall', 4, 0, 0.9])
  .build('ens-chorus-hall', 'Chorus Hall', 'fx', 1, 'A slow chorus into a large hall, glued by a gentle compressor — pads, keys, vocals.', '#22D3EE', ['reverb', 'chorus', 'space']);

/** Amp rig defaults in devices.ts order (amp, gain, bass, mid, treble, presence, resonance, sag,
 *  master, cab, mic, micEdge, mic2, micBlend, pedal1On, pedal1, pedal1Drive, pedal2On, pedal2, pedal2Drive). */
export const AMPRIG_DEFAULTS = [4, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.4, 0.7, 3, 0, 0.4, 1, 0, 0, 0, 0.4, 0, 3, 0.4];
const AMPRIG_KIND = EXTERNAL_BASE + 40;

/** Engine wrapper demo: a gate-style compressor, the Pressing amp rig (amp + cab + mics), a room. */
const ampRoom = new B()
  .m('in', K.audioIn, {}, [20, 120])
  .m('tight', K.comp, { 0: -24, 1: 3, 2: 3, 3: 80, 4: 4 }, [200, 120])
  .m('rig', AMPRIG_KIND, Object.fromEntries(AMPRIG_DEFAULTS.map((v, i) => [i, v])), [380, 120], { device: 'amprig', label: 'Amp Rack' })
  .m('room', K.reverb, { 0: 0.3, 1: 0.7, 2: 0.55, 3: 4, 4: 0.18 }, [560, 120])
  .m('out', K.out, { 0: 0.25 }, [740, 120]) // a saturated rig comes out ~+12 dB hot whatever goes in: trim to under full scale
  .st('in', 'tight').st('tight', 'rig').st('rig', 'room').st('room', 'out')
  .mac('Gain', 0.5, ['rig', 1, 0, 1])
  .mac('Tone', 0.5, ['rig', 4, 0.1, 0.9], ['rig', 5, 0.1, 0.9])
  .mac('Amp', 0.6, ['rig', 0, 0, 7, 'step'])
  .mac('Room', 0.3, ['room', 4, 0, 0.6])
  .mac('Master', 0.6, ['rig', 8, 0.2, 1])
  .build('ens-amp-room', 'Amp in a Room', 'fx', 1, 'The Pressing amp rig as a module — compressor, amp, cabinet and mics — in a small room. Shows how whole engines patch in.', '#EF4444', ['amp', 'guitar', 'engine']);

// ── the library (library/*.ts), levels matched by scripts/calibrate-modular-levels.ts ──

export interface EnsembleGroup { label: string; ensembles: readonly Ensemble[] }

function leveled(groups: PresetGroup[]): EnsembleGroup[] {
  return groups.map((g) => ({
    label: g.label,
    ensembles: g.ensembles.map((e) => {
      const gain = LIBRARY_LEVELS[e.id];
      if (gain === undefined) return e;
      return { ...e, modules: e.modules.map((m) => (m.kind === KIND.out ? { ...m, params: [gain, ...m.params.slice(1)] } : m)) };
    }),
  }));
}

export const INSTRUMENT_GROUPS: readonly EnsembleGroup[] = [
  { label: 'Starters', ensembles: [monoBass, polyPad, fmBells, stepArp, foldLead] },
  ...leveled(INSTRUMENT_LIBRARY),
];
/** FX instances store their ensemble as an index into FX_ENSEMBLES: only ever append. */
export const FX_GROUPS: readonly EnsembleGroup[] = [
  { label: 'Starters', ensembles: [tapeEcho, autoWah, pump, chorusHall, ampRoom] },
  ...leveled(FX_LIBRARY),
];
export const INSTRUMENT_ENSEMBLES: readonly Ensemble[] = INSTRUMENT_GROUPS.flatMap((g) => g.ensembles);
export const FX_ENSEMBLES: readonly Ensemble[] = FX_GROUPS.flatMap((g) => g.ensembles);
export const STARTER_ENSEMBLES: readonly Ensemble[] = [...INSTRUMENT_ENSEMBLES, ...FX_ENSEMBLES];

/** An FX instance shows 8 macro knobs (m1..m8). */
export const FX_MACROS = 8;

/** FX instance params that reproduce an ensemble's own macro values (presets, "Use as FX"). */
export function macroParams(e: Ensemble): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < FX_MACROS; i++) out[`m${i + 1}`] = e.macros[i]?.value ?? 0.5;
  return out;
}

export function starterEnsemble(id: string): Ensemble | undefined {
  const e = STARTER_ENSEMBLES.find((x) => x.id === id);
  return e ? (JSON.parse(JSON.stringify(e)) as Ensemble) : undefined;
}

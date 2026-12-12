// Chora Modular — the module catalog the canvas and the compiler read (docs/chora-modular-spec.md).
//
// Mirrors rust/plajah-modular/src/kinds.rs: same kind numbers, ports, parameter order and
// defaults. Both sides check themselves against rust/plajah-modular/catalog.sig
// (`catalogSignature()` here, `kinds::signature()` there), so a change to one without the other
// fails a test instead of mis-wiring a patch.

export type Voicing = 'auto' | 'mono' | 'source';
export type ModuleCategory = 'io' | 'source' | 'filter' | 'modulation' | 'sequencer' | 'math' | 'effect' | 'engine';
/** What a port carries — the canvas colours cables by it. */
export type SignalKind = 'audio' | 'pitch' | 'gate' | 'cv';

export interface PortSpec {
  key: string;
  label: string;
  signal: SignalKind;
  /** Unconnected value, or `{ norm: i }`: follows input i until patched (R normalled to L). */
  def?: number | { norm: number };
}

export interface ParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
  step?: number;
  unit?: string;
  curve?: 'lin' | 'exp';
  options?: string[];
}

export interface ModuleKindSpec {
  kind: number;
  name: string;
  label: string;
  blurb: string;
  category: ModuleCategory;
  voicing: Voicing;
  ins: PortSpec[];
  outs: PortSpec[];
  params: ParamSpec[];
}

/** Kinds ≥ this are engine wrappers a host supplies (Pressing devices: 200 + Pressing kind). */
export const EXTERNAL_BASE = 200;

const a = (key: string, label: string, def: PortSpec['def'] = 0): PortSpec => ({ key, label, signal: 'audio', def });
const pi = (key: string, label: string, def: PortSpec['def'] = 0): PortSpec => ({ key, label, signal: 'pitch', def });
const g = (key: string, label: string, def: PortSpec['def'] = 0): PortSpec => ({ key, label, signal: 'gate', def });
const cv = (key: string, label: string, def: PortSpec['def'] = 0): PortSpec => ({ key, label, signal: 'cv', def });
const p = (key: string, label: string, min: number, max: number, def: number, extra: Partial<ParamSpec> = {}): ParamSpec => ({ key, label, min, max, default: def, ...extra });
const choice = (key: string, label: string, options: string[], def = 0): ParamSpec => ({ key, label, min: 0, max: options.length - 1, default: def, step: 1, options });

const seqParams: ParamSpec[] = [
  p('rate', 'Step', 1 / 16, 2, 0.25, { unit: 'beats' }),
  p('length', 'Length', 1, 16, 16, { step: 1 }),
  p('gateLen', 'Gate', 0.01, 1, 0.5),
  p('root', 'Root', 24, 96, 48, { step: 1, unit: 'st' }),
  p('swing', 'Swing', 0, 0.75, 0),
  choice('clockMode', 'Clock', ['Transport', 'Clock in']),
  ...Array.from({ length: 16 }, (_, i) => p(`n${i}`, `Note ${i + 1}`, -24, 24, 0, { step: 1, unit: 'st' })),
  ...Array.from({ length: 16 }, (_, i) => p(`g${i}`, `Gate ${i + 1}`, 0, 1, 1)),
];

export const MODULE_KINDS: ModuleKindSpec[] = [
  { kind: 0, name: 'out', label: 'Out', blurb: 'Where the ensemble leaves: stereo to the track. Voices are summed here.', category: 'io', voicing: 'mono',
    ins: [a('l', 'L'), a('r', 'R', { norm: 0 })], outs: [], params: [p('gain', 'Level', 0, 2, 0.8)] },
  { kind: 1, name: 'noteIn', label: 'Note In', blurb: 'The keys: pitch, gate, velocity and the mod wheel, one copy per voice.', category: 'io', voicing: 'source',
    ins: [], outs: [pi('pitch', 'Pitch'), g('gate', 'Gate'), cv('velocity', 'Velocity'), cv('mod', 'Mod wheel')], params: [p('bendRange', 'Bend', 0, 24, 2, { step: 1, unit: 'st' })] },
  { kind: 2, name: 'audioIn', label: 'Audio In', blurb: 'The audio an effect processes: the track, the send or the master. Sidechain arrives on Side.', category: 'io', voicing: 'mono',
    ins: [], outs: [a('l', 'L'), a('r', 'R'), a('sideL', 'Side L'), a('sideR', 'Side R')], params: [p('gain', 'Gain', 0, 4, 1)] },
  { kind: 3, name: 'osc', label: 'Oscillator', blurb: 'Band-limited saw, pulse, triangle and sine, with pitch and phase modulation.', category: 'source', voicing: 'auto',
    ins: [pi('pitch', 'Pitch', 60), cv('pitchMod', 'Pitch mod'), a('pm', 'Phase mod'), cv('pwMod', 'Width mod')], outs: [a('out', 'Out')],
    params: [choice('wave', 'Wave', ['Saw', 'Pulse', 'Triangle', 'Sine']), p('tune', 'Tune', -48, 48, 0, { step: 1, unit: 'st' }), p('fine', 'Fine', -100, 100, 0, { unit: 'ct' }), p('pw', 'Width', 0.02, 0.98, 0.5), p('level', 'Level', 0, 1, 1)] },
  { kind: 4, name: 'fmOp', label: 'FM Operator', blurb: 'A sine operator: frequency ratio, self-feedback and a phase-mod input. Chain them for FM.', category: 'source', voicing: 'auto',
    ins: [pi('pitch', 'Pitch', 60), a('pm', 'Phase mod'), cv('amp', 'Amp', 1)], outs: [a('out', 'Out')],
    params: [p('ratio', 'Ratio', 0.125, 16, 1, { curve: 'exp' }), p('detune', 'Detune', -100, 100, 0, { unit: 'ct' }), p('feedback', 'Feedback', 0, 1, 0), p('level', 'Level', 0, 1, 1)] },
  { kind: 5, name: 'noise', label: 'Noise', blurb: 'White and pink noise.', category: 'source', voicing: 'auto',
    ins: [], outs: [a('white', 'White'), a('pink', 'Pink')], params: [p('level', 'Level', 0, 1, 1)] },
  { kind: 6, name: 'filter', label: 'Filter', blurb: 'Zero-delay state-variable filter: low, band, high or notch, 12 or 24 dB, with drive.', category: 'filter', voicing: 'auto',
    ins: [a('in', 'In'), cv('cutMod', 'Cutoff mod'), cv('resMod', 'Res mod')], outs: [a('out', 'Out'), a('lp', 'LP'), a('bp', 'BP'), a('hp', 'HP')],
    params: [p('cutoff', 'Cutoff', 0, 135, 84, { unit: 'st' }), p('res', 'Resonance', 0, 1, 0.2), choice('mode', 'Mode', ['Low', 'Band', 'High', 'Notch']), p('drive', 'Drive', 0, 1, 0), choice('slope', 'Slope', ['12 dB', '24 dB'])] },
  { kind: 7, name: 'env', label: 'Envelope', blurb: 'ADSR: attack, decay, sustain, release, with velocity.', category: 'modulation', voicing: 'auto',
    ins: [g('gate', 'Gate'), cv('velocity', 'Velocity', 1)], outs: [cv('env', 'Env')],
    params: [p('attack', 'Attack', 0.0005, 10, 0.005, { unit: 's', curve: 'exp' }), p('decay', 'Decay', 0.001, 20, 0.3, { unit: 's', curve: 'exp' }), p('sustain', 'Sustain', 0, 1, 0.7), p('release', 'Release', 0.001, 20, 0.4, { unit: 's', curve: 'exp' }), p('velAmt', 'Velocity', 0, 1, 0)] },
  { kind: 8, name: 'lfo', label: 'LFO', blurb: 'Sine, triangle, saw, square or sample & hold; free or locked to the song.', category: 'modulation', voicing: 'auto',
    ins: [cv('rateMod', 'Rate mod'), g('reset', 'Reset')], outs: [cv('out', '±'), cv('uni', '0..1')],
    params: [p('rate', 'Rate', 0.01, 50, 2, { unit: 'Hz', curve: 'exp' }), choice('shape', 'Shape', ['Sine', 'Triangle', 'Saw', 'Square', 'S&H']), p('sync', 'Sync', 0, 16, 0, { unit: 'beats' }), p('phase', 'Phase', 0, 1, 0)] },
  { kind: 9, name: 'amp', label: 'Amp', blurb: 'A VCA: In × CV × Level.', category: 'math', voicing: 'auto',
    ins: [a('in', 'In'), cv('cv', 'CV', 1)], outs: [a('out', 'Out')], params: [p('level', 'Level', 0, 2, 1)] },
  { kind: 10, name: 'mixer', label: 'Mixer', blurb: 'Four inputs, four levels, one master.', category: 'math', voicing: 'auto',
    ins: [a('a', 'A'), a('b', 'B'), a('c', 'C'), a('d', 'D')], outs: [a('out', 'Out')],
    params: [p('ga', 'A', 0, 2, 1), p('gb', 'B', 0, 2, 1), p('gc', 'C', 0, 2, 1), p('gd', 'D', 0, 2, 1), p('master', 'Master', 0, 2, 1)] },
  { kind: 11, name: 'math', label: 'Math', blurb: 'A op B, then × scale + offset: add, subtract, multiply, min, max, compare, abs, round to a semitone, sample & hold.', category: 'math', voicing: 'auto',
    ins: [cv('a', 'A'), cv('b', 'B')], outs: [cv('out', 'Out')],
    params: [choice('op', 'Op', ['A+B', 'A−B', 'A×B', 'Min', 'Max', 'A>B', '|A|', 'Round', 'S&H']), p('scale', 'Scale', -100, 100, 1), p('offset', 'Offset', -100, 100, 0)] },
  { kind: 12, name: 'const', label: 'Value', blurb: 'A constant — bind it to a macro to send a knob anywhere.', category: 'math', voicing: 'auto',
    ins: [], outs: [cv('out', 'Out')], params: [p('value', 'Value', -100, 100, 0)] },
  { kind: 13, name: 'stepSeq', label: 'Step Sequencer', blurb: '16 steps of notes and gates, on the song clock or a clock input, with swing.', category: 'sequencer', voicing: 'auto',
    ins: [g('clock', 'Clock'), g('reset', 'Reset'), cv('transpose', 'Transpose')], outs: [pi('pitch', 'Pitch'), g('gate', 'Gate'), cv('velocity', 'Velocity')], params: seqParams },
  { kind: 14, name: 'shaper', label: 'Shaper', blurb: 'Waveshaping: soft clip, wavefold, hard clip, bit crush, rectify.', category: 'effect', voicing: 'auto',
    ins: [a('in', 'In'), cv('driveMod', 'Drive mod')], outs: [a('out', 'Out')],
    params: [choice('type', 'Type', ['Soft', 'Fold', 'Clip', 'Crush', 'Rectify']), p('drive', 'Drive', 0, 48, 0, { unit: 'dB' }), p('bits', 'Bits', 1, 16, 8, { step: 1 }), p('mix', 'Mix', 0, 1, 1), p('level', 'Level', 0, 2, 1)] },
  { kind: 15, name: 'delay', label: 'Delay', blurb: 'Stereo delay up to 2.5 s, synced or free, ping-pong, darkening feedback; modulate the time for chorus.', category: 'effect', voicing: 'mono',
    ins: [a('l', 'L'), a('r', 'R', { norm: 0 }), cv('timeMod', 'Time mod'), cv('fbMod', 'Feedback mod')], outs: [a('l', 'L'), a('r', 'R')],
    params: [p('time', 'Time', 1, 2500, 350, { unit: 'ms', curve: 'exp' }), p('sync', 'Sync', 0, 4, 0, { unit: 'beats' }), p('feedback', 'Feedback', 0, 0.98, 0.35), p('mix', 'Mix', 0, 1, 0.35), choice('pingpong', 'Ping-pong', ['Off', 'On']), p('tone', 'Tone', 20, 135, 120, { unit: 'st' })] },
  { kind: 16, name: 'reverb', label: 'Reverb', blurb: 'An eight-line feedback delay network with pre-delay and damping.', category: 'effect', voicing: 'mono',
    ins: [a('l', 'L'), a('r', 'R', { norm: 0 })], outs: [a('l', 'L'), a('r', 'R')],
    params: [p('size', 'Size', 0.05, 1, 0.6), p('decay', 'Decay', 0.1, 30, 2.5, { unit: 's', curve: 'exp' }), p('damp', 'Damp', 0, 0.99, 0.5), p('predelay', 'Pre-delay', 0, 240, 10, { unit: 'ms' }), p('mix', 'Mix', 0, 1, 0.3), p('width', 'Width', 0, 1, 1)] },
  { kind: 17, name: 'comp', label: 'Compressor', blurb: 'Stereo compressor with a key input for sidechain, and a Duck output to modulate anything else.', category: 'effect', voicing: 'mono',
    ins: [a('l', 'L'), a('r', 'R', { norm: 0 }), a('key', 'Key')], outs: [a('l', 'L'), a('r', 'R'), cv('duck', 'Duck')],
    params: [p('threshold', 'Threshold', -60, 0, -18, { unit: 'dB' }), p('ratio', 'Ratio', 1, 20, 4), p('attack', 'Attack', 0.1, 200, 10, { unit: 'ms', curve: 'exp' }), p('release', 'Release', 5, 2000, 120, { unit: 'ms', curve: 'exp' }), p('makeup', 'Makeup', 0, 24, 0, { unit: 'dB' }), p('mix', 'Mix', 0, 1, 1)] },
  { kind: 18, name: 'follower', label: 'Follower', blurb: 'Envelope follower: how loud the input is, as a control signal.', category: 'modulation', voicing: 'auto',
    ins: [a('in', 'In')], outs: [cv('env', 'Env')],
    params: [p('attack', 'Attack', 0.1, 200, 5, { unit: 'ms', curve: 'exp' }), p('release', 'Release', 5, 2000, 150, { unit: 'ms', curve: 'exp' }), p('gain', 'Gain', 0, 20, 1)] },
  { kind: 19, name: 'slew', label: 'Slew', blurb: 'Smooths a signal: glide, lag, portamento.', category: 'modulation', voicing: 'auto',
    ins: [cv('in', 'In')], outs: [cv('out', 'Out')], params: [p('rise', 'Rise', 0.1, 2000, 50, { unit: 'ms', curve: 'exp' }), p('fall', 'Fall', 0.1, 2000, 50, { unit: 'ms', curve: 'exp' })] },
  { kind: 20, name: 'pan', label: 'Pan', blurb: 'Mono to stereo, equal power.', category: 'math', voicing: 'auto',
    ins: [a('in', 'In'), cv('panMod', 'Pan mod')], outs: [a('l', 'L'), a('r', 'R')], params: [p('pan', 'Pan', -1, 1, 0), p('level', 'Level', 0, 2, 1)] },
];

const BY_KIND = new Map(MODULE_KINDS.map((k) => [k.kind, k]));
const BY_NAME = new Map(MODULE_KINDS.map((k) => [k.name, k]));

export function kindSpec(kind: number): ModuleKindSpec | undefined { return BY_KIND.get(kind); }
export function kindByName(name: string): ModuleKindSpec | undefined { return BY_NAME.get(name); }
export const KIND = Object.fromEntries(MODULE_KINDS.map((k) => [k.name, k.kind])) as Record<string, number>;

// ── engine wrappers (kinds ≥ 200) ────────────────────────────────────────────
// A host registers what it can wrap. The FX host registers every Pressing device (stereo in,
// stereo out, the device's own knobs); plajah-fx's PressingModules builds them on the Rust side.

export interface ExternalSpec extends ModuleKindSpec { device: string }
const EXTERNAL = new Map<number, ExternalSpec>();

export function registerExternal(spec: ExternalSpec): void { EXTERNAL.set(spec.kind, spec); }
export function externalSpec(kind: number): ExternalSpec | undefined { return EXTERNAL.get(kind); }
export function externalSpecs(): ExternalSpec[] { return [...EXTERNAL.values()]; }

/** Built-in or registered spec for a kind. */
export function anySpec(kind: number): ModuleKindSpec | undefined { return BY_KIND.get(kind) ?? EXTERNAL.get(kind); }

// ── signature (see catalog.sig) ──────────────────────────────────────────────
export function catalogSignature(): string {
  return MODULE_KINDS.map((k) => {
    const ins = k.ins.map((port) => typeof port.def === 'object' ? `${port.key}=>${port.def.norm}` : `${port.key}=${port.def ?? 0}`);
    const params = k.params.map((x) => `${x.key}=${x.default}`);
    return `${k.kind} ${k.name} ${k.voicing} [${ins.join(',')}] [${k.outs.map((o) => o.key).join(',')}] [${params.join(',')}]\n`;
  }).join('');
}

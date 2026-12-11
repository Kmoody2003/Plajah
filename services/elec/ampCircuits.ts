// FULGUR amp models as circuits. Each amp is a chain of stages; each stage is a real schematic
// (named nets, real part values) that the Electronics Lab simulates and that the guitar engine
// compiles to real-time DSP (scripts/audio/genFulgurCircuits.ts → rust/plajah-audio/src/fulgur_circuits.rs).
// Stage boundaries sit at tube plates, and the next stage is driven through the plate's own output
// impedance, so grid current loading the coupling capacitor (blocking) still happens across the cut.
//
// The voicings are original and generic: each follows a classic circuit family (American clean, British
// stack, British chime, modern high gain, tweed) with textbook values, and carries no maker's name.

import { type CPart, type Circuit } from './circuit';
import { compByKind, compDefaults } from './components';
import { DESIGNS } from './designs';

export type Taper = 'lin' | 'log' | 'rlog';
/** A front-panel control bound to a potentiometer's wiper (knob 0..1 → wiper position via the taper). */
export interface KnobDef { name: string; ref: string; taper: Taper; invert?: boolean; default: number }
export interface StageDef {
  id: string; title: string; circuit: Circuit;
  /** The signal source part that carries the stage's audio input (its Rout is the drive impedance). */
  input: string;
  /** Output: voltage of net `pos` (minus `neg`), ×scale. */
  output: { pos: string; neg?: string; scale?: number };
  knobs: KnobDef[];
  /** Oversampling the engine runs this stage at. */
  os: 1 | 2 | 4;
  /** Typical input level for golden tests (volts peak). */
  testLevel: number;
  /** Real-time engine keeps the triodes' pF inter-electrode capacitances (default yes). The phase inverters drop them:
   *  far above audio, they only form an ultrasonic loop with the feedback network. */
  parasitics?: boolean;
}
export interface AmpDef { id: string; name: string; about: string; stages: StageDef[] }

export const taper = (t: Taper, k: number) => { const x = Math.min(1, Math.max(0, k)); return t === 'lin' ? x : t === 'log' ? (Math.pow(81, x) - 1) / 80 : 1 - (Math.pow(81, 1 - x) - 1) / 80; };

/** Netlist circuit builder: parts joined by net name ('gnd' is ground). */
export class Net {
  parts: CPart[] = []; nets: Record<string, Record<string, string>> = {};
  constructor(public name: string) {}
  add(kind: string, ref: string, pins: Record<string, string>, params: Record<string, number | string> = {}) {
    const def = compByKind(kind); if (!def) throw new Error(`unknown part ${kind}`);
    this.parts.push({ id: ref, kind, ref, x: 0, y: 0, rot: 0, params: { ...compDefaults(def), ...params } }); this.nets[ref] = pins; return this;
  }
  R(ref: string, a: string, b: string, R: number | string) { return this.add('resistor', ref, { 1: a, 2: b }, { R: String(R) }); }
  C(ref: string, a: string, b: string, C: number | string) { return this.add('capacitor', ref, { 1: a, 2: b }, { C: String(C) }); }
  E(ref: string, plus: string, minus: string, C: number | string) { return this.add('electrolytic', ref, { '+': plus, '-': minus }, { C: String(C), V: '500' }); }
  pot(ref: string, a: string, w: string, b: string, R: number | string, pos = 0.5) { return this.add('potentiometer', ref, { 1: a, W: w, 2: b }, { R: String(R), pos }); }
  supply(ref: string, net: string, V: number) { return this.add('dcsupply', ref, { '+': V >= 0 ? net : 'gnd', '-': V >= 0 ? 'gnd' : net }, { V: Math.abs(V) }); }
  src(ref: string, net: string, Rout: number, Vpk = 0.1, f = 220) { return this.add('signal', ref, { '+': net, '-': 'gnd' }, { Vpk: String(Vpk), f: String(f), Rout }); }
  triode(ref: string, P: string, G: string, K: string, tube = '12AX7') { return this.add('triode', ref, { P, G, K }, { tube }); }
  done(): Circuit { return { name: this.name, parts: this.parts, wires: [], nets: this.nets }; }
}

/** Plate output impedance of a common-cathode stage ≈ Rp ‖ ra (ra ≈ 62k for a 12AX7, 15k 12AT7, 7.7k 12AU7). */
const plateZ = (rp: number, tube = '12AX7') => { const ra = tube === '12AT7' ? 15e3 : tube === '12AU7' ? 7.7e3 : 62e3; return 1 / (1 / rp + 1 / ra); };

interface GainOpts { tube?: string; rp: number; rk: number; ck?: number; bplus: number; srcZ: number; cc?: number; leak?: number; stopper?: number; vol?: { R: number; bright?: number; name: string; def: number }; testLevel: number }
/** Common-cathode triode stage: [coupling cap → grid leak | volume] → grid stopper → triode; output at the plate. */
function gainStage(id: string, title: string, o: GainOpts): StageDef {
  const n = new Net(title); const knobs: KnobDef[] = [];
  n.src('VIN', 'in', o.srcZ, o.testLevel);
  let x = 'in';
  if (o.cc) { n.C('CC', 'in', 'x', o.cc); x = 'x'; }
  if (o.vol) {
    n.pot('RV', x, 'w', 'gnd', o.vol.R, 1 - taper('log', o.vol.def)); knobs.push({ name: o.vol.name, ref: 'RV', taper: 'log', invert: true, default: o.vol.def });
    if (o.vol.bright) n.C('CB', x, 'w', o.vol.bright); x = 'w';
  } else if (o.leak) n.R('RL', x, 'gnd', o.leak);
  n.R('RG', x, 'g', o.stopper ?? 1000);
  n.triode('V', 'p', 'g', 'k', o.tube ?? '12AX7').R('RK', 'k', 'gnd', o.rk);
  if (o.ck) n.E('CK', 'k', 'gnd', o.ck);
  n.R('RP', 'b', 'p', o.rp).supply('JB', 'b', o.bplus);
  return { id, title, circuit: n.done(), input: 'VIN', output: { pos: 'p' }, knobs, os: 4, testLevel: o.testLevel };
}

/** Cathode follower driving the passive tone stack (treble/bass/middle), loaded by the next grid. */
function cfToneStack(id: string, title: string, o: { vol?: { R: number; def: number }; cf?: boolean; pre?: GainOpts; srcZ: number; bplus: number; slope: number; ct: number; cb: number; cm: number; rt: number; rb: number; rm: number; load: number; testLevel: number }): StageDef {
  const n = new Net(title); const knobs: KnobDef[] = [];
  n.src('VIN', 'in', o.srcZ, o.testLevel);
  let drive = 'in';
  if (o.pre) {
    // a gain stage direct-coupled into the follower (British stack: V2A → V2B)
    let x = 'in';
    if (o.pre.cc) { n.C('CC', 'in', 'x', o.pre.cc); x = 'x'; }
    if (o.pre.vol) { n.pot('RV', x, 'w', 'gnd', o.pre.vol.R, 1 - taper('log', o.pre.vol.def)); knobs.push({ name: o.pre.vol.name, ref: 'RV', taper: 'log', invert: true, default: o.pre.vol.def }); if (o.pre.vol.bright) n.C('CB', x, 'w', o.pre.vol.bright); x = 'w'; }
    else if (o.pre.leak) n.R('RL', x, 'gnd', o.pre.leak);
    n.R('RG', x, 'g1', o.pre.stopper ?? 1000).triode('V1', 'p1', 'g1', 'k1', o.pre.tube ?? '12AX7').R('RK1', 'k1', 'gnd', o.pre.rk);
    if (o.pre.ck) n.E('CK1', 'k1', 'gnd', o.pre.ck);
    n.R('RP1', 'b', 'p1', o.pre.rp); drive = 'p1';
  }
  // cathode follower (or, cf: false, the stack hangs straight off the previous plate: the source is that plate's Thevenin)
  let top = drive;
  if (o.cf !== false) { n.R('RGF', drive, 'gf', 1000).triode('VF', 'b', 'gf', 'kf').R('RKF', 'kf', 'gnd', 100e3).supply('JB', 'b', o.bplus); top = 'kf'; }
  else if (o.pre) n.supply('JB', 'b', o.bplus);
  // tone stack
  n.C('CT', top, 'tt', o.ct).R('RS', top, 'nn', o.slope)
    .pot('RT', 'tt', 'out', 'tb', o.rt, 1 - taper('log', 0.5)).C('CBS', 'nn', 'tb', o.cb)
    .pot('RB', 'tb', 'bw', 'mt', o.rb, taper('log', 0.5)).R('RBW', 'bw', 'mt', 1)
    .C('CM', 'nn', 'mt', o.cm).pot('RM', 'mt', 'mw', 'gnd', o.rm, 0.5).R('RMW', 'mw', 'gnd', 1)
  knobs.push({ name: 'treble', ref: 'RT', taper: 'log', invert: true, default: 0.5 }, { name: 'bass', ref: 'RB', taper: 'log', default: 0.5 }, { name: 'middle', ref: 'RM', taper: 'lin', default: 0.5 });
  // load: the next grid's leak, or a volume pot whose wiper feeds the next stage
  if (o.vol) { n.pot('RVO', 'out', 'vw', 'gnd', o.vol.R, 1 - taper('log', o.vol.def)); knobs.push({ name: 'volume', ref: 'RVO', taper: 'log', invert: true, default: o.vol.def }); }
  else n.R('RLD', 'out', 'gnd', o.load);
  return { id, title, circuit: n.done(), input: 'VIN', output: { pos: o.vol ? 'vw' : 'out' }, knobs, os: 4, testLevel: o.testLevel };
}

interface PowerOpts {
  pi: 'ltp' | 'cathodyne'; piTube?: string; piRpA?: number; piRpB?: number; piTail?: number; piBias?: number; piB: number;
  tube: string; bplus: number; rsup: number; cfilt: number; screenR: number;
  bias: { fixed: number } | { cathode: number; ck: number };
  otZ: number; spkZ: number; lp: number; speaker: string;
  nfb?: { r: number; presence?: number; shunt?: number }; cut?: boolean; srcZ: number; testLevel: number;
}
/** Phase inverter + push-pull pair + output transformer + speaker impedance + rectifier/filter sag. */
function powerStage(id: string, title: string, o: PowerOpts): StageDef {
  const n = new Net(title); const knobs: KnobDef[] = [];
  n.src('VIN', 'in', o.srcZ, o.testLevel).C('CC', 'in', 'x', '22n');
  // supplies: raw rectified DC → supply resistance → first filter cap (B+, sags under load) → screen → PI node
  n.supply('JR', 'raw', o.bplus).R('RSUP', 'raw', 'bp', o.rsup).E('CF1', 'bp', 'gnd', o.cfilt)
    .R('RSC', 'bp', 'bs', o.screenR).E('CF2', 'bs', 'gnd', 47e-6).R('RPI', 'bs', 'bpi', 10e3).E('CF3', 'bpi', 'gnd', 22e-6);
  const piTube = o.piTube ?? '12AX7';
  if (o.pi === 'ltp') {
    const tailTop = 'tt';
    n.R('RGL1', 'x', tailTop, 1e6).R('RGS1', 'x', 'g1', 1000).triode('VP1', 'p1', 'g1', 'kp', piTube)
      .triode('VP2', 'p2', 'g2', 'kp', piTube).R('RGS2', 'g2x', 'g2', 1000).R('RGL2', 'g2x', tailTop, 1e6).C('CG2', 'g2x', o.nfb ? 'fb' : 'gnd', '100n')
      .R('RBI', 'kp', tailTop, o.piBias ?? 820).R('RTAIL', tailTop, o.nfb ? 'fb' : 'gnd', o.piTail ?? 10e3)
      .R('RPA', 'bpi', 'p1', o.piRpA ?? 82e3).R('RPB', 'bpi', 'p2', o.piRpB ?? 100e3);
  } else {
    // cathodyne (split-load): equal plate and cathode loads, outputs in antiphase
    n.R('RGL', 'x', 'kb', 1e6).R('RGS', 'x', 'g1', 1000).triode('VP1', 'p1', 'g1', 'k1', piTube).R('RKB', 'k1', 'kb', 1.5e3).R('RKL', 'kb', 'gnd', 56e3).R('RPA', 'bpi', 'p1', 56e3);
  }
  const outA = 'p1', outB = o.pi === 'ltp' ? 'p2' : 'k1';
  // coupling to the power grids, bias feed, grid stoppers
  const fixed = 'fixed' in o.bias;
  if (fixed) n.supply('JBI', 'nb', -(o.bias as { fixed: number }).fixed);
  n.C('CA', outA, 'ga', '22n').R('RBA', 'ga', fixed ? 'nb' : 'gnd', 220e3).R('RSA', 'ga', 'gax', 5.6e3)
    .C('CB2', outB, 'gb', '22n').R('RBB', 'gb', fixed ? 'nb' : 'gnd', 220e3).R('RSB', 'gb', 'gbx', 5.6e3);
  if (o.cut) { n.pot('RCUT', 'p1', 'cw', 'cx', 100e3, 0.5).R('RCW', 'cw', 'cx', 1).C('CCUT', 'cx', outB, '47n'); knobs.push({ name: 'cut', ref: 'RCUT', taper: 'lin', invert: true, default: 0.3 }); }
  const kn = fixed ? 'gnd' : 'kpw';
  if (!fixed) { const cb = o.bias as { cathode: number; ck: number }; n.R('RKP', 'kpw', 'gnd', cb.cathode).E('CKP', 'kpw', 'gnd', cb.ck); }
  n.add('pentode', 'VA', { P: 'pa', G1: 'gax', G2: 'sa', K: kn }, { tube: o.tube }).add('pentode', 'VB', { P: 'pb', G1: 'gbx', G2: 'sb', K: kn }, { tube: o.tube })
    .R('RG2A', 'bs', 'sa', 1000).R('RG2B', 'bs', 'sb', 1000);
  const ratio = Math.sqrt(o.otZ / o.spkZ);
  n.add('transformer', 'OT', { P1: 'pa', CT: 'bp', P2: 'pb', S1: 'spk', S2: 'gnd' }, { Lp: String(o.lp), ratio, k: 0.998, Rp: Math.round(o.otZ / 40), Rs: +(o.spkZ / 40).toFixed(3), ct: 'yes' })
    .add('gspeaker', 'LS', { '+': 'spk', '-': 'gnd' }, { model: o.speaker, R: o.spkZ, P: '100' });
  // The transformer's own winding capacitance, and its lossy part (dielectric and core losses)
  // as an RC across each half: when one tube cuts off, the leakage inductance's current rings into
  // these at tens of kHz and dies in a cycle or two instead of kicking the plate without limit.
  n.C('CWA', 'pa', 'bp', '220p').C('CWB', 'pb', 'bp', '220p')
    .R('RZA', 'pa', 'za', 4.7e3).C('CZA', 'za', 'bp', '1n').R('RZB', 'pb', 'zb', 4.7e3).C('CZB', 'zb', 'bp', '1n');
  if (o.nfb) {
    n.R('RNFB', 'spk', 'fb', o.nfb.r).R('RFS', 'fb', 'gnd', o.nfb.shunt ?? 4.7e3);
    if (o.nfb.presence) { n.pot('RPR', 'fb', 'pw', 'pz', o.nfb.presence, 0.5).R('RPW', 'pw', 'pz', 1).C('CPR', 'pz', 'gnd', '100n'); knobs.push({ name: 'presence', ref: 'RPR', taper: 'lin', invert: true, default: 0.5 }); }
  }
  return { id, title, circuit: n.done(), input: 'VIN', output: { pos: 'spk' }, knobs, os: 2, testLevel: o.testLevel, parasitics: false };
}

export const AMPS: AmpDef[] = [
  {
    id: 'american-clean', name: 'American Clean', about: 'Big, glassy clean headroom with a scooped tone stack and a bouncy low end: two 6L6s with negative feedback into two 12-inch speakers. Breaks up late and sweetly.',
    stages: [
      gainStage('ac-v1a', 'Input stage', { rp: 100e3, rk: 1.5e3, ck: 25e-6, bplus: 250, srcZ: 100, leak: 1e6, stopper: 68e3, testLevel: 0.2 }),
      cfToneStack('ac-tone', 'Tone stack and volume', { cf: false, vol: { R: 1e6, def: 0.35 }, srcZ: plateZ(100e3), bplus: 270, slope: 100e3, ct: 250e-12, cb: 100e-9, cm: 47e-9, rt: 250e3, rb: 250e3, rm: 10e3, load: 1e6, testLevel: 5 }),
      gainStage('ac-v1b', 'Second stage', { rp: 100e3, rk: 1.5e3, ck: 25e-6, bplus: 250, srcZ: 60e3, leak: 10e6, stopper: 1000, testLevel: 0.5 }),
      powerStage('ac-power', 'Phase inverter and power', { pi: 'ltp', piTube: '12AT7', piB: 330, piTail: 22e3, piBias: 470, tube: '6L6GC', bplus: 460, rsup: 40, cfilt: 70e-6, screenR: 470, bias: { fixed: 51 }, otZ: 4200, spkZ: 4, lp: 30, speaker: 'American 12" (clean)', nfb: { r: 820, shunt: 47 }, srcZ: plateZ(100e3), testLevel: 10 }),
    ],
  },
  {
    id: 'british-stack', name: 'British Stack', about: 'The classic crunch: a hot input stage, a cascaded gain stage into a cathode follower, a tone stack after the gain, and two EL34s pushing a 4×12 of warm British speakers.',
    stages: [
      gainStage('bs-v1a', 'Input stage', { rp: 100e3, rk: 820, ck: 0.68e-6, bplus: 280, srcZ: 100, leak: 1e6, stopper: 68e3, testLevel: 0.2 }),
      cfToneStack('bs-tone', 'Gain, follower and tone', { pre: { rp: 100e3, rk: 10e3, bplus: 300, srcZ: 0, cc: 22e-9, vol: { R: 1e6, bright: 5e-9, name: 'gain', def: 0.6 }, stopper: 470e3, testLevel: 2 }, srcZ: plateZ(100e3), bplus: 330, slope: 33e3, ct: 470e-12, cb: 22e-9, cm: 22e-9, rt: 220e3, rb: 1e6, rm: 25e3, load: 1e6, testLevel: 5 }),
      powerStage('bs-power', 'Phase inverter and power', { pi: 'ltp', piB: 330, tube: 'EL34', bplus: 470, rsup: 30, cfilt: 50e-6, screenR: 1000, bias: { fixed: 38 }, otZ: 3400, spkZ: 16, lp: 25, speaker: 'British 12" (greenback style)', nfb: { r: 100e3, presence: 4.7e3 }, srcZ: 40e3, testLevel: 10 }),
    ],
  },
  {
    id: 'british-chime', name: 'British Chime', about: 'Jangly, chiming and compressed: cathode-biased EL84s with no negative feedback, a bright high-impedance input stage and a cut control. Breaks up early with a sparkling top end.',
    stages: [
      gainStage('ch-v1a', 'Input stage', { rp: 220e3, rk: 1.5e3, ck: 25e-6, bplus: 260, srcZ: 100, leak: 1e6, stopper: 68e3, testLevel: 0.2 }),
      cfToneStack('ch-tone', 'Volume, follower and tone', { pre: { rp: 100e3, rk: 1.5e3, ck: 25e-6, bplus: 270, srcZ: 0, cc: 47e-9, vol: { R: 1e6, name: 'volume', def: 0.5 }, testLevel: 2 }, srcZ: plateZ(220e3), bplus: 290, slope: 100e3, ct: 220e-12, cb: 22e-9, cm: 47e-9, rt: 1e6, rb: 1e6, rm: 10e3, load: 1e6, testLevel: 5 }),
      powerStage('ch-power', 'Phase inverter and power', { pi: 'ltp', piB: 300, piRpA: 100e3, piRpB: 100e3, piTail: 47e3, tube: 'EL84', bplus: 330, rsup: 120, cfilt: 32e-6, screenR: 100, bias: { cathode: 130, ck: 470e-6 }, otZ: 8000, spkZ: 16, lp: 20, speaker: 'British 12" (greenback style)', cut: true, srcZ: 40e3, testLevel: 8 }),
    ],
  },
  {
    id: 'modern-high-gain', name: 'Modern High Gain', about: 'Tight, saturated and heavy: four cascaded 12AX7 stages (one biased cold to clip hard), a post-gain tone stack and two 6L6s with presence into a modern 4×12. For metal, nu-metal and drop tunings.',
    stages: [
      gainStage('hg-v1a', 'Input stage', { rp: 100e3, rk: 1.8e3, ck: 1e-6, bplus: 300, srcZ: 100, leak: 1e6, stopper: 68e3, testLevel: 0.2 }),
      gainStage('hg-v1b', 'Gain stage', { rp: 100e3, rk: 1.5e3, ck: 0.68e-6, bplus: 300, srcZ: plateZ(100e3), cc: 22e-9, vol: { R: 1e6, bright: 470e-12, name: 'gain', def: 0.7 }, testLevel: 3 }),
      gainStage('hg-v2a', 'Cold clipper', { rp: 100e3, rk: 10e3, bplus: 300, srcZ: plateZ(100e3), cc: 22e-9, leak: 1e6, stopper: 470e3, testLevel: 20 }),
      cfToneStack('hg-tone', 'Last gain, follower and tone', { pre: { rp: 100e3, rk: 1.5e3, ck: 0.68e-6, bplus: 310, srcZ: 0, cc: 22e-9, leak: 1e6, stopper: 1e3, testLevel: 10 }, srcZ: plateZ(100e3), bplus: 330, slope: 47e3, ct: 250e-12, cb: 22e-9, cm: 22e-9, rt: 250e3, rb: 1e6, rm: 25e3, load: 1e6, testLevel: 20 }),
      powerStage('hg-power', 'Phase inverter and power', { pi: 'ltp', piB: 340, piRpA: 47e3, piRpB: 47e3, tube: '6L6GC', bplus: 480, rsup: 30, cfilt: 60e-6, screenR: 1000, bias: { fixed: 48 }, otZ: 4000, spkZ: 16, lp: 30, speaker: 'Modern 12" (high-power)', nfb: { r: 39e3, presence: 25e3 }, srcZ: 40e3, testLevel: 10 }),
    ],
  },
  {
    id: 'tweed-combo', name: 'Tweed Combo', about: 'Small, raw and touch-sensitive: a cathode-biased pair of 6V6s fed by a split-load phase inverter, no negative feedback, one 12-inch speaker. Clean when you play soft, hairy when you dig in.',
    stages: [
      gainStage('tw-v1a', 'Input stage', { tube: '12AT7', rp: 100e3, rk: 2.2e3, ck: 25e-6, bplus: 260, srcZ: 100, leak: 1e6, stopper: 68e3, testLevel: 0.2 }),
      gainStage('tw-v2a', 'Volume and second stage', { rp: 100e3, rk: 1.5e3, ck: 25e-6, bplus: 270, srcZ: plateZ(100e3, '12AT7'), cc: 22e-9, vol: { R: 1e6, name: 'volume', def: 0.5 }, testLevel: 2 }),
      powerStage('tw-power', 'Phase inverter and power', { pi: 'cathodyne', piB: 300, tube: '6V6', bplus: 360, rsup: 150, cfilt: 16e-6, screenR: 470, bias: { cathode: 250, ck: 25e-6 }, otZ: 8000, spkZ: 8, lp: 15, speaker: 'American 12" (clean)', srcZ: plateZ(100e3), testLevel: 10 }),
    ],
  },
];

/** Pedals: the drawn starter designs, played as stages (input = their signal source, output = the jack tip). */
export interface PedalDef { id: string; name: string; stage: StageDef }
const pedalFromDesign = (designId: string, name: string, input: string, out: string, knobs: KnobDef[], testLevel: number): PedalDef => {
  const d = DESIGNS.find(x => x.id === designId)!;
  return { id: designId, name, stage: { id: designId, title: name, circuit: d.circuit, input, output: { pos: out }, knobs, os: 4, testLevel } };
};
export const PEDALS = (): PedalDef[] => [
  pedalFromDesign('overdrive-pedal', 'Mid Overdrive', 'V1', 'J1.T', [{ name: 'drive', ref: 'RV1', taper: 'log', default: 0.5 }, { name: 'level', ref: 'RV2', taper: 'log', invert: true, default: 0.6 }], 0.2),
  pedalFromDesign('germanium-fuzz', 'Germanium Fuzz', 'V1', 'J1.T', [{ name: 'fuzz', ref: 'RV1', taper: 'lin', invert: true, default: 1 }, { name: 'level', ref: 'RV2', taper: 'log', invert: true, default: 0.5 }], 0.1),
];

/** Every stage of every amp and pedal (codegen input). */
export const ALL_STAGES = (): StageDef[] => [...AMPS.flatMap(a => a.stages), ...PEDALS().map(p => p.stage)];

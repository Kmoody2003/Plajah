// Guitar-rig starter designs, drawn and released by Plajah as public domain (CC0). They are the
// textbook circuits behind electric guitar tone: passive pickup wiring, a 12AX7 gain stage, the
// classic three-knob tone stack, an op-amp diode-clipping overdrive, a two-transistor germanium
// fuzz and a push-pull pentode power stage into an output transformer and a real speaker load.
// The real-time guitar engine (FULGUR, rust/plajah-audio) is checked against these circuits.
// Names are generic: no maker's product names.

import { Builder, type Design } from './designBuilder';

/** Audio-taper (log, "A") pot law: a knob at noon gives about 10% of the track. Knob 0..1 → wiper fraction 0..1. */
export const audioTaper = (knob: number) => { const x = Math.min(1, Math.max(0, knob)); return (Math.pow(81, x) - 1) / 80; };

/** Humbucker through volume and tone controls, a cable and the amp's 1 MΩ input. */
export function guitarWiring(o: { pickup?: string; volume?: number; tone?: number; pot?: string; toneCap?: string; cable?: string } = {}): Design {
  const b = new Builder();
  b.part('pickup', 'PU1', 0, 0, 0, { type: o.pickup ?? 'humbucker', Vpk: '0.2', f: '440' })
    .part('potentiometer', 'RV1', 6, 0, 1, { R: o.pot ?? '500k', pos: 1 - audioTaper(o.volume ?? 1) })
    .part('potentiometer', 'RV2', -6, -1, 1, { R: o.pot ?? '500k', pos: audioTaper(o.tone ?? 1) })
    .part('capacitor', 'C1', -4, 3, 1, { C: o.toneCap ?? '22n' })
    .part('jack', 'J1', 12, 0, 0, { Rin: '1M', Cc: o.cable ?? '500p' });
  b.w(['PU1', '-'], [b.gnd(0, 4), 'GND']);
  b.w(['PU1', '+'], ['RV1', '1'], [[0, -5], [6, -5]]);
  b.w(['RV1', '2'], [b.gnd(6, 4), 'GND']);
  b.w(['RV2', '1'], ['PU1', '+'], [[-6, -5], [0, -5]]);
  b.w(['RV2', 'W'], ['C1', '1']);
  b.w(['RV2', '2'], ['RV2', 'W'], [[-4, 1]]);
  b.w(['C1', '2'], [b.gnd(-4, 7), 'GND']);
  b.w(['RV1', 'W'], ['J1', 'T']);
  b.w(['J1', 'S'], [b.gnd(12, 4), 'GND']);
  return {
    id: 'guitar-passive-wiring', title: 'Guitar pickup, volume and tone',
    about: 'The whole passive circuit inside an electric guitar: the pickup coil (resistance, inductance and winding capacitance), a 500k volume pot, a 500k tone pot with a 22 nF capacitor, and a cable into the amp\'s 1 MΩ input. The coil and the cable capacitance resonate (a humbucker near 2 to 3 kHz loaded); turning the tone down moves that peak lower and softens it.',
    circuit: b.done('Guitar wiring'), sim: { mode: 'tran', tEnd: 0.01, steps: 4000 }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'pickup', 'passive', 'fulgur'], pairs: b.pairs,
  };
}

/** One 12AX7 common-cathode gain stage: 100k plate load, 1.5k cathode bypassed, 68k grid stopper. */
export function tubePreampStage(o: { bplus?: number; rk?: string; ck?: string; tube?: string; drive?: string } = {}): Design {
  const b = new Builder();
  b.part('dcsupply', 'J1', -14, 0, 0, { V: o.bplus ?? 300, Imax: '0.05' })
    .part('signal', 'V1', -10, 8, 0, { Vpk: o.drive ?? '0.5', f: '440', Rout: 1000 })
    .part('resistor', 'R1', -6, 4, 0, { R: '68k' })
    .part('resistor', 'R2', -12, 8, 1, { R: '1M' })
    .part('triode', 'V2', 0, 4, 0, { tube: o.tube ?? '12AX7' })
    .part('resistor', 'RK', 0, 10, 1, { R: o.rk ?? '1.5k' })
    .part('electrolytic', 'CK', 3, 10, 1, { C: o.ck ?? '22u', V: '25' })
    .part('resistor', 'RP', 0, -3, 1, { R: '100k', P: '0.5' })
    .part('capacitor', 'C2', 5, 1, 0, { C: '22n', V: '630' })
    .part('resistor', 'RL', 9, 4, 1, { R: '1M' });
  b.w(['J1', '-'], [b.gnd(-14, 4), 'GND']);
  b.w(['V1', '+'], ['R1', '1'], [[-10, 4]], 'vh');
  b.w(['R2', '1'], ['R1', '1'], [[-12, 4]]);
  b.w(['R2', '2'], [b.gnd(-12, 12), 'GND']);
  b.w(['V1', '-'], [b.gnd(-10, 12), 'GND']);
  b.w(['R1', '2'], ['V2', 'G']);
  b.w(['V2', 'K'], ['RK', '1']);
  b.w(['RK', '2'], [b.gnd(0, 14), 'GND']);
  b.w(['CK', '+'], ['V2', 'K'], [[3, 7]], 'vh');
  b.w(['CK', '-'], [b.gnd(3, 14), 'GND']);
  b.w(['RP', '2'], ['V2', 'P']);
  b.w(['RP', '1'], ['J1', '+'], [[0, -7], [-14, -7]]);
  b.w(['V2', 'P'], ['C2', '1']);
  b.w(['C2', '2'], ['RL', '1'], [[9, 1]]);
  b.w(['RL', '2'], [b.gnd(9, 8), 'GND']);
  return {
    id: 'tube-preamp-12ax7', title: 'Tube preamp stage (12AX7)',
    about: 'The building block of every tube guitar amp: one triode as a common-cathode amplifier. The plate sits near 180 V; the bypassed cathode gives a gain of about 50 to 60. Push it with a hot signal and the grid starts drawing current (the 68k stopper limits it) and the plate clips softly on one side first: the even-harmonic tube overdrive. Runs at 300 V: lethal if built.',
    circuit: b.done('12AX7 gain stage'), sim: { mode: 'tran', tEnd: 0.01, steps: 4000, init: 'dc' }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'tube', 'preamp', 'high voltage', 'fulgur'], pairs: b.pairs,
  };
}

/** The passive three-knob tone stack (treble, bass, middle) with British-style values. */
export function toneStack(o: { treble?: number; bass?: number; mid?: number; values?: 'british' | 'american' } = {}): Design {
  const am = o.values === 'american';
  const b = new Builder();
  b.part('signal', 'V1', -14, 4, 0, { Vpk: '1', f: '1k', Rout: 1000 })
    .part('capacitor', 'C1', -6, -4, 0, { C: am ? '250p' : '470p' })
    .part('resistor', 'R1', -10, 1, 1, { R: am ? '100k' : '33k' })
    .part('potentiometer', 'RT', -2, 0, 1, { R: am ? '250k' : '220k', pos: 1 - audioTaper(o.treble ?? 0.5) })
    .part('capacitor', 'C2', -6, 5, 0, { C: am ? '100n' : '22n' })
    .part('potentiometer', 'RB', -2, 7, 1, { R: '1M', pos: audioTaper(o.bass ?? 0.5) })
    .part('capacitor', 'C3', -6, 11, 0, { C: am ? '47n' : '22n' })
    .part('potentiometer', 'RM', -2, 13, 1, { R: am ? '10k' : '25k', pos: o.mid ?? 0.5 })
    .part('resistor', 'RL', 4, 2, 1, { R: '1M' });
  b.w(['V1', '+'], ['C1', '1'], [[-14, -4]], 'vh');
  b.w(['V1', '-'], [b.gnd(-14, 8), 'GND']);
  b.w(['C1', '2'], ['RT', '1'], [[-2, -4]]);
  b.w(['R1', '1'], ['C1', '1'], [[-10, -4]], 'vh');
  b.w(['RT', '2'], ['RB', '1']);
  b.w(['R1', '2'], ['C2', '1'], [[-10, 5]], 'vh');
  b.w(['C2', '2'], ['RB', '1']);
  b.w(['RB', '2'], ['RM', '1']);
  b.w(['RB', 'W'], ['RB', '2'], [[0, 9]], 'vh');
  b.w(['C3', '1'], ['C2', '1'], [[-10, 11], [-10, 5]]);
  b.w(['C3', '2'], ['RM', '1']);
  b.w(['RM', '2'], [b.gnd(-2, 17), 'GND']);
  b.w(['RM', 'W'], ['RM', '2'], [[0, 15]], 'vh');
  b.w(['RT', 'W'], ['RL', '1'], [[4, 0]]);
  b.w(['RL', '2'], [b.gnd(4, 6), 'GND']);
  return {
    id: am ? 'tone-stack-american' : 'tone-stack-british', title: am ? 'Tone stack (American values)' : 'Tone stack (British values)',
    about: 'The passive treble/bass/middle network found in most guitar amps since the 1950s. It is not three independent filters: every knob moves the others, and with all three at noon it carves a deep mid scoop (deeper with the American values). Turning the middle to zero removes the path to ground and the whole signal drops.',
    circuit: b.done('Tone stack'), sim: { mode: 'tran', tEnd: 0.005, steps: 4000 }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'tone stack', 'filter', 'fulgur'], pairs: b.pairs,
  };
}

/** Non-inverting op-amp overdrive with diodes in the feedback loop and a mid-focused response. */
export function overdrivePedal(o: { drive?: number; opamp?: string } = {}): Design {
  const b = new Builder();
  b.part('battery', 'BT1', -20, -6, 0, { V: 9, Rint: 1.5 })
    .part('opamp', 'U1', 0, 0, 0, { type: o.opamp ?? '4558' })
    .part('resistor', 'R1', -16, -5, 1, { R: '10k' })
    .part('resistor', 'R2', -16, 0, 1, { R: '10k' })
    .part('electrolytic', 'C3', -13, 0, 1, { C: '47u', V: '16' })
    .part('signal', 'V1', -24, 6, 0, { Vpk: '0.3', f: '440', Rout: 1000 })
    .part('capacitor', 'C1', -9, 1, 0, { C: '100n' })
    .part('resistor', 'R3', -5, -2, 1, { R: '510k' })
    .part('resistor', 'RD', 1, -6, 0, { R: '51k' })
    .part('potentiometer', 'RV1', 7, -6, 0, { R: '500k', pos: o.drive ?? 0.5 })
    .part('capacitor', 'CF', 1, -10, 0, { C: '51p' })
    .part('diode', 'D1', 1, -12, 0, { type: 'signal' })
    .part('diode', 'D2', 1, -14, 2, { type: 'signal' })
    .part('resistor', 'R4', -5, -16, 0, { R: '4.7k' })
    .part('capacitor', 'C4', -9, -14, 1, { C: '47n' })
    .part('resistor', 'R5', 14, 0, 0, { R: '1k' })
    .part('capacitor', 'C5', 16, 3, 1, { C: '47n' })
    .part('capacitor', 'C6', 20, 0, 0, { C: '1u' })
    .part('potentiometer', 'RV2', 24, 3, 1, { R: '100k', pos: 0.5 })
    .part('jack', 'J1', 30, 3, 0, { Rin: '1M', Cc: '500p' });
  // supply, bias reference
  b.w(['BT1', '+'], ['U1', 'V+'], [[0, -8]]);
  b.w(['BT1', '-'], [b.gnd(-20, -2), 'GND']);
  b.w(['U1', 'V-'], [b.gnd(0, 4), 'GND']);
  b.w(['R1', '1'], ['BT1', '+'], [[-16, -8]], 'vh');
  b.w(['R1', '2'], ['R2', '1']);
  b.w(['R2', '2'], [b.gnd(-16, 4), 'GND']);
  b.w(['C3', '+'], ['R1', '2'], [[-13, -3]], 'vh');
  b.w(['C3', '-'], [b.gnd(-13, 4), 'GND']);
  // input and bias
  b.w(['V1', '+'], ['C1', '1'], [[-24, 1]], 'vh');
  b.w(['V1', '-'], [b.gnd(-24, 10), 'GND']);
  b.w(['C1', '2'], ['U1', '+']);
  b.w(['R3', '2'], ['U1', '+'], [[-5, 1]], 'vh');
  b.w(['R3', '1'], ['C3', '+'], [[-13, -4]]);
  // feedback: drive resistance ‖ 51 pF ‖ antiparallel diodes, between - and OUT
  b.w(['U1', '-'], ['RD', '1'], [[-3, -6]], 'vh');
  b.w(['CF', '1'], ['U1', '-'], [[-3, -10]]);
  b.w(['D1', 'A'], ['U1', '-'], [[-3, -12]]);
  b.w(['D2', 'K'], ['U1', '-'], [[-3, -14]]);
  b.w(['RD', '2'], ['RV1', '1']);
  b.w(['U1', 'OUT'], ['R5', '1']);
  b.w(['D2', 'A'], ['R5', '1'], [[11, -14], [11, 0]]);
  b.w(['CF', '2'], ['R5', '1'], [[11, -10], [11, 0]]);
  b.w(['D1', 'K'], ['R5', '1'], [[11, -12], [11, 0]]);
  b.w(['RV1', 'W'], ['R5', '1'], [[7, -8], [11, -8], [11, 0]]);
  b.w(['RV1', '2'], ['RV1', 'W'], [[9, -8]], 'vh');
  // ground leg of the gain network: 4.7k + 47 nF (the ~720 Hz low cut that makes the mid hump)
  b.w(['R4', '2'], ['D2', 'K'], [[-3, -14]], 'vh');
  b.w(['R4', '1'], ['C4', '1']);
  b.w(['C4', '2'], [b.gnd(-9, -10), 'GND']);
  // output: treble roll-off, DC block, volume
  b.w(['R5', '2'], ['C5', '1']);
  b.w(['C5', '2'], [b.gnd(16, 7), 'GND']);
  b.w(['R5', '2'], ['C6', '1']);
  b.w(['C6', '2'], ['RV2', '1'], [[24, 0]]);
  b.w(['RV2', '2'], [b.gnd(24, 7), 'GND']);
  b.w(['RV2', 'W'], ['J1', 'T']);
  b.w(['J1', 'S'], [b.gnd(30, 7), 'GND']);
  return {
    id: 'overdrive-pedal', title: 'Op-amp overdrive pedal',
    about: 'The most copied pedal topology: a non-inverting op-amp stage whose feedback holds two silicon diodes, so the clipping gets softer as it gets louder. A 4.7k + 47 nF leg sets the gain only above ~720 Hz (bass stays clean and tight: the mid hump), 51 pF tames the fizz, and a 1k + 47 nF filter rounds off the top. 9 V battery with a 4.5 V bias reference.',
    circuit: b.done('Overdrive pedal'), sim: { mode: 'tran', tEnd: 0.02, steps: 8000, init: 'dc' }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'pedal', 'overdrive', 'op-amp', 'diode', 'fulgur'], pairs: b.pairs,
  };
}

/** Two germanium PNP transistors with DC feedback: the 1960s fuzz. Positive ground. */
export function germaniumFuzz(o: { fuzz?: number } = {}): Design {
  const b = new Builder();
  b.part('battery', 'BT1', -20, -6, 2, { V: 9, Rint: 1.5 })
    .part('pnp', 'Q1', -6, 2, 0, { beta: 80, material: 'germanium' })
    .part('pnp', 'Q2', 4, -2, 0, { beta: 110, material: 'germanium' })
    .part('resistor', 'R1', -5, -4, 1, { R: '33k' })
    .part('resistor', 'R2', 0, 10, 0, { R: '100k' })
    .part('resistor', 'R4', 9, -4, 0, { R: '470' })
    .part('resistor', 'R3', 11, -8, 1, { R: '8.2k' })
    .part('potentiometer', 'RV1', 5, 4, 1, { R: '1k', pos: 1 - (o.fuzz ?? 1) })
    .part('electrolytic', 'C2', 9, 6, 3, { C: '22u', V: '16' })
    .part('signal', 'V1', -24, 6, 0, { Vpk: '0.1', f: '220', Rout: 6000 })
    .part('electrolytic', 'C1', -14, 2, 0, { C: '2.2u', V: '16' })
    .part('capacitor', 'C3', 15, -4, 0, { C: '10n' })
    .part('potentiometer', 'RV2', 19, -1, 1, { R: '500k', pos: 0.5 })
    .part('jack', 'J1', 25, -1, 0, { Rin: '1M', Cc: '500p' });
  b.w(['BT1', '+'], [b.gnd(-20, -2), 'GND']);
  b.w(['R1', '1'], ['BT1', '-'], [[-5, -10], [-20, -10]]);
  b.w(['R1', '2'], ['Q1', 'C']);
  b.w(['Q1', 'E'], [b.gnd(-5, 6), 'GND']);
  b.w(['Q1', 'C'], ['Q2', 'B'], [[-3, 0], [-3, -2]]);
  b.w(['Q2', 'E'], ['RV1', '1']);
  b.w(['RV1', '2'], [b.gnd(5, 8), 'GND']);
  b.w(['RV1', 'W'], ['C2', '-']);
  b.w(['C2', '+'], [b.gnd(9, 10), 'GND']);
  b.w(['Q1', 'B'], ['R2', '1'], [[-8, 10]], 'vh');
  b.w(['R2', '2'], ['Q2', 'E'], [[3, 10], [3, 0]]);
  b.w(['Q2', 'C'], ['R4', '1']);
  b.w(['R3', '2'], ['R4', '2'], [[11, -4]], 'vh');
  b.w(['R3', '1'], ['R1', '1'], [[-5, -10]]);
  b.w(['V1', '+'], ['C1', '+'], [[-24, 2]], 'vh');
  b.w(['V1', '-'], [b.gnd(-24, 10), 'GND']);
  b.w(['C1', '-'], ['Q1', 'B']);
  b.w(['R4', '2'], ['C3', '1']);
  b.w(['C3', '2'], ['RV2', '1'], [[19, -4]]);
  b.w(['RV2', '2'], [b.gnd(19, 3), 'GND']);
  b.w(['RV2', 'W'], ['J1', 'T']);
  b.w(['J1', 'S'], [b.gnd(25, 3), 'GND']);
  return {
    id: 'germanium-fuzz', title: 'Germanium fuzz (two transistors)',
    about: 'Two leaky, low-voltage germanium PNP transistors in a DC feedback loop, positive ground (the battery\'s + is ground). The 100k resistor sets the bias; the 1k fuzz pot sets how much of Q2\'s emitter is bypassed and so the gain. It reacts to the guitar\'s volume knob (the pickup\'s impedance is part of the circuit, hence the 6k source here) and its bias drifts with temperature.',
    circuit: b.done('Germanium fuzz'), sim: { mode: 'tran', tEnd: 0.03, steps: 9000, init: 'dc' }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'pedal', 'fuzz', 'germanium', 'fulgur'], pairs: b.pairs,
  };
}

/** Two power pentodes in fixed-bias push-pull into a centre-tapped output transformer and a speaker. */
export function pushPullPower(o: { tube?: string; bplus?: number; bias?: number; drive?: string; speaker?: string } = {}): Design {
  const b = new Builder();
  const tube = o.tube ?? 'EL34';
  b.part('dcsupply', 'J1', -20, -10, 0, { V: o.bplus ?? 450, Imax: '0.3' })
    .part('dcsupply', 'JB', -22, 6, 0, { V: o.bias ?? 38, Imax: '0.01' })
    .part('transformer', 'T1', 0, -14, 0, { Lp: '20', ratio: 20.6, k: 0.998, Rp: 90, Rs: 0.3, ct: 'yes' })
    .part('pentode', 'VA', -10, -4, 0, { tube }).part('pentode', 'VB', 10, -4, 0, { tube })
    .part('resistor', 'RA', -7, -8, 1, { R: '470', P: '5' }).part('resistor', 'RB', 13, -8, 1, { R: '470', P: '5' })
    .part('signal', 'SA', -16, 2, 0, { Vpk: o.drive ?? '30', f: '220', Rout: 1000, phase: 0 })
    .part('signal', 'SB', 16, 2, 0, { Vpk: o.drive ?? '30', f: '220', Rout: 1000, phase: 180 })
    .part('resistor', 'RGA', -16, -3, 1, { R: '5.6k' }).part('resistor', 'RGB', 16, -3, 1, { R: '5.6k' })
    .part('gspeaker', 'LS1', 8, -14, 0, { model: o.speaker ?? 'British 12" (greenback style)', R: 8, P: '100' });
  b.w(['J1', '-'], [b.gnd(-20, -6), 'GND']);
  b.w(['T1', 'CT'], ['J1', '+'], [[-20, -14]]);
  b.w(['T1', 'P1'], ['VA', 'P'], [[-10, -16]]);
  b.w(['T1', 'P2'], ['VB', 'P'], [[-3, -9], [10, -9]], 'vh');
  b.w(['RA', '1'], ['T1', 'CT'], [[-7, -14]], 'vh');
  b.w(['RA', '2'], ['VA', 'G2']);
  b.w(['RB', '1'], ['J1', '+'], [[13, -18], [-20, -18]], 'vh');
  b.w(['RB', '2'], ['VB', 'G2']);
  b.w(['T1', 'S1'], ['LS1', '+'], [[6, -16]]);
  b.w(['T1', 'S2'], ['LS1', '-'], [[6, -12]]);
  b.w(['T1', 'S2'], [b.gnd(1, -11), 'GND']);
  b.w(['VA', 'K'], [b.gnd(-10, 1), 'GND']);
  b.w(['VB', 'K'], [b.gnd(10, 1), 'GND']);
  b.w(['SA', '+'], ['RGA', '2']);
  b.w(['RGA', '1'], ['VA', 'G1'], [[-13, -5]]);
  b.w(['SB', '+'], ['RGB', '2']);
  b.w(['RGB', '1'], ['VB', 'G1'], [[7, -5]]);
  b.w(['JB', '+'], [b.gnd(-22, 2), 'GND']);
  b.w(['SA', '-'], ['JB', '-'], [[-16, 8]], 'vh');
  b.w(['SB', '-'], ['JB', '-'], [[16, 8], [-16, 8]], 'vh');
  return {
    id: 'push-pull-power', title: 'Push-pull tube power stage',
    about: `Two ${tube} output tubes take turns (push-pull) through a centre-tapped output transformer into a real guitar speaker's impedance. Fixed bias at −38 V idles each tube near 20 mA. Driven hard, the tubes clip, the screens sag and the speaker's resonance and voice-coil inductance push back through the transformer: the power-amp half of a cranked amp's sound. Runs at 450 V: lethal if built.`,
    circuit: b.done('Push-pull power stage'), sim: { mode: 'tran', tEnd: 0.02, steps: 8000, init: 'dc' }, licence: 'CC0-1.0', tags: ['guitar', 'audio', 'tube', 'power amp', 'transformer', 'high voltage', 'fulgur'], pairs: b.pairs,
  };
}

export const GUITAR_DESIGNS = (): Design[] => [guitarWiring(), tubePreampStage(), toneStack(), toneStack({ values: 'american' }), overdrivePedal(), germaniumFuzz(), pushPullPower()];

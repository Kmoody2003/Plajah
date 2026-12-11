// The Tube Amp and Pitch blocks — the TypeScript mirror of rust/plajah-fx/src/tube_amp.rs and
// pitch.rs (Pressing kinds 47 and 48). Pure data, no imports, so devices.ts and the rig rack can
// both use it without a cycle.
//
// Tube Amp = the FULGUR instrument's own amplifier rig (the Electronics Lab schematics solved by
// the nodal DK method at 2x, then a synthesised cabinet + mic + room IR), as an insert on any
// track or the master. The parameter ORDER is the Rust device's index order and is permanent:
// rust/plajah-fx/test/wasm.test.mjs fails if the descriptor in devices.ts drifts from it.

export const TUBE_AMPS = ['American Clean', 'British Stack', 'British Chime', 'Modern High Gain', 'Tweed Combo', 'No amp'] as const;
export const TUBE_AMP_BLURBS = [
  'Two-channel 6V6 clean with a scooped stack: glassy, big headroom',
  'Single-channel EL34 stack: mid-pushed crunch that sings with gain',
  'EF86-style top boost chime: no negative feedback, jangly and raw',
  'Three cascaded gain stages into 6L6s: tight, scooped, saturated',
  'Small tweed combo, cathode-biased: early, touch-sensitive breakup',
  'The amp bypassed: use the pedal or the cabinet on its own',
] as const;
/** Index of "No amp" (cab only / pedal only). */
export const TUBE_AMP_NONE = 5;
export const TUBE_PEDALS = ['None', 'Mid Overdrive', 'Germanium Fuzz'] as const;
export const TUBE_CABS = ['4×12 Closed Modern', '4×12 Closed Vintage', '2×12 Open Alnico', '1×12 Open Combo', '4×10 Open', '1×15 Closed Jazz', 'No cab (line out)'] as const;
/** Index of "No cab" (the amp's line out, no speaker). */
export const TUBE_CAB_NONE = 6;
export const TUBE_MICS = ['Dynamic', 'Ribbon', 'Condenser', 'Dynamic + Ribbon'] as const;

const pick = (names: readonly string[]) => (v: number) => names[Math.max(0, Math.min(names.length - 1, Math.round(v)))];
export const tubeAmpName = pick(TUBE_AMPS);
export const tubePedalName = pick(TUBE_PEDALS);
export const tubeCabName = pick(TUBE_CABS);
export const tubeMicName = pick(TUBE_MICS);
export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const tenths = (v: number) => (v * 10).toFixed(1);

/**
 * Latency of a Tube Amp in samples: the 2x resampler pair the amp circuits run inside is a
 * 33.5-sample delay below 80 kHz (it runs at the host rate above). The device lines its own dry
 * path up internally; the rig rack uses this to line up parallel lanes. Neither amp nor pedal (the
 * cabinet alone) = no resampling.
 */
export function tubeAmpLatency(params: Record<string, number>, sampleRate: number): number {
  const amp = Math.round(params.amp ?? 1);
  const pedal = Math.round(params.pedal ?? 0);
  return (amp < TUBE_AMP_NONE || pedal >= 1) && sampleRate < 80000 ? 33.5 : 0;
}

/**
 * Pitch block latency (samples): the live read head sits 3 + window/2 behind the writer at
 * unison. Shifted, the heads sweep, so this is the average delay, not a constant.
 */
export function pitchLatency(params: Record<string, number>, sampleRate: number): number {
  const w = Math.max(10, Math.min(100, params.window ?? 50));
  return 3 + (w * 0.001 * sampleRate) / 2;
}

/**
 * The Web Audio stand-in for a Tube Amp (shown only while the Pressing worklet loads, or where
 * AudioWorklet is missing): the nearest voicing of the old Amp Rack. Returns amprig params.
 */
export function tubeAmpToAmpRig(p: Record<string, number>): Record<string, number> {
  const amp = Math.round(p.amp ?? 1);
  const cab = Math.round(p.cab ?? 1);
  // American Clean → American Clean, British Stack → British Stack, Chime → Chime Top Boost,
  // Modern High Gain → Cali Rectified, Tweed → American Tweed; no amp → Studio Clean at low gain
  const ampMap = [2, 4, 5, 6, 1, 0];
  const cabMap = [6, 3, 2, 1, 4, 5, 0];
  const pedal = Math.round(p.pedal ?? 0);
  return {
    amp: ampMap[Math.max(0, Math.min(5, amp))],
    gain: amp === TUBE_AMP_NONE ? 0.05 : p.gain ?? 0.5,
    bass: p.bass ?? 0.5, mid: p.mid ?? 0.5, treble: p.treble ?? 0.5, presence: p.presence ?? 0.5,
    resonance: 0.5, sagAmt: 0.4, master: Math.max(0, Math.min(1, (p.master ?? 0.75) - 0.05)),
    cab: cabMap[Math.max(0, Math.min(6, cab))], mic: [0, 1, 2, 3][Math.max(0, Math.min(3, Math.round(p.mic ?? 0)))],
    micEdge: p.micPos ?? 0.3, mic2: 1, micBlend: 0,
    pedal1On: pedal > 0 ? 1 : 0, pedal1: pedal === 2 ? 2 : 0, pedal1Drive: p.pedalDrive ?? 0.5,
    pedal2On: 0, pedal2: 3, pedal2Drive: 0.4,
  };
}

// KLASMA slicer programs — stutter-edit style chops for breaks, basses, vocals and full loops.
// 16-step programs at 4 steps per beat unless noted. Generic names only.

import type { SlicerProgram, SlicerStep } from './slicer';

export const SLICER_CATEGORY_LABELS: Record<SlicerProgram['category'], string> = {
  stutter: 'Stutters & rolls',
  rearrange: 'Rearrange & shuffle',
  tape: 'Tape stops & glides',
  granular: 'Granular & freeze',
  gate: 'Gates & trance-gate',
  timeshift: 'Half-time, double-time & stretch',
  fx: 'Effect sequences',
  resample: 'Resample chains',
};

// ── Step helpers ────────────────────────────────────────────────────────────
const P = (o: SlicerStep = {}): SlicerStep => ({ act: 'play', ...o });
const T: SlicerStep = { act: 'tie' };
const X: SlicerStep = { act: 'rest' };
const rep = (divFrom: number, divTo = divFrom, span = 1, o: SlicerStep = {}): SlicerStep => ({ act: 'repeat', divFrom, divTo, span, ...o });
const rev = (o: SlicerStep = {}): SlicerStep => ({ act: 'reverse', ...o });
const sl = (slice: number, o: SlicerStep = {}): SlicerStep => ({ act: 'play', slice, ...o });
const ties = (n: number): SlicerStep[] => Array.from({ length: n }, () => T);
/** The loop as written, with the given steps replaced. */
const loop = (len: number, edits: Record<number, SlicerStep | SlicerStep[]>): SlicerStep[] => {
  const out: SlicerStep[] = Array.from({ length: len }, () => P());
  for (const [k, v] of Object.entries(edits)) { const arr = Array.isArray(v) ? v : [v]; arr.forEach((s, i) => { out[+k + i] = s; }); }
  return out;
};
const span = (first: SlicerStep, n: number): SlicerStep[] => [{ ...first, span: n }, ...ties(n - 1)];

export const SLICER_PROGRAMS: SlicerProgram[] = [
  // ── Stutters & rolls ─────────────────────────────────────────────────────
  { id: 'st-end-roll', name: 'End-of-bar Roll', category: 'stutter', genres: ['brostep', 'riddim', 'trap'], bpm: 140, description: 'Plays the loop, then the last beat rolls 1/16 → 1/64.', steps: loop(16, { 12: span(rep(4, 16), 4) }) },
  { id: 'st-snare-roll', name: 'Snare Build Roll', category: 'stutter', genres: ['brostep', 'neuro-dnb', 'jump-up'], bpm: 140, description: 'A full bar on the snare slice ramping 1/4 → 1/64, pitch rising an octave.', steps: span(rep(1, 16, 16, { slice: 2, glide: 12 }), 16) },
  { id: 'st-triplet-stab', name: 'Triplet Stab', category: 'stutter', genres: ['brostep', 'glitch-hop'], bpm: 140, description: '1/8-triplet repeats on beats 2 and 4.', steps: loop(16, { 4: span(rep(3), 4), 12: span(rep(3), 4) }) },
  { id: 'st-sixteenth-machine', name: 'Machine Gun 1/32', category: 'stutter', genres: ['neuro-dnb', 'jump-up'], bpm: 174, description: '1/32 bursts on every off-beat 16th.', steps: Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? rep(8) : P())) },
  { id: 'st-ramp-down', name: 'Reverse Ramp', category: 'stutter', genres: ['idm', 'glitch-hop'], bpm: 120, description: 'Repeats that slow down 1/64 → 1/8 across the second half.', steps: loop(16, { 8: span(rep(16, 2, 8), 8) }) },
  { id: 'st-pitch-riser', name: 'Pitch Roll Riser', category: 'stutter', genres: ['brostep', 'trap', 'melodic-dubstep'], bpm: 140, description: 'Two bars of kick-slice rolls climbing two octaves — a drop build.', length: 32, steps: span(rep(2, 32, 32, { slice: 0, glide: 24, shape: 0.6, filter: 0.6 }), 32) },
  { id: 'st-fade-roll', name: 'Fading Echo Roll', category: 'stutter', genres: ['liquid', 'melodic-dubstep'], bpm: 174, description: 'A 1/8 roll that fades out like a tape echo.', steps: loop(16, { 8: span(rep(2, 2, 8, { shape: -0.9, filter: -0.5 }), 8) }) },
  { id: 'st-gated-roll', name: 'Gated 1/64 Buzz', category: 'stutter', genres: ['riddim', 'idm'], bpm: 140, description: '1/64 buzz-roll through an on/off sub-gate.', steps: loop(16, { 12: span(rep(16, 16, 4, { gate: 0b1011_0110_1101_1011, gateDiv: 16 }), 4) }) },
  { id: 'st-jungle-rush', name: 'Jungle Rush', category: 'stutter', genres: ['jungle'], bpm: 170, description: 'Snare rolls tumbling between 1/16 and 1/16T, amen-style edits on any break.', steps: loop(16, { 6: rep(4), 7: rep(6), 13: rep(6), 14: rep(8), 15: rep(16) }) },
  { id: 'st-idm-micro', name: 'Micro Stutter', category: 'stutter', genres: ['idm', 'glitch-hop'], bpm: 125, description: 'Random micro-repeats on half the steps (probability 0.5).', seed: 7, steps: Array.from({ length: 16 }, (_, i) => (i % 2 ? rep([8, 12, 16, 6][i % 4], 32, 1, { prob: 0.5 }) : P())) },

  // ── Rearrange & shuffle ──────────────────────────────────────────────────
  { id: 'ra-shuffle-light', name: 'Shuffle Light', category: 'rearrange', genres: ['breakbeat', 'jungle', 'glitch-hop'], bpm: 170, description: 'Every fourth step swaps in a random slice.', seed: 3, steps: Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? { act: 'shuffle' } as SlicerStep : P())) },
  { id: 'ra-shuffle-heavy', name: 'Shuffle Heavy', category: 'rearrange', genres: ['idm', 'breakbeat'], bpm: 160, description: 'Most steps play a random slice; downbeats stay put.', seed: 11, steps: Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? P() : { act: 'shuffle' } as SlicerStep)) },
  { id: 'ra-think-edit', name: 'Break Edit A', category: 'rearrange', genres: ['jungle', 'breakbeat'], bpm: 170, description: 'Classic chopped-break rearrangement: kick, kick, snare, ghost.', steps: [sl(0), sl(1), sl(4), sl(3), sl(0), sl(5), sl(2), sl(3), sl(1), sl(0), sl(4), sl(6), sl(0), sl(2), sl(4), sl(7)] },
  { id: 'ra-two-step', name: 'Two-step Re-chop', category: 'rearrange', genres: ['jump-up', 'liquid'], bpm: 174, description: 'Re-sequences any break into a two-step DnB pattern (kick 1 & 2.5-ish, snare 2 & 4).', steps: [sl(0), T, X, X, sl(2), T, X, X, X, X, sl(0), T, sl(2), T, X, sl(3)] },
  { id: 'ra-halfstep', name: 'Halfstep Re-chop', category: 'rearrange', genres: ['riddim', 'brostep'], bpm: 140, description: 'Kick on 1, snare on 3: the half-time dubstep grid out of any loop.', steps: [sl(0), T, T, T, X, X, X, X, sl(2), T, T, T, X, X, sl(0, { gain: 0.7 }), T] },
  { id: 'ra-reverse-tails', name: 'Reverse Tails', category: 'rearrange', genres: ['melodic-dubstep', 'liquid'], bpm: 140, description: 'The step before each snare plays the snare reversed — the classic suck-in.', steps: loop(16, { 3: rev({ slice: 2 }), 11: rev({ slice: 2 }) }) },
  { id: 'ra-backwards-bar', name: 'Backwards Bar', category: 'rearrange', genres: ['idm', 'glitch-hop'], bpm: 110, description: 'Slices in reverse order, each played forwards.', steps: Array.from({ length: 16 }, (_, i) => sl(15 - i)) },
  { id: 'ra-reverse-all', name: 'Reversed Loop', category: 'rearrange', genres: ['idm'], bpm: 110, description: 'Every slice reversed in place.', steps: Array.from({ length: 16 }, () => rev()) },
  { id: 'ra-octave-jumps', name: 'Octave Jumps', category: 'rearrange', genres: ['glitch-hop', 'idm'], bpm: 105, description: 'Slices pitched +12/−12 in a call-and-response pattern.', steps: Array.from({ length: 16 }, (_, i) => P({ pitch: [0, 12, 0, -12][i % 4] })) },
  { id: 'ra-pan-scatter', name: 'Pan Scatter', category: 'rearrange', genres: ['idm', 'glitch-hop'], bpm: 120, description: 'Each step thrown to a different place in the stereo field.', steps: Array.from({ length: 16 }, (_, i) => P({ pan: Math.sin(i * 2.4) * 0.9 })) },

  // ── Tape stops & glides ──────────────────────────────────────────────────
  { id: 'tp-stop-beat', name: 'Tape Stop 1 Beat', category: 'tape', genres: ['brostep', 'trap', 'neuro-dnb'], bpm: 140, description: 'The last beat winds down to a stop.', steps: loop(16, { 12: span({ act: 'tapeStop' }, 4) }) },
  { id: 'tp-stop-bar', name: 'Tape Stop 1 Bar', category: 'tape', genres: ['brostep', 'riddim'], bpm: 140, description: 'A full-bar power-down.', steps: span({ act: 'tapeStop' }, 16) },
  { id: 'tp-start', name: 'Tape Start', category: 'tape', genres: ['trap', 'breakbeat'], bpm: 140, description: 'The first beat spins up from nothing.', steps: loop(16, { 0: span({ act: 'tapeStart' }, 4) }) },
  { id: 'tp-stop-start', name: 'Brake & Go', category: 'tape', genres: ['jump-up', 'glitch-hop'], bpm: 174, description: 'Stop on beat 2, spin back up on beat 3.', steps: loop(16, { 4: span({ act: 'tapeStop' }, 4), 8: span({ act: 'tapeStart' }, 2) }) },
  { id: 'tp-dive', name: 'Pitch Dive', category: 'tape', genres: ['brostep', 'trap'], bpm: 140, description: 'The last half-bar dives two octaves.', steps: loop(16, { 8: span({ act: 'glide', glide: -24 }, 8) }) },
  { id: 'tp-rise', name: 'Pitch Rise', category: 'tape', genres: ['trap', 'melodic-dubstep'], bpm: 140, description: 'A beat that rises an octave into the next bar.', steps: loop(16, { 12: span({ act: 'glide', glide: 12 }, 4) }) },
  { id: 'tp-wobble-pitch', name: 'Warped Wow', category: 'tape', genres: ['idm', 'glitch-hop'], bpm: 100, description: 'Alternating small up/down glides like a warped record.', steps: Array.from({ length: 16 }, (_, i) => ({ act: 'glide', glide: i % 2 ? -1.5 : 1.5 } as SlicerStep)) },
  { id: 'tp-dj-brake', name: 'Turntable Brake', category: 'tape', genres: ['breakbeat', 'jungle'], bpm: 170, description: 'Half-bar brake on the downbeat of bar 2.', length: 32, steps: loop(32, { 24: span({ act: 'tapeStop' }, 8) }) },

  // ── Granular & freeze ────────────────────────────────────────────────────
  { id: 'gr-freeze-snare', name: 'Frozen Snare', category: 'granular', genres: ['melodic-dubstep', 'liquid'], bpm: 140, description: 'Snare frozen into a hanging granular cloud for the last beat.', steps: loop(16, { 12: span({ act: 'freeze', slice: 2, grain: 70, spray: 0.1 }, 4) }) },
  { id: 'gr-cloud-scan', name: 'Slow Scan Cloud', category: 'granular', genres: ['idm', 'liquid'], bpm: 90, description: 'The whole bar as a slow-moving grain cloud (10 % speed).', steps: span({ act: 'freeze', grain: 90, spray: 0.3, scan: 0.1 }, 16) },
  { id: 'gr-stutter-grains', name: 'Grain Stutter', category: 'granular', genres: ['idm'], bpm: 120, description: 'Short sprayed grains on every off-beat.', steps: Array.from({ length: 16 }, (_, i) => (i % 2 ? { act: 'freeze', grain: 25, spray: 0.6 } as SlicerStep : P())) },
  { id: 'gr-octave-pad', name: 'Octave Pad Freeze', category: 'granular', genres: ['melodic-dubstep', 'liquid'], bpm: 140, description: 'Freeze pitched up an octave: turns any vocal into a pad.', steps: span({ act: 'freeze', grain: 120, spray: 0.2, pitch: 12, scan: 0.05 }, 16) },
  { id: 'gr-dark-drone', name: 'Dark Drone Freeze', category: 'granular', genres: ['idm', 'neuro-dnb'], bpm: 140, description: 'Freeze an octave down with a closing low-pass.', steps: span({ act: 'freeze', grain: 150, spray: 0.4, pitch: -12, filter: -0.6 }, 16) },
  { id: 'gr-freeze-hits', name: 'Freeze Hits', category: 'granular', genres: ['glitch-hop'], bpm: 105, description: 'Every downbeat freezes for a beat — sustains a percussive loop.', steps: Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? { act: 'freeze', grain: 50, spray: 0.05, span: 3 } as SlicerStep : i % 4 === 3 ? P() : T)) },

  // ── Gates ────────────────────────────────────────────────────────────────
  { id: 'gt-trance', name: 'Trance Gate 1/16', category: 'gate', genres: ['breakbeat', 'melodic-dubstep'], bpm: 140, description: 'Classic on-off-on-off 1/32 gate over the whole loop.', steps: Array.from({ length: 16 }, () => P({ gate: 0b0101, gateDiv: 4 })) },
  { id: 'gt-dotted', name: 'Dotted Gate', category: 'gate', genres: ['trap', 'melodic-dubstep'], bpm: 140, description: 'A dotted-eighth chop pattern.', steps: Array.from({ length: 16 }, (_, i) => (i % 3 === 0 ? P() : i % 3 === 1 ? P({ gate: 0b0011, gateDiv: 4 }) : X)) },
  { id: 'gt-stutter-gate', name: 'Stutter Gate', category: 'gate', genres: ['brostep', 'riddim'], bpm: 140, description: 'Gated sub-steps tightening into the drop.', steps: [...Array.from({ length: 8 }, () => P({ gate: 0b0101, gateDiv: 4 })), ...Array.from({ length: 4 }, () => P({ gate: 0b0101_0101, gateDiv: 8 })), ...Array.from({ length: 4 }, () => P({ gate: 0x5555, gateDiv: 16 }))] },
  { id: 'gt-sidechain', name: 'Pump Gate', category: 'gate', genres: ['melodic-dubstep', 'liquid'], bpm: 140, description: 'Ducks the first sub-step of every beat, like a side-chain pump.', steps: Array.from({ length: 16 }, (_, i) => P({ gate: i % 4 === 0 ? 0b1110 : 0, gateDiv: 4 })) },
  { id: 'gt-random-chop', name: 'Random Chop', category: 'gate', genres: ['idm', 'glitch-hop'], bpm: 120, description: 'Pseudo-random chop masks per step.', steps: Array.from({ length: 16 }, (_, i) => P({ gate: [0b1101, 0b1011, 0b0111, 0b1001, 0b1110, 0b0110][i % 6], gateDiv: 4 })) },

  // ── Half-time, double-time & stretch ─────────────────────────────────────
  { id: 'ts-halftime', name: 'Half-time', category: 'timeshift', genres: ['riddim', 'brostep', 'trap'], bpm: 140, description: 'The loop at half speed, pitch kept (stretch).', timeMode: 'half', steps: span(P(), 16) },
  { id: 'ts-halftime-tape', name: 'Half-time Tape', category: 'timeshift', genres: ['trap', 'idm'], bpm: 140, description: 'Half speed and an octave down, tape style.', timeMode: 'half', warp: 'tape', steps: span(P(), 16) },
  { id: 'ts-doubletime', name: 'Double-time', category: 'timeshift', genres: ['jump-up', 'jungle'], bpm: 87, description: 'Double speed, pitch kept — turns 87 into 174.', timeMode: 'double', steps: span(P(), 16) },
  { id: 'ts-switch', name: 'Half / Double Switch', category: 'timeshift', genres: ['neuro-dnb', 'brostep'], bpm: 160, description: 'First half normal, then half-time for a beat, then double-time.', steps: [...loop(8, {}), ...span(P({ speed: 0.5 }), 4), ...span(P({ speed: 2 }), 4)] },
  { id: 'ts-pitch-up-keep', name: 'Up a Fifth (time kept)', category: 'timeshift', genres: ['liquid', 'melodic-dubstep'], bpm: 174, description: 'Transposes the loop +7 semitones without changing its length.', steps: span(P({ pitch: 7 }), 16) },
  { id: 'ts-pitch-down-keep', name: 'Down an Octave (time kept)', category: 'timeshift', genres: ['neuro-dnb', 'trap'], bpm: 140, description: 'Octave down, same groove length — heavier drums, same tempo.', steps: span(P({ pitch: -12 }), 16) },
  { id: 'ts-swing', name: 'Swung Re-grid', category: 'timeshift', genres: ['glitch-hop', 'breakbeat'], bpm: 100, description: 'Plays each 16th slice on a 28 % swing grid.', swing: 0.28, steps: loop(16, {}) },
  { id: 'ts-triplet-grid', name: 'Triplet Re-grid', category: 'timeshift', genres: ['idm', 'trap'], bpm: 140, description: 'Slices placed on a 1/16-triplet grid (24 steps per bar).', stepsPerBeat: 6, length: 24, steps: Array.from({ length: 24 }, (_, i) => sl(i % 16)) },

  // ── Effect sequences ─────────────────────────────────────────────────────
  { id: 'fx-crush-steps', name: 'Crush Steps', category: 'fx', genres: ['glitch-hop', 'idm', 'riddim'], bpm: 140, description: 'Bit-crush on the off-beats, with the bit depth stepping down.', fx: [{ type: 'bitcrush', params: { bits: 6, rateHz: 6000, mix: 100 }, lane: { param: 'bits', values: [null, 8, null, 6, null, 5, null, 4, null, 8, null, 6, null, 4, null, 3] } }], steps: Array.from({ length: 16 }, (_, i) => P({ fx: i % 2 })) },
  { id: 'fx-dub-throw', name: 'Dub Throw', category: 'fx', genres: ['jungle', 'liquid', 'melodic-dubstep'], bpm: 170, description: 'The last snare thrown into a dotted delay that keeps ringing.', fx: [{ type: 'delay', send: true, params: { time: 265, feedback: 55, tone: 3000, spread: 30, mix: 100 } }], steps: loop(16, { 12: P({ fx: 1 }) }) },
  { id: 'fx-reverb-tail', name: 'Reverb Throw', category: 'fx', genres: ['melodic-dubstep', 'trap'], bpm: 140, description: 'Beat 4 thrown into a big reverb while the dry stops.', fx: [{ type: 'reverb', send: true, params: { size: 3.5, decay: 5, mix: 100 } }], steps: loop(16, { 12: P({ fx: 1 }), 13: X, 14: X, 15: X }) },
  { id: 'fx-shift-ladder', name: 'Shifter Ladder', category: 'fx', genres: ['idm', 'neuro-dnb'], bpm: 160, description: 'A frequency shifter climbing step by step on the second half.', fx: [{ type: 'freqshift', params: { shift: 50, mix: 100 }, lane: { param: 'shift', values: [null, null, null, null, null, null, null, null, 40, 90, 160, 250, 400, 600, 900, 1300] } }], steps: Array.from({ length: 16 }, (_, i) => P({ fx: i >= 8 ? 1 : 0 })) },
  { id: 'fx-ring-chatter', name: 'Ring Chatter', category: 'fx', genres: ['idm', 'glitch-hop'], bpm: 120, description: 'Ring modulator on random steps, its frequency sampled per step.', fx: [{ type: 'ringmod', params: { freq: 300, mix: 100 }, lane: { param: 'freq', values: [80, 440, 120, 900, 60, 300, 1500, 200, 90, 700, 150, 1100, 70, 500, 250, 1800] } }], steps: Array.from({ length: 16 }, (_, i) => P({ fx: [0, 1, 0, 1, 1, 0, 1, 0][i % 8] })) },
  { id: 'fx-filter-build', name: 'Filter Build', category: 'fx', genres: ['brostep', 'melodic-dubstep', 'trap'], bpm: 140, description: 'High-pass opening over the bar while the last beat rolls.', steps: [...span(P({ filter: 0.7 }), 12), ...span(rep(4, 16, 4, { filter: 0.9 }), 4)] },
  { id: 'fx-flange-jet', name: 'Jet Flange', category: 'fx', genres: ['jungle', 'breakbeat'], bpm: 170, description: 'Flanger jet on the second bar half.', fx: [{ type: 'flanger', params: { rate: 0.3, depth: 0.9, feedback: 80, mix: 60 } }], steps: Array.from({ length: 16 }, (_, i) => P({ fx: i >= 8 ? 1 : 0 })) },
  { id: 'fx-comb-tones', name: 'Comb Tones', category: 'fx', genres: ['idm', 'neuro-dnb'], bpm: 140, description: 'A tuned comb playing a minor arpeggio over the drums.', fx: [{ type: 'comb', params: { freq: 220, feedback: 85, mix: 70 }, lane: { param: 'freq', values: [110, 130.8, 164.8, 220, 110, 130.8, 164.8, 220, 98, 116.5, 146.8, 196, 98, 116.5, 146.8, 196] } }], steps: Array.from({ length: 16 }, () => P({ fx: 1 })) },
  { id: 'fx-lofi-dips', name: 'Lo-fi Dips', category: 'fx', genres: ['glitch-hop', 'idm'], bpm: 90, description: 'Wobbly lo-fi tape on beats 2 and 4.', fx: [{ type: 'lofi', params: { filter: 2500, wow: 0.7, flutter: 0.5, crackle: 0.3, drive: 0.4, mix: 1 } }], steps: Array.from({ length: 16 }, (_, i) => P({ fx: (i >> 2) % 2 })) },
  { id: 'fx-chip-voice', name: 'Chipmunk Hits', category: 'fx', genres: ['glitch-hop', 'jump-up'], bpm: 174, description: 'Formant-shifted chipmunk on the fills.', fx: [{ type: 'chipmunk', params: { shift: 600, mix: 1 } }], steps: loop(16, { 13: P({ fx: 1 }), 14: rep(8, 8, 1, { fx: 1 }), 15: rep(16, 16, 1, { fx: 1 }) }) },
  { id: 'fx-stack-chaos', name: 'Chaos Stack', category: 'fx', genres: ['idm', 'neuro-dnb'], bpm: 160, description: 'Crusher, shifter, delay throw and reverse, all sequenced.', seed: 5, fx: [{ type: 'bitcrush', params: { bits: 5, rateHz: 8000, mix: 100 } }, { type: 'freqshift', params: { shift: 300, mix: 100 } }, { type: 'delay', send: true, params: { time: 190, feedback: 45, mix: 100 } }], steps: Array.from({ length: 16 }, (_, i) => [P(), P({ fx: 1 }), rep(8, 8, 1, { fx: 2 }), rev({ fx: 4 }), { act: 'shuffle', fx: 3 } as SlicerStep, P(), rep(16, 32, 1), P({ fx: 4 })][i % 8]) },

  // ── Resample chains (bounce, then chop the bounce) ───────────────────────
  { id: 'rs-roll-then-chop', name: 'Resample: Roll → Chop', category: 'resample', genres: ['brostep', 'riddim'], bpm: 140, description: 'First pass of a two-pass chain: half-time with rolls. Resample it, then run Break Edit A on the result.', timeMode: 'half', steps: loop(16, { 12: span(rep(4, 16), 4) }) },
  { id: 'rs-freeze-bed', name: 'Resample: Freeze Bed', category: 'resample', genres: ['melodic-dubstep', 'liquid', 'idm'], bpm: 140, description: 'Bounce a frozen octave-up cloud to use as a new source pad for slicing.', steps: span({ act: 'freeze', grain: 110, spray: 0.25, pitch: 12, scan: 0.08 }, 16) },
  { id: 'rs-crushed-loop', name: 'Resample: Crushed Loop', category: 'resample', genres: ['idm', 'glitch-hop'], bpm: 120, description: 'Bounce the loop through a crusher with shuffles — a new break to chop again.', seed: 9, fx: [{ type: 'bitcrush', params: { bits: 7, rateHz: 11000, mix: 100 } }], steps: Array.from({ length: 16 }, (_, i) => (i % 3 === 2 ? { act: 'shuffle', fx: 1 } as SlicerStep : P({ fx: 1 }))) },
];

export const SLICER_PROGRAM_COUNT = SLICER_PROGRAMS.length;

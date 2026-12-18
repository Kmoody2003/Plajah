// Pulse 8.3 — Discoveries: new sounds designed for the channel, heard first in someone's "only yours".
//
// Each discovery is one of our own engines (KLASMA, FULGUR, GRAVIS) taken somewhere its factory bank
// does not go: a base preset reshaped with raw engine parameters (SeatRecipe.engineParams, applied
// after the preset). A discovery only airs once it has passed the render probe
// (labs/pulse/momentProbe.ts, run in the pulse lab: no noise floor, no aliasing hash, no clicks, a healthy level
// and stereo image) — status 'gated'. Kenne's ear makes the final call: 'repertoire' keeps it for
// good (and it can then be added to the engine's own factory bank), 'retired' takes it off air.
//
// Credits read "Discovery · <name>" so the listener knows they heard something new.

import type { MomentVoice } from './casting';

export type DiscoveryStatus = 'candidate' | 'gated' | 'repertoire' | 'retired';

export interface Discovery {
  id: string;
  name: string;
  /** What it is, in one line, for the lab and the lower third. */
  idea: string;
  status: DiscoveryStatus;
  voice: MomentVoice;
}

// KLASMA = 3300 + offset (rust/plajah-audio params.rs; services/melos/instruments/klasma/params.ts KL_OFF)
const K = {
  ENGINE: 3301, FM_RATIO: 3304, FM_INDEX: 3305, FM_FEEDBACK: 3306, DETUNE: 3307, UNISON: 3308, WIDTH: 3309,
  CUTOFF: 3316, AMP_A: 3320, AMP_D: 3321, AMP_S: 3322, AMP_R: 3323,
  WOB_RATE: 3330, WOB_SYNC: 3331, WOB_SHAPE: 3332, WOB_DEPTH: 3333, WOB_DEST: 3334,
  GLIDE: 3348, MONO: 3349, CHORD: 3357,
  STEREO_MODE: 3367, STEREO_AMT: 3368, BASS_MONO: 3369,
  ARP_RATE: 3372, ARP_MODE: 3373, ARP_OCT: 3374, ARP_GATE: 3375, AIR: 3376, SHIMMER: 3377, GLITCH: 3378, GLITCH_RATE: 3379,
} as const;
const WOB_VOWEL = 8;

// FULGUR = 3100 + offset; GRAVIS = 3200 + offset
const F = { TONE: 3104, ATTACK: 3106, PICK_POS: 3107, SUSTAIN: 3111, FINGERS: 3113, VIBRATO: 3114, DOUBLE: 3137, ROOM: 3136, WIDTH: 3138 } as const;
const G = { PICKUP_BLEND: 3202, SUSTAIN: 3213, LEGATO: 3216, SLIDE: 3217, TONE: 3219, COMP: 3225 } as const;

const lyraFallback = (preset: string, credit: string) => ({ engine: 'lyra' as const, preset, credit, level: 0.66, verbSend: 0.5, delaySend: 0.3, sidechain: 0.2 });
const velaFallback = (preset: string, credit: string) => ({ engine: 'vela' as const, preset, credit, level: 0.64, verbSend: 0.55, delaySend: 0.3, sidechain: 0.22 });

export const DISCOVERIES: Discovery[] = [
  {
    id: 'glass-cathedral-bell',
    name: 'Glass Cathedral Bell',
    idea: 'An FM bell at a 3.5 ratio that blooms into an octave shimmer and a wide dimension stage.',
    status: 'gated', // 2026-12-11 probe: pass (rms -14.7 dB, air -50.6, 0 clicks, corr -0.15)
    voice: {
      role: 'mallet', tier: 1, range: [60, 91], fit: 'any', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'lead-shimmer-bell', credit: 'Discovery · Glass Cathedral Bell',
        level: 0.62, verbSend: 0.56, delaySend: 0.38, sidechain: 0.2,
        engineParams: [[K.ENGINE, 1], [K.FM_RATIO, 3.5], [K.FM_INDEX, 0.16], [K.UNISON, 2], [K.DETUNE, 0.06], [K.MONO, 0],
          [K.AMP_A, 0.002], [K.AMP_D, 1.6], [K.AMP_S, 0], [K.AMP_R, 1.4], [K.SHIMMER, 0.55], [K.AIR, 0.35],
          [K.STEREO_MODE, 3], [K.STEREO_AMT, 0.32], [K.BASS_MONO, 0]],
        fallback: velaFallback('kyoto-temple-rin', 'VELA (Kyoto Temple Rin)'),
      },
    },
  },
  {
    id: 'aria-wire',
    name: 'Aria Wire',
    idea: 'A singing vowel lead whose mouth opens and closes slowly by itself, gliding between notes.',
    status: 'gated', // 2026-12-11 probe: pass (rms -15.5 dB, air -52.9, 0 clicks, corr +0.41)
    voice: {
      role: 'lyrical', tier: 1, range: [60, 84], fit: 'any', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'lead-vowel-sing', credit: 'Discovery · Aria Wire',
        level: 0.66, verbSend: 0.5, delaySend: 0.34, sidechain: 0.18,
        engineParams: [[K.WOB_SYNC, 0], [K.WOB_RATE, 0.22], [K.WOB_SHAPE, 0], [K.WOB_DEPTH, 0.35], [K.WOB_DEST, WOB_VOWEL],
          [K.MONO, 1], [K.GLIDE, 0.07], [K.AMP_A, 0.04], [K.AMP_R, 0.6], [K.SHIMMER, 0.25], [K.AIR, 0.25],
          [K.STEREO_MODE, 3], [K.STEREO_AMT, 0.35], [K.BASS_MONO, 0]],
        fallback: lyraFallback('lyra-alto-flute-subtone', 'LYRA (Subtone Alto Flute)'),
      },
    },
  },
  {
    id: 'prism-rain',
    name: 'Prism Rain',
    idea: 'Held chords fall apart into a slow rain of their own notes across two octaves, shimmering.',
    status: 'gated', // 2026-12-11 probe: pass (rms -15.8 dB, air -53.8, 0 clicks, corr +0.03)
    voice: {
      role: 'pad', tier: 1, range: [52, 79], fit: 'any', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'arp-random-glass', credit: 'Discovery · Prism Rain',
        level: 0.6, verbSend: 0.58, delaySend: 0.36, sidechain: 0.2,
        engineParams: [[K.ARP_RATE, 4], [K.ARP_MODE, 2], [K.ARP_OCT, 2], [K.ARP_GATE, 0.45], [K.CHORD, 0],
          [K.AMP_A, 0.003], [K.AMP_D, 0.5], [K.AMP_S, 0.2], [K.AMP_R, 0.9], [K.SHIMMER, 0.4], [K.AIR, 0.3],
          [K.STEREO_MODE, 3], [K.STEREO_AMT, 0.6], [K.BASS_MONO, 0]],
        fallback: velaFallback('vela-arp-crystal-harp', 'VELA (Crystal Harp)'),
      },
    },
  },
  {
    id: 'choir-of-wires',
    name: 'Choir of Wires',
    idea: 'Five detuned vowel voices breathing in together: a choir that was never human.',
    status: 'gated', // 2026-12-11 probe: pass (rms -15.4 dB, air -57.6, 0 clicks, corr -0.04)
    voice: {
      role: 'choir', tier: 1, range: [50, 79], fit: 'any', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'stab-vowel-choir', credit: 'Discovery · Choir of Wires',
        level: 0.66, verbSend: 0.6, delaySend: 0.22, sidechain: 0.22,
        engineParams: [[K.CHORD, 0], [K.UNISON, 5], [K.DETUNE, 0.22], [K.WIDTH, 1], [K.AMP_A, 0.35], [K.AMP_D, 1], [K.AMP_S, 0.85], [K.AMP_R, 1.6],
          [K.WOB_SYNC, 0], [K.WOB_RATE, 0.12], [K.WOB_SHAPE, 0], [K.WOB_DEPTH, 0.4], [K.WOB_DEST, WOB_VOWEL],
          [K.SHIMMER, 0.3], [K.STEREO_MODE, 3], [K.STEREO_AMT, 0.32], [K.BASS_MONO, 0]],
        fallback: velaFallback('glass-choir', 'VELA (Glass Choir)'),
      },
    },
  },
  {
    id: 'starlight-kalimba',
    name: 'Starlight Kalimba',
    idea: 'A thumb-piano made of FM at a 7:1 ratio: a soft tine, then air and a faint octave halo.',
    status: 'candidate', // 2026-12-11 probe: held (v2 fizz fixed at -52 dB, still 5 clicks)
    voice: {
      role: 'mallet', tier: 1, range: [57, 88], fit: 'any', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'lead-future-pluck', credit: 'Discovery · Starlight Kalimba',
        level: 0.62, verbSend: 0.5, delaySend: 0.4, sidechain: 0.22,
        // v2: ratio 7 with a 1 ms attack fizzed above 14 kHz and clicked; 4:1 with a 4 ms tine keeps
        // the thumb-piano bark and loses the glare.
        engineParams: [[K.ENGINE, 1], [K.FM_RATIO, 4], [K.FM_INDEX, 0.09], [K.FM_FEEDBACK, 0], [K.CUTOFF, 0.66], [K.MONO, 0], [K.UNISON, 1],
          [K.AMP_A, 0.004], [K.AMP_D, 0.55], [K.AMP_S, 0], [K.AMP_R, 0.45], [K.AIR, 0.2], [K.SHIMMER, 0.2],
          [K.STEREO_MODE, 1], [K.STEREO_AMT, 0.3], [K.BASS_MONO, 0]],
        fallback: velaFallback('vela-arp-kalimba-organic', 'VELA (Organic Kalimba)'),
      },
    },
  },
  {
    id: 'data-rain',
    name: 'Data Rain',
    idea: 'Bleeps that now and then trip over themselves: the computer improvising in time.',
    status: 'candidate', // 2026-12-11 probe: held (53 clicks, fizz -34 dB: the glitch retrigger jumps the waveform)
    voice: {
      role: 'glitch', tier: 1, range: [60, 88], fit: 'club', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'glitch-data-bleeps', credit: 'Discovery · Data Rain',
        level: 0.58, verbSend: 0.36, delaySend: 0.42, sidechain: 0.28,
        // v2: half the glitch, a softer top and a 3 ms attack so the retriggers stop clicking.
        engineParams: [[K.GLITCH, 0.15], [K.GLITCH_RATE, 2], [K.CUTOFF, 0.6], [K.AMP_A, 0.003], [K.SHIMMER, 0.25], [K.STEREO_MODE, 3], [K.STEREO_AMT, 0.5], [K.BASS_MONO, 0]],
        fallback: { engine: 'volta', preset: 'volta-arp-future-sparkle', credit: 'VOLTA (Future Sparkle Arp)', level: 0.6, verbSend: 0.34, delaySend: 0.42, sidechain: 0.3 },
      },
    },
  },
  {
    id: 'ebow-cathedral',
    name: 'Ebow Cathedral',
    idea: 'The electric guitar with endless sustain and no pick attack, swelling like a bowed string in a stone room.',
    status: 'gated', // 2026-12-11 probe: pass (rms -15.3 dB, air -105, 0 clicks, corr -0.02)
    voice: {
      role: 'lyrical', tier: 1, range: [52, 84], fit: 'any', discovery: true,
      recipe: {
        engine: 'fulgur', preset: 'lead-singing-neck', credit: 'Discovery · Ebow Cathedral',
        level: 0.66, verbSend: 0.52, delaySend: 0.34, sidechain: 0.18,
        engineParams: [[F.SUSTAIN, 1], [F.ATTACK, 0.08], [F.PICK_POS, 0.85], [F.FINGERS, 1], [F.VIBRATO, 0.35], [F.TONE, 0.7], [F.DOUBLE, 0], [F.ROOM, 0.55], [F.WIDTH, 0.6]],
        fallback: lyraFallback('lyra-1734-guarneri-cello', 'LYRA (Guarneri Cello)'),
      },
    },
  },
  {
    id: 'fretless-moon',
    name: 'Fretless Moon',
    idea: 'A fretless bass on the bridge pickup, every note sliding into the next like a voice.',
    status: 'candidate', // 2026-12-11 probe: held (4 clicks on the 16th run)
    voice: {
      role: 'bassLead', tier: 1, range: [36, 64], fit: 'any', discovery: true,
      recipe: {
        engine: 'gravis', preset: 'fusion-fretless-singing', credit: 'Discovery · Fretless Moon',
        level: 0.82, verbSend: 0.26, delaySend: 0.2, sidechain: 0.28,
        // v2: slower slides (the fast ones jumped and clicked on 16ths).
        engineParams: [[G.PICKUP_BLEND, 0.85], [G.TONE, 0.7], [G.COMP, 0.55], [G.LEGATO, 1], [G.SLIDE, 0.3], [G.SUSTAIN, 0.9]],
        fallback: lyraFallback('lyra-upright', 'LYRA (Upright Bass)'),
      },
    },
  },
  {
    id: 'sultry-velvet-upright',
    name: 'Sultry Velvet Upright',
    idea: 'Woody acoustic-style upright bass plucked softly over the neck with warm 150–380 Hz resonance for seductive noir breakdowns.',
    status: 'gated', // 2026-12-14 WASM probe: pass (held -30.5 dB, peak -13.6 dB, tail5s -95.1 dB, 0 nonFinite)
    voice: {
      role: 'bassLead', tier: 1, range: [33, 58], fit: 'any', discovery: true,
      recipe: {
        engine: 'gravis', preset: 'pulse-sultry-upright', credit: 'Discovery · Sultry Velvet Upright',
        level: 0.84, verbSend: 0.16, delaySend: 0.12, sidechain: 0.24,
        fallback: { engine: 'lyra', preset: 'lyra-pulse-velvet-upright', credit: 'LYRA (Pulse Velvet Upright)', level: 0.82, verbSend: 0.16, delaySend: 0.12, sidechain: 0.24 },
      },
    },
  },
  {
    id: 'ritual-scat-heckler',
    name: 'Ritual Scat Heckler',
    idea: 'Short percussive talking-vowel chop that dances between dry hand drums and footwork rimshots like a playful heckler.',
    status: 'gated', // 2026-12-14 WASM probe: pass (held -23.8 dB, peak -6.4 dB, tail5s -200.0 dB, 0 nonFinite)
    voice: {
      role: 'glitch', tier: 1, range: [55, 81], fit: 'club', discovery: true,
      recipe: {
        engine: 'klasma', preset: 'pulse-ritual-scat-chop', credit: 'Discovery · Ritual Scat Heckler',
        level: 0.62, verbSend: 0.22, delaySend: 0.30, sidechain: 0.34,
        fallback: velaFallback('vela-pulse-temple-oud', 'VELA (Pulse Ritual Temple Oud)'),
      },
    },
  },
  {
    id: 'noir-velvet-trumpet',
    name: 'Noir Velvet Trumpet',
    idea: 'Smoky, weeping late-night muted jazz trumpet from High-Speed Ritual breakdowns, gliding over lush strings and echoing oud.',
    status: 'gated', // 2026-12-14 WASM probe: pass (held -16.0 dB, peak -5.8 dB, tail5s -48.4 dB, drop 32.5 dB, 0 nonFinite)
    voice: {
      role: 'lyrical', tier: 1, range: [56, 82], fit: 'any', discovery: true,
      recipe: {
        engine: 'lyra', preset: 'lyra-pulse-noir-trumpet', credit: 'Discovery · Noir Velvet Trumpet',
        level: 0.68, verbSend: 0.44, delaySend: 0.30, sidechain: 0.16,
      },
    },
  },
  {
    id: 'apex-brass-section-punch',
    name: 'Apex Brass Section Punch',
    idea: 'Explosive 8-player flared-bell brass section stabs calibrated from Block Party King, Rodeo of the Damned, and Heel to the Dirt.',
    status: 'gated',
    voice: {
      role: 'brass', tier: 1, range: [48, 81], fit: 'any', discovery: true,
      recipe: {
        engine: 'cornu', preset: 'cornu-pulse-apex-horn-stabs', credit: 'Discovery · Apex Brass Section Punch',
        level: 0.72, verbSend: 0.28, delaySend: 0.14, sidechain: 0.22,
        fallback: lyraFallback('lyra-pulse-apex-brass-fanfare', 'LYRA (Pulse Apex Brass Fanfare)'),
      },
    },
  },
  {
    id: 'apex-lush-cinema-strings',
    name: 'Apex Lush Cinema Strings',
    idea: 'Sweeping 16-player silky cinema string orchestra voiced cleanly above 220 Hz to soar over dry club drums and 808 subs.',
    status: 'gated',
    voice: {
      role: 'brass', tier: 1, range: [48, 86], fit: 'any', discovery: true,
      recipe: {
        engine: 'arco', preset: 'arco-pulse-apex-lush-strings', credit: 'Discovery · Apex Lush Cinema Strings',
        level: 0.72, verbSend: 0.42, delaySend: 0.16, sidechain: 0.18,
        fallback: lyraFallback('lyra-pulse-velvet-strings', 'LYRA (Pulse Lush Velvet Strings)'),
      },
    },
  },
];

/** Discoveries that may air. */
export const airingDiscoveries = (): Discovery[] => DISCOVERIES.filter((d) => d.status === 'gated' || d.status === 'repertoire');

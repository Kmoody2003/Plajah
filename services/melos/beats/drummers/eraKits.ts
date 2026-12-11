// Era kits — the sound a style's records were made with, built from MEKA's Drum Synth (no samples
// to fetch, so they load instantly and work offline). Two characters:
//   · drum-machine kits: analog-model kicks with a pitch sweep, oscillator-and-noise snares, six-
//     oscillator metal hats, handclaps from noise bursts — the 808/909 family of sounds, and the
//     early-'80s electro machines;
//   · early-sampler kits: the same drums through a sampler of the time — dusty, saturated bodies,
//     12-bit crush and a low sample rate (a Bit-8 insert on each pad: bits + rate), a lowpass where
//     the old converters rolled off, and the pitch-down that came from playing a sped-up record slow.
// They sit on the drummer layout (roles.ts), so every drummer groove lands on the right pads. The
// recorded MEKA kits (factoryKitData.ts) stay the acoustic choice; a preset names one when it suits.
// Pure.

import type { FxInstance } from '../fx/devices';
import { addPadBank, type GrooveDoc, type PadConfig } from '../grooveDoc';
import { newDrumSynth, setPadDrumSynth, type DrumEngine } from '../drumSynth';
import { applyUserKit, type UserKit } from '../kits/applyKit';
import { DRUM_ROLES, ROLE_LABEL, ROLE_SLOT, type DrumRole } from './roles';

export interface EraPad {
  engine: DrumEngine;
  model: string;
  params?: Record<string, number>;
  name?: string;
  gainDb?: number;
  pan?: number;
  semis?: number;
}

export interface EraKit {
  id: string;
  name: string;
  era: string;
  blurb: string;
  color: string;
  character: 'machine' | 'sampler';
  /** Sampler grit on every pad: bit depth, sample-rate grime (Hz), lowpass, and a pitch-down. */
  grit?: { bits: number; rateHz: number; lowpassHz: number; semis: number; mix?: number };
  pads: Partial<Record<DrumRole, EraPad>>;
}

const HAT_CHOKE = 1;
const ROLE_COLOR: Record<DrumRole, string> = {
  kick: '#FF8C00', kick2: '#FF8C00', sub: '#D40055', tomLow: '#FFB86B', snare: '#00DAF3', clap: '#00DAF3', snare2: '#00DAF3', rim: '#D0BCFF',
  chat: '#F5F0FA', ohat: '#F5F0FA', phat: '#F5F0FA', ride: '#E8E2A8', tomHi: '#FFB86B', tomMid: '#FFB86B', crash: '#E8E2A8', perc: '#D0BCFF',
};

// Shared machine voices, tuned per kit below.
const tr8: Partial<Record<DrumRole, EraPad>> = {
  kick: { engine: 'kick', model: 'analog', params: { tune: 48, decay: 0.9, pitchAmt: 20, pitchDecay: 0.04, click: 0.15, drive: 0.1 } },
  kick2: { engine: 'kick', model: 'analog', params: { tune: 56, decay: 0.35, pitchAmt: 24, pitchDecay: 0.03, click: 0.3 } },
  sub: { engine: 'kick', model: 'sub', params: { tune: 44, decay: 2.2, pitchAmt: 12, pitchDecay: 0.06, click: 0 }, name: '808' },
  snare: { engine: 'snare', model: 'analog', params: { tune: 180, decay: 0.14, noiseDecay: 0.2, mix: 0.55, snap: 0.45 } },
  clap: { engine: 'clap', model: 'analog', params: { tune: 1200, decay: 0.3, bursts: 4 } },
  snare2: { engine: 'snare', model: 'analog', params: { tune: 240, decay: 0.08, noiseDecay: 0.12, mix: 0.4, snap: 0.7 }, name: 'Rimshot' },
  rim: { engine: 'snare', model: 'metal', params: { tune: 420, decay: 0.04, noiseDecay: 0.03, mix: 0.1 }, name: 'Side Stick' },
  chat: { engine: 'hat', model: 'metal', params: { decay: 0.05, tone: 0.6 } },
  ohat: { engine: 'hat', model: 'metal', params: { decay: 0.45, tone: 0.6 } },
  phat: { engine: 'hat', model: 'metal', params: { decay: 0.03, tone: 0.45 }, gainDb: -4 },
  ride: { engine: 'hat', model: 'hybrid', params: { tune: -5, decay: 1.6, tone: 0.5, ring: 0.7, mix: 0.25 } },
  tomHi: { engine: 'tom', model: 'analog', params: { tune: 200, decay: 0.35 }, pan: -0.25 },
  tomMid: { engine: 'tom', model: 'analog', params: { tune: 140, decay: 0.4 }, pan: 0 },
  tomLow: { engine: 'tom', model: 'analog', params: { tune: 95, decay: 0.5 }, pan: 0.25 },
  crash: { engine: 'hat', model: 'hybrid', params: { tune: 2, decay: 1.8, tone: 0.7, ring: 0.5, mix: 0.6 } },
  perc: { engine: 'perc', model: 'fm', params: { tune: 560, decay: 0.12, ratio: 1.48, fm: 0.35 }, name: 'Cowbell' },
};

const tr9: Partial<Record<DrumRole, EraPad>> = {
  ...tr8,
  kick: { engine: 'kick', model: 'analog', params: { tune: 52, decay: 0.42, pitchAmt: 30, pitchDecay: 0.025, click: 0.55, drive: 0.25 } },
  snare: { engine: 'snare', model: 'analog', params: { tune: 200, decay: 0.12, noiseDecay: 0.24, mix: 0.75, snap: 0.6, tone: 0.65 } },
  chat: { engine: 'hat', model: 'hybrid', params: { decay: 0.045, tone: 0.75, mix: 0.6 } },
  ohat: { engine: 'hat', model: 'hybrid', params: { decay: 0.38, tone: 0.75, mix: 0.6 } },
  ride: { engine: 'hat', model: 'hybrid', params: { tune: -3, decay: 1.4, tone: 0.65, ring: 0.6, mix: 0.35 } },
  perc: { engine: 'perc', model: 'shaker', params: { tune: 2400, decay: 0.08 }, name: 'Shaker' },
};

const acoustic: Partial<Record<DrumRole, EraPad>> = {
  kick: { engine: 'kick', model: 'acoustic', params: { tune: 58, decay: 0.45, click: 0.4 } },
  kick2: { engine: 'kick', model: 'acoustic', params: { tune: 64, decay: 0.3, click: 0.25 } },
  sub: { engine: 'kick', model: 'sub', params: { tune: 46, decay: 1.4, pitchAmt: 8, click: 0 }, name: 'Sub' },
  snare: { engine: 'snare', model: 'acoustic', params: { tune: 190, decay: 0.18, noiseDecay: 0.26, mix: 0.6, snap: 0.5 } },
  clap: { engine: 'clap', model: 'room', params: { tune: 1300, decay: 0.35 } },
  snare2: { engine: 'snare', model: 'acoustic', params: { tune: 215, decay: 0.12, noiseDecay: 0.18, snap: 0.85, mix: 0.5 }, name: 'Rimshot' },
  rim: { engine: 'snare', model: 'metal', params: { tune: 380, decay: 0.05, noiseDecay: 0.04, mix: 0.15 }, name: 'Side Stick' },
  chat: { engine: 'hat', model: 'hybrid', params: { decay: 0.07, tone: 0.55, mix: 0.5 } },
  ohat: { engine: 'hat', model: 'hybrid', params: { decay: 0.6, tone: 0.55, mix: 0.5 } },
  phat: { engine: 'hat', model: 'hybrid', params: { decay: 0.04, tone: 0.4, mix: 0.6 }, gainDb: -5 },
  ride: { engine: 'hat', model: 'metal', params: { tune: -7, decay: 1.9, tone: 0.45, ring: 0.8, mix: 0.2 } },
  tomHi: { engine: 'tom', model: 'acoustic', params: { tune: 180, decay: 0.45, noise: 0.25 }, pan: -0.3 },
  tomMid: { engine: 'tom', model: 'acoustic', params: { tune: 130, decay: 0.55, noise: 0.25 }, pan: 0 },
  tomLow: { engine: 'tom', model: 'acoustic', params: { tune: 88, decay: 0.75, noise: 0.25 }, pan: 0.3 },
  crash: { engine: 'hat', model: 'hybrid', params: { tune: -2, decay: 2, tone: 0.55, ring: 0.45, mix: 0.7 } },
  perc: { engine: 'perc', model: 'shaker', params: { tune: 2200, decay: 0.09 }, name: 'Tambourine' },
};

const dusty: Partial<Record<DrumRole, EraPad>> = {
  ...acoustic,
  kick: { engine: 'kick', model: 'dusty', params: { tune: 54, decay: 0.38, pitchAmt: 14, click: 0.3, drive: 0.35 } },
  kick2: { engine: 'kick', model: 'dusty', params: { tune: 60, decay: 0.28, pitchAmt: 10, click: 0.2, drive: 0.3 } },
  snare: { engine: 'snare', model: 'acoustic', params: { tune: 175, decay: 0.2, noiseDecay: 0.3, mix: 0.65, snap: 0.55, drive: 0.35 } },
  snare2: { engine: 'snare', model: 'bit', params: { tune: 210, decay: 0.12, noiseDecay: 0.2, snap: 0.7 }, name: 'Rimshot' },
  chat: { engine: 'hat', model: 'noise', params: { decay: 0.06, tone: 0.45 } },
  ohat: { engine: 'hat', model: 'noise', params: { decay: 0.5, tone: 0.45 } },
};

export const ERA_KITS: EraKit[] = [
  { id: 'era-tr8', name: 'Boom Machine', era: 'Early-’80s drum machine', color: '#FF8C00', character: 'machine',
    blurb: 'Analog boom kick, long 808 sub, buzzy snare, metal hats, cowbell — the classic machine sound.', pads: tr8 },
  { id: 'era-tr9', name: 'Punch Machine', era: 'Mid-’80s drum machine', color: '#FFB86B', character: 'machine',
    blurb: 'Clicky, driven kick, bright noisy snare, hybrid hats and ride — house and techno’s engine room.', pads: tr9 },
  { id: 'era-electro', name: 'Electro Box', era: 'Early-’80s electro', color: '#00DAF3', character: 'machine',
    blurb: 'Short tight kicks, a big clap, zappy toms and cowbell for robotic electro breaks.',
    pads: { ...tr8, kick: { engine: 'kick', model: 'analog', params: { tune: 60, decay: 0.3, pitchAmt: 30, pitchDecay: 0.02, click: 0.4 } },
      tomHi: { engine: 'tom', model: 'fm', params: { tune: 260, decay: 0.25, pitchAmt: 14, fm: 0.4 } },
      tomMid: { engine: 'tom', model: 'fm', params: { tune: 180, decay: 0.3, pitchAmt: 14, fm: 0.4 } },
      tomLow: { engine: 'tom', model: 'fm', params: { tune: 120, decay: 0.35, pitchAmt: 14, fm: 0.4 } } } },
  { id: 'era-trap', name: 'Trap 808', era: '2010s trap', color: '#D40055', character: 'machine',
    blurb: 'Long sliding 808, hard clap-snare, crisp tight hats built for rolls.',
    pads: { ...tr8, kick: { engine: 'kick', model: 'analog', params: { tune: 55, decay: 0.3, pitchAmt: 28, click: 0.5, drive: 0.3 } },
      sub: { engine: 'kick', model: 'sub', params: { tune: 42, decay: 2.8, pitchAmt: 14, pitchDecay: 0.08, click: 0, drive: 0.25 }, name: '808' },
      snare: { engine: 'snare', model: 'analog', params: { tune: 210, decay: 0.12, noiseDecay: 0.18, mix: 0.7, snap: 0.75, drive: 0.2 } },
      chat: { engine: 'hat', model: 'noise', params: { decay: 0.035, tone: 0.8 } } } },
  { id: 'era-rnb', name: 'Silk Machine', era: '2000s R&B', color: '#D0BCFF', character: 'machine',
    blurb: 'Round kick, finger-snap clap, crisp short hats, a tick of a rim — clean and close.',
    pads: { ...tr9, kick: { engine: 'kick', model: 'analog', params: { tune: 50, decay: 0.55, pitchAmt: 16, click: 0.2 } },
      clap: { engine: 'clap', model: 'analog', params: { tune: 2400, decay: 0.12, bursts: 2, spread: 0.006 }, name: 'Snap Clap' },
      chat: { engine: 'hat', model: 'noise', params: { decay: 0.03, tone: 0.85 } } } },
  { id: 'era-sp12', name: 'Dust Sampler', era: 'Late-’80s sampler', color: '#C9A15B', character: 'sampler',
    blurb: 'Golden-era boom bap: dusty drums through a 12-bit, low-rate sampler, pitched down and gritty.',
    grit: { bits: 12, rateHz: 7500, lowpassHz: 7000, semis: -2 }, pads: dusty },
  { id: 'era-crunch', name: 'Crunch Sampler', era: '’90s sampler', color: '#9B7BFF', character: 'sampler',
    blurb: 'Warmer 12-bit crunch, a fatter kick and snare — the mid-’90s sampler sound.',
    grit: { bits: 12, rateHz: 11000, lowpassHz: 10500, semis: -1, mix: 70 }, pads: { ...dusty, kick: { engine: 'kick', model: 'dusty', params: { tune: 50, decay: 0.5, pitchAmt: 12, click: 0.25, drive: 0.45 } } } },
  { id: 'era-jungle', name: 'Chop Sampler', era: 'Early-’90s jungle', color: '#00C48C', character: 'sampler',
    blurb: 'A funk kit sampled off vinyl and sped up: bright tight snare, grainy hats, gritty 12-bit.',
    grit: { bits: 12, rateHz: 9000, lowpassHz: 9000, semis: 2 }, pads: { ...dusty, ride: acoustic.ride } },
  { id: 'era-studio', name: 'Studio Kit', era: 'Any decade, played live', color: '#E8E2A8', character: 'machine',
    blurb: 'A modelled acoustic kit — kick, snares, toms, ride and crash — for when no recorded kit is loaded.', pads: acoustic },
  { id: 'era-neo', name: 'Warm Room', era: 'Neo-soul', color: '#E86A33', character: 'sampler',
    blurb: 'Soft, warm acoustic kit, rolled-off top, a little tape-ish grit — round and close.',
    grit: { bits: 14, rateHz: 14000, lowpassHz: 8500, semis: -1, mix: 45 },
    pads: { ...acoustic, snare: { engine: 'snare', model: 'acoustic', params: { tune: 170, decay: 0.2, noiseDecay: 0.28, mix: 0.5, snap: 0.3, drive: 0.1 } } } },
];

export const eraKitById = (id: string) => ERA_KITS.find((k) => k.id === id);

const fxId = () => `fx${Math.random().toString(36).slice(2, 9)}`;

/** The Bit-8 insert a sampler kit puts on every pad. */
export function gritInsert(grit: NonNullable<EraKit['grit']>): FxInstance {
  return { id: fxId(), type: 'bitcrush', on: true, params: { bits: grit.bits, rateHz: grit.rateHz, mix: grit.mix ?? 100 } };
}

/** An era kit as a portable MEKA kit (16 pads on the drummer layout). */
export function eraKitToUserKit(kit: EraKit): UserKit {
  const pads: UserKit['pads'] = Array.from({ length: 16 }, () => null);
  for (const role of DRUM_ROLES) {
    const ep = kit.pads[role];
    if (!ep) continue;
    const pad: Omit<PadConfig, 'id' | 'instrumentTrackId' | 'inserts' | 'sends' | 'stepFx'> = {
      name: ep.name ?? ROLE_LABEL[role],
      color: ROLE_COLOR[role],
      source: 'synth',
      sample: null,
      group: 0,
      choke: role === 'chat' || role === 'ohat' || role === 'phat' ? HAT_CHOKE : 0,
      gainDb: ep.gainDb ?? 0,
      pan: ep.pan ?? 0,
      pitchSemis: (ep.semis ?? 0) + (kit.grit?.semis ?? 0),
      startSec: 0,
      env: { attackMs: 0, holdMs: 0, decayMs: 400, sustain: 0, releaseMs: 80 },
      filter: kit.grit ? { type: 'lowpass', cutoff: kit.grit.lowpassHz, q: 0.7 } : { type: 'off', cutoff: 8000, q: 0.8 },
      velCurve: 'linear',
      empty: false,
      mute: false,
    };
    setPadDrumSynth(pad, newDrumSynth(ep.engine, ep.model, ep.params ?? {}));
    pads[ROLE_SLOT[role]] = pad;
  }
  return { id: kit.id, name: kit.name, savedAt: 0, color: kit.color, pads };
}

/** Load an era kit into Group `bank`, with the sampler grit insert on each pad when it has one. */
export function applyEraKit(doc: GrooveDoc, bank: number, kit: EraKit): void {
  while (doc.kit.length < (bank + 1) * 16) addPadBank(doc.kit);
  applyUserKit(doc, bank, eraKitToUserKit(kit));
  for (let slot = 0; slot < 16; slot++) {
    const pad = doc.kit[bank * 16 + slot];
    if (!pad || pad.empty) continue;
    const others = (pad.inserts ?? []).filter((f) => f.type !== 'bitcrush');
    pad.inserts = kit.grit ? [gritInsert(kit.grit), ...others] : others;
  }
}

// Hardware pad controllers → MEKA pads, with no setup.
//
// Plug a pad controller in and hit a pad: the matching MEKA pad plays. MEKA's pads are already
// in hardware order (pad 1 bottom-left, rows left to right, bottom to top), so the bottom-left
// pad on the hardware is pad 1 on screen. The controller is recognised from the name the
// device reports; a drum-channel (MIDI channel 10) source is treated as pads whatever its name.
// Pads follow the Group you're on: on Group B, hardware pad 1 is MEKA pad 17.

import type { DetectedDeviceType } from '../../components/plajahPixels/services/midiService';

/** How a controller's pads are numbered. */
export type PadLayout =
  /** 16 pads sending 16 notes in a row from the bottom-left (C1..D#2 by default, or C3..D#4). */
  | 'pads16'
  /** An 8×8 grid numbered in rows of 8 from note 36, bottom row first. */
  | 'grid8'
  /** An 8×8 grid in "programmer" numbering: row r, column c → note 10·r + c (r, c from 1). */
  | 'grid10';

interface PadProfile { match: RegExp; layout: PadLayout }

// Order matters: the first match wins. The grid devices are matched before the plain pad ones.
const PROFILES: PadProfile[] = [
  { match: /\bpush\b/, layout: 'grid8' },
  { match: /launchpad/, layout: 'grid10' },
  { match: /maschine|mikro|\bmpd|\bmpc|\bmpk|\blpd|beatstep|nanopad|padkontrol|launchkey|\batom\b|trigger ?finger|\bfire\b|\bspd|drum ?pad|\bpads?\b/, layout: 'pads16' },
];

/** The pad layout of a connected device, or null when it isn't a recognised pad controller. */
export function padLayoutFor(deviceName: string, deviceType?: DetectedDeviceType): PadLayout | null {
  // Maschine Studio and Jam keep their own premaps (midiMap.padForDevice).
  if (deviceType === 'maschine_studio' || deviceType === 'maschine_jam') return null;
  const n = (deviceName || '').toLowerCase();
  for (const p of PROFILES) if (p.match.test(n)) return p.layout;
  return null;
}

/** Pad 0–15 (bottom-left origin, MEKA order) for a note on a layout, or -1 when it isn't a pad. */
export function padIndexForNote(layout: PadLayout, note: number): number {
  if (layout === 'pads16') {
    if (note >= 36 && note <= 51) return note - 36;
    if (note >= 60 && note <= 75) return note - 60;   // pad templates that start at C3
    return -1;
  }
  if (layout === 'grid8') {
    if (note < 36 || note > 99) return -1;
    const row = Math.floor((note - 36) / 8), col = (note - 36) % 8;
    return row < 4 && col < 4 ? row * 4 + col : -1;
  }
  // grid10: the 4×4 drum block a grid shows in its drum mode (36..51), else programmer numbering.
  if (note >= 36 && note <= 51) return note - 36;
  const row = Math.floor(note / 10), col = note % 10;
  if (row >= 1 && row <= 4 && col >= 1 && col <= 4) return (row - 1) * 4 + (col - 1);
  return -1;
}

/** MIDI channel 10 (index 9) is the drum channel: pads on any device that sends there. */
export const DRUM_CHANNEL = 9;

/** A drum-channel note in the pad octave, as a pad 0–15, else -1. */
export function drumChannelPad(channel: number, note: number): number {
  return channel === DRUM_CHANNEL && note >= 36 && note <= 51 ? note - 36 : -1;
}

/** Hardware pad 0–15 → the MEKA pad on the Group you're on (falls back to Group A if that Group
 *  has no pad there). */
export function padInGroup(hwPad: number, selectedPad: number, kitLength: number): number {
  const target = Math.floor(Math.max(0, selectedPad) / 16) * 16 + hwPad;
  return target < kitLength ? target : hwPad;
}

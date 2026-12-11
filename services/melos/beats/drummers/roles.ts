// Drum roles — what a drummer plays (kick, snare, ride…) as opposed to where it lives on a kit.
// A drummer performs roles; a kit layout turns roles into pads. The drummer layout keeps MEKA's
// starter-kit slots where they overlap (kick 0, sub 2, snare 4, clap 5, rim 7, hats 8/9), so a
// drummer groove also plays on the default kit, and adds toms, ride, pedal hat and crash.
// For any other kit in a Group (a recorded MEKA kit, an imported folder) the pads are matched to
// roles by name, with sensible stand-ins when a kit has no such drum. Pure.

import type { GrooveDoc } from '../grooveDoc';

export type DrumRole =
  | 'kick' | 'kick2' | 'sub' | 'tomLow'
  | 'snare' | 'clap' | 'snare2' | 'rim'
  | 'chat' | 'ohat' | 'phat' | 'ride'
  | 'tomHi' | 'tomMid' | 'crash' | 'perc';

export const DRUM_ROLES: DrumRole[] = ['kick', 'kick2', 'sub', 'tomLow', 'snare', 'clap', 'snare2', 'rim', 'chat', 'ohat', 'phat', 'ride', 'tomHi', 'tomMid', 'crash', 'perc'];

/** The drummer kit layout: role → pad slot within a Group (era kits are built on it). */
export const ROLE_SLOT: Record<DrumRole, number> = {
  kick: 0, kick2: 1, sub: 2, tomLow: 3,
  snare: 4, clap: 5, snare2: 6, rim: 7,
  chat: 8, ohat: 9, phat: 10, ride: 11,
  tomHi: 12, tomMid: 13, crash: 14, perc: 15,
};

export const ROLE_LABEL: Record<DrumRole, string> = {
  kick: 'Kick', kick2: 'Kick 2', sub: '808 / Sub', tomLow: 'Floor Tom',
  snare: 'Snare', clap: 'Clap', snare2: 'Rimshot', rim: 'Side Stick',
  chat: 'Closed Hat', ohat: 'Open Hat', phat: 'Pedal Hat', ride: 'Ride',
  tomHi: 'Tom Hi', tomMid: 'Tom Mid', crash: 'Crash', perc: 'Perc',
};

/** Name tests per role, most specific first. */
const NAME: Record<DrumRole, RegExp> = {
  kick: /\b(kick|bd|bass ?drum)\b(?!.*(2|soft|sub))/i,
  kick2: /\b(kick ?(2|soft|b)|kick)\b/i,
  sub: /\b(808|sub)\b/i,
  tomLow: /\b(floor ?tom|tom ?(low|lo|floor|3|4)|low tom)\b/i,
  snare: /\bsnare\b(?!.*(edge|brush|2|rim))|^snare/i,
  clap: /\b(clap|snap)s?\b/i,
  snare2: /\b(rimshot|snare ?(edge|2)|rim ?shot)\b/i,
  rim: /\b(side ?stick|cross ?stick|rim|stick)\b/i,
  chat: /\b(closed ?hat|hat ?tip|tight hat|hh ?closed|hat)\b(?!.*open)/i,
  ohat: /\b(open ?hat|hat ?open)\b/i,
  phat: /\b(pedal ?hat|foot ?hat|hat ?pedal)\b/i,
  ride: /\bride\b/i,
  tomHi: /\b(tom ?hi|hi ?tom|high tom|tom ?1|rack tom)\b/i,
  tomMid: /\b(tom ?mid|mid ?tom|tom ?2)\b/i,
  crash: /\b(crash|china|splash)\b/i,
  perc: /\b(perc|shaker|tamb|cowbell|conga|bongo|clave|block)\b/i,
};

/** When a kit has no pad for a role, play it on the nearest thing it does have. */
const STAND_IN: Record<DrumRole, DrumRole[]> = {
  kick: ['kick2', 'sub'],
  kick2: ['kick'],
  sub: ['kick2', 'kick'],
  tomLow: ['tomMid', 'tomHi', 'kick2'],
  snare: ['snare2', 'clap', 'rim'],
  clap: ['snare', 'snare2'],
  snare2: ['snare', 'clap'],
  rim: ['snare2', 'snare'],
  chat: ['phat', 'ride', 'perc'],
  ohat: ['chat', 'crash'],
  phat: ['chat'],
  ride: ['chat', 'ohat'],
  tomHi: ['tomMid', 'perc', 'snare2'],
  tomMid: ['tomHi', 'tomLow', 'perc'],
  crash: ['ohat', 'ride'],
  perc: ['rim', 'chat'],
};

/** Pads that are no drum at all, whatever slot they sit on. */
const NOT_A_DRUM = /\b(fx|sfx|voice|vox|vocal|empty|bass|synth|keys|pad)\b/i;

export type RolePads = Partial<Record<DrumRole, number>>;

/** The drummer layout in Group `bank`: every role on its own slot. */
export function drummerLayoutPads(bank: number): Record<DrumRole, number> {
  const out = {} as Record<DrumRole, number>;
  for (const r of DRUM_ROLES) out[r] = bank * 16 + ROLE_SLOT[r];
  return out;
}

/**
 * Roles → pads for whatever kit sits in Group `bank`: by pad name, then stand-ins, then the drummer
 * layout slot (on MEKA's default kit those already line up). Roles with nowhere to go are left out.
 */
export function resolveRolePads(doc: GrooveDoc, bank: number): RolePads {
  const base = bank * 16;
  const pads = doc.kit.slice(base, base + 16);
  const live = (i: number) => !!pads[i] && !pads[i].empty && !pads[i].mute;
  const found: RolePads = {};
  const used = new Set<number>();
  // Specific roles first so "Floor Tom" isn't taken by tomHi and "Open Hat" isn't taken as a hat.
  const order: DrumRole[] = ['phat', 'ohat', 'snare2', 'rim', 'clap', 'sub', 'crash', 'ride', 'tomLow', 'tomMid', 'tomHi', 'kick', 'kick2', 'snare', 'chat', 'perc'];
  for (const role of order) {
    const i = pads.findIndex((p, k) => live(k) && !used.has(k) && NAME[role].test(p.name));
    if (i >= 0) { found[role] = base + i; used.add(i); }
  }
  // A kit whose pads carry no useful names (the starter kit, a renamed kit): the layout slot.
  for (const role of DRUM_ROLES) {
    if (found[role] !== undefined) continue;
    const slot = ROLE_SLOT[role];
    if (live(slot) && !used.has(slot) && !NOT_A_DRUM.test(pads[slot].name) && !Object.values(NAME).some((re) => re.test(pads[slot].name))) { found[role] = base + slot; used.add(slot); }
  }
  const out: RolePads = { ...found };
  for (const role of DRUM_ROLES) {
    if (out[role] !== undefined) continue;
    const alt = STAND_IN[role].find((r) => found[r] !== undefined);
    if (alt) out[role] = found[alt];
  }
  return out;
}

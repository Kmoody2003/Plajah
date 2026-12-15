// Pulse 8.3 — space design: no dry patches in the genres that live on width and air.
//
// Many seat recipes came out of the vault with no stereo insert and small sends, so pads, chords and
// leads sat in the middle of the mix, bone dry. Electronic records are wide: chorused pads, chords
// spread with an imager, leads thrown into delay, bass-music growls stereo in the mids over a mono
// sub. This pass gives each seat the space its genre expects, only where the recipe has none of its
// own, and keeps the low end mono (every imager has monoBelow).
//
// Deterministic from the style alone, so every screen and the server rebuild agree.

import type { PulseFxInsert, PulseStyleDef, SeatRecipe } from './styles';
import type { PulseSeatId } from './algorithms';

const STEREO = new Set<PulseFxInsert['type']>(['ensemble', 'chorus', 'imager', 'phaser', 'flanger']);

/** Bass-music styles: the growl/wobble gets stereo mids. */
const BASS_MUSIC = new Set(['dubstep-wobble', 'riddim', 'liquid-dnb', 'glitchcore', 'future-bass', 'uk-grime', 'trap-festival', 'booty-bass', 'brazilian-bass', 'footwork-ghettotech', 'apex-ritual']);

type Depth = 'wide' | 'room';

function depthFor(style: PulseStyleDef): Depth {
  return (style.mix ?? 'club') === 'band' ? 'room' : 'wide';
}

const hasStereo = (r: SeatRecipe) => (r.fx ?? []).some((f) => STEREO.has(f.type));
const floor = (v: number | undefined, min: number) => Math.max(v ?? 0, min);

function widen(seat: PulseSeatId, r: SeatRecipe, depth: Depth, bassMusic: boolean): SeatRecipe {
  if (r.level <= 0) return r;
  const out: SeatRecipe = { ...r, fx: [...(r.fx ?? [])] };
  const add = (f: PulseFxInsert) => out.fx!.push(f);
  const stereo = hasStereo(r);
  if (depth === 'room') {
    // Band genres: a real room, no synth-style widening.
    if (seat === 'pad' || seat === 'harmony') out.verbSend = floor(r.verbSend, 0.24);
    if (seat === 'lead' || seat === 'unique') out.verbSend = floor(r.verbSend, 0.22);
    return out;
  }
  switch (seat) {
    case 'pad':
      if (!stereo) {
        add({ type: 'ensemble', params: { rate: 0.36, depth: 0.46, width: 95, mix: 38 } });
        add({ type: 'imager', params: { width: 126, monoBelow: 160 } });
      }
      out.verbSend = floor(r.verbSend, 0.46);
      out.delaySend = floor(r.delaySend, 0.14);
      break;
    case 'harmony':
      if (!stereo) {
        add({ type: 'chorus', params: { rate: 0.55, depth: 0.38, spread: 0.8, mix: 28 } });
        add({ type: 'imager', params: { width: 118, monoBelow: 180 } });
      }
      out.verbSend = floor(r.verbSend, 0.28);
      out.delaySend = floor(r.delaySend, 0.2);
      break;
    case 'lead':
      // The lead stays centred but throws into the stereo delay and a little width on its air.
      if (!stereo) add({ type: 'imager', params: { width: 110, monoBelow: 300 } });
      out.verbSend = floor(r.verbSend, 0.22);
      out.delaySend = floor(r.delaySend, 0.24);
      break;
    case 'unique':
      if (!stereo) add({ type: 'imager', params: { width: 116, monoBelow: 250 } });
      out.verbSend = floor(r.verbSend, 0.4);
      out.delaySend = floor(r.delaySend, 0.3);
      break;
    case 'bass':
      // Growl patches (BAJO vowel-chop etc.) are already wide dry: L/R corr 0.17 on their own, and the
      // vault's width-130 imager took the dubstep bass to corr -0.03, the loudest seat cancelling in
      // mono. Bass keeps its weight in the middle: clamp any imager, never add width here.
      // KLASMA runs its own stereo stage with a mono sub (KL_BASS_MONO), so it only loses the extra
      // widening (cap 100 = as it comes); narrowing it as well left dubstep at corr 0.92, near mono.
      {
        const cap = r.engine === 'klasma' ? 100 : bassMusic ? 70 : 90;
        out.fx = out.fx!.map((f) => f.type === 'imager'
          ? { ...f, params: { ...f.params, width: Math.min(Number(f.params?.width ?? 100), cap), monoBelow: Math.max(Number(f.params?.monoBelow ?? 0), 180) } }
          : f);
      }
      break;
    default:
      break;
  }
  return out;
}

/** Returns new seats with the genre's space; the input is not changed. Fallback seats get it too. */
export function designSpace(seats: Record<PulseSeatId, SeatRecipe>, style: PulseStyleDef): Record<PulseSeatId, SeatRecipe> {
  const depth = depthFor(style);
  const bassMusic = BASS_MUSIC.has(style.id);
  const out = { ...seats };
  for (const id of Object.keys(seats) as PulseSeatId[]) {
    const r = seats[id];
    const w = widen(id, r, depth, bassMusic);
    out[id] = r.fallback ? { ...w, fallback: widen(id, r.fallback, depth, bassMusic) } : w;
  }
  return out;
}

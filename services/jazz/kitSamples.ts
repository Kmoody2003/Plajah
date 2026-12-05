// Recorded drums for the 8.9 band: MEKA's factory kits (services/melos/beats/kits) behind the
// jazz kit chairs. Strokes a one-shot can't play stay on the physical BANDSTAND engine: brush
// sweeps (59) and press rolls (63) on the snare, the hi-hat (its open hat closes when the foot
// comes down), the choke cymbal (64), the woodblocks, the bass and the vibraphone.
//
// The house kit is Karoryfer's Big Rusty (a big vintage kit: 24" kick, fat snare, ride with a
// bell); brush taps come from Karoryfer's Frankensnare 14" brush. Both are CC0. Takes are capped
// at two round robins per layer to keep the download and the worker's memory small.

import { FACTORY_KITS, FACTORY_KIT_TOKEN } from '../melos/beats/kits/factoryKitData';
import { factoryTakeRef, type FactoryKit, type FactoryPad } from '../melos/beats/kits/factoryKits';
import type { DecodedTake, SampledChair, SampledChairs } from '../opus/sampledChairs';
import type { JazzRigId } from '../opus/types';

interface PadPick {
  kit: string;
  /** Pad names to try, in order (names differ a little between kits). */
  pads: string[];
}

export const JAZZ_HOUSE_KIT = 'big-rusty';
const BRUSH_KIT = 'frankensnare';

const house = (...pads: string[]): PadPick => ({ kit: JAZZ_HOUSE_KIT, pads });

function toms(): Record<number, PadPick> {
  const out: Record<number, PadPick> = {};
  for (let n = 40; n <= 55; n++) {
    out[n] = n >= 50 ? house('Tom Hi', 'Tom 1') : n >= 45 ? house('Tom Mid', 'Tom 2', 'Tom Low') : house('Floor Tom', 'Tom Low', 'Tom 3');
  }
  return out;
}

/** Chair → composer note → recorded pad. Notes not listed play the physical engine. */
export const JAZZ_KIT_MAP: Partial<Record<JazzRigId, Record<number, PadPick>>> = {
  jzKick: { 36: house('Kick') },
  jzSnare: {
    62: house('Snare'),
    61: house('Side Stick'),
    60: { kit: BRUSH_KIT, pads: ['Brush 14"'] },
  },
  jzTom: toms(),
  jzRide: { 70: house('Ride'), 72: house('Ride'), 74: house('Ride Bell', 'Ride') },
  jzCrash: { 66: house('Crash'), 68: house('Crash', 'China') },
};

/** Level of the samples against the chair's physical engine, set from measured stems. */
// (measured 2026-12-04: recorded minus physical, median over the eight stops, before these)
const CHAIR_GAIN_DB: Partial<Record<JazzRigId, number>> = {
  jzKick: 6.5, jzSnare: -1.5, jzTom: -3, jzRide: 9.5, jzCrash: 15,
};
/** Composer velocity that reaches the hardest layer (the drum parts are written soft). */
const FULL_VELOCITY: Partial<Record<JazzRigId, number>> = {
  jzKick: 0.6, jzSnare: 0.55, jzTom: 0.6, jzRide: 0.6, jzCrash: 0.7,
};

/** Rings longer than this fade out under the next stroke (render cost; inaudible in the wash). */
const MAX_RING_SEC: Partial<Record<JazzRigId, number>> = { jzRide: 2.0, jzCrash: 3.0 };

const MAX_RR = 2;
/** Fewer round robins where strokes are rare (toms only play fills). */
// The snare plays all night: every take the library has (brush taps have 2 a layer, sticks 3).
const RR_FOR: Partial<Record<JazzRigId, number>> = { jzTom: 1, jzSnare: 4 };

function findPad(pick: PadPick): { kit: FactoryKit; pad: FactoryPad } | null {
  const kit = FACTORY_KITS.find((k) => k.id === pick.kit);
  if (!kit) return null;
  for (const name of pick.pads) {
    const pad = kit.pads.find((p) => p?.n === name);
    if (pad) return { kit, pad };
  }
  return null;
}

/** What the band needs, before any download: per chair, its pads with take hashes. */
export interface JazzKitPlan {
  chairs: { rig: JazzRigId; notes: { note: number; gainDb: number; layers: { maxVel: number; hashes: string[] }[] }[] }[];
  /** Every distinct take, in load order. */
  hashes: string[];
  /** Kits the band plays, with their licence and credit line (for the channel's credits). */
  kits: { id: string; name: string; library: string; license: string; credit: string }[];
}

export function jazzKitPlan(): JazzKitPlan {
  const hashes: string[] = [];
  const seen = new Set<string>();
  const kits = new Map<string, FactoryKit>();
  const chairs: JazzKitPlan['chairs'] = [];
  for (const [rig, notes] of Object.entries(JAZZ_KIT_MAP) as [JazzRigId, Record<number, PadPick>][]) {
    const out: JazzKitPlan['chairs'][number]['notes'] = [];
    for (const [noteStr, pick] of Object.entries(notes)) {
      const found = findPad(pick);
      if (!found) continue;
      kits.set(found.kit.id, found.kit);
      const layers = found.pad.L.map(([maxVel, takes]) => {
        const hs = takes.slice(0, RR_FOR[rig] ?? MAX_RR).map((t) => t.h);
        for (const h of hs) if (!seen.has(h)) { seen.add(h); hashes.push(h); }
        return { maxVel, hashes: hs };
      });
      out.push({ note: Number(noteStr), gainDb: found.pad.g ?? 0, layers });
    }
    if (out.length) chairs.push({ rig, notes: out });
  }
  return {
    chairs,
    hashes,
    kits: [...kits.values()].map((k) => ({ id: k.id, name: k.name, library: k.library, license: k.license, credit: k.credit })),
  };
}

/** The download address of a take (Storage, public token; works offline once cached). */
export function jazzTakeUrl(hash: string): string {
  return factoryTakeRef({ h: hash, d: 0 }, hash, FACTORY_KIT_TOKEN).lockerUrl ?? '';
}

/**
 * Fetch and decode the band's takes. `decode` turns FLAC bytes into PCM (in the browser, an
 * AudioContext's decodeAudioData). A take that fails to load is skipped; its pad then falls back
 * to the physical engine. Each chair's takes are its own copies, so chairs can be cloned to a
 * worker independently.
 */
export async function loadJazzKit(
  decode: (bytes: ArrayBuffer) => Promise<DecodedTake>,
  fetchBytes: (url: string) => Promise<ArrayBuffer> = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`take ${r.status}`);
    return r.arrayBuffer();
  },
): Promise<SampledChairs> {
  const plan = jazzKitPlan();
  const decoded = new Map<string, DecodedTake>();
  const queue = [...plan.hashes];
  const worker = async () => {
    for (let h = queue.shift(); h; h = queue.shift()) {
      try {
        decoded.set(h, await decode(await fetchBytes(jazzTakeUrl(h))));
      } catch {
        /* skipped: the physical engine covers this stroke */
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return buildChairs(plan, decoded);
}

/** Assemble chairs from decoded takes (shared by the browser loader and offline renders). */
export function buildChairs(plan: JazzKitPlan, decoded: Map<string, DecodedTake>): SampledChairs {
  const out: SampledChairs = {};
  for (const c of plan.chairs) {
    const takes: DecodedTake[] = [];
    const slotOf = new Map<string, number>();
    const pads: SampledChair['pads'] = {};
    for (const n of c.notes) {
      const layers = n.layers
        .map((l) => ({
          maxVel: l.maxVel,
          takes: l.hashes.flatMap((h) => {
            const t0 = decoded.get(h);
            if (!t0) return [];
            const t = trimmed(t0, MAX_RING_SEC[c.rig]);
            if (!slotOf.has(h)) { slotOf.set(h, takes.length); takes.push(t); }
            return [slotOf.get(h)!];
          }),
        }))
        .filter((l) => l.takes.length);
      if (layers.length) {
        layers[layers.length - 1].maxVel = 127;
        pads[n.note] = { gainDb: n.gainDb, layers };
      }
    }
    if (takes.length) out[c.rig] = { pads, takes, gainDb: CHAIR_GAIN_DB[c.rig] ?? 0, fullVelocity: FULL_VELOCITY[c.rig], maxRingSec: MAX_RING_SEC[c.rig] };
  }
  return out;
}

/** A take cut to the longest it can ring (plus the release), so less PCM crosses to the worker. */
function trimmed(t: DecodedTake, ringSec: number | undefined): DecodedTake {
  if (!ringSec) return t;
  const keep = Math.ceil((ringSec + 0.35) * t.sampleRate);
  if ((t.channels[0]?.length ?? 0) <= keep) return t;
  return { sampleRate: t.sampleRate, channels: t.channels.map((c) => c.slice(0, keep)) };
}

/** Bytes of PCM in a set (what a worker receives). */
export function sampledBytes(set: SampledChairs): number {
  let n = 0;
  for (const c of Object.values(set)) for (const t of c?.takes ?? []) for (const ch of t.channels) n += ch.byteLength;
  return n;
}

/** Credit lines for the channel's credits page (CC0 kits are credited as a courtesy). */
export function jazzKitCredits(): string[] {
  return jazzKitPlan().kits.map((k) => k.credit || `${k.library} (${k.license})`);
}

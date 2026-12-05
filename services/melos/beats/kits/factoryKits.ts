// MEKA's own kits — recorded acoustic drums from open-licensed sample libraries, trimmed to
// one-shots with velocity layers and round robins (scripts/meka-kits/build_kits.py). The audio is
// hosted in Storage under meka/kits/v1/{sha256}.flac. Each take's MEKA sample key is the same
// content address an ingested file would get, so a factory take dedupes with the user's own
// copy and, once fetched, lives in OPFS like any other sample (works offline after first load).
//
// Licences: the Karoryfer kits are CC0 (no strings). Naked Drums and DRSKit are CC BY 4.0. Their
// credit line must stay visible wherever the kit is offered or credited.

import type { PadConfig, PadLayer, SampleRef } from '../grooveDoc';
import type { UserKit } from './applyKit';
import { oneShotEnv } from './applyKit';

export interface FactoryTake { h: string; d: number }        // sha256 of the FLAC bytes, seconds
export interface FactoryPad {
  n: string;                     // pad name
  c: string;                     // pad colour
  ch?: number;                   // choke group (hats)
  g?: number;                    // gain dB
  p?: number;                    // pan
  L: [number, FactoryTake[]][];  // velocity layers soft → hard: [maxVel, round-robin takes]
}
export interface FactoryKit {
  id: string;
  name: string;
  blurb: string;
  color: string;
  library: string;               // the source library
  license: 'CC0-1.0' | 'CC-BY-4.0';
  credit: string;                // shown under the kit (required for CC BY)
  pads: (FactoryPad | null)[];   // 16
}

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';

export function factoryTakeRef(t: FactoryTake, name: string, token: string): SampleRef {
  return {
    key: `melos/beats/samples/${t.h}`,
    name,
    durationSec: t.d,
    lockerUrl: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`meka/kits/v1/${t.h}.flac`)}?alt=media&token=${token}`,
  };
}

/** A factory kit as a MEKA Group snapshot, ready for applyUserKit. */
export function factoryKitToUserKit(kit: FactoryKit, token: string): UserKit {
  const pads = kit.pads.map((fp): UserKit['pads'][number] => {
    if (!fp || !fp.L.length) return null;
    const layers: PadLayer[] = fp.L.map(([maxVel, takes], li) => ({
      maxVel,
      samples: takes.map((t, ti) => factoryTakeRef(t, `${fp.n} v${li + 1}.${ti + 1}`, token)),
    }));
    // The pad's main sample is a firm hit from the loudest layer: it is what the pad shows,
    // what the Sampler edits, and what plays if a take hasn't arrived yet.
    const main = layers[Math.max(0, layers.length - 2)].samples[0] ?? layers[layers.length - 1].samples[0];
    const longest = Math.max(...layers.flatMap((l) => l.samples.map((s) => s.durationSec)));
    const pad: Omit<PadConfig, 'id' | 'instrumentTrackId' | 'inserts' | 'sends' | 'stepFx'> = {
      name: fp.n.slice(0, 18),
      color: fp.c,
      source: 'sample',
      sample: main,
      layers,
      group: 0,
      choke: fp.ch ?? 0,
      gainDb: fp.g ?? 0,
      pan: fp.p ?? 0,
      pitchSemis: 0,
      startSec: 0,
      env: oneShotEnv(longest),
      filter: { type: 'off', cutoff: 8000, q: 0.8 },
      velCurve: 'linear',
      empty: false,
      mute: false,
    };
    return pad;
  });
  return { id: `factory-${kit.id}`, name: kit.name, savedAt: 0, color: kit.color, pads };
}

/** Every sample a factory kit needs (for preloading). */
export function factoryKitRefs(kit: UserKit): SampleRef[] {
  const out = new Map<string, SampleRef>();
  for (const p of kit.pads) {
    if (!p) continue;
    if (p.sample) out.set(p.sample.key, p.sample);
    for (const l of p.layers ?? []) for (const s of l.samples) out.set(s.key, s);
  }
  return [...out.values()];
}

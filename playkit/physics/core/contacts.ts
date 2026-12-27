// playkit/physics/core/contacts.ts
//
// Step 0: Contact Report & Collapse Ranking shared by audio and GPU particles.
// Exact mirror of `rust/plajah-physics/src/contacts.rs`.

import type { PhysicsMaterialId } from './materials';

export type ContactKind = 'hit' | 'scrape' | 'roll' | 'break' | 'crack';

export const CONTACT_KIND_FROM_CODE: readonly ContactKind[] = [
  'hit',
  'scrape',
  'roll',
  'break',
  'crack',
];

export const CONTACT_KIND_CODE: Record<ContactKind, number> = {
  hit: 0,
  scrape: 1,
  roll: 2,
  break: 3,
  crack: 4,
};

export interface ContactEvent {
  bodyA: number;
  bodyB: number;
  matA: PhysicsMaterialId;
  matB: PhysicsMaterialId;
  kind: ContactKind;
  point: [number, number, number];
  normal: [number, number, number];
  normalImpulse: number;
  tangentImpulse: number;
  relativeSpeed: number;
  tangentSpeed: number;
  energy: number;
  penetration: number;
}

export interface RumbleSummary {
  count: number;
  dominantMaterial: PhysicsMaterialId;
  totalEnergy: number;
  peakImpulse: number;
  centroid: [number, number, number];
}

export interface RankedContacts {
  individual: ContactEvent[];
  rumble: RumbleSummary;
}

const PROMINENCE: Record<ContactKind, number> = {
  break: 1.6,
  hit: 1.2,
  crack: 1.0,
  scrape: 0.85,
  roll: 0.65,
};

/**
 * Rank contacts by proximity and energy relative to a listener.
 * Top `maxIndividual` are kept one-by-one; the rest merge into a single `RumbleSummary`.
 */
export function rankCollapseContacts(
  events: readonly ContactEvent[],
  listener: readonly [number, number, number],
  maxIndividual: number,
): RankedContacts {
  if (events.length === 0) {
    return {
      individual: [],
      rumble: { count: 0, dominantMaterial: 0, totalEnergy: 0, peakImpulse: 0, centroid: [0, 0, 0] },
    };
  }

  const scored = events.map((ev, idx) => {
    const dx = ev.point[0] - listener[0];
    const dy = ev.point[1] - listener[1];
    const dz = ev.point[2] - listener[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    const score = (ev.energy * PROMINENCE[ev.kind]) / (1 + 0.12 * distSq);
    return { score, idx };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ea = events[a.idx];
    const eb = events[b.idx];
    if (ea.bodyA !== eb.bodyA) return ea.bodyA - eb.bodyA;
    if (ea.bodyB !== eb.bodyB) return ea.bodyB - eb.bodyB;
    return a.idx - b.idx;
  });

  const take = Math.min(maxIndividual, scored.length);
  const individual: ContactEvent[] = [];
  for (let i = 0; i < take; i++) {
    individual.push(events[scored[i].idx]);
  }

  let count = 0;
  let totalEnergy = 0;
  let peakImpulse = 0;
  let wx = 0;
  let wy = 0;
  let wz = 0;
  let wSum = 0;
  const matEnergy = new Float32Array(32);

  for (let i = take; i < scored.length; i++) {
    const ev = events[scored[i].idx];
    count++;
    totalEnergy += ev.energy;
    if (ev.normalImpulse > peakImpulse) peakImpulse = ev.normalImpulse;
    const w = Math.max(ev.energy, 1e-4);
    wx += ev.point[0] * w;
    wy += ev.point[1] * w;
    wz += ev.point[2] * w;
    wSum += w;
    matEnergy[Math.min(31, ev.matA)] += ev.energy;
  }

  let dominantMaterial = 0;
  let bestE = -1;
  for (let m = 0; m < matEnergy.length; m++) {
    if (matEnergy[m] > bestE) {
      bestE = matEnergy[m];
      dominantMaterial = m;
    }
  }

  return {
    individual,
    rumble: {
      count,
      dominantMaterial,
      totalEnergy,
      peakImpulse,
      centroid: wSum > 0 ? [wx / wSum, wy / wSum, wz / wSum] : [0, 0, 0],
    },
  };
}

/** Decode a contiguous 64-byte-per-event buffer copied out of WASM linear memory. */
export function decodeContactEvents(buffer: ArrayBuffer, byteOffset: number, count: number): ContactEvent[] {
  const u32 = new Uint32Array(buffer, byteOffset, count * 16);
  const u16 = new Uint16Array(buffer, byteOffset, count * 32);
  const u8 = new Uint8Array(buffer, byteOffset, count * 64);
  const f32 = new Float32Array(buffer, byteOffset, count * 16);
  const out: ContactEvent[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const w = i * 16;
    const h = i * 32;
    const b = i * 64;
    out[i] = {
      bodyA: u32[w],
      bodyB: u32[w + 1],
      matA: u16[h + 4],
      matB: u16[h + 5],
      kind: CONTACT_KIND_FROM_CODE[u8[b + 12]] ?? 'hit',
      point: [f32[w + 4], f32[w + 5], f32[w + 6]],
      normal: [f32[w + 7], f32[w + 8], f32[w + 9]],
      normalImpulse: f32[w + 10],
      tangentImpulse: f32[w + 11],
      relativeSpeed: f32[w + 12],
      tangentSpeed: f32[w + 13],
      energy: f32[w + 14],
      penetration: f32[w + 15],
    };
  }
  return out;
}

// Deterministic hashing for the life sim: every choice is a pure function of ids and the day, so the server and every client agree without syncing state.

/** a 32-bit hash of any number of integers / strings */
export function hash(...parts: (number | string)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = typeof p === 'number' ? String(Math.round(p * 1000)) : p;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= 0x2f; h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/** 0..1 from a hash */
export const h01 = (...parts: (number | string)[]): number => hash(...parts) / 4294967296;

/** a small seeded generator for building the register in one pass */
export class Rng {
  private s: number;
  constructor(seed: number | string) { this.s = hash('rng', seed) || 1; }
  next(): number { let x = this.s; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0; return this.s / 4294967296; }
  int(n: number): number { return Math.floor(this.next() * n); }
  pick<T>(a: readonly T[]): T { return a[this.int(a.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  /** a weighted pick: [item, weight] pairs */
  weighted<T>(a: readonly (readonly [T, number])[]): T {
    let t = 0; for (const [, w] of a) t += w;
    let r = this.next() * t;
    for (const [v, w] of a) { r -= w; if (r <= 0) return v; }
    return a[a.length - 1][0];
  }
}

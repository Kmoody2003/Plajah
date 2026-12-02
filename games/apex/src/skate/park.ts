// Skate park layouts: a concrete slab with quarter pipes, a funbox with kickers, a flat bar, a stair set with a handrail, a manual pad, a bank to a
// ledge, and in the bigger parks a bowl. Pure geometry (no three.js): the riding surface is a height field the skater rolls on, the copings and
// rails are segments to grind, and the lips are where a quarter pipe or the bowl's rim launch you straight up.
//
// Local frame: the park runs x in [-W/2, W/2], z in [-D/2, D/2], floor at height 0 (the bowl dips below it).

export type Element =
  | { k: 'qp'; x: number; z: number; w: number; r: number; h: number; dir: 1 | -1; axis: 'x' | 'z' }   // the transition rises toward +dir along axis
  | { k: 'box'; x: number; z: number; w: number; d: number; h: number; kick: number }                  // a funbox: kickers of length `kick` on its ±x ends
  | { k: 'pad'; x: number; z: number; w: number; d: number; h: number }
  | { k: 'bank'; x: number; z: number; w: number; len: number; h: number; dir: 1 | -1 }               // a bank rising along x to a ledge of height h
  | { k: 'stairs'; x: number; z: number; w: number; steps: number; rise: number; run: number; top: number; dir: 1 | -1 }   // a platform, then steps down along z
  | { k: 'bowl'; x: number; z: number; R: number; depth: number };
export interface Grindable { a: [number, number, number]; b: [number, number, number]; kind: 'coping' | 'rail' | 'ledge'; name: string }
export interface Lip { a: [number, number]; b: [number, number]; out: [number, number]; h: number }
export interface Park { id: string; name: string; W: number; D: number; els: Element[]; grinds: Grindable[]; lips: Lip[]; start: [number, number, number] }

function rng(seed: string): () => number { let h = 2166136261; for (const c of seed) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; }

/** surface height of one element at a point, or -Infinity outside it */
function elHeight(e: Element, x: number, z: number): number {
  switch (e.k) {
    case 'qp': {
      const along = e.axis === 'x' ? x - e.x : z - e.z, across = e.axis === 'x' ? z - e.z : x - e.x;
      if (Math.abs(across) > e.w / 2) return -Infinity;
      const d = along * e.dir;                                                           // metres into the transition
      const tLen = Math.sqrt(e.r * e.r - (e.r - e.h) ** 2);                               // horizontal length of the curve up to height h
      if (d < 0) return -Infinity;
      if (d <= tLen) return e.r - Math.sqrt(Math.max(0, e.r * e.r - d * d));
      if (d <= tLen + 1.5) return e.h;                                                    // the deck behind the coping
      return -Infinity;
    }
    case 'box': {
      const dx = Math.abs(x - e.x), dz = Math.abs(z - e.z);
      if (dz > e.d / 2) return -Infinity;
      if (dx <= e.w / 2) return e.h;
      if (dx <= e.w / 2 + e.kick) return e.h * (1 - (dx - e.w / 2) / e.kick);
      return -Infinity;
    }
    case 'pad': return Math.abs(x - e.x) <= e.w / 2 && Math.abs(z - e.z) <= e.d / 2 ? e.h : -Infinity;
    case 'bank': {
      const t = (x - e.x) * e.dir;
      if (Math.abs(z - e.z) > e.w / 2 || t < 0) return -Infinity;
      if (t <= e.len) return e.h * (t / e.len);
      if (t <= e.len + 1.2) return e.h;                                                   // the ledge top
      return -Infinity;
    }
    case 'stairs': {
      const t = (z - e.z) * e.dir;
      if (Math.abs(x - e.x) > e.w / 2 || t < -e.top) return -Infinity;
      const total = e.steps * e.rise;
      if (t < 0) return total;                                                            // the platform at the top
      const k = Math.floor(t / e.run);
      return k >= e.steps ? -Infinity : total - (k + 1) * e.rise;
    }
    case 'bowl': {
      const rr = Math.hypot(x - e.x, z - e.z);
      if (rr > e.R) return -Infinity;
      const rt = e.depth, flat = e.R - rt;
      if (rr <= flat) return -e.depth;
      const d = rr - flat;
      return -e.depth + (rt - Math.sqrt(Math.max(0, rt * rt - d * d)));
    }
  }
}

export function heightAt(p: Park, x: number, z: number): number {
  let h = 0;
  for (const e of p.els) {
    const v = elHeight(e, x, z);
    if (e.k === 'bowl') { if (v !== -Infinity) h = Math.min(h, v); }                       // the bowl is a hole in the slab
    else if (v > h) h = v;
  }
  return h;
}
export function slopeAt(p: Park, x: number, z: number): [number, number] {
  const e = 0.05; return [(heightAt(p, x + e, z) - heightAt(p, x - e, z)) / (2 * e), (heightAt(p, x, z + e) - heightAt(p, x, z - e)) / (2 * e)];
}

/** a park of a given size and style, laid out from its seed */
export function makePark(id: string, name: string, size: 'small' | 'large', seed: string): Park {
  const R = rng(seed);
  const W = size === 'large' ? 52 : 40, D = size === 'large' ? 36 : 28;
  const els: Element[] = [], grinds: Grindable[] = [], lips: Lip[] = [];
  // quarter pipes across both ends
  const qr = 2.8, qh = 2.3, tLen = Math.sqrt(qr * qr - (qr - qh) ** 2), qw = D - 6;
  for (const s of [1, -1] as (1 | -1)[]) {
    const x0 = s * (W / 2 - 1.5 - tLen);
    els.push({ k: 'qp', x: x0, z: 0, w: qw, r: qr, h: qh, dir: s, axis: 'x' });
    const cx = x0 + s * tLen;
    grinds.push({ a: [cx, qh, -qw / 2], b: [cx, qh, qw / 2], kind: 'coping', name: 'coping' });
    lips.push({ a: [cx, -qw / 2], b: [cx, qw / 2], out: [s, 0], h: qh });
  }
  // the funbox in the middle with a flat rail along its top
  const bw = 6 + R() * 2, bd = 4, bh = 0.6;
  els.push({ k: 'box', x: 0, z: 0, w: bw, d: bd, h: bh, kick: 1.8 });
  grinds.push({ a: [-bw / 2, bh, -bd / 2], b: [bw / 2, bh, -bd / 2], kind: 'ledge', name: 'funbox ledge' }, { a: [-bw / 2, bh, bd / 2], b: [bw / 2, bh, bd / 2], kind: 'ledge', name: 'funbox ledge' });
  grinds.push({ a: [-bw / 2 + 0.4, bh + 0.35, 0], b: [bw / 2 - 0.4, bh + 0.35, 0], kind: 'rail', name: 'box rail' });
  // the stair set with a handrail along one side
  const sz = -D / 2 + 1.5, steps = 4, rise = 0.25, run = 0.5, sx = W * 0.2 * (R() < 0.5 ? 1 : -1);
  els.push({ k: 'stairs', x: sx, z: sz + 2.5, w: 4, steps, rise, run, top: 2.5, dir: 1 });
  grinds.push({ a: [sx + 2.3, steps * rise + 0.85, sz + 2.5], b: [sx + 2.3, 0.85, sz + 2.5 + steps * run], kind: 'rail', name: 'handrail' });
  // a flat bar and a manual pad along the other side
  const fz = D / 2 - 3;
  grinds.push({ a: [-6, 0.4, fz], b: [4, 0.4, fz], kind: 'rail', name: 'flat bar' });
  els.push({ k: 'pad', x: -W * 0.22, z: -D / 2 + 4.5, w: 5, d: 2.2, h: 0.25 });
  grinds.push({ a: [-W * 0.22 - 2.5, 0.25, -D / 2 + 3.4], b: [-W * 0.22 + 2.5, 0.25, -D / 2 + 3.4], kind: 'ledge', name: 'manual pad' });
  // a bank up to a ledge
  const bx = W * 0.22;
  els.push({ k: 'bank', x: bx - 1.5, z: D / 2 - 7.5, w: 4, len: 2.5, h: 1.0, dir: 1 });
  grinds.push({ a: [bx + 1.0, 1.0, D / 2 - 9.5], b: [bx + 1.0, 1.0, D / 2 - 5.5], kind: 'ledge', name: 'bank ledge' });
  // the big parks get a bowl, its rim a coping all the way round
  if (size === 'large') {
    const bxw = 0, bzw = D / 2 - 7, BR = 4.5, depth = 1.9;
    els.push({ k: 'bowl', x: bxw - W * 0.3, z: bzw - 2, R: BR, depth });
    const cx = bxw - W * 0.3, cz = bzw - 2, n = 16;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      grinds.push({ a: [cx + Math.cos(a0) * BR, 0, cz + Math.sin(a0) * BR], b: [cx + Math.cos(a1) * BR, 0, cz + Math.sin(a1) * BR], kind: 'coping', name: 'bowl coping' });
      const am = (a0 + a1) / 2;
      lips.push({ a: [cx + Math.cos(a0) * BR, cz + Math.sin(a0) * BR], b: [cx + Math.cos(a1) * BR, cz + Math.sin(a1) * BR], out: [Math.cos(am), Math.sin(am)], h: 0 });
    }
  }
  return { id, name, W, D, els, grinds, lips, start: [0, 0, D / 2 - 6] };
}

/**
 * rigCorrectives.ts — what the expression clips taught the rig.
 *
 * The kit's face shapes are narrow: a brow shape moves a few centimetres of brow, where a real brow takes the whole
 * arc and the forehead skin with it. Each channel therefore carries a corrective — the extra movement real faces
 * showed whenever that channel was on (learned by scripts/avatar/learnCorrectives.ts from the looks' expression
 * clips, pooled over the people and made the same on both sides). It is stored per body vertex and added to the
 * channel's own shape when the body loads, so every driver of the face gets the wider shape.
 *
 * Pure typed arrays, no three.js.
 */
export interface RigCorrectives {
  /** metres per step of the stored bytes */
  step: number;
  /** how they were learned: clips, frames, rounds, movement explained before → after */
  learned?: Record<string, unknown>;
  /** per channel: body vertex ids (Uint32, base64) and xyz steps (Int8, base64) */
  channels: Record<string, { v: string; d: string }>;
}

const bytes = (s: string): Uint8Array => {
  if (typeof atob === 'function') { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return Uint8Array.from(Buffer.from(s, 'base64'));
};

export function decodeCorrective(c: { v: string; d: string }, step: number): { vertex: Uint32Array; delta: Float32Array } {
  const vb = bytes(c.v), db = bytes(c.d), vertex = new Uint32Array(vb.buffer.slice(vb.byteOffset, vb.byteOffset + vb.length));
  const delta = new Float32Array(db.length);
  for (let i = 0; i < db.length; i++) delta[i] = (db[i] > 127 ? db[i] - 256 : db[i]) * step;
  return { vertex, delta };
}

export function encodeCorrective(vertex: number[], delta: number[], step: number): { v: string; d: string } {
  const v = Uint32Array.from(vertex), d = Int8Array.from(delta, (x) => Math.max(-127, Math.min(127, Math.round(x / step))));
  return { v: Buffer.from(v.buffer).toString('base64'), d: Buffer.from(d.buffer).toString('base64') };
}

/** Add a channel's corrective to its shape's deltas (dense xyz per body vertex). */
export function addCorrective(shape: Float32Array, c: { vertex: Uint32Array; delta: Float32Array }, scale = 1): void {
  for (let k = 0; k < c.vertex.length; k++) { const v = c.vertex[k] * 3; if (v + 2 >= shape.length) continue; shape[v] += scale * c.delta[k * 3]; shape[v + 1] += scale * c.delta[k * 3 + 1]; shape[v + 2] += scale * c.delta[k * 3 + 2]; }
}

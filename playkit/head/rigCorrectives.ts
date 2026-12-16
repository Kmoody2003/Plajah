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

const c01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const setCh = (o: Record<string, number>, k: string, v: number): void => { const c = c01(v); if (c > 0.001) o[k] = c; else delete o[k]; };

/**
 * MetaHuman anatomical combo facial correctives: resolves non-linear muscular interactions where linear
 * ARKit blendshape superposition pinches, stretches, or clips lips/lids:
 *   1. `smile × jawOpen` (laughing / enthusiastic speech): preserves zygomatic cheek volume & prevents corner tearing
 *   2. `mouthFunnel/Pucker × jawOpen` (rounded "OH/OO" vowels): keeps lip ring cohesive without horizontal stretch
 *   3. `eyeBlink × downward gaze`: smooths upper-lid crease saturation & adds natural lower-lid cushioning
 *   4. `browDown × browInnerUp` (emphatic/concerned arch): preserves corrugator bridge tension cleanly
 */
export function applyComboCorrectives(out: Record<string, number>, gazePitch = 0): void {
  const jaw = out.jawOpen ?? 0;
  const funnel = out.mouthFunnel ?? 0;
  const pucker = out.mouthPucker ?? 0;
  const round = Math.max(funnel, pucker);

  for (const s of ['Left', 'Right'] as const) {
    // 1. Smile × open jaw: prevent over-wide mouth tearing; transfer energy into real cheek/dimple lift
    const smile = out[`mouthSmile${s}`] ?? 0;
    if (smile > 0.25 && jaw > 0.20) {
      const k = c01((smile - 0.25) * (jaw - 0.20) * 1.8);
      setCh(out, `mouthSmile${s}`, smile * (1 - 0.14 * k));
      if (out[`mouthStretch${s}`]) setCh(out, `mouthStretch${s}`, out[`mouthStretch${s}`] * (1 - 0.45 * k));
      setCh(out, `cheekSquint${s}`, Math.max(out[`cheekSquint${s}`] ?? 0, k * 0.42));
      setCh(out, `mouthDimple${s}`, Math.max(out[`mouthDimple${s}`] ?? 0, k * 0.26));
    }

    // 2. Rounded vowel (funnel/pucker) × open jaw: protect cohesive circular lip aperture
    if (round > 0.20 && jaw > 0.20) {
      const k = c01(round * jaw * 1.35);
      if (out[`mouthUpperUp${s}`]) setCh(out, `mouthUpperUp${s}`, out[`mouthUpperUp${s}`] * (1 - 0.35 * k));
      if (out[`mouthLowerDown${s}`]) setCh(out, `mouthLowerDown${s}`, out[`mouthLowerDown${s}`] * (1 - 0.30 * k));
    }

    // 3. Downward gaze × blink: prevent upper-lid overshoot & add subtle lower-lid cushion
    const blink = out[`eyeBlink${s}`] ?? 0;
    if (blink > 0.65 && gazePitch < -0.15) {
      const k = c01((blink - 0.65) * (-gazePitch / 0.5) * 1.8);
      setCh(out, `eyeBlink${s}`, Math.min(1, blink));
      setCh(out, `eyeSquint${s}`, Math.max(out[`eyeSquint${s}`] ?? 0, k * 0.16));
    }
  }
  if (round > 0.20 && jaw > 0.20) {
    const k = c01(round * jaw * 1.35);
    if (out.mouthFunnel) setCh(out, 'mouthFunnel', out.mouthFunnel * (1 - 0.14 * k));
    if (out.jawOpen) setCh(out, 'jawOpen', out.jawOpen * (1 - 0.10 * k));
  }

  // 4. Concerned brow combo (`browInnerUp` + `browDown*`): preserve oblique arch & gentle nasal bridge crease
  const innerUp = out.browInnerUp ?? 0;
  const browDn = Math.max(out.browDownLeft ?? 0, out.browDownRight ?? 0);
  if (innerUp > 0.35 && browDn > 0.35) {
    const k = c01((innerUp - 0.35) * (browDn - 0.35) * 1.6);
    setCh(out, 'noseSneerLeft', Math.max(out.noseSneerLeft ?? 0, k * 0.18));
    setCh(out, 'noseSneerRight', Math.max(out.noseSneerRight ?? 0, k * 0.18));
  }
}

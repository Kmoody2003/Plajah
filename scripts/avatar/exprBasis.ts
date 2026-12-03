/** exprBasis.ts — DEVELOPMENT: the kit head, a look's own head on it, and the rig's channels as seen at the 478 face landmarks. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb } from './glbRead';
import { buildHeadLevels, cageDeltas, extractHeadCage, upsample, type HeadCage, type HeadLevel } from '../../playkit/head/headMesh';
import type { ExpressionBasis } from '../../playkit/head/faceRig';
import { addCorrective, decodeCorrective, type RigCorrectives } from '../../playkit/head/rigCorrectives';
import { bodyShapeWeights } from '../../playkit/avatar/bodyKit';
import { LOOK_BY_ID } from '../../playkit/avatar/wardrobe/catalog';
import binding from '../../playkit/head/landmarkBinding.json';

export const RUNTIME = process.env.PLAJAH_RUNTIME ?? 'D:/Plajah Runtime', HEADS = join(RUNTIME, 'avatar/bases/heads');
export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
export const LIDS = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];
export const STABLE = [6, 168, 197, 195, 5, 4, 1, 33, 133, 362, 263, 127, 356, 234, 454, 93, 323, 2, 98, 327];
export const EYES: Array<[number, number, number]> = [[468, 33, 133], [473, 362, 263]];
export const FACE_POINTS = 468;                                    // the rest are the irises

export interface Kit {
  cage: HeadCage; level: HeadLevel; names: string[]; channels: string[]; bodyCount: number;
  /** a shape's dense body deltas */
  shape: (name: string) => Float32Array;
  /** cage data → the landmark vertices */
  at: (cageData: Float32Array) => Float32Array;
}

export function loadKit(): Kit {
  const glb = readGlb(join(RUNTIME, 'avatar/kit/neutral/body.glb'));
  const mesh = glb.json.meshes.find((m: any) => m.primitives[0].attributes._REGION !== undefined), prim = mesh.primitives[0], A = prim.attributes;
  const position = glb.accessor(A.POSITION);
  const cage = extractHeadCage({
    position, index: Uint32Array.from(glb.accessor(prim.indices)), uv: glb.accessor(A.TEXCOORD_0), region: Uint8Array.from(glb.accessor(A._REGION)),
    skinIndex: Uint16Array.from(glb.accessor(A.JOINTS_0)), skinWeight: glb.accessor(A.WEIGHTS_0), boneNames: glb.json.skins[0].joints.map((n: number) => glb.json.nodes[n].name as string),
  });
  const names: string[] = mesh.extras?.targetNames ?? [], level = buildHeadLevels(cage, binding.level)[binding.level];
  const at = (cageData: Float32Array): Float32Array => {
    const up = upsample(level, cageData), out = new Float32Array(binding.vertex.length * 3);
    binding.vertex.forEach((v, i) => { if (v >= 0) { out[i * 3] = up[v * 3]; out[i * 3 + 1] = up[v * 3 + 1]; out[i * 3 + 2] = up[v * 3 + 2]; } });
    return out;
  };
  // mouthClose only means something on top of an open jaw (it is the jaw shape undone at the lips): not solved for
  const channels = names.filter((n) => !/^(body_|sculpt_|soft_|likeness)/.test(n) && n !== 'mouthClose');
  return { cage, level, names, channels, bodyCount: position.length / 3, shape: (name) => glb.accessor(prim.targets[names.indexOf(name)].POSITION), at };
}

/** The look's own head at rest on the cage: the kit head, its body sliders' shapes, its fitted likeness. */
export function lookRest(kit: Kit, look: string): Float32Array {
  const pos = Float32Array.from(kit.cage.position), sliders = LOOK_BY_ID.get(look)?.body;
  if (sliders) for (const [name, wk] of Object.entries(bodyShapeWeights(sliders))) {
    if (!kit.names.includes(name) || Math.abs(wk) < 1e-4) continue;
    const d = cageDeltas(kit.cage, kit.shape(name));
    for (let i = 0; i < pos.length; i++) pos[i] += wk * d[i];
  }
  const fit = JSON.parse(readFileSync(join(HEADS, `${look}-plajah.json`), 'utf8'));
  for (let i = 0; i < pos.length; i++) pos[i] += fit.delta[i];
  return pos;
}

/** Each channel's movement of the landmarks, with the learned correctives on (or none: pass null). */
export function channelDeltas(kit: Kit, correctives: RigCorrectives | null): Float32Array[] {
  return kit.channels.map((n) => {
    const body = kit.shape(n), c = correctives?.channels[n];
    if (c) addCorrective(body, decodeCorrective(c, correctives!.step));
    return kit.at(cageDeltas(kit.cage, body));
  });
}

export function lookBasis(kit: Kit, look: string, deltas: Float32Array[]): ExpressionBasis {
  const P = binding.vertex.length, weight = new Float32Array(P).fill(1);
  for (const i of OVAL) weight[i] = 0.3;                            // the outline follows the silhouette more than the skin
  for (let i = FACE_POINTS; i < P; i++) weight[i] = 0;              // irises: the eyes, not the face
  return { rest: kit.at(lookRest(kit, look)), channels: kit.channels, deltas, stable: STABLE, weight };
}

export interface ClipTracks { clip: string; fps: number; frames: Float32Array[] }
export function loadTracks(look: string): ClipTracks | null {
  const file = join(HEADS, `${look}-expr-lm.json`);
  if (!existsSync(file) || !existsSync(join(HEADS, `${look}-plajah.json`))) return null;
  const clip = JSON.parse(readFileSync(file, 'utf8'));
  return { clip: clip.clip, fps: clip.fps, frames: (clip.xy as number[][][]).map((f) => Float32Array.from(f.flatMap(([x, y]) => [x, -y]))) };   // screen y up
}

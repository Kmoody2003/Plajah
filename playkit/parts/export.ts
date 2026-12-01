// Part → GLB (glTF 2.0 binary) + JSON manifest. Written by hand, not through GLTFExporter, so it runs the same in
// Node (tests, server) and the browser, and the bytes are deterministic (no timestamps, fixed key order).
//
// Layout of the GLB:
//   scene 0 "part": root node `part` (extras.plajahPart = the manifest summary, collision shapes) with
//     - `LOD0` (mesh; MSFT_lod → LOD1, LOD2 with screen-coverage hints), its moving groups as child nodes
//       (`lid`, `handle`: translated to their pivot, geometry offset back),
//     - `socket_<name>` empty nodes (extras.socket = kind).
//   scene 1 "lods": LOD1 and LOD2 nodes, so loaders without MSFT_lod still reach them.
// Materials are pbrMetallicRoughness + emissive (KHR_materials_emissive_strength above 1); extras carry the
// library id and the TSL `look`.
import { BUDGETS, LOD_COVERAGE, TIER_LABEL } from './budget';
import type { BuiltPart } from './build';
import { linear } from './materials';
import type { Report } from './validate';
import type { MeshPrim, V3 } from './types';

export const MANIFEST_FORMAT = 'plajah.part/1';

export interface PartManifest {
  format: typeof MANIFEST_FORMAT;
  id: string;
  name: string;
  family: BuiltPart['family'];
  recipe: BuiltPart['recipe'];
  hash: string;
  tier: BuiltPart['tier'];
  units: 'm';
  axes: { up: '+Y'; forward: '+Z' };
  bounds: BuiltPart['bounds'];
  lods: { node: string; detail: number; triangles: number; draws: number; coverage: number }[];
  materials: { id: string; label: string; look?: string }[];
  remaps: Record<string, string>;
  groups: { name: string; pivot: V3 }[];
  sockets: { name: string; kind: string; pos: V3; quat: [number, number, number, number] }[];
  collision: BuiltPart['collision'];
  budget: { class: BuiltPart['budgetClass']; tier: BuiltPart['tier']; target: string; limits: (typeof BUDGETS)['hand']['low'] };
  /** Cosmetics are built for the left side; mirror X for the right. */
  mirrorX?: boolean;
  validation: Report;
  generator: string;
}

export const partId = (p: BuiltPart) => `${p.family.id}-${p.hash.slice(0, 12)}`;

export function makeManifest(part: BuiltPart, report: Report): PartManifest {
  const pivots = new Map(part.sockets.map(s => [s.name, s.pos]));
  return {
    format: MANIFEST_FORMAT,
    id: partId(part),
    name: part.name,
    family: part.family,
    recipe: part.recipe,
    hash: part.hash,
    tier: part.tier,
    units: 'm',
    axes: { up: '+Y', forward: '+Z' },
    bounds: part.bounds,
    lods: part.lods.map((l, i) => ({ node: `LOD${i}`, detail: l.detail, triangles: l.triangles, draws: l.draws, coverage: LOD_COVERAGE[i] })),
    materials: part.materials.map(m => ({ id: m.id, label: m.label, ...(m.look && m.look !== 'none' ? { look: m.look } : {}) })),
    remaps: part.remaps,
    groups: part.groups.map(g => ({ name: g, pivot: pivots.get(g) ?? [0, 0, 0] })),
    sockets: part.sockets.map(s => ({ name: s.name, kind: s.kind, pos: s.pos, quat: s.quat })),
    collision: part.collision,
    budget: { class: part.budgetClass, tier: part.tier, target: TIER_LABEL[part.tier], limits: BUDGETS[part.budgetClass][part.tier] },
    ...(part.family.id === 'pauldron' ? { mirrorX: true } : {}),
    validation: report,
    generator: `playkit/parts ${part.family.id}@${part.family.version}`,
  };
}

const pad4 = (n: number) => (n + 3) & ~3;

export function exportGlb(part: BuiltPart, manifest?: PartManifest): Uint8Array {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const addView = (data: ArrayBufferView, target?: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const off = byteLength;
    const padded = new Uint8Array(pad4(bytes.byteLength));
    padded.set(bytes);
    chunks.push(padded);
    byteLength += padded.byteLength;
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    return bufferViews.length - 1;
  };
  const addAccessor = (data: Float32Array | Uint16Array | Uint32Array, type: 'VEC3' | 'VEC2' | 'SCALAR', withBounds = false) => {
    const isIndex = type === 'SCALAR';
    const view = addView(data, isIndex ? 34963 : 34962);
    const comps = type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1;
    const acc: Record<string, unknown> = {
      bufferView: view, componentType: data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125,
      count: data.length / comps, type,
    };
    if (withBounds) {
      const min = Array(comps).fill(Infinity), max = Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) { const k = i % comps; min[k] = Math.min(min[k], data[i]); max[k] = Math.max(max[k], data[i]); }
      acc.min = min; acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };

  const matIndex = new Map(part.materials.map((m, i) => [m.id, i]));
  const materials = part.materials.map(m => {
    const [r, g, b] = linear(m.color);
    const e = m.emissive !== undefined && (m.emissiveIntensity ?? 0) > 0 ? linear(m.emissive) : [0, 0, 0];
    const strength = m.emissiveIntensity ?? 0;
    const opacity = m.opacity ?? 1;
    return {
      name: m.id,
      pbrMetallicRoughness: { baseColorFactor: [r, g, b, opacity], metallicFactor: m.metalness, roughnessFactor: m.roughness },
      ...(strength > 0 ? { emissiveFactor: e } : {}),
      ...(strength > 1 ? { extensions: { KHR_materials_emissive_strength: { emissiveStrength: strength } } } : {}),
      ...(opacity < 1 ? { alphaMode: 'BLEND' } : {}),
      extras: { plajahMaterial: m.id, ...(m.look && m.look !== 'none' ? { look: m.look } : {}) },
    };
  });
  const usesStrength = materials.some(m => 'extensions' in m);

  const pivots = new Map(part.sockets.map(s => [s.name, s.pos]));
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [];
  const primOf = (p: MeshPrim, offset: V3) => {
    let pos = p.positions;
    if (offset.some(v => v !== 0)) { pos = Float32Array.from(p.positions); for (let i = 0; i < pos.length; i += 3) { pos[i] -= offset[0]; pos[i + 1] -= offset[1]; pos[i + 2] -= offset[2]; } }
    const idx = pos.length / 3 < 65536 ? Uint16Array.from(p.indices) : p.indices;
    return {
      attributes: { POSITION: addAccessor(pos, 'VEC3', true), NORMAL: addAccessor(p.normals, 'VEC3'), TEXCOORD_0: addAccessor(p.uvs, 'VEC2') },
      indices: addAccessor(idx, 'SCALAR'),
      material: matIndex.get(p.mat)!,
    };
  };
  const lodNode = (li: number): number => {
    const lod = part.lods[li];
    const children: number[] = [];
    const statics = lod.prims.filter(p => !p.group);
    for (const g of part.groups) {
      const prims = lod.prims.filter(p => p.group === g);
      if (!prims.length) continue;
      const pivot = pivots.get(g) ?? [0, 0, 0];
      meshes.push({ name: `${g}_LOD${li}`, primitives: prims.map(p => primOf(p, pivot)) });
      nodes.push({ name: li === 0 ? g : `${g}_LOD${li}`, mesh: meshes.length - 1, translation: pivot, extras: { pivot: g } });
      children.push(nodes.length - 1);
    }
    meshes.push({ name: `LOD${li}`, primitives: statics.map(p => primOf(p, [0, 0, 0])) });
    nodes.push({ name: `LOD${li}`, mesh: meshes.length - 1, ...(children.length ? { children } : {}) });
    return nodes.length - 1;
  };
  const lod0 = lodNode(0), lod1 = lodNode(1), lod2 = lodNode(2);
  Object.assign(nodes[lod0], { extensions: { MSFT_lod: { ids: [lod1, lod2] } }, extras: { MSFT_screencoverage: [...LOD_COVERAGE] } });
  const sockets = part.sockets.map(s => {
    nodes.push({ name: `socket_${s.name}`, translation: s.pos, rotation: s.quat, extras: { socket: s.kind } });
    return nodes.length - 1;
  });
  const summary = manifest ? { id: manifest.id, name: manifest.name, family: manifest.family, recipe: manifest.recipe, hash: manifest.hash, tier: manifest.tier, collision: manifest.collision, ...(manifest.mirrorX ? { mirrorX: true } : {}) }
    : { name: part.name, family: part.family, recipe: part.recipe, hash: part.hash, tier: part.tier, collision: part.collision };
  nodes.push({ name: 'part', children: [lod0, ...sockets], extras: { plajahPart: summary } });
  const root = nodes.length - 1;

  const json = {
    asset: { version: '2.0', generator: `Plajah playkit/parts ${part.family.id}@${part.family.version}` },
    extensionsUsed: ['MSFT_lod', ...(usesStrength ? ['KHR_materials_emissive_strength'] : [])],
    scene: 0,
    scenes: [{ name: 'part', nodes: [root] }, { name: 'lods', nodes: [lod1, lod2] }],
    nodes, meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.byteLength);
  const total = 12 + 8 + jsonLen + 8 + byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20); out.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonLen);
  let o = 20 + jsonLen;
  dv.setUint32(o, byteLength, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out;
}

/** Read the JSON chunk back out of a GLB (tests, the library's preview). */
export function readGlbJson(glb: Uint8Array): any {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB.');
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)).trimEnd());
}

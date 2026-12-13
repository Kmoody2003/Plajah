// playkit/materials — three/webgpu adapter: tiled PBR maps → MeshStandardNodeMaterial.
//
// UVs are metres (playkit/parts box UVs, Apex metre UVs) or world XZ (ground). The maps repeat at their real size;
// the ORM alpha carries a low-frequency variation sampled at ~9× the tile so big walls and roads don't show the repeat.
// One material per (id, tint, options) — share them (game_dev_canon: share materials, batch draws).
import * as THREE from 'three/webgpu';
import { float, mix, normalMap, positionWorld, texture, uv, vec2, vec3 } from 'three/tsl';
import type { MaterialMaps } from './texgen';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface TiledOptions {
  /** 'uv' = mesh UVs in metres (default); 'worldXZ' = planar from above (roads, sidewalks, terrain decals). */
  space?: 'uv' | 'worldXZ';
  /** Multiplies albedo (sRGB hex): paint colours on stucco, awning canvas, trim. */
  tint?: number;
  /** Normal strength (1 = as generated). */
  normal?: number;
  /** Multiplies roughness; `roughnessAdd` shifts it (wet look, polish). */
  roughness?: number;
  roughnessAdd?: number;
  /** Macro variation strength 0…1 (0.25 default; 0 for glass and metal). */
  macro?: number;
  /** Extra uniform scale on the tile (2 = twice as large). */
  scale?: number;
  envMapIntensity?: number;
  /** Cut-out cards (leaves). */
  alphaTest?: number;
  side?: THREE.Side;
}

const texCache = new WeakMap<MaterialMaps, { map: THREE.DataTexture; nrm: THREE.DataTexture; orm: THREE.DataTexture }>();
export function mapTextures(m: MaterialMaps, anisotropy = 8) {
  let t = texCache.get(m);
  if (t) return t;
  const mk = (data: Uint8ClampedArray, srgb: boolean) => {
    const tx = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), m.size, m.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter;
    tx.anisotropy = anisotropy; tx.flipY = false; tx.needsUpdate = true;
    tx.name = `${m.id}`;
    return tx;
  };
  t = { map: mk(m.albedo, true), nrm: mk(m.normal, false), orm: mk(m.orm, false) };
  texCache.set(m, t);
  return t;
}

export function tiledMaterial(m: MaterialMaps, o: TiledOptions = {}): THREE.MeshStandardNodeMaterial {
  const { map, nrm, orm } = mapTextures(m);
  const mat = new THREE.MeshStandardNodeMaterial({ side: o.side ?? THREE.FrontSide });
  const sc = o.scale ?? 1;
  const base: N = o.space === 'worldXZ' ? vec2(positionWorld.x, positionWorld.z.negate()) : uv();
  const st: N = base.mul(vec2(1 / (m.tile[0] * sc), 1 / (m.tile[1] * sc)));
  const a: N = texture(map, st), ormS: N = texture(orm, st);
  const macroAmt = o.macro ?? 0.25;
  // two decorrelated macro samples (rotated scales) so the variation itself doesn't tile
  const mac: N = texture(orm, st.mul(0.113)).a.add(texture(orm, vec2(st.y, st.x.negate()).mul(0.071).add(0.37)).a).mul(0.5);
  const macK: N = mix(float(1 - macroAmt * 0.5), float(1 + macroAmt * 0.5), mac);
  const tint = new THREE.Color(o.tint ?? 0xffffff);
  mat.colorNode = a.rgb.mul(vec3(tint.r, tint.g, tint.b)).mul(macK);
  mat.normalNode = normalMap(texture(nrm, st), vec2(o.normal ?? 1, o.normal ?? 1));
  mat.roughnessNode = ormS.g.mul(o.roughness ?? 1).add(o.roughnessAdd ?? 0).add(mac.sub(0.5).mul(macroAmt * 0.2)).clamp(0.02, 1);
  mat.metalnessNode = ormS.b;
  mat.aoNode = ormS.r;
  if (o.alphaTest !== undefined) { mat.opacityNode = a.a; mat.alphaTest = o.alphaTest; mat.transparent = false; }
  if (o.envMapIntensity !== undefined) mat.envMapIntensity = o.envMapIntensity;
  mat.name = `pk-${m.id}`;
  return mat;
}

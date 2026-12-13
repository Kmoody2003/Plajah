// Architecture on three/webgpu: tiled PBR materials for built parts, and the baked facade impostor
// (docs/plajah-3d-asset-pipeline.md §3.5).
//
// The impostor is the building's far LOD: the LOD0 building is rendered once, orthographically, face by face (four
// sides + roof) into three atlases — albedo, normal (tangent space of each face) and ORM — and drawn as a 10-triangle
// box with a standard PBR material. Unlike a camera-facing card it stays correct from every side, keeps its depth
// cues in the normal map, and is relit by the scene's own sun (no lighting baked in).
import * as THREE from 'three/webgpu';
import { abs, cameraPosition, color, uniform, dot, float, floor, fract, mix, normalMap, normalView, normalWorld, positionWorld, pow, sin, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { BuiltPart } from './build';
import type { PartMaterial } from './materials';
import { partObject } from './three';
import { materialSet, type MaterialTier } from '../materials/library';
import { tiledMaterial } from '../materials/tsl';
import type { MaterialId, MaterialMaps } from '../materials/texgen';
import { drawSignageAtlas } from '../materials/signage';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Tint-able generated sets (near-white albedo that takes the swatch colour). */
const NEUTRAL = new Set(['canvas', 'wood_paint']);

/** Every tiled set a list of built parts needs. */
export function partTextureSets(parts: BuiltPart[]): MaterialId[] {
  const s = new Set<MaterialId>();
  for (const p of parts) for (const m of p.materials) if (m.texture) s.add(m.texture.set as MaterialId);
  return [...s];
}

export interface ArchMaterialOpts {
  /** Swap a library material for a game's own (Apex hands its interior-mapped glass here). */
  override?: (m: PartMaterial) => THREE.Material | null | undefined;
  envMapIntensity?: number;
}

/** A material maker for partObject(): tiled PBR when the set is loaded, plain PBR numbers otherwise. */
export function archMaterialMaker(maps: Map<MaterialId, MaterialMaps>, o: ArchMaterialOpts = {}) {
  return (m: PartMaterial): THREE.Material => {
    const ov = o.override?.(m);
    if (ov) return ov;
    if (m.id === 'b_shop_interior') return shopInterior(m);
    if (m.id === 'b_sign' || m.id === 'b_ad_panel') return signage(m);
    const set = m.texture?.set as MaterialId | undefined, mm = set ? maps.get(set) : undefined;
    if (!mm) {
      const mat = new THREE.MeshStandardNodeMaterial({ color: m.color, roughness: m.roughness, metalness: m.metalness });
      mat.name = m.id;
      return mat;
    }
    const glassy = set === 'glass';
    const mat = tiledMaterial(mm, {
      tint: NEUTRAL.has(set!) ? m.color : 0xffffff,
      macro: glassy || set!.startsWith('metal') ? 0 : 0.3,
      roughness: glassy ? 1 : m.roughness / 0.85,
      envMapIntensity: o.envMapIntensity,
    });
    if (WEATHERED.has(set!) && WEATHER) weather(mat);
    if (glassy) {
      // what is behind the glass: each window cell (about a bay by a storey) gets its own room — dark office, lit
      // room, pale blinds — so a facade in daylight reads as many windows, not one black sheet. The sky and street
      // still reflect on top (smooth dielectric, Fresnel from the environment).
      const cell: N = floor(positionWorld.div(vec3(1.7, 3.6, 1.7)));
      const h: N = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
      const h2: N = fract(h.mul(7.31));
      const room: N = mix(color(0x1a2329), color(0x34322d), pow(h, float(2.6)));
      const blinds: N = mix(room, color(0x7d786e), smoothstep(float(0.93), float(0.97), h2).mul(smoothstep(float(0.35), float(0.55), fract(positionWorld.y.div(3.6)))));
      mat.colorNode = blinds.mul((mat.colorNode as N).mul(6).clamp(0.6, 1.2));
      // about one office in twenty has its lights on (reads by day through the reflection, and at night)
      const lit: N = smoothstep(float(0.93), float(0.95), fract(h.mul(3.71)));
      // coated office glass mirrors the sky: ~20% head-on rising to most of it at grazing angles. Done in the shader
      // (view ray reflected off the pane, sky gradient above the horizon, street below) so it holds in any scene, with
      // or without an environment map (three's envMapIntensity does not scale the scene environment).
      const V: N = positionWorld.sub(cameraPosition).normalize();
      const Rv: N = V.sub(normalWorld.mul(V.dot(normalWorld).mul(2)));
      const ndv: N = float(1).sub(V.dot(normalWorld).abs()).clamp(0, 1);
      const fres: N = float(0.2).add(pow(ndv, float(4)).mul(0.7));
      const sky: N = mix(color(0xc4d2dc), color(0x5f88c4), smoothstep(float(0), float(0.6), Rv.y));
      const refl: N = mix(color(0x4b4842), sky, smoothstep(float(-0.08), float(0.04), Rv.y));
      mat.emissiveNode = color(0xfff1d6).mul(lit.mul(0.12)).add(refl.mul(fres).mul(GLASS_SKY));
      mat.roughnessNode = float(0.06);
      mat.metalnessNode = float(0);
    }
    mat.name = m.id;
    return mat;
  };
}

/** Brightness of the sky the glass mirrors (scene-linear; a daylight sky sits around 0.6–0.9). Games with a day
 * cycle turn it down toward night with setGlassSky, or the glass keeps mirroring a noon sky. */
const GLASS_SKY = uniform(0.65);
export const setGlassSky = (v: number): void => { GLASS_SKY.value = v; };
/** Walls that collect city grime. */
const WEATHERED = new Set(['brick_red', 'brick_buff', 'brick_brown', 'limestone', 'stucco', 'concrete', 'cast_stone']);
const WEATHER = !(typeof location !== 'undefined' && /[?&]weather=0/.test(location.search));
/**
 * Weathering over any wall material (scanned or code-made), in world space so it never repeats with the tile:
 * - rain streaks: narrow vertical runs of darker, slightly rougher wall, each column its own length and strength;
 * - soot and damp: large soft patches (10–30 m) a few percent darker.
 * Walls only (fades out on horizontal faces).
 */
function weather(mat: THREE.MeshStandardNodeMaterial) {
  const p: N = positionWorld;
  const wall: N = float(1).sub(abs(normalWorld.y)).clamp(0, 1);
  // columns ~0.35 m wide along the wall (x + z covers walls facing either axis; diagonal walls still get columns)
  const col: N = floor(p.x.add(p.z).mul(2.9));
  const h1: N = fract(sin(col.mul(12.9898)).mul(43758.5453));
  const h2: N = fract(h1.mul(7.13).add(0.37));
  // each streak runs down from a ledge-ish height and fades: a sawtooth in y with a per-column period and phase
  const run: N = fract(p.y.div(float(3.2).add(h2.mul(4))).add(h1));
  const streak: N = smoothstep(float(0.72), float(0.95), h1).mul(pow(run, float(1.6))).mul(wall);
  // big soft soot/damp patches
  const q: N = p.mul(0.045);
  const patch: N = sin(q.x.mul(1.7).add(sin(q.z.mul(1.3)))).mul(sin(q.z.mul(1.9).add(q.y.mul(0.6)))).mul(0.5).add(0.5);
  const dark: N = float(1).sub(streak.mul(0.22)).sub(smoothstep(float(0.55), float(1), patch).mul(0.07));
  mat.colorNode = (mat.colorNode as N).mul(dark);
  if (mat.roughnessNode) mat.roughnessNode = (mat.roughnessNode as N).add(streak.mul(0.06)).clamp(0.02, 1);
}

/** The signage atlas (shop signs, posters), drawn once per page and shared by every block. */
let signageTex: THREE.Texture | null = null;
function signageTexture(): THREE.Texture {
  if (signageTex) return signageTex;
  const t = new THREE.CanvasTexture(drawSignageAtlas() as HTMLCanvasElement);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return (signageTex = t);
}
/** A shop's painted sign board (a little self-lit, as a lit fascia is) or a backlit poster: both read the atlas cell their UvMap picks. */
function signage(m: PartMaterial): THREE.Material {
  const map = signageTexture(), poster = m.id === 'b_ad_panel';
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: poster ? 0.25 : 0.55, metalness: 0 });
  const tex = texture(map, uv());
  mat.colorNode = tex.rgb;
  mat.emissiveNode = tex.rgb.mul(poster ? 0.65 : 0.12);
  mat.name = m.id;
  return mat;
}

/**
 * A lit shop behind its window, drawn on the back panel: a bright ceiling band (strip lights), shelving rows with goods
 * of varied colour, a darker floor, and a different light level and tint for each shop (hashed from its position).
 * Emissive, so it reads in daylight through the glass and glows at night.
 */
function shopInterior(m: PartMaterial): THREE.Material {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const pw: N = positionWorld;
  const cell: N = floor(pw.xz.div(4.5));
  const h: N = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453));
  const y: N = fract(pw.y.div(4.2));                       // height within the shop storey (ground floors ~4–5 m)
  const along: N = pw.x.add(pw.z);
  const ceiling: N = smoothstep(float(0.62), float(0.7), y);
  const shelf: N = smoothstep(float(0.45), float(0.5), fract(y.mul(5))).mul(smoothstep(float(0.1), float(0.25), y)).mul(float(1).sub(ceiling));
  const goods: N = fract(sin(floor(along.mul(3.1)).add(floor(y.mul(5))).mul(91.7).add(h.mul(13))).mul(43758.5453));
  const goodsC: N = mix(color(0x6b4f3a), mix(color(0x3f5a6e), color(0xa8893f), goods), goods.mul(1.3).clamp(0, 1));
  const base: N = mix(color(m.color), goodsC, shelf.mul(0.8));
  const lightLevel: N = mix(float(0.35), float(1.1), h);
  mat.colorNode = base;
  mat.emissiveNode = mix(base.mul(0.9), color(m.emissive ?? 0xffd9a8).mul(1.4), ceiling).mul(lightLevel).mul(m.emissiveIntensity ?? 0.9);
  mat.name = m.id;
  return mat;
}

/** Load the sets and build the THREE.LOD for a part with tiled materials (shared across parts). */
export async function archObject(part: BuiltPart, tier: MaterialTier = 'high', o: ArchMaterialOpts = {}): Promise<THREE.LOD> {
  const maps = await materialSet(partTextureSets([part]), tier);
  return partObject(part, THREE, { material: archMaterialMaker(maps, o) as N }) as THREE.LOD;
}

// ── facade impostor ─────────────────────────────────────────────────────────────────────────

export interface FacadeImpostor {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  /** px per metre the atlases were baked at. */
  density: number;
  targets: THREE.RenderTarget[];
}

/**
 * Bake the facade impostor of a building part. `lod0` is the object to bake (partObject(...).levels[0].object or the
 * whole LOD with level 0 forced); `bounds` the part's bounds. Atlas layout (metres → px at `density`):
 *   [ front W | side D | back W | side D ]  height H
 *   [ roof W × D ]
 */
export async function bakeFacadeImpostor(renderer: THREE.WebGPURenderer, lod0: THREE.Object3D, bounds: { min: number[]; max: number[] }, o: { maxSize?: number; density?: number } = {}): Promise<FacadeImpostor> {
  const [x0, y0, z0] = bounds.min, [x1, y1, z1] = bounds.max;
  const W = x1 - x0, D = z1 - z0, H = y1 - y0;
  const spanU = 2 * (W + D), spanV = H + D;
  const maxSize = o.maxSize ?? 2048;
  const density = Math.min(o.density ?? 24, maxSize / spanU, maxSize / spanV);
  const AW = Math.ceil(spanU * density), AH = Math.ceil(spanV * density);
  // faces: centre, outward normal, along-axis, width, height
  type F = { n: THREE.Vector3; u: THREE.Vector3; c: THREE.Vector3; w: number; h: number; ax: number; ay: number };
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, cy = (y0 + y1) / 2;
  const faces: F[] = [
    { n: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), c: new THREE.Vector3(cx, cy, z1), w: W, h: H, ax: 0, ay: 0 },
    { n: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 0, -1), c: new THREE.Vector3(x1, cy, cz), w: D, h: H, ax: W, ay: 0 },
    { n: new THREE.Vector3(0, 0, -1), u: new THREE.Vector3(-1, 0, 0), c: new THREE.Vector3(cx, cy, z0), w: W, h: H, ax: W + D, ay: 0 },
    { n: new THREE.Vector3(-1, 0, 0), u: new THREE.Vector3(0, 0, 1), c: new THREE.Vector3(x0, cy, cz), w: D, h: H, ax: 2 * W + D, ay: 0 },
    { n: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), c: new THREE.Vector3(cx, y1, cz), w: W, h: D, ax: 0, ay: H },
  ];

  // bake materials: the same nodes the tiled materials use, written out unlit
  const swaps = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const meshes: THREE.Mesh[] = [];
  lod0.traverse((ob) => { const m = ob as THREE.Mesh; if (m.isMesh) meshes.push(m); });
  const passMat = new Map<string, THREE.Material>();
  const passFor = (src: THREE.Material, pass: 0 | 1 | 2): THREE.Material => {
    const k = src.uuid + pass;
    let pm = passMat.get(k);
    if (pm) return pm;
    const s = src as N, b = new THREE.MeshBasicNodeMaterial();
    const col: N = s.colorNode ?? vec3(s.color?.r ?? 0.5, s.color?.g ?? 0.5, s.color?.b ?? 0.5);
    if (pass === 0) b.colorNode = col;
    // the tiled normalNode is a view-space normal; the bake camera faces the wall, so view space = the face's tangent space
    else if (pass === 1) b.colorNode = (s.normalNode ?? normalView as N).mul(0.5).add(0.5);
    else b.colorNode = vec3(s.aoNode ?? float(1), s.roughnessNode ?? float(s.roughness ?? 0.8), s.metalnessNode ?? float(s.metalness ?? 0));
    pm = b; passMat.set(k, pm);
    return pm;
  };

  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  const parent = lod0.parent;
  const visible = lod0.visible;
  lod0.visible = true;
  holder.add(lod0);
  scene.add(holder);
  const prevTarget = renderer.getRenderTarget(), prevTone = renderer.toneMapping;
  const prevClear = renderer.getClearColor(new THREE.Color() as N) as unknown as THREE.Color, prevAlpha = renderer.getClearAlpha();
  renderer.toneMapping = THREE.NoToneMapping;
  const targets: THREE.RenderTarget[] = [];
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  for (const pass of [0, 1, 2] as const) {
    const atlas = new THREE.RenderTarget(AW, AH, { colorSpace: pass === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 } as N);
    for (const m of meshes) { swaps.set(m, m.material); m.material = Array.isArray(m.material) ? m.material.map((x) => passFor(x, pass)) : passFor(m.material, pass); }
    renderer.setClearColor(pass === 1 ? new THREE.Color(0.5, 0.5, 1) : 0x000000, 1);
    renderer.setRenderTarget(atlas); renderer.clear();
    for (const f of faces) {
      const pw = Math.max(1, Math.round(f.w * density)), ph = Math.max(1, Math.round(f.h * density));
      const cell = new THREE.RenderTarget(pw, ph, { colorSpace: pass === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace } as N);
      cam.left = -f.w / 2; cam.right = f.w / 2; cam.top = f.h / 2; cam.bottom = -f.h / 2;
      cam.near = 0.01; cam.far = (f.n.y ? H : Math.max(W, D)) + 20;
      cam.position.copy(f.c).addScaledVector(f.n, 10);
      cam.up.set(0, 1, 0);
      if (f.n.y) cam.up.set(0, 0, -1);
      cam.lookAt(f.c);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      renderer.setRenderTarget(cell); renderer.clear();
      renderer.render(scene, cam);
      renderer.copyTextureToTexture(cell.texture, atlas.texture, null, new THREE.Vector2(Math.round(f.ax * density), Math.round(f.ay * density)));
      cell.dispose();
    }
    for (const [m, mat] of swaps) m.material = mat as THREE.Material;
    swaps.clear();
    targets.push(atlas);
  }
  renderer.setRenderTarget(prevTarget); renderer.toneMapping = prevTone; renderer.setClearColor(prevClear, prevAlpha);
  holder.remove(lod0);
  lod0.visible = visible;
  if (parent) parent.add(lod0);
  for (const m of passMat.values()) m.dispose();

  // the box: 5 quads, uv into the atlas (WebGPU render targets start at the top row → v flipped)
  const pos: number[] = [], nrm: number[] = [], uvs: number[] = [], ind: number[] = [];
  for (const f of faces) {
    const up = f.n.y ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const o0 = pos.length / 3;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      const p = f.c.clone().addScaledVector(f.u, a * f.w).addScaledVector(up, b * f.h);
      pos.push(p.x, p.y, p.z); nrm.push(f.n.x, f.n.y, f.n.z);
      const u = (f.ax + (a + 0.5) * f.w) / spanU, v = (f.ay + (0.5 - b) * f.h) / spanV;
      uvs.push(u, 1 - v);
    }
    ind.push(o0, o0 + 1, o0 + 2, o0, o0 + 2, o0 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(ind);
  g.computeBoundingSphere();

  const [albedo, normal, orm] = targets.map((t) => t.texture);
  const mat = new THREE.MeshStandardNodeMaterial();
  const st: N = vec2(uv().x, float(1).sub(uv().y));
  mat.colorNode = texture(albedo, st).rgb;
  const n: N = texture(normal, st).rgb.mul(2).sub(1);
  // tangent-space normal → view space with the screen-space TBN three builds for normalMap
  mat.normalNode = normalMap(vec4(n.mul(0.5).add(0.5), 1) as N);
  const ormS: N = texture(orm, st);
  mat.roughnessNode = mix(float(0.05), float(1), ormS.g);
  mat.metalnessNode = ormS.b;
  mat.aoNode = ormS.r;
  mat.name = 'facade-impostor';
  return { geometry: g, material: mat, density, targets };
}

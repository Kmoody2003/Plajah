// Architecture on three/webgpu: tiled PBR materials for built parts, and the baked facade impostor
// (docs/plajah-3d-asset-pipeline.md §3.5).
//
// The impostor is the building's far LOD: the LOD0 building is rendered once, orthographically, face by face (four
// sides + roof) into three atlases — albedo, normal (tangent space of each face) and ORM — and drawn as a 10-triangle
// box with a standard PBR material. Unlike a camera-facing card it stays correct from every side, keeps its depth
// cues in the normal map, and is relit by the scene's own sun (no lighting baked in).
import * as THREE from 'three/webgpu';
import { abs, cameraPosition, color, dot, float, floor, fract, mix, normalMap, normalView, normalWorld, positionWorld, pow, sin, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { frameUniform as uniform } from '../render/frameUniform';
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
    const isMetal = set!.startsWith('metal');
    const useTint = NEUTRAL.has(set!) || Boolean(m.tinted);
    const mat = tiledMaterial(mm, {
      tint: useTint ? m.color : 0xffffff,
      macro: glassy ? 0 : isMetal ? 0.14 : 0.34,
      roughness: glassy ? 1 : m.roughness / 0.85,
      envMapIntensity: o.envMapIntensity,
    });
    if (isMetal && m.metalness > 0) {
      mat.metalnessNode = float(m.metalness);
    }
    if ((WEATHERED.has(set!) || m.id === 'b_bronze' || m.id === 'b_copper_patina' || m.id === 'b_steel_frame') && WEATHER) {
      weather(mat, isMetal ? 0.55 : 1.0);
    }
    if (glassy) {
      // Upgraded 3D interior room parallax & dry-daylight sky reflection for skyscrapers and mid-rises:
      // each window cell hashes to floor/ceiling/back-wall depth, blinds, and warm/cool office illumination,
      // overlaid with dielectric Fresnel sky gradient, horizon canyon reflection, and crisp sun specular glint.
      const V: N = positionWorld.sub(cameraPosition).normalize();
      const Nrm: N = normalWorld.normalize();
      const floorH = float(3.7);
      const bayW = float(2.2);
      const cellXZ: N = floor(positionWorld.xz.div(bayW));
      const cellY: N = floor(positionWorld.y.div(floorH));
      const cell: N = vec3(cellXZ.x, cellY, cellXZ.y);
      const h: N = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
      const h2: N = fract(h.mul(7.31).add(0.19));
      const h3: N = fract(h.mul(17.13).add(0.41));

      // Parallax depth cue inside each window cell: shift vertical sample by view ray slope so rooms show recessed depth
      const localY: N = fract(positionWorld.y.div(floorH));
      const parY: N = localY.sub(V.y.mul(0.28)).clamp(0, 1);
      const isCeiling: N = smoothstep(float(0.76), float(0.88), parY);
      const isFloor: N = float(1).sub(smoothstep(float(0.06), float(0.16), parY));
      const blindCut: N = float(0.42).add(h3.mul(0.42));
      const hasBlind: N = smoothstep(float(0.68), float(0.74), h2).mul(smoothstep(blindCut, blindCut.add(0.06), localY));

      // Interior room palette tinted by glass type (blue low-E, warm bronze, obsidian, clear architectural)
      const tintCol: N = color(m.color);
      const darkRoom: N = mix(color(0x111920), color(0x282520), pow(h, float(2.1)));
      const roomTone: N = mix(darkRoom, tintCol.mul(1.65), float(0.35));
      const roomDepth: N = mix(roomTone, roomTone.mul(0.55), isFloor).add(color(0x2a2f36).mul(isCeiling.mul(0.22)));
      const withBlinds: N = mix(roomDepth, color(0x888378), hasBlind.mul(0.62));
      // Subtle slab edge shadow band at floor joints
      const slabEdge: N = smoothstep(float(0.0), float(0.08), localY).mul(float(1).sub(smoothstep(float(0.92), float(1.0), localY)));
      mat.colorNode = withBlinds.mul(float(0.48).add(slabEdge.mul(0.52)));

      // ~14% of offices carry interior ceiling light strips (subtle in dry daylight, warm glow at dusk/night)
      const litMask: N = smoothstep(float(0.84), float(0.89), fract(h.mul(3.71)));
      const warmOffice: N = mix(color(0xffe9c2), color(0xdbeeff), smoothstep(float(0.65), float(0.95), h3));
      const interiorGlow: N = warmOffice.mul(litMask).mul(float(0.10).add(isCeiling.mul(0.22))).mul(slabEdge);

      // Dielectric Fresnel sky gradient + cloud/horizon ribbon + crisp dry sun glint
      const Rv: N = V.sub(Nrm.mul(V.dot(Nrm).mul(2)));
      const ndv: N = float(1).sub(V.dot(Nrm).abs()).clamp(0, 1);
      const fres: N = float(0.18).add(pow(ndv, float(4.2)).mul(0.74));
      const cloudBand: N = sin(Rv.x.mul(6.5).add(Rv.z.mul(4.2))).mul(sin(Rv.y.mul(11.0).sub(Rv.x.mul(3.1)))).mul(0.5).add(0.5);
      const zenith: N = color(0x4a77ba);
      const horizon: N = color(0xc9d8e4);
      const skyBase: N = mix(horizon, zenith, smoothstep(float(0.0), float(0.55), Rv.y));
      const skyClouds: N = mix(skyBase, color(0xeef3f8), cloudBand.mul(smoothstep(float(0.06), float(0.32), Rv.y)).mul(0.24));
      const canyonRefl: N = mix(color(0x2d3036), color(0x524c44), smoothstep(float(-0.4), float(0.0), Rv.y));
      const refl: N = mix(canyonRefl, skyClouds, smoothstep(float(-0.06), float(0.05), Rv.y));
      const sunGlint: N = pow(Rv.dot(GLASS_SUN).clamp(0, 1), float(48)).mul(0.85);
      const glassReflectTint: N = mix(color(0xffffff), tintCol.mul(2.8).clamp(0.45, 1.15), float(0.32));
      mat.emissiveNode = interiorGlow.add(refl.mul(glassReflectTint).mul(fres).add(color(0xfff2dc).mul(sunGlint)).mul(GLASS_SKY));
      mat.roughnessNode = float(0.055);
      mat.metalnessNode = float(0.06);
    }
    mat.name = m.id;
    return mat;
  };
}

/** Brightness of the sky the glass mirrors (scene-linear; a daylight sky sits around 0.6–0.9). Games with a day
 * cycle turn it down toward night with setGlassSky, or the glass keeps mirroring a noon sky. */
const GLASS_SKY = uniform(0.68);
const GLASS_SUN = uniform(new THREE.Vector3(-0.62, 0.52, 0.58).normalize());
export const setGlassSky = (v: number): void => { GLASS_SKY.value = v; };
export const setGlassSun = (x: number, y: number, z: number): void => { GLASS_SUN.value.set(x, y, z).normalize(); };
/** Walls that collect city grime, cornice rain-streaks, canyon soot, and aged mineral weathering. */
const WEATHERED = new Set(['brick_red', 'brick_buff', 'brick_brown', 'limestone', 'stucco', 'concrete', 'cast_stone', 'slate']);
const WEATHER = !(typeof location !== 'undefined' && /[?&]weather=0/.test(location.search));
/**
 * Photoreal multi-layer city weathering over any wall or architectural metal material, purely in world space so
 * nothing ever repeats across tiles or neighboring buildings:
 *  1. Cornice & sill rain streaks: vertical runoff drips with organic column width/length darkening and roughening wall.
 *  2. Street-canyon grime & road-salt splash: darkened lower 0..14 m zone grounding towers firmly to the sidewalk.
 *  3. Macro soot, damp & mortar efflorescence: dual-scale 12–36 m tonal warmth/coolness variation across huge facades.
 */
function weather(mat: THREE.MeshStandardNodeMaterial, strength = 1.0) {
  const p: N = positionWorld;
  const wall: N = float(1).sub(abs(normalWorld.y)).clamp(0, 1);
  // 1. Vertical rain runoff streaks along both cardinal & diagonal faces
  const col: N = floor(p.x.add(p.z).mul(2.6));
  const h1: N = fract(sin(col.mul(12.9898)).mul(43758.5453));
  const h2: N = fract(h1.mul(7.13).add(0.37));
  const run: N = fract(p.y.div(float(3.6).add(h2.mul(5.2))).add(h1));
  const streak: N = smoothstep(float(0.68), float(0.95), h1).mul(pow(run, float(1.75))).mul(wall);
  // Secondary finer sill-drip streaks
  const col2: N = floor(p.x.sub(p.z).mul(5.1));
  const h3: N = fract(sin(col2.mul(27.143)).mul(19283.421));
  const drip: N = smoothstep(float(0.76), float(0.97), h3).mul(pow(fract(p.y.div(3.7).add(h3)), float(2.2))).mul(wall);
  // 2. Street-canyon grime & splash zone (darkest at base, cleaning up above 14 m)
  const baseGrime: N = float(1).sub(smoothstep(float(0.0), float(14.0), p.y)).mul(0.18).mul(wall);
  // 3. Macro urban soot, mineral age & warmth shift (breaks up tall skyscraper shafts cleanly)
  const q: N = p.mul(0.038);
  const patch: N = sin(q.x.mul(1.7).add(sin(q.z.mul(1.3)))).mul(sin(q.z.mul(1.9).add(q.y.mul(0.55)))).mul(0.5).add(0.5);
  const efflor: N = sin(p.x.mul(0.11).sub(p.z.mul(0.09))).mul(sin(p.y.mul(0.16).add(p.x.mul(0.07)))).mul(0.5).add(0.5);
  const dark: N = float(1)
    .sub(streak.mul(0.24 * strength))
    .sub(drip.mul(0.11 * strength))
    .sub(baseGrime.mul(strength))
    .sub(smoothstep(float(0.50), float(1.0), patch).mul(0.11 * strength));
  const warmTint: N = mix(vec3(0.96, 0.98, 1.02), vec3(1.04, 1.00, 0.94), efflor);
  mat.colorNode = (mat.colorNode as N).mul(dark).mul(warmTint);
  if (mat.roughnessNode) {
    mat.roughnessNode = (mat.roughnessNode as N)
      .add(streak.mul(0.09 * strength))
      .add(baseGrime.mul(0.15 * strength))
      .add(smoothstep(float(0.55), float(1.0), patch).mul(0.06 * strength))
      .clamp(0.03, 0.98);
  }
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

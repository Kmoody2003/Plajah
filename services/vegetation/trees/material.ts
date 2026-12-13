// Plajah Vegetation — bark and leaf materials with the wind sway (TSL, WebGPU).
//
// Instanced: each instance carries aInst = (world x, world z, yaw, height scale), so the wind is sampled where the tree
// stands and turned into the tree's own frame. Sway = trunk bow (height²) + bend (flexibility summed from the base —
// continuous at joints) + each branch's own swing (phase per branch) + leaf flutter (leaves only).
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, color, dot, float, fract, length, max, mix,
  normalGeometry, normalView, normalWorld, positionGeometry, positionLocal, positionViewDirection,
  positionWorld, pow, sin, smoothstep, texture, time, uniform, uv, vec2, vec3,
} from 'three/tsl';
import type { TreeSpecies } from '../species';
import { pushAt, toLocal, windAt } from '../wind';
import { getBotanicalLeafPbrMaps } from '../materials/botanicalPbr';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
const pending = new Set<Promise<void>>();
/** Resolves when every texture the tree materials asked for has loaded (bakes must wait for it). */
export const texturesReady = () => Promise.all([...pending]).then(() => undefined);
function tex(url: string, srgb: boolean, repeat: boolean) {
  const k = url + srgb + repeat;
  let t = cache.get(k);
  if (!t) {
    let done!: () => void;
    const pr = new Promise<void>((r) => { done = r; });
    pending.add(pr);
    t = loader.load(url, () => done(), undefined, () => done());
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    cache.set(k, t);
  }
  return t;
}

/**
 * Hand the tree materials a texture made in code (playkit/materials: generated bark and leaf atlases) under a URL-like
 * key, so a species can name `gen:leaf` / `gen:bark` instead of a file. Call before treeMaterials() for that species.
 */
export function provideTexture(key: string, t: THREE.Texture) {
  for (const srgb of [true, false]) for (const repeat of [true, false]) {
    const k = key + srgb + repeat;
    if (cache.has(k)) continue;
    const c = t.clone();
    c.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    c.wrapS = c.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    c.needsUpdate = true;
    cache.set(k, c);
  }
}

/** The swayed local position (shared by wood and leaves). */
function swayed(sp: TreeSpecies, height: number, leaves: boolean): N {
  const inst: N = attribute('aInst', 'vec4'), sw: N = attribute('aSway', 'vec4');
  const pushL: N = toLocal(pushAt(inst.xy), inst.z);
  const w: N = windAt(inst.xy);
  const trunk: N = pushL.mul(sw.x.mul(sp.wind.trunk * height * 0.05));
  const bend: N = pushL.mul(sw.y.mul(sp.wind.branch * 0.3));
  // each branch's own swing: across the wind and a little up/down, its own rhythm
  const ph: N = sw.z.mul(6.283);
  const swing: N = sin(time.mul(float(1.3).add(sw.z.mul(1.1))).add(ph)).mul(w.mul(0.6).add(0.08)).mul(sw.w).mul(sp.wind.branch * 0.12);
  const across: N = vec2(pushL.y.negate(), pushL.x).add(vec2(0.3, 0.3));
  let off: N = vec3(trunk.x.add(bend.x).add(across.x.mul(swing)), trunk.dot(trunk).add(bend.dot(bend)).mul(-0.25).add(swing.mul(0.35)), trunk.y.add(bend.y).add(across.y.mul(swing)));
  if (leaves) {
    const fl: N = sin(time.mul(8.5).add(ph.mul(7)).add(positionLocal.x.mul(2.3)).add(positionLocal.y.mul(1.7))).mul(w.mul(0.8).add(0.15)).mul(sp.wind.flutter * 0.07);
    off = off.add(vec3(fl, fl.mul(0.6), fl.negate()));
  }
  return positionLocal.add(off);
}

/**
 * The light the canopy transmits (shared by every leaf material): the direction TOWARD the sun (world), its colour ×
 * intensity. Zero until a level sets it (impostor bakes then carry no sun glow). setLeafLight() every frame, or
 * syncLeafLight(light) with the level's key DirectionalLight.
 */
export const leafLight = { dir: uniform(new THREE.Vector3(0, 1, 0)), color: uniform(new THREE.Color(0, 0, 0)), /** 0…1 crown-depth shading (A/B) */ crown: uniform(1) };
const _ld = new THREE.Vector3(), _lt = new THREE.Vector3();
/** ?canopy=0: the old leaves (no crown depth, no sun through them) for A/B. */
const CANOPY_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).get('canopy') === '0';
if (CANOPY_OFF) leafLight.crown.value = 0;
export function setLeafLight(dirToSun: THREE.Vector3, col: THREE.Color, intensity: number) {
  (leafLight.dir.value as THREE.Vector3).copy(dirToSun).normalize();
  (leafLight.color.value as THREE.Color).copy(col).multiplyScalar(CANOPY_OFF ? 0 : intensity);
}
/** Takes the direction and strength from a DirectionalLight (position → target); the moon works too, dimly. */
export function syncLeafLight(l: THREE.DirectionalLight | null | undefined, gain = 1) {
  if (!l) { (leafLight.color.value as THREE.Color).setRGB(0, 0, 0); return; }
  l.getWorldPosition(_ld); l.target.getWorldPosition(_lt);
  setLeafLight(_ld.sub(_lt), l.color, l.intensity * gain);
}

export interface TreeMaterials { wood: THREE.MeshStandardNodeMaterial; leaves: THREE.MeshStandardNodeMaterial; cables: THREE.MeshStandardNodeMaterial | null }

/** The crown's ellipsoid in the tree's own frame (base at the origin): centre height, vertical and horizontal radii. */
export interface Crown { cy: number; ry: number; rh: number }

export function treeMaterials(sp: TreeSpecies, height: number, o: { beat?: N; crown?: Crown } = {}): TreeMaterials {
  const beat: N = o.beat ?? uniform(0);
  const instAttr: N = attribute('aInst', 'vec4');
  // ── bark: scanned bark PBR set (albedo + normal + optional roughness) + baked root/canopy AO + moss ──
  const wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const barkMap = tex(sp.bark.map, true, true);
  const woodAo: N = attribute('aCrownAo', 'float');
  const barkScale = sp.bark.roughnessMap ? 1.08 : 1.55;
  wood.colorNode = texture(barkMap, uv()).rgb.mul(color(sp.bark.tint)).mul(barkScale).mul(woodAo.clamp(0.45, 1.05));
  if (sp.bark.normal) { wood.normalMap = tex(sp.bark.normal, false, true); wood.normalScale.set(1.5, 1.5); }
  if (sp.bark.roughnessMap) { wood.roughnessMap = tex(sp.bark.roughnessMap, false, true); }
  if (sp.bark.moss) {
    // moss: on the tops of limbs and up the lower trunk (wettest), thickest in the bark's dark crevices
    const bark: N = texture(barkMap, uv()).rgb, crev: N = float(1).sub(bark.dot(vec3(0.3, 0.55, 0.15)).mul(1.6)).clamp(0, 1);
    const upF: N = smoothstep(float(0.15), float(0.75), normalGeometry.y);
    const low: N = smoothstep(float(height * 0.22), float(0), positionGeometry.y);
    // patches, not a wash: a coarse second read of the bark breaks the moss up, and it keeps to the crevices (the bark's
    // own colour and relief stay readable between patches)
    const patch: N = smoothstep(float(0.38), float(0.62), texture(barkMap, uv().mul(vec2(0.23, 0.11))).g);
    const mask: N = max(upF, low.mul(0.85)).mul(crev.mul(0.8).add(0.2)).mul(patch).mul(sp.bark.moss.amount).clamp(0, 1);
    const mossC: N = color(sp.bark.moss.color).mul(bark.g.mul(0.9).add(0.45)).mul(woodAo.clamp(0.45, 1.05));
    wood.colorNode = mix(wood.colorNode as N, mossC, mask);
  }
  if (sp.bark.veins) {
    const cond: N = texture(tex(sp.bark.veins.map, true, true), uv().mul(vec2(0.9, 0.5))).rgb;
    const band: N = smoothstep(float(0.55), float(0.62), sin(uv().x.mul(5.3).add(sin(uv().y.mul(0.7)).mul(1.4))).mul(0.5).add(0.5));
    const lit: N = smoothstep(float(0.45), float(0.8), max(cond.b, cond.g));
    wood.emissiveNode = color(sp.bark.veins.color).mul(lit).mul(band).mul(float(sp.bark.veins.strength).mul(float(0.8).add(sin(time.mul(1.7)).mul(0.25))).add(beat.mul(0.6)));
  }
  wood.positionNode = swayed(sp, height, false);

  // ── leaves: botanical PBR cards (alpha-dilated albedo + tangent normal + waxy roughness) + baked crown AO + directional SSS ──
  const isPhotoreal = Boolean(sp.leaves.derivePbr || sp.leaves.normalMap || sp.leaves.roughnessMap || sp.growth === 'conifer');
  const leaves = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    alphaTest: sp.leaves.alphaTest ?? (isPhotoreal ? 0.38 : 0.42),
    alphaToCoverage: true,
    roughness: sp.leaves.roughness ?? (isPhotoreal ? 0.58 : 0.8),
    metalness: 0,
  });

  let atlas: THREE.Texture;
  if (sp.leaves.derivePbr && !sp.leaves.normalMap && !sp.leaves.roughnessMap) {
    const pbr = getBotanicalLeafPbrMaps(sp.leaves.atlas, { size: 512, normalStrength: 2.7 });
    pending.add(pbr.ready);
    atlas = pbr.albedoMap;
    leaves.normalMap = pbr.normalMap;
    leaves.normalScale.set(1.25, 1.25);
    leaves.roughnessMap = pbr.roughnessMap;
  } else {
    atlas = tex(sp.leaves.atlas, true, false);
    if (sp.leaves.normalMap) { leaves.normalMap = tex(sp.leaves.normalMap, false, false); leaves.normalScale.set(1.25, 1.25); }
    if (sp.leaves.roughnessMap) { leaves.roughnessMap = tex(sp.leaves.roughnessMap, false, false); }
  }

  const c: N = texture(atlas, uv());
  leaves.opacityNode = c.a;

  // Crown depth AO: combines baked per-frond botanical AO (`aCrownAo`) with crown-ellipsoid occlusion
  // so deep interior cores drop naturally to ~0.34 while sunlit outer bough tips stay bright and crisp.
  const cb = sp.trunk.crownBase, cr: Crown = o.crown ?? { cy: height * (1 + cb) / 2, ry: Math.max(0.5, height * (1 - cb) / 2), rh: Math.max(0.5, height * 0.32) };
  const rel: N = vec3(positionGeometry.x.div(cr.rh), positionGeometry.y.sub(cr.cy).div(cr.ry), positionGeometry.z.div(cr.rh));
  const outer: N = smoothstep(float(0.22), float(0.98), length(rel));               // 0 at the core, 1 at the rim
  const top: N = smoothstep(float(-0.85), float(0.75), rel.y);                     // underside → top
  const ellipOccl: N = outer.mul(0.55).add(top.mul(0.45)).clamp(0, 1);
  const vtxAo: N = (attribute('aCrownAo', 'float') as N).clamp(0.28, 1.0);
  const occl: N = mix(ellipOccl, vtxAo, float(0.65)).clamp(0.28, 1.0);

  // Per-instance natural botanical variation (warm sunlit olive vs cool deep evergreen across neighboring trees)
  const instRand: N = fract(sin(dot(instAttr.xy, vec2(12.9898, 78.233))).mul(43758.5453));
  const jitterAmt = sp.leaves.hueJitter ?? (isPhotoreal ? 0.09 : 0);
  const treeVar: N = jitterAmt > 0
    ? mix(vec3(1 - jitterAmt, 1 + jitterAmt * 0.35, 1 + jitterAmt * 0.15), vec3(1 + jitterAmt * 1.1, 1 + jitterAmt * 0.2, 1 - jitterAmt * 1.15), instRand)
    : vec3(1, 1, 1);

  const baseLeafCol: N = c.rgb.mul(color(sp.leaves.tint)).mul(treeVar)
    .mul(mix(float(1), occl.mul(0.68).add(0.32), leafLight.crown));
  leaves.colorNode = baseLeafCol;

  // Contrast-preserving directional backlit subsurface scattering:
  // Strictly gated by sun elevation (`dayGate`) and outer sunlit tips (`outer * occl`), ZERO flat
  // unshadowed all-direction ambient lift on photoreal species so shadowed interiors stay rich and dark!
  const toFrag: N = positionWorld.sub(cameraPosition).normalize();
  const dayGate: N = smoothstep(float(0.02), float(0.18), leafLight.dir.y);
  const fwd: N = pow(max(toFrag.dot(leafLight.dir), float(0)), float(3.8));
  const backLit: N = max(normalWorld.dot(leafLight.dir).negate(), float(0));
  const wrapSun: N = clamp(normalWorld.dot(leafLight.dir).mul(0.5).add(0.5), float(0), float(1));
  const transGain = isPhotoreal ? 0.46 : 0.55;
  const backGain = isPhotoreal ? 0.22 : 0.30;
  const wrapGain = isPhotoreal ? 0.12 : 0.0;
  const trans: N = c.rgb.mul(color(sp.leaves.transmission)).mul(leafLight.color)
    .mul(fwd.mul(transGain).add(backLit.mul(backGain)).add(wrapSun.mul(wrapGain)))
    .mul(outer.mul(0.75).add(0.25)).mul(occl).mul(dayGate);

  // Legacy soft view-angle lift kept only for stylized glowing/night species; photoreal daylight leaves stay contrasty
  const back: N = float(1).sub(normalView.dot(positionViewDirection).abs()).mul(0.5).add(0.15);
  const ambientLift = isPhotoreal ? float(0) : back.mul(mix(float(0.35), float(0.12).mul(occl), leafLight.crown));
  let em: N = c.rgb.mul(color(sp.leaves.transmission)).mul(ambientLift).add(trans);
  if (sp.leaves.glow) {
    const g = sp.leaves.glow;
    const glowMask: N = smoothstep(float(0.05), float(0.35), max(c.b.sub(c.r), c.g.sub(c.r).mul(0.6)));
    em = em.add(mix(c.rgb, color(g.color), 0.35).mul(glowMask).mul(float(g.strength).add(beat.mul(g.beat))));
  }
  leaves.emissiveNode = clamp(em, vec3(0, 0, 0), vec3(3.0, 3.0, 3.0));
  leaves.positionNode = swayed(sp, height, true);
  // ── conduit cables: dark cords with light running up them, brighter on the beat ──
  let cables: THREE.MeshStandardNodeMaterial | null = null;
  if (sp.bark.conduits) {
    cables = new THREE.MeshStandardNodeMaterial({ color: 0x15191c, roughness: 0.35, metalness: 0.6 });
    const ph: N = uv().x.mul(0.22).sub(time.mul(0.55)).fract();
    const pulse: N = smoothstep(float(0), float(0.08), ph).mul(smoothstep(float(0.4), float(0.1), ph));
    cables.emissiveNode = color(sp.bark.conduits.color).mul(float(0.22).add(pulse.mul(1.8)).add(beat.mul(1.0)));
    cables.positionNode = swayed(sp, height, false);
  }
  return { wood, leaves, cables };
}

/**
 * Lightweight early-Z depth prepass material matching a lit leaf material's exact wind sway + alpha cutout.
 * Cuts overlapping foliage fragment shading by ~2-3x on Intel Arc iGPUs & mobile TBDR chips!
 */
export function createTreeDepthPrepassMaterial(litLeaves: THREE.MeshStandardNodeMaterial): THREE.MeshBasicNodeMaterial {
  const depth = new THREE.MeshBasicNodeMaterial({
    side: litLeaves.side,
    alphaTest: litLeaves.alphaTest,
    alphaToCoverage: litLeaves.alphaToCoverage,
    colorWrite: false,
  });
  depth.opacityNode = litLeaves.opacityNode;
  depth.positionNode = litLeaves.positionNode;
  litLeaves.depthWrite = false;
  return depth;
}

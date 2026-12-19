// Great Lakes Cliff Raceway surface sets (public/games/apex/tex/cliff, CC0 from Poly Haven / ambientCG, see the README there): real scanned asphalt, grass,
// dirt, cliff rock and cast concrete, each as albedo + OpenGL normal + ARM (R ambient occlusion, G roughness, B metal). KTX2 (block-compressed, full mip
// chain) with a JPG twin as the fallback. They load once at boot (region.ts awaits cliffSurfacesReady() before the terrain and the circuits are built), so
// every material is made with its real textures: nothing is swapped in later.
// ?cliffsurf=0 turns the whole pass off (the old look, for A/B).
import * as THREE from 'three';
import { ktxReadyPromise, loadKtxOrPlain } from './ktx2';

export const CLIFF_SURF = typeof location === 'undefined' || !/[?&]cliffsurf=0\b/.test(location.search);

export interface CliffSurfSet {
  diff: THREE.Texture;
  nrm: THREE.Texture;
  arm: THREE.Texture;
  /** mean linear luminance of the albedo (convert.py): the shaders divide by it to use a scan as light-and-shade detail over their own tint */
  meanLum: number;
}
export interface CliffSurfaceSets {
  asphalt: CliffSurfSet;
  concrete: CliffSurfSet;
  /** the rock's own normal / ARM are for plain lit materials (the tunnel cover); the terrain reads the packed `rockNrma` */
  rock: CliffSurfSet;
  grass: { diff: THREE.Texture; meanLum: number };
  dirt: { diff: THREE.Texture; meanLum: number };
  /** packed for the terrain shader (WebGPU allows 16 textures a stage): grass normal XY in RG, dirt normal XY in BA */
  groundNrm: THREE.Texture;
  /** rock normal XY in RG, roughness in B, occlusion in A */
  rockNrma: THREE.Texture;
}

const DIR = '/games/apex/tex/cliff/';
const MEAN_LUM = { asphalt: 0.0135, grass: 0.1366, dirt: 0.1087, rock: 0.1111, concrete: 0.2376 };
/** the most the WebGPU spec allows; WebGL clamps it to the GPU's own maximum */
export const CLIFF_ANISO = 16;

let sets: CliffSurfaceSets | null = null;
let loading: Promise<CliffSurfaceSets | null> | null = null;

function loadOne(file: string, colour: boolean): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    loadKtxOrPlain(DIR + file, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = CLIFF_ANISO;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      // a KTX2 carries its own mip chain; a JPG / PNG twin gets one generated
      if (!(t as THREE.CompressedTexture).isCompressedTexture) t.generateMipmaps = true;
      t.needsUpdate = true;
      resolve(t);
    }, () => resolve(null));
  });
}

/** starts the downloads (after the KTX2 transcoder is set up, so the .ktx2 files are used); resolves to null if any file is missing */
export function preloadCliffSurfaces(): Promise<CliffSurfaceSets | null> {
  if (!CLIFF_SURF) return Promise.resolve(null);
  if (!loading) {
    loading = ktxReadyPromise.then(async () => {
      const files: [string, boolean][] = [
        ['asphalt_diff.jpg', true], ['asphalt_nrm.jpg', false], ['asphalt_arm.jpg', false],
        ['concrete_diff.jpg', true], ['concrete_nrm.jpg', false], ['concrete_arm.jpg', false],
        ['rock_diff.jpg', true], ['rock_nrm.jpg', false], ['rock_arm.jpg', false],
        ['grass_diff.jpg', true], ['dirt_diff.jpg', true], ['ground_nrm.png', false], ['rock_nrma.png', false],
      ];
      const got = await Promise.all(files.map(([f, c]) => loadOne(f, c)));
      if (got.some((t) => !t)) { console.warn('[cliffsurf] a surface texture is missing: the Cliff Raceway keeps its old surfaces'); return null; }
      const t = got as THREE.Texture[];
      const out: CliffSurfaceSets = {
        asphalt: { diff: t[0], nrm: t[1], arm: t[2], meanLum: MEAN_LUM.asphalt },
        concrete: { diff: t[3], nrm: t[4], arm: t[5], meanLum: MEAN_LUM.concrete },
        rock: { diff: t[6], nrm: t[7], arm: t[8], meanLum: MEAN_LUM.rock },
        grass: { diff: t[9], meanLum: MEAN_LUM.grass },
        dirt: { diff: t[10], meanLum: MEAN_LUM.dirt },
        groundNrm: t[11],
        rockNrma: t[12],
      };
      sets = out;
      console.log('[cliffsurf] surface sets ready', files.length, 'textures', (t[0] as THREE.CompressedTexture).isCompressedTexture ? 'ktx2' : 'jpg/png');
      return out;
    });
  }
  return loading;
}

/** waits for the sets (at most `timeoutMs`); past that the session keeps the old look rather than holding the boot */
export async function cliffSurfacesReady(timeoutMs = 15000): Promise<CliffSurfaceSets | null> {
  if (!CLIFF_SURF) return null;
  const t = new Promise<null>((r) => setTimeout(() => r(null), timeoutMs));
  const r = await Promise.race([preloadCliffSurfaces(), t]);
  if (!r) console.warn('[cliffsurf] surface sets not ready in time: old surfaces');
  return r;
}

/** the loaded sets, or null (switched off, not loaded, or a file missing) */
export function cliffSurfaces(): CliffSurfaceSets | null { return sets; }

/** A lit concrete material from the concrete set (barriers, portals, skirts): the geometry carries UVs in metres / `tileM`. Works on both renderers. */
export function cliffConcreteMaterial(s: CliffSurfaceSets, tint: number, opts: { side?: THREE.Side; normalScale?: number; weathered?: THREE.Texture | null; weatherSpan?: number } = {}): THREE.MeshStandardMaterial {
  const c = s.concrete;
  // `weathered`: the circuit's own stained, streaked precast map (already loaded for the tunnel lining) as the albedo, the scan's sharper
  // pores and roughness under it; a clone shares the image, its repeat set so one copy spans `weatherSpan` UV units (the scan's own tile)
  let map: THREE.Texture = c.diff, color: THREE.Color;
  if (opts.weathered) {
    const orig = opts.weathered, clone = orig.clone();
    map = clone;
    const r = 1 / (opts.weatherSpan ?? 1.5);
    clone.repeat.set(r, r);
    // the clone shares the image (Source) but not the version: a map still loading when this runs would never upload on WebGPU (black
    // barriers). Re-flag the clone whenever the shared image arrives or is swapped (texTwin swaps a missing webp for the png), for a minute.
    let seen: unknown = null; const t0 = Date.now();
    const sync = (): void => {
      const im = orig.image as { width?: number; data?: unknown } | null | undefined;
      if (im && (im.width || im.data) && im !== seen) { seen = im; clone.needsUpdate = true; }
      if (Date.now() - t0 < 60000) setTimeout(sync, 400);
    };
    sync();
    color = new THREE.Color(tint);
  } else {
    // the scan is a warm, mid-grey cast concrete (mean linear rgb .266 .237 .162): a per-channel gain takes its cast out and lifts it,
    // so the tints the circuit already picks for its old grey concrete keep their brightness and hue over the scan's pores
    color = new THREE.Color(tint).multiply(new THREE.Color(0.893 * 1.55, 1.003 * 1.55, 1.471 * 1.55));
  }
  return new THREE.MeshStandardMaterial({
    color, map, normalMap: c.nrm, normalScale: new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1),
    roughnessMap: c.arm, aoMap: c.arm, aoMapIntensity: 0.8, roughness: 1, metalness: 0, side: opts.side ?? THREE.FrontSide,
  });
}

/** The cliff rock set as a plain lit material (the tunnel's rock cover): planar UVs in metres / tile on the geometry. */
export function cliffRockMaterial(s: CliffSurfaceSets, tint: number): THREE.MeshStandardMaterial {
  const r = s.rock;
  return new THREE.MeshStandardMaterial({ color: tint, map: r.diff, normalMap: r.nrm, normalScale: new THREE.Vector2(1.2, 1.2), roughnessMap: r.arm, aoMap: r.arm, roughness: 1, metalness: 0, side: THREE.DoubleSide });
}

/** Box UVs in metres: each face gets its own two extents / tileM, so a 2.95 m barrier block is not one stretched copy of the texture. */
export function metreUvBox(geo: THREE.BufferGeometry, tileM: number): THREE.BufferGeometry {
  const p = geo.getAttribute('position'), uv = geo.getAttribute('uv'), nr = geo.getAttribute('normal');
  if (!p || !uv || !nr) return geo;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nr.getX(i)), ay = Math.abs(nr.getY(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ax > 0.5) uv.setXY(i, z / tileM, y / tileM);
    else if (ay > 0.5) uv.setXY(i, x / tileM, z / tileM);
    else uv.setXY(i, x / tileM, y / tileM);
  }
  uv.needsUpdate = true;
  return geo;
}

if (CLIFF_SURF && typeof document !== 'undefined') void preloadCliffSurfaces();

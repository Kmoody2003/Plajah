// The ground's volume: real 3D grit, pebbles and stones lying on every bare surface (the town's dirt lanes, the castle
// yard's gravel, road shoulders, the odd stone in the grass), so packed earth reads as earth up close and not as a
// photo on a floor. Density follows the terrain's own splat (ground.ts), so the stones are where the texture says
// gravel or dirt. Built lazily in 8 m chunks round the camera, each size only as far as it still covers a pixel
// (grit 10 m, pebbles 24 m, stones 48 m); chunks left behind are freed, so memory stays flat however far you walk.
// One template instance per kind stays in the scene from the start, so post.warm compiles the material up front.
import * as THREE from 'three/webgpu';
import { texture, positionWorld, normalWorld, vec3, float, mix, smoothstep } from 'three/tsl';
import { groundWeather, type Splat } from './ground';
import { pbr } from './core/materials';

export interface ScatterEnv {
  heightAt(x: number, z: number): number;
  splatAt(x: number, z: number): Splat;
  /** Nothing lies here (buildings, water, the paved street). */
  skip(x: number, z: number): boolean;
}

const CHUNK = 8;
const h2 = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** A lumpy stone: an icosphere pushed in and out, squashed (stones lie flat). */
function stoneGeo(seed: number, detail: number, flat: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.74 + 0.4 * h2(Math.round(v.x * 7) + seed, Math.round(v.y * 7) * 3 + Math.round(v.z * 7) * 7);
    p.setXYZ(i, v.x * k * 1.2, v.y * k * flat, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

interface Kind { geo: THREE.BufferGeometry; size: [number, number]; show: number; per: (s: Splat) => number; shadow: boolean; sink: number }

export function buildGroundScatter(env: ScatterEnv) {
  const group = new THREE.Group(); group.name = 'groundScatter';
  // one material for every stone: world-projected river-pebble colour (no seams across thousands of instances),
  // a per-stone value shift from the world position, dark and glossy in the wet, snow on top
  const P = pbr('dry_river_pebbles');
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 });
  // the scan's pebbles are warm tan: pulled most of the way to grey (granite and andesite, the stone of this coast),
  // each stone lighter or darker by a slow world-space variation
  const raw = texture(P.diff, positionWorld.xz.mul(2.1)).rgb, lum = raw.dot(vec3(0.3, 0.55, 0.15));
  const vari = texture(P.diff, positionWorld.xz.mul(0.37)).r.mul(0.7).add(0.65);
  const base = mix(vec3(lum, lum, lum), raw, 0.32).mul(vec3(0.96, 0.95, 0.93)).mul(vari);
  const c0 = base.mul(float(1).sub(groundWeather.wet.mul(0.4)));
  mat.colorNode = mix(c0, vec3(0.86, 0.88, 0.92), groundWeather.snow.mul(smoothstep(0.2, 0.7, normalWorld.y)));
  mat.roughnessNode = float(0.82).sub(groundWeather.wet.mul(0.5));
  const kinds: Kind[] = [
    // grit: the gravel itself, thick on gravel, sprinkled on dirt
    { geo: stoneGeo(3, 0, 0.6), size: [0.016, 0.042], show: 12, per: (s) => s.gravel * 42 + s.dirt * 7 + s.sand * 0.6, shadow: false, sink: 0.35 },
    // pebbles: in the lanes and the yard, a few through the grass
    { geo: stoneGeo(7, 1, 0.55), size: [0.045, 0.11], show: 26, per: (s) => s.gravel * 4 + s.dirt * 1.6 + s.grass * 0.06 + s.sand * 0.12, shadow: false, sink: 0.4 },
    // stones: fist to head size, kicked to the edges
    { geo: stoneGeo(11, 1, 0.5), size: [0.12, 0.32], show: 48, per: (s) => s.dirt * 0.03 + s.gravel * 0.02 + s.grass * 0.006, shadow: true, sink: 0.5 },
  ];
  // the warm-up templates: one stone per kind, far under the map, never culled (fastCompile compiles what's in the scene)
  for (const k of kinds) {
    const t = new THREE.InstancedMesh(k.geo, mat, 1); t.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -500, 0));
    t.frustumCulled = false; t.name = 'groundScatter-warm'; group.add(t);
  }

  type Chunk = { i: number; j: number; meshes: (THREE.InstancedMesh | null)[]; built: boolean[] };
  const chunks = new Map<string, Chunk>();
  const key = (i: number, j: number) => i + ',' + j;
  const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), m4 = new THREE.Matrix4();

  function fill(i: number, j: number, k: number) {
    const K = kinds[k], x0 = i * CHUNK, z0 = j * CHUNK;
    // density per m² at the chunk's 4×4 sample cells, then that many tries per cell
    const mats: THREE.Matrix4[] = [];
    const cell = CHUNK / 4;
    for (let ci = 0; ci < 4; ci++) for (let cj = 0; cj < 4; cj++) {
      const cx = x0 + (ci + 0.5) * cell, cz = z0 + (cj + 0.5) * cell;
      const dens = K.per(env.splatAt(cx, cz)) * cell * cell;
      const n = Math.floor(dens) + (h2(cx * 1.3 + k, cz) < dens % 1 ? 1 : 0);
      for (let t = 0; t < n; t++) {
        const x = x0 + (ci + h2(cx + t * 7.1, cz + k)) * cell, z = z0 + (cj + h2(cz + t * 3.7, cx - k)) * cell;
        if (env.skip(x, z)) continue;
        const [a, b] = K.size, sc = a + (b - a) * h2(x * 3.1, z * 1.7) ** 2;
        p.set(x, env.heightAt(x, z) + sc * K.sink * 0.55 - sc * 0.12, z);
        q.setFromEuler(e.set((h2(x, 5) - 0.5) * 0.5, h2(z, 7) * 6.28, (h2(x, 9) - 0.5) * 0.5));
        s.set(sc, sc, sc);
        mats.push(m4.clone().compose(p, q, s));
      }
    }
    if (!mats.length) return null;
    const im = new THREE.InstancedMesh(K.geo, mat, mats.length);
    mats.forEach((mm, n) => im.setMatrixAt(n, mm));
    im.castShadow = K.shadow; im.receiveShadow = true; im.computeBoundingSphere();
    group.add(im);
    return im;
  }

  let budget = 0;
  // self-driven from whatever camera renders the scene (the film's shots, the game, the photo mode): the game loop's
  // world.update doesn't run while the opening plays. The work is deferred out of the render (never change the scene
  // graph mid-frame); shadow cascades (orthographic) are ignored. Don't also call update() from the game loop: its camera
  // sits elsewhere while the film plays, and two positions in turn free and rebuild the near chunks every frame.
  const seen = new THREE.Vector3(); let queued = false;
  (group.children[0] as THREE.Mesh).onBeforeRender = (_r, _s, cam) => {
    if (!(cam as THREE.PerspectiveCamera).isPerspectiveCamera || queued) return;
    seen.setFromMatrixPosition(cam.matrixWorld); queued = true;
    setTimeout(() => { queued = false; api.update(seen); }, 0);
  };
  const api = {
    group,
    /** Build what has come into range (a few chunks a frame), show by distance, free what's far behind. */
    update(cam: THREE.Vector3, perFrame = 10) {
      budget = perFrame;
      const R = kinds[kinds.length - 1].show + CHUNK;
      const ci0 = Math.floor((cam.x - R) / CHUNK), ci1 = Math.floor((cam.x + R) / CHUNK);
      const cj0 = Math.floor((cam.z - R) / CHUNK), cj1 = Math.floor((cam.z + R) / CHUNK);
      // nearest first, so the grit at your feet comes before the stones at 40 m
      const want: [number, number, number][] = [];
      for (let i = ci0; i <= ci1; i++) for (let j = cj0; j <= cj1; j++) {
        const d = Math.hypot((i + 0.5) * CHUNK - cam.x, (j + 0.5) * CHUNK - cam.z);
        if (d < R) want.push([i, j, d]);
      }
      want.sort((a, b) => a[2] - b[2]);
      for (const [i, j, d] of want) {
        let c = chunks.get(key(i, j));
        if (!c) { c = { i, j, meshes: kinds.map(() => null), built: kinds.map(() => false) }; chunks.set(key(i, j), c); }
        const built = c.built;
        kinds.forEach((K, k) => {
          const inR = d < K.show + CHUNK * 0.75;
          if (inR && !built[k] && budget > 0) { budget--; built[k] = true; c!.meshes[k] = fill(i, j, k); }
          const m = c!.meshes[k]; if (m) m.visible = inR;
        });
      }
      // free chunks well out of range
      for (const [kk, c] of chunks) {
        if (Math.hypot((c.i + 0.5) * CHUNK - cam.x, (c.j + 0.5) * CHUNK - cam.z) < R + 24) continue;
        for (const m of c.meshes) if (m) { m.removeFromParent(); m.dispose(); }
        chunks.delete(kk);
      }
    },
  };
  return api;
}

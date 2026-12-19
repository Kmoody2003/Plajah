/**
 * furShells.ts — short hair, fades, afros, beards and brows as fur shells (the layered-shell technique games use for
 * short hair and fur): N copies of the skin patch stacked out along the normal, each drawing only the strands long
 * enough to reach it (alpha test against a strand-length texture), darker toward the roots, combed along the way the
 * hair grows. Works on WebGL and WebGPU (plain materials, no shader injection).
 *
 * Also the strand atlas for long-hair cards: many fine tapered strands per column, darker at the root.
 */
import * as THREE from 'three';
import type { BodyMap } from './bodyMap';
import { rigidPart } from './garments';

export interface FurOpts {
  /** layers (more = denser, smoother) */
  layers?: number;
  /** strands per UV unit along each axis (density) */
  density?: number;
  /** comb: a direction in body space the strands lean toward (normalised), and how far by the outer layer, as a fraction of the thickness */
  comb?: THREE.Vector3; combAmount?: number;
  /** curl: clumped, wavy strands (afros, curls) */
  curl?: number;
  /** strand coverage at the root (0…1) — stubble is sparse */
  coverage?: number;
  /** colour variation between strands */
  variation?: number;
  /** a solid layer of hair colour on the skin under the strands (scalp hair: yes; beards and brows: no) */
  solidBase?: boolean;
  /** fade the strands out over this many vertex rings at the patch's edge (soft hairline, beard line, brow ends) */
  edgeFade?: number;
  /** per patch-vertex density 0…1 (a soft zone), multiplied in */
  alpha?: ArrayLike<number>;
  /** full volume: nearly every strand runs the whole length (measured hair masses — buns, quiffs, afros) */
  fill?: boolean;
  /** layers below this fraction of the thickness are solid hair colour (the mass); strands only above it */
  core?: number;
}

let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const texCache = new Map<string, THREE.DataTexture>();

/** strand cross-sections: each cell holds one strand whose length (0…1) is its alpha; empty cells are 0 */
function strandTexture(coverage: number, curl: number, variation: number, fill = false): THREE.DataTexture {
  const key = `${coverage.toFixed(2)}|${curl.toFixed(2)}|${variation.toFixed(2)}|${fill}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const N = 256, px = new Uint8Array(N * N * 4);
  seed = 97;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    // clumps (for curls): strands in a clump share their length
    const cx = Math.floor(x / 6), cy = Math.floor(y / 6);
    const clump = curl > 0 ? (Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453) % 1 : 0;
    const r = rnd();
    const on = r < coverage;
    const len = on ? (fill ? 0.86 + 0.14 * rnd() : Math.min(1, 0.35 + 0.65 * (curl > 0 ? 0.6 * Math.abs(clump) + 0.4 * rnd() : rnd() ** 0.6))) : 0;
    const shade = 1 - variation * rnd();
    px[i] = px[i + 1] = px[i + 2] = Math.round(255 * shade);
    px[i + 3] = Math.round(255 * len);
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  texCache.set(key, t);
  return t;
}

/**
 * Build fur shells over a patch of the body.
 * @param verts / tris the patch (body vertex ids, local triangle indices)
 * @param thick  hair length at each body vertex (metres)
 */
export function furShells(map: BodyMap, verts: number[], tris: number[], thick: (v: number) => number, color: string, o: FurOpts = {}, name = 'fur'): THREE.Group {
  const grp = new THREE.Group(); grp.name = name;
  const maxT = verts.reduce((m, v) => Math.max(m, thick(v)), 0);
  if (!verts.length || maxT <= 0) return grp;
  const L = o.layers ?? Math.max(8, Math.min(24, Math.round(maxT / 0.0012)));
  void L;
  const isBeard = o.solidBase === false;
  const tex = strandTexture(isBeard ? Math.min(0.68, (o.coverage ?? 0.65) * 0.85) : (o.coverage ?? 0.85), o.curl ?? 0, o.variation ?? 0.35, !!o.fill);
  // body UV: about 44 cm of head per unit; finer strand repeat for facial hair so stubble/beards never pixel-blob
  const rep = (o.density ?? 5) * (isBeard ? 1.85 : 1);
  const uvA = map.body.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const base = new THREE.Color(color);
  // rings from the patch edge: 0 on the boundary, counting inward
  const ring = new Float32Array(verts.length).fill(99);
  if (o.edgeFade) {
    const edges = new Map<number, number>(), key = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
    for (let k = 0; k < tris.length; k += 3) for (const [a, b] of [[tris[k], tris[k + 1]], [tris[k + 1], tris[k + 2]], [tris[k + 2], tris[k]]]) { const e = key(a, b); edges.set(e, (edges.get(e) ?? 0) + 1); }
    const nb: number[][] = verts.map(() => []);
    for (let k = 0; k < tris.length; k += 3) for (const [a, b] of [[tris[k], tris[k + 1]], [tris[k + 1], tris[k + 2]], [tris[k + 2], tris[k]]]) { nb[a].push(b); nb[b].push(a); }
    let front: number[] = [];
    for (const [e, n] of edges) if (n === 1) { const a = Math.floor(e / 1e6), b = e % 1e6; for (const v of [a, b]) if (ring[v] > 0) { ring[v] = 0; front.push(v); } }
    for (let r = 1; r <= o.edgeFade && front.length; r++) { const next: number[] = []; for (const v of front) for (const w of nb[v]) if (ring[w] > r) { ring[w] = r; next.push(w); } front = next; }
  }
  const fadeOf = (j: number) => (o.edgeFade ? Math.min(1, ring[j] / (o.edgeFade + 1) + 0.15) : 1) * (o.alpha ? o.alpha[j] : 1);
  for (let k = 1; k <= L; k++) {
    const t = k / L;
    const pos = new Float32Array(verts.length * 3), uv = new Float32Array(verts.length * 2);
    verts.forEach((v, j) => {
      const h = thick(v) * t;
      const nx = map.normal[v * 3], ny = map.normal[v * 3 + 1], nz = map.normal[v * 3 + 2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      let cx = 0, cy = 0, cz = 0;
      if (o.comb) { const c = (o.combAmount ?? 0.8) * thick(v) * t * t; cx = o.comb.x * c; cy = o.comb.y * c; cz = o.comb.z * c; }
      if (o.curl) { const w = Math.sin(t * 9 + v) * 0.25 * o.curl * thick(v) * t; cx += w * (nz / nl); cz -= w * (nx / nl); }
      pos[j * 3] = map.pos[v * 3] + (nx / nl) * h + cx;
      pos[j * 3 + 1] = map.pos[v * 3 + 1] + (ny / nl) * h + cy;
      pos[j * 3 + 2] = map.pos[v * 3 + 2] + (nz / nl) * h + cz;
      uv[j * 2] = uvA ? uvA.getX(v) : 0; uv[j * 2 + 1] = uvA ? uvA.getY(v) : 0;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // edge fade in the vertex alpha (multiplies the strand length the alpha test reads)
    const col = new Float32Array(verts.length * 4);
    for (let j = 0; j < verts.length; j++) { const f = fadeOf(j); col[j * 4] = col[j * 4 + 1] = col[j * 4 + 2] = 1; col[j * 4 + 3] = f; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(tris); geo.computeVertexNormals();
    const map2 = tex.clone(); map2.repeat.set(rep, rep); map2.needsUpdate = true;
    const shade = isBeard ? (0.58 + 0.42 * Math.pow(t, 0.75)) : (0.42 + 0.58 * Math.pow(t, 0.8));
    const mat = new THREE.MeshPhysicalMaterial({
      color: base.clone().multiplyScalar(shade), map: map2,
      alphaTest: isBeard ? Math.max(0.06, t * 0.72) : Math.max(0.02, t * 0.98),
      transparent: isBeard,
      opacity: isBeard ? ((o.coverage ?? 0.8) < 0.55 ? 0.54 : 0.78) * (1 - 0.25 * t) : 1,
      depthWrite: !isBeard || k === 1,
      side: THREE.DoubleSide,
      roughness: isBeard ? 0.68 : 0.55, sheen: 0.35 * t, sheenRoughness: 0.4, sheenColor: base.clone().offsetHSL(0, 0, 0.1), specularIntensity: 0.35 + 0.3 * t,
    });
    mat.vertexColors = true;
    // the core: solid, but with the strands' own shade variation as grain (alpha comes from the vertex edge fade only)
    if (o.core && t < o.core) { mat.alphaTest = 0; mat.transparent = false; mat.alphaMap = null; mat.color.copy(base).multiplyScalar(0.55 + 0.35 * t); mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', ''); }; mat.customProgramCacheKey = () => 'furcore'; }
    if (k === 1 && o.solidBase !== false) {
      // Soft feathered scalp under-layer (transparent vertex alpha instead of hard alphaTest polygon sawtooth)
      mat.alphaTest = 0.01;
      mat.transparent = true;
      mat.depthWrite = false;
      mat.map = null;
      mat.color.copy(base).multiplyScalar(0.45);
    } else if (k === 1) {
      mat.alphaTest = 0.12;
      mat.depthWrite = false;
    }
    const m = rigidPart(map, geo, 'head', mat, `${name}:${k}`);
    m.castShadow = k === 1 || k === Math.round(L / 2);
    grp.add(m);
  }
  return grp;
}

/** Fine strand atlas for long-hair cards: `columns` clump patterns, each many tapered strands, darker at the root. */
export function fineStrandAtlas(size = 1024, columns = 8): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4);
  seed = 11;
  const colW = size / columns;
  for (let c = 0; c < columns; c++) {
    const strands = 70 + Math.floor(rnd() * 50);
    for (let s = 0; s < strands; s++) {
      const x0 = c * colW + colW * (0.06 + 0.88 * rnd());
      const len = 0.55 + 0.45 * rnd();                       // fraction of the card length this strand reaches
      const w = 0.6 + 1.6 * rnd();                           // px
      const drift = (rnd() - 0.5) * colW * 0.18, wave = rnd() * 2.5, ph = rnd() * 6;
      const tone = 0.7 + 0.3 * rnd();
      for (let y = 0; y < size * len; y++) {
        const v = y / size;
        const x = x0 + drift * v + Math.sin(v * 9 + ph) * wave;
        const taper = 1 - 0.85 * Math.pow(y / (size * len), 3);
        const ww = w * taper;
        for (let dx = Math.floor(x - ww - 1); dx <= Math.ceil(x + ww + 1); dx++) {
          if (dx < c * colW || dx >= (c + 1) * colW) continue;
          const a = Math.max(0, 1 - Math.abs(dx - x) / Math.max(0.5, ww));
          if (a <= 0) continue;
          const i = (y * size + dx) * 4;
          const root = 0.62 + 0.38 * Math.min(1, v * 3);
          const g = Math.round(255 * tone * root);
          px[i] = Math.max(px[i], g); px[i + 1] = Math.max(px[i + 1], g); px[i + 2] = Math.max(px[i + 2], g);
          px[i + 3] = Math.max(px[i + 3], Math.round(255 * Math.min(1, a * 1.15)));
        }
      }
    }
  }
  const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

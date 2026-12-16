/**
 * hair.ts — hair, beards and brows grown from the body's own scalp and face (the scalp region of the kit body), so
 * they sit on every head shape. All are rigid to the head bone (they ride every pose and expression of the head).
 *
 * Building blocks: a shell (the scalp pushed out, with noise / ridges / fade), strands (hanging ribbons or round
 * locs), and shapes (bun, ponytail, puff). Styles combine them.
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import { rigidPart } from './garments';
import { furShells } from './furShells';

export interface HairStyle {
  id: string;
  name: string;
  group: 'Short' | 'Fade' | 'Textured' | 'Curly & coily' | 'Locs & braids' | 'Updos' | 'Medium' | 'Long' | 'None';
  /** shell thickness on top, and how it fades toward the neckline and ears (0 = even, 1 = skin at the bottom) */
  shell?: { top: number; fade?: number; noise?: number; noiseScale?: number; ridges?: number; volume?: number; hairline?: number };
  strands?: { kind: 'ribbon' | 'loc' | 'braid'; length: number; count: number; width: number; wave?: number; from?: 'back' | 'all' | 'crown'; bangs?: boolean };
  bun?: { size: number; at: 'crown' | 'nape' | 'top' };
  ponytail?: { length: number; at: 'crown' | 'nape' };
  /** the hanging hair is still grown on a head built from photos (its scalp and hairline are in the picture, the length below is not) */
  overPhoto?: boolean;
  source?: string;
}

const s = (o: Partial<HairStyle> & Pick<HairStyle, 'id' | 'name' | 'group'>): HairStyle => o as HairStyle;
const MENS = "Men's hairstyle sheets";
const WOMENS = "Women's hairstyle sheets";
export const HAIR_STYLES: HairStyle[] = [
  s({ id: 'bald', name: 'Bald', group: 'None' }),
  s({ id: 'buzz', name: 'Buzz cut', group: 'Short', shell: { top: 0.003, fade: 0.2 }, source: 'Short crew cut hairstyles' }),
  s({ id: 'crew', name: 'Crew cut', group: 'Short', shell: { top: 0.012, fade: 0.6, noise: 0.15 }, source: 'Short crew cut hairstyles' }),
  s({ id: 'ivy', name: 'Ivy league', group: 'Short', shell: { top: 0.02, fade: 0.65, noise: 0.15, volume: 0.3 }, source: "Men's classic haircut sheet" }),
  s({ id: 'sidepart', name: 'Side part', group: 'Short', shell: { top: 0.022, fade: 0.5, noise: 0.08, volume: 0.25 }, source: "Men's classic haircut sheet" }),
  s({ id: 'lowfade', name: 'Low fade', group: 'Fade', shell: { top: 0.016, fade: 0.85, noise: 0.2 }, source: 'Man afro fade haircut views' }),
  s({ id: 'highfade', name: 'High-top fade', group: 'Fade', shell: { top: 0.06, fade: 1, noise: 0.25, noiseScale: 30, volume: 1 }, source: 'Man afro fade haircut views' }),
  s({ id: 'waves', name: 'Waves', group: 'Fade', shell: { top: 0.006, fade: 0.5, ridges: 18 }, source: MENS }),
  s({ id: 'textured', name: 'Textured crop', group: 'Textured', shell: { top: 0.028, fade: 0.8, noise: 0.5, noiseScale: 22, volume: 0.4 }, source: "Men's modern hairstyles" }),
  s({ id: 'spiky', name: 'Spiky', group: 'Textured', shell: { top: 0.035, fade: 0.7, noise: 1.1, noiseScale: 34, volume: 0.6 }, source: 'Men spiky textured hairstyles' }),
  s({ id: 'quiff', name: 'Quiff', group: 'Textured', shell: { top: 0.045, fade: 0.75, noise: 0.25, volume: 1.4 }, source: "Men's modern hairstyles" }),
  s({ id: 'curlytop', name: 'Curly top', group: 'Curly & coily', shell: { top: 0.045, fade: 0.8, noise: 0.9, noiseScale: 40, volume: 0.8 }, source: "Men's curly hair sheet" }),
  s({ id: 'curls', name: 'Loose curls', group: 'Curly & coily', shell: { top: 0.06, fade: 0.2, noise: 0.8, noiseScale: 34, volume: 0.6 }, source: "Men's curly hair sheet" }),
  s({ id: 'afro', name: 'Afro', group: 'Curly & coily', shell: { top: 0.09, fade: 0.05, noise: 0.5, noiseScale: 26, volume: 1.2 }, source: 'Women curly afro hair' }),
  s({ id: 'twa', name: 'Short natural', group: 'Curly & coily', shell: { top: 0.025, fade: 0.1, noise: 0.6, noiseScale: 44 }, source: 'Women curly afro hair' }),
  s({ id: 'afropuff', name: 'Afro puff', group: 'Curly & coily', shell: { top: 0.008, fade: 0.1, noise: 0.3 }, bun: { size: 0.075, at: 'crown' }, source: 'Female avatar turnaround' }),
  s({ id: 'locsShort', name: 'Short locs', group: 'Locs & braids', shell: { top: 0.012, fade: 0.2, noise: 0.5 }, strands: { kind: 'loc', length: 0.12, count: 70, width: 0.0065, from: 'all' }, source: "Men's dreadlocks and braided hair" }),
  s({ id: 'locsLong', name: 'Long locs', group: 'Locs & braids', shell: { top: 0.012, fade: 0.2, noise: 0.5 }, strands: { kind: 'loc', length: 0.36, count: 90, width: 0.0065, from: 'all' }, source: 'Women dreadlocks hairstyles' }),
  s({ id: 'locsTied', name: 'Locs, tied back', group: 'Locs & braids', shell: { top: 0.012, fade: 0.2, noise: 0.4 }, strands: { kind: 'loc', length: 0.3, count: 60, width: 0.0065, from: 'back' }, source: "Men's dreadlocks and braided hair" }),
  s({ id: 'cornrows', name: 'Cornrows', group: 'Locs & braids', shell: { top: 0.007, fade: 0.1, ridges: 10 }, bun: { size: 0.035, at: 'nape' }, source: "Men's dreadlocks and braided hair" }),
  s({ id: 'boxbraids', name: 'Box braids', group: 'Locs & braids', shell: { top: 0.008, fade: 0.1, ridges: 14 }, strands: { kind: 'braid', length: 0.42, count: 70, width: 0.008, from: 'all' }, source: 'Women braided updos' }),
  s({ id: 'braidedUpdo', name: 'Braided updo', group: 'Updos', shell: { top: 0.008, fade: 0.1, ridges: 12 }, bun: { size: 0.06, at: 'top' }, source: 'Women braided updos' }),
  s({ id: 'bun', name: 'High bun', group: 'Updos', shell: { top: 0.008, fade: 0.05, noise: 0.1 }, bun: { size: 0.055, at: 'crown' }, source: "Women's ponytail and bun hairstyles" }),
  s({ id: 'lowbun', name: 'Low bun', group: 'Updos', shell: { top: 0.008, fade: 0.05, noise: 0.1 }, bun: { size: 0.05, at: 'nape' }, source: 'Women formal updos' }),
  s({ id: 'ponytail', name: 'Ponytail', group: 'Updos', shell: { top: 0.008, fade: 0.05, noise: 0.1 }, ponytail: { length: 0.3, at: 'crown' }, source: "Women's ponytail and bun hairstyles" }),
  s({ id: 'lowpony', name: 'Low ponytail', group: 'Updos', shell: { top: 0.01, fade: 0.05, noise: 0.1 }, ponytail: { length: 0.26, at: 'nape' }, source: "Women's ponytail and bun hairstyles" }),
  s({ id: 'pixie', name: 'Pixie', group: 'Medium', shell: { top: 0.02, fade: 0.4, noise: 0.3, volume: 0.3 }, source: 'Short layered hairstyles' }),
  s({ id: 'bob', name: 'Straight bob', group: 'Medium', shell: { top: 0.012, fade: 0, noise: 0.05 }, strands: { kind: 'ribbon', length: 0.1, count: 220, width: 0.02, from: 'all' }, source: 'Women straight bob hairstyle sheet' }),
  s({ id: 'lob', name: 'Shoulder lob', group: 'Medium', shell: { top: 0.012, fade: 0, noise: 0.05 }, strands: { kind: 'ribbon', length: 0.17, count: 240, width: 0.02, from: 'all', wave: 0.2 }, source: 'Shoulder length lob hair asset' }),
  s({ id: 'shag', name: 'Modern shag', group: 'Medium', shell: { top: 0.022, fade: 0, noise: 0.4 }, strands: { kind: 'ribbon', length: 0.15, count: 240, width: 0.018, from: 'all', wave: 0.5, bangs: true }, source: 'Women modern shag hair cuts' }),
  s({ id: 'mediumWavy', name: 'Medium wavy', group: 'Medium', shell: { top: 0.02, fade: 0.1, noise: 0.25 }, strands: { kind: 'ribbon', length: 0.12, count: 200, width: 0.02, from: 'all', wave: 0.6 }, source: "Men's medium-length wavy hairstyles" }),
  s({ id: 'longStraight', name: 'Long straight', group: 'Long', shell: { top: 0.012, fade: 0, noise: 0.05 }, strands: { kind: 'ribbon', length: 0.34, count: 280, width: 0.02, from: 'all' }, source: "Men's long hair game assets" }),
  s({ id: 'halfUpWaves', name: 'Half-up waves', group: 'Medium', shell: { top: 0.012, fade: 0, noise: 0.10 }, strands: { kind: 'ribbon', length: 0.23, count: 120, width: 0.024, from: 'back', wave: 0.72 }, overPhoto: true, source: 'Rhea Castellanos turnaround' }),
  s({ id: 'longWavy', name: 'Long wavy', group: 'Long', shell: { top: 0.016, fade: 0, noise: 0.15 }, strands: { kind: 'ribbon', length: 0.36, count: 280, width: 0.02, from: 'all', wave: 0.8 }, source: 'Women long wavy hairstyles sheet' }),
  s({ id: 'longCurly', name: 'Long curly', group: 'Long', shell: { top: 0.03, fade: 0, noise: 0.6, noiseScale: 30 }, strands: { kind: 'ribbon', length: 0.3, count: 260, width: 0.022, from: 'all', wave: 1.4 }, source: 'Women curly afro hair' }),
];

export interface FacialHairStyle { id: string; name: string; zone: 'none' | 'stubble' | 'boxed' | 'full' | 'goatee' | 'mustache' | 'chinstrap'; thickness: number }
export const BEARD_STYLES: FacialHairStyle[] = [
  { id: 'none', name: 'Clean shaven', zone: 'none', thickness: 0 },
  { id: 'stubble', name: '5 o\'clock shadow', zone: 'stubble', thickness: 0.0012 },
  { id: 'boxed', name: 'Short boxed beard', zone: 'boxed', thickness: 0.0035 },
  { id: 'full', name: 'Full natural beard', zone: 'full', thickness: 0.011 },
  { id: 'goatee', name: 'Goatee', zone: 'goatee', thickness: 0.0045 },
  { id: 'mustache', name: 'Mustache', zone: 'mustache', thickness: 0.005 },
  { id: 'chinstrap', name: 'Chinstrap', zone: 'chinstrap', thickness: 0.004 },
];
export const BROW_STYLES: Array<{ id: string; name: string; thick: number; width: number; opacity?: number }> = [
  { id: 'natural', name: 'Natural', thick: 0.0045, width: 1 },
  { id: 'soft', name: 'Soft sculpted', thick: 0.0040, width: 0.98, opacity: 0.76 },
  { id: 'thin', name: 'Thin', thick: 0.0028, width: 0.9 },
  { id: 'bold', name: 'Bold', thick: 0.0065, width: 1.05 },
  { id: 'none', name: 'None', thick: 0, width: 0 },
];

export const HAIR_COLORS: Array<[string, string]> = [
  ['Jet black', '#15110e'], ['Soft black', '#241b16'], ['Dark brown', '#3b2619'], ['Brown', '#5a3b24'], ['Chestnut', '#7a4a2a'],
  ['Auburn', '#8a3b22'], ['Copper', '#b35a2c'], ['Dark blonde', '#9a7a4a'], ['Blonde', '#c9a66b'], ['Platinum', '#e3d6bd'],
  ['Grey', '#8d8b88'], ['Silver', '#c8c6c2'], ['Plum', '#5a2a4a'], ['Teal', '#1e5a5f'], ['Rose', '#c46b8a'],
];

// ── noise ───────────────────────────────────────────────────────────────────────────────────────────────────────
function hash3(x: number, y: number, z: number) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++)
    r += hash3(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  return r;
}

export function hairMaterial(color: string, strands = false): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: strands ? 0.5 : 0.62, sheen: 0.8, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).offsetHSL(0, 0, 0.18),
    specularIntensity: 0.5, side: THREE.DoubleSide,
  });
}

// ── scalp shell ─────────────────────────────────────────────────────────────────────────────────────────────────
interface Patch { verts: number[]; tris: number[] }
function patch(map: BodyMap, keepV: (i: number) => boolean): Patch {
  const remap = new Map<number, number>(), verts: number[] = [], tris: number[] = [];
  for (let k = 0; k < map.index.length; k += 3) {
    const a = map.index[k], b = map.index[k + 1], c = map.index[k + 2];
    if (!keepV(a) || !keepV(b) || !keepV(c)) continue;
    for (const v of [a, b, c]) if (!remap.has(v)) { remap.set(v, verts.length); verts.push(v); }
    tris.push(remap.get(a)!, remap.get(b)!, remap.get(c)!);
  }
  return { verts, tris };
}

/** neighbours of every body vertex (cached per body) */
const adjCache = new WeakMap<object, number[][]>();
function adjacency(map: BodyMap): number[][] {
  let a = adjCache.get(map.body.geometry);
  if (!a) {
    a = Array.from({ length: map.count }, () => [] as number[]);
    for (let k = 0; k < map.index.length; k += 3) {
      const t = [map.index[k], map.index[k + 1], map.index[k + 2]];
      for (let q = 0; q < 3; q++) { a[t[q]].push(t[(q + 1) % 3]); a[t[q]].push(t[(q + 2) % 3]); }
    }
    adjCache.set(map.body.geometry, a);
  }
  return a;
}

/**
 * A soft zone: the yes/no zone blurred over the mesh into a 0…1 weight (so beards and brows fade out, not stop at a
 * triangle edge), and the patch of triangles the weight touches.
 */
function softPatch(map: BodyMap, inZone: (i: number) => boolean, blur = 3, allow: (i: number) => boolean = () => true): Patch & { w: Float32Array } {
  const adj = adjacency(map);
  let w = new Float32Array(map.count);
  for (let i = 0; i < map.count; i++) w[i] = inZone(i) ? 1 : 0;
  for (let it = 0; it < blur; it++) {
    const n = new Float32Array(map.count);
    for (let i = 0; i < map.count; i++) {
      if (!allow(i)) continue;
      let s = w[i] * 2, c = 2;
      for (const j of adj[i]) { s += w[j]; c++; }
      n[i] = s / c;
    }
    w = n;
  }
  // sharpen the middle back to full, keep a soft rim
  for (let i = 0; i < map.count; i++) w[i] = Math.min(1, w[i] * 1.6);
  const p = patch(map, (i) => w[i] > 0.04);
  const local = new Float32Array(p.verts.length);
  p.verts.forEach((v, j) => { local[j] = w[v]; });
  return { ...p, w: local };
}

function shellGeometry(map: BodyMap, p: Patch, thick: (i: number, pos: THREE.Vector3, n: THREE.Vector3) => number): THREE.BufferGeometry {
  const pos = new Float32Array(p.verts.length * 3);
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  p.verts.forEach((v, j) => {
    P.set(map.pos[v * 3], map.pos[v * 3 + 1], map.pos[v * 3 + 2]);
    N.set(map.normal[v * 3], map.normal[v * 3 + 1], map.normal[v * 3 + 2]).normalize();
    const t = thick(v, P, N);
    pos[j * 3] = P.x + N.x * t; pos[j * 3 + 1] = P.y + N.y * t; pos[j * 3 + 2] = P.z + N.z * t;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(p.tris);
  geo.computeVertexNormals();
  return geo;
}

// ── strands ────────────────────────────────────────────────────────────────────────────────────────────────────
function strandsGeometry(map: BodyMap, roots: Array<{ p: THREE.Vector3; n: THREE.Vector3 }>, o: NonNullable<HairStyle['strands']>, shellTop: number): THREE.BufferGeometry {
  const H = map.head, pos: number[] = [], idx: number[] = [];
  const segs = Math.max(6, Math.round(o.length / 0.025));
  const sides = o.kind === 'ribbon' ? 0 : 6;
  for (const [ri, r] of roots.entries()) {
    // outward from the head, and roots on the front half sweep back so nothing falls over the face
    const out = r.p.clone().sub(H.centre).setY(0).normalize();
    if (r.p.z > H.centre.z) { out.z = Math.min(out.z, -0.35); out.normalize(); }
    const start = r.p.clone().addScaledVector(r.n, shellTop * 0.8);
    const len = o.length * (0.85 + hash3(ri, 1, 2) * 0.3);
    const pts: THREE.Vector3[] = [];
    let p = start.clone(), dir = r.n.clone().multiplyScalar(0.6).add(out.clone().multiplyScalar(0.4)).normalize();
    const step = len / segs;
    for (let k = 0; k <= segs; k++) {
      pts.push(p.clone());
      // fall: bend toward down, keep clear of the head
      dir.lerp(new THREE.Vector3(0, -1, 0).addScaledVector(out, 0.12), 0.32).normalize();
      if (o.wave) dir.addScaledVector(new THREE.Vector3(-out.z, 0, out.x), Math.sin(k * 0.9 + ri) * 0.25 * o.wave).normalize();
      p = p.clone().addScaledVector(dir, step);
      const d = p.clone().sub(H.centre); const rad = H.radius + shellTop + 0.006;
      if (d.length() < rad && p.y > H.chinY - 0.04) p.copy(H.centre).addScaledVector(d.normalize(), rad);
    }
    const base = pos.length / 3;
    if (sides === 0) {
      // ribbon: a flat card facing out from the head, tapering to the tip
      for (let k = 0; k <= segs; k++) {
        const w = o.width * (1 - 0.65 * (k / segs)) / 2;
        const side = new THREE.Vector3(-out.z, 0, out.x).multiplyScalar(w);
        pos.push(pts[k].x - side.x, pts[k].y, pts[k].z - side.z, pts[k].x + side.x, pts[k].y, pts[k].z + side.z);
      }
      for (let k = 0; k < segs; k++) { const a = base + k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    } else {
      // loc / braid: a round tube (braids pinch every few cm)
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, along = (pts[Math.min(segs, k + 1)].clone().sub(pts[Math.max(0, k - 1)])).normalize();
        const a1 = new THREE.Vector3().crossVectors(along, out).normalize(), a2 = new THREE.Vector3().crossVectors(along, a1).normalize();
        let w = o.width * (1 - 0.25 * t);
        if (o.kind === 'braid') w *= 0.8 + 0.25 * Math.abs(Math.sin(k * 2.2));
        for (let q = 0; q < sides; q++) { const a = (q / sides) * Math.PI * 2; const v = pts[k].clone().addScaledVector(a1, Math.cos(a) * w).addScaledVector(a2, Math.sin(a) * w); pos.push(v.x, v.y, v.z); }
      }
      for (let k = 0; k < segs; k++) for (let q = 0; q < sides; q++) {
        const a = base + k * sides + q, b = base + k * sides + ((q + 1) % sides), c = a + sides, d = b + sides;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

function blob(centre: THREE.Vector3, r: number, squash = 1, lumpy = 0.15): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 24, 16);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const k = 1 + (vnoise(v.x * 60, v.y * 60, v.z * 60) - 0.5) * lumpy;
    p.setXYZ(i, centre.x + v.x * k, centre.y + v.y * k * squash, centre.z + v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Build a hair style on this body: a group of rigid-to-head skinned meshes. */
/** Hair thickness over the scalp measured from a rebuilt head (lookFitter): body vertex ids + mm. */
export interface HairShape { hair: string; v: number[]; t: string }
export function decodeHairShape(s: HairShape): Map<number, number> {
  const bin = atob(s.t), m = new Map<number, number>();
  s.v.forEach((vi, k) => m.set(vi, bin.charCodeAt(k) / 1000));
  return m;
}

/**
 * `painted`: the head wears its own photographed skin, and the hair on the scalp is in that picture (a head built from
 * a turntable). Nothing is grown on the scalp then — the photographed hairline is the hairline — and only what stands
 * off the head is added: a bun, a ponytail.
 */
export function buildHair(map: BodyMap, style: HairStyle, color: string, shape?: Map<number, number> | null, painted = false): THREE.Group {
  const grp = new THREE.Group(); grp.name = `hair:${style.id}`;
  if (style.id === 'bald') return grp;
  const H = map.head, mat = hairMaterial(color), smat = hairMaterial(color, true);
  const sh = style.shell ?? { top: 0.006 };
  const topY = H.crown, botY = H.eyeL.y - 0.02;
  const scalp = patch(map, (i) => map.region[i] === REGION.scalp);
  const thick = (_i: number, P: THREE.Vector3, N: THREE.Vector3) => {
    const h = Math.min(1, Math.max(0, (P.y - botY) / (topY - botY)));      // 0 at the hairline sides / nape, 1 on top
    let t = sh.top * (1 - (sh.fade ?? 0) * (1 - h));
    if (sh.volume) t += sh.top * sh.volume * Math.max(0, h - 0.4) * (P.z > H.centre.z ? 1.3 : 0.8);
    if (sh.noise) { const f = (sh.noiseScale ?? 18) * 6; t += sh.top * sh.noise * (vnoise(P.x * f, P.y * f, P.z * f) - 0.5) * 2; }
    if (sh.ridges) t += 0.003 * Math.max(0, Math.sin(P.x * sh.ridges * Math.PI / 0.09));
    void N;
    return Math.max(0.0008, t);
  };
  // fur shells: strands stacked out of the scalp, combed back and down (curly styles clump and stand)
  if (scalp.verts.length && !painted) {
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    const curly = style.group === 'Curly & coily' || (sh.noise ?? 0) > 0.7;
    const fur = furShells(map, scalp.verts, scalp.tris, (v) => {
      P.set(map.pos[v * 3], map.pos[v * 3 + 1], map.pos[v * 3 + 2]); N.set(map.normal[v * 3], map.normal[v * 3 + 1], map.normal[v * 3 + 2]);
      // the reference's own hair volume where it was measured; the style's shell elsewhere
      const measured = shape?.get(v);
      return Math.max(0.0015, measured !== undefined ? Math.max(measured, thick(v, P, N) * 0.5) : thick(v, P, N));
    }, color, {
      comb: curly ? undefined : new THREE.Vector3(0, -0.45, -0.9).normalize(), combAmount: shape ? 0.35 : 0.9,
      layers: shape ? 32 : undefined, fill: !!shape, core: shape ? 0.8 : undefined,
      curl: curly ? 1 : 0, coverage: (sh.top ?? 0) < 0.005 ? 0.55 : 0.9, density: curly ? 4 : 5, edgeFade: 2,
    }, 'hair:shell');
    grp.add(fur);
  }
  void mat;
  if (style.strands && !painted) {
    const roots: Array<{ p: THREE.Vector3; n: THREE.Vector3 }> = [];
    const step = Math.max(1, Math.floor(scalp.verts.length / style.strands.count));
    for (let j = 0; j < scalp.verts.length; j += step) {
      const v = scalp.verts[j];
      const p = new THREE.Vector3(map.pos[v * 3], map.pos[v * 3 + 1], map.pos[v * 3 + 2]);
      const n = new THREE.Vector3(map.normal[v * 3], map.normal[v * 3 + 1], map.normal[v * 3 + 2]).normalize();
      if (style.strands.from === 'back' && p.z > H.centre.z - 0.02) continue;
      if (!style.strands.bangs && p.z > H.centre.z + 0.045) continue;                 // keep the face clear: no roots on the front hairline
      roots.push({ p, n });
    }
    grp.add(rigidPart(map, strandsGeometry(map, roots, style.strands, sh.top), 'head', smat, 'hair:strands'));
  }
  if (style.bun && (!shape || painted)) {
    const at = style.bun.at === 'crown' ? new THREE.Vector3(H.centre.x, H.crown + style.bun.size * 0.3, H.centre.z - 0.03)
      : style.bun.at === 'top' ? new THREE.Vector3(H.centre.x, H.crown + style.bun.size * 0.5, H.centre.z + 0.01)
        : new THREE.Vector3(H.centre.x, H.eyeL.y - 0.03, H.centre.z - H.radius - style.bun.size * 0.4);
    grp.add(rigidPart(map, blob(at, style.bun.size, 0.85, style.id === 'afropuff' ? 0.4 : 0.12), 'head', mat, 'hair:bun'));
  }
  if (style.ponytail) {
    const at = style.ponytail.at === 'crown' ? new THREE.Vector3(H.centre.x, H.crown - 0.02, H.centre.z - H.radius * 0.8) : new THREE.Vector3(H.centre.x, H.eyeL.y - 0.04, H.centre.z - H.radius - 0.005);
    const pts = [at.clone()];
    for (let k = 1; k <= 8; k++) { const t = k / 8; pts.push(at.clone().add(new THREE.Vector3(0, -style.ponytail.length * t, -0.05 * Math.sin(t * Math.PI * 0.8) - 0.02 * t))); }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 24, 0.022, 10, false);
    const tp = tube.getAttribute('position') as THREE.BufferAttribute;
    // taper toward the tip
    for (let i = 0; i < tp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(tp, i), t = Math.min(1, Math.max(0, (at.y - v.y) / style.ponytail.length));
      const c = curve.getPoint(t); v.sub(c).multiplyScalar(1 - 0.6 * t + 0.2 * Math.sin(t * Math.PI)).add(c); tp.setXYZ(i, v.x, v.y, v.z);
    }
    tube.computeVertexNormals();
    grp.add(rigidPart(map, tube, 'head', smat, 'hair:ponytail'));
    grp.add(rigidPart(map, new THREE.TorusGeometry(0.018, 0.006, 8, 16).rotateX(Math.PI / 2).translate(at.x, at.y - 0.01, at.z), 'head', hairMaterial('#111111'), 'hair:tie'));
  }
  return grp;
}

/** Beard / mustache: the lower face pushed out, by zone. */
export function buildBeard(map: BodyMap, style: FacialHairStyle, color: string): THREE.Group {
  const grp = new THREE.Group(); grp.name = `beard:${style.id}`;
  if (style.zone === 'none') return grp;
  const H = map.head, noseY = H.eyeL.y - 0.045, earZ = H.centre.z + 0.0;
  // soft beard zones from the face's landmarks: each line fades over a few millimetres (not at a triangle edge)
  const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const weight = (i: number) => {
    const r = map.region[i];
    if (r !== REGION.skin && r !== REGION.neck) return 0;
    const X = Math.abs(map.pos[i * 3] - H.centre.x), y = map.pos[i * 3 + 1], z = map.pos[i * 3 + 2];
    const front = sm(earZ - 0.012, earZ + 0.008, z);
    const cheekTop = noseY - 0.008 + 0.016 * Math.min(1, X / 0.06);            // the cheek line rises toward the sideburns
    const top = sm(cheekTop + 0.008, cheekTop - 0.01, y);
    const mouth = sm(0.017, 0.025, Math.hypot(X / 1.5, (y - H.mouthY) * 1.2));
    switch (style.zone) {
      case 'mustache': return sm(0.032, 0.024, X) * sm(H.mouthY + 0.002, H.mouthY + 0.007, y) * sm(noseY - 0.004, noseY - 0.009, y) * front;
      case 'goatee': return sm(0.032, 0.022, X) * sm(H.chinY - 0.034, H.chinY - 0.024, y) * sm(noseY - 0.004, noseY - 0.009, y) * sm(0.015, 0.021, Math.hypot(X / 1.5, (y - H.mouthY) * 1.2)) * front;
      case 'chinstrap': return front * sm(H.chinY - 0.05, H.chinY - 0.04, y) * Math.max(sm(H.chinY + 0.016, H.chinY + 0.006, y), sm(0.045, 0.055, X)) * top;
      case 'boxed': case 'stubble': {
        const gap = Math.max(sm(0.007, 0.016, X), sm(H.mouthY + 0.024, H.mouthY + 0.014, y));   // the gap under the nose
        // short beards stop just under the jaw line (not down the neck)
        return front * top * mouth * gap * sm(H.chinY - 0.026, H.chinY - 0.014, y);
      }
      case 'full': return front * top * mouth * sm(H.chinY - 0.075, H.chinY - 0.055, y);
    }
    return 0;
  };
  const W = new Float32Array(map.count);
  for (let i = 0; i < map.count; i++) W[i] = weight(i);
  const p0 = patch(map, (i) => W[i] > 0.04);
  const p = { ...p0, w: Float32Array.from(p0.verts, (v) => W[v]) };
  if (!p.verts.length) return grp;
  // fur shells combed down the jaw; stubble is short and sparse; the soft weight thins it out at the beard line
  const fur = furShells(map, p.verts, p.tris, (v) => {
    const y = map.pos[v * 3 + 1];
    return Math.max(0.0012, style.thickness * (style.zone === 'full' ? 1 + 1.2 * Math.max(0, (H.mouthY - y) / 0.08) : 1));
  }, color, { comb: new THREE.Vector3(0, -1, 0.15).normalize(), combAmount: 0.7, coverage: style.zone === 'stubble' ? 0.4 : 0.85, density: 6, layers: style.zone === 'stubble' ? 4 : undefined, solidBase: false, alpha: p.w }, 'beard');
  grp.add(fur);
  return grp;
}

// ── 3D strand eyebrows (morph-following curved brow cards) ─────────────────────────────────────────────────────
let browTex: THREE.CanvasTexture | null = null;
function browTexture(): THREE.CanvasTexture {
  if (browTex) return browTex;
  const W = 512, Hh = 128, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d')!;
  let s = 17; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.lineCap = 'round';
  // Individual angled brow hairs painted in high-key neutral grey/white so `mat.color` tints every hair shade cleanly
  for (let i = 0; i < 460; i++) {
    const u = rnd();
    const archEnv = Math.sin(Math.pow(u, 0.72) * Math.PI);
    const x0 = u * W;
    const y0 = Hh * (0.50 + (rnd() - 0.5) * 0.62 * archEnv);
    const len = (18 + rnd() * 24) * (0.55 + 0.45 * archEnv);
    // Natural human brow hair flow: tilts up-and-out near inner brow, horizontal through arch, gently downward at tail
    const ang = -0.82 * (1 - u) * (1 - u) + 0.16 * u + (rnd() - 0.5) * 0.24;
    const alpha = (0.36 + 0.54 * rnd()) * Math.min(1, archEnv * 1.45);
    const lum = Math.round(188 + rnd() * 64);
    g.strokeStyle = `rgba(${lum},${Math.round(lum * 0.96)},${Math.round(lum * 0.92)},${alpha})`;
    g.lineWidth = 1.0 + rnd() * 1.45;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(x0 + Math.cos(ang) * len * 0.55, y0 + Math.sin(ang) * len * 0.55 - 2, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    g.stroke();
  }
  browTex = new THREE.CanvasTexture(c);
  browTex.colorSpace = THREE.SRGBColorSpace;
  return browTex;
}

/**
 * Copy skin weights and all face/body morph targets (`likeness`, `brow*`, `eye*`, `body_*`, `sculpt_*`)
 * from `body` onto a lid/brow/tear-line card geometry via `src[vert] -> bodyVert`.
 */
function bindFaceCardsToBody(
  body: THREE.SkinnedMesh,
  geo: THREE.BufferGeometry,
  src: number[],
  mat: THREE.Material,
  name: string,
  renderOrder = 0,
): THREE.SkinnedMesh {
  const g = body.geometry;
  const n = src.length;
  for (const attrName of ['skinIndex', 'skinWeight'] as const) {
    const s = g.getAttribute(attrName) as THREE.BufferAttribute;
    const Arr = (s.array as any).constructor;
    const out = new Arr(n * 4);
    for (let j = 0; j < n; j++) for (let c = 0; c < 4; c++) out[j * 4 + c] = s.array[src[j] * 4 + c];
    geo.setAttribute(attrName, new THREE.BufferAttribute(out, 4, s.normalized));
  }
  const dict = body.morphTargetDictionary ?? {};
  const names = Object.keys(dict).filter((k) => !k.startsWith('soft_'));
  geo.morphAttributes.position = names.map((nm) => {
    const m = g.morphAttributes.position![dict[nm]] as THREE.BufferAttribute;
    const out = new Float32Array(n * 3);
    for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) out[j * 3 + c] = m.array[src[j] * 3 + c];
    return new THREE.BufferAttribute(out, 3);
  });
  geo.morphTargetsRelative = true;
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = name;
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  mesh.morphTargetDictionary = Object.fromEntries(names.map((k, i) => [k, i]));
  mesh.morphTargetInfluences = names.map((k) => body.morphTargetInfluences?.[dict[k]] ?? 0);
  mesh.bind(body.skeleton, body.bindMatrix);
  return mesh;
}

/**
 * 3D Micro-Strand Eyebrows: curved, multi-layered anatomical brow cards seated directly on the morphed
 * supra-orbital ridge, inheriting EVERY brow expression (`browInnerUp`, `browDown*`, `browOuterUp*`)
 * and face-fit (`likeness`) morph target from the underlying body vertices!
 */
export function buildBrows(map: BodyMap, style: { thick: number; width: number; opacity?: number }, color: string): THREE.Group {
  const grp = new THREE.Group(); grp.name = 'brows';
  if (!style.thick || typeof document === 'undefined') return grp;
  const body = map.body, g = body.geometry;
  const P0 = g.getAttribute('position') as THREE.BufferAttribute;
  const N0 = g.getAttribute('normal') as THREE.BufferAttribute | undefined;

  // Gather candidate skin vertices across the brow ridge so each brow ribbon vertex finds its exact nearest body anchor
  const browCands: number[] = [];
  for (let i = 0; i < map.count; i++) {
    if (map.region[i] !== REGION.skin && map.region[i] !== REGION.scalp) continue;
    const y = map.pos[i * 3 + 1], z = map.pos[i * 3 + 2];
    if (y >= map.head.eyeL.y + 0.006 && y <= map.head.eyeL.y + 0.044 && z >= map.head.eyeL.z - 0.025) browCands.push(i);
  }
  if (!browCands.length) return grp;

  const nearestBodyVert = (tx: number, ty: number, tz: number): number => {
    let best = browCands[0], bd = Infinity;
    for (let k = 0; k < browCands.length; k++) {
      const vi = browCands[k];
      const dx = map.pos[vi * 3] - tx, dy = map.pos[vi * 3 + 1] - ty, dz = map.pos[vi * 3 + 2] - tz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = vi; }
    }
    return best;
  };

  const pos: number[] = [], uv: number[] = [], tris: number[] = [], src: number[] = [];
  const segsU = 14;
  const halfSpan = 0.026 * style.width;

  for (const eye of [map.head.eyeL, map.head.eyeR]) {
    const sgn = Math.sign(eye.x || 1);
    // Two slightly staggered depth cards per brow seated cleanly proud (+2.0 mm / +3.2 mm) of the exact local brow skin
    // surface — each upper/lower edge vertex queries its OWN nearest brow-ridge vertex so cards NEVER sink into the skull!
    for (const [layerOff, vScale] of [[0.0020, 1.0], [0.0033, 0.84]] as const) {
      const base = pos.length / 3;
      for (let iu = 0; iu <= segsU; iu++) {
        const u = iu / segsU;                                // 0 inner brow head -> 1 outer brow tail
        const t = -0.82 + u * 1.88;                          // -0.82 inner .. +1.06 outer
        const archY = eye.y + 0.0188 + 0.0048 * (1 - (t - 0.20) ** 2);
        const halfH = style.thick * (0.95 - 0.42 * Math.max(0, t)) * vScale;
        const px = eye.x + sgn * t * halfSpan;
        const pz = eye.z + 0.010 - 0.012 * Math.max(0, t) * Math.max(0, t);
        for (const [rowY, vUv] of [[archY - halfH, 0], [archY + halfH, 1]] as const) {
          const anchor = nearestBodyVert(px, rowY, pz);
          // Project target (px, rowY) onto the anchor's exact tangent plane + outward normal lift so curved forehead never buries the brow!
          const nx0 = N0 ? N0.getX(anchor) : 0, ny0 = N0 ? N0.getY(anchor) : 0, nz0 = N0 ? N0.getZ(anchor) : 1;
          const nl = Math.hypot(nx0, ny0, nz0) || 1;
          const nx = nx0 / nl, ny = ny0 / nl, nz = nz0 / nl;
          const dx = px - map.pos[anchor * 3];
          const dy = rowY - map.pos[anchor * 3 + 1];
          // Solve tangent-plane Z delta: `dx*nx + dy*ny + dz*nz = 0` so shifting laterally follows skull curvature!
          const dzPlane = Math.abs(nz) > 0.25 ? Math.max(-0.004, Math.min(0.004, -(dx * nx + dy * ny) / nz)) : 0;
          const rx = P0.getX(anchor) + dx + nx * layerOff;
          const ry = P0.getY(anchor) + dy + ny * layerOff;
          const rz = P0.getZ(anchor) + dzPlane + nz * layerOff;
          pos.push(rx, ry, rz); uv.push(u, vUv); src.push(anchor);
        }
      }
      for (let iu = 0; iu < segsU; iu++) {
        const a = base + iu * 2;
        tris.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  if (!tris.length) return grp;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  const baseCol = new THREE.Color(color || '#2a1d16').multiplyScalar(0.88);
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseCol,
    map: browTexture(),
    transparent: true,
    opacity: style.opacity ?? 0.92,
    depthWrite: false,
    alphaTest: 0.04,
    roughness: 0.54,
    sheen: 0.24,
    sheenColor: baseCol.clone().offsetHSL(0.01, 0.05, 0.14),
    side: THREE.DoubleSide,
  });
  grp.add(bindFaceCardsToBody(body, geo, src, mat, 'brow:cards', 2));
  return grp;
}

// ── layered curved eyelashes & wet lacrimal tear-line ──────────────────────────────────────────────────────────
let lashTex: THREE.CanvasTexture | null = null;
/** High-resolution curved, tapered multi-clump eyelash strip (alpha), drawn once */
function lashTexture(): THREE.CanvasTexture {
  if (lashTex) return lashTex;
  const W = 512, Hh = 128, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d')!;
  let s = 5; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.lineCap = 'round';
  // Soft lash-root mascara line along the base makes lid contact look crisp and natural
  const rootGrad = g.createLinearGradient(0, Hh - 14, 0, Hh);
  rootGrad.addColorStop(0, 'rgba(12,9,8,0)');
  rootGrad.addColorStop(1, 'rgba(12,9,8,0.52)');
  g.fillStyle = rootGrad; g.fillRect(0, Hh - 14, W, 14);
  for (let i = 0; i < 210; i++) {
    const frac = i / 210;
    const x = frac * W + (rnd() - 0.5) * 3.5;
    // Slight natural sweep longer toward outer eye corner + subtle clumped pairs
    const len = Hh * (0.50 + 0.48 * rnd()) * (0.55 + 0.45 * Math.sin(frac * Math.PI));
    const bend = (6 + rnd() * 11) * (frac > 0.5 ? 1.15 : 0.85);
    const w = 1.0 + rnd() * 1.45;
    g.strokeStyle = `rgba(10,8,7,${0.72 + 0.28 * rnd()})`;
    g.beginPath(); g.moveTo(x, Hh);
    for (let t = 0.1; t <= 1.001; t += 0.1) {
      g.lineWidth = w * Math.pow(1 - t, 0.85);
      g.lineTo(x + bend * t * t, Hh - len * t);
      g.stroke();
      g.beginPath();
      g.moveTo(x + bend * t * t, Hh - len * t);
    }
  }
  lashTex = new THREE.CanvasTexture(c); lashTex.colorSpace = THREE.SRGBColorSpace;
  return lashTex;
}

/** Collect eye-opening boundary rim edges for both eyes on the body mesh. */
function findEyeLidRims(map: BodyMap): Array<{ eye: THREE.Vector3; rim: Array<[number, number]> }> {
  const idx = map.index;
  const edges = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (let k = 0; k < idx.length; k += 3) {
    for (const [a, b] of [[idx[k], idx[k + 1]], [idx[k + 1], idx[k + 2]], [idx[k + 2], idx[k]]]) {
      const e = key(a, b);
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
  }
  return [map.head.eyeL, map.head.eyeR].map((eye) => {
    const rim: Array<[number, number]> = [];
    for (const [e, n] of edges) {
      if (n !== 1) continue;
      const a = Math.floor(e / 1e6), b = e % 1e6;
      const near = (v: number) => Math.hypot(map.pos[v * 3] - eye.x, map.pos[v * 3 + 1] - eye.y, map.pos[v * 3 + 2] - eye.z) < 0.03;
      if (near(a) && near(b)) rim.push([a, b]);
    }
    return { eye, rim };
  });
}

/**
 * Multi-layer curved eyelashes along each eye's lid rim:
 *   • Upper lid gets 2 staggered curved 3-segment arc rows (dense lash-root bed + naturally curled outer fringe,
 *     gently longer toward the outer corner).
 *   • Lower lid gets fine, delicate curved short lashes.
 * Every vertex inherits ALL lid blend shapes (`eyeBlink*`, `eyeWide*`, `eyeSquint*`, `likeness`, `body_*`).
 */
export function buildLashes(map: BodyMap, color = '#181210'): THREE.SkinnedMesh | null {
  if (typeof document === 'undefined') return null;
  const body = map.body, g = body.geometry;
  const P0 = g.getAttribute('position') as THREE.BufferAttribute;
  const pos: number[] = [], uv: number[] = [], tris: number[] = [], src: number[] = [];

  for (const { eye, rim } of findEyeLidRims(map)) {
    const sgn = Math.sign(eye.x || 1);
    for (const [a, b] of rim) {
      const ya = map.pos[a * 3 + 1], yb = map.pos[b * 3 + 1];
      const upper = (ya + yb) / 2 > eye.y - 0.001;
      const layers: ReadonlyArray<{ lenMul: number; curlY: number; zOff: number; vTop: number }> = upper
        ? [
            { lenMul: 0.72, curlY: 0.25, zOff: 0.0004, vTop: 0.85 },
            { lenMul: 1.05, curlY: 0.65, zOff: 0.0008, vTop: 1.00 },
          ]
        : [{ lenMul: 0.92, curlY: -0.30, zOff: 0.0004, vTop: 0.62 }];

      for (const layer of layers) {
        const base = pos.length / 3;
        const rows = 3; // root -> mid-arch -> curled tip (smooth curved silhouette in 90° side profile!)
        for (let r = 0; r <= rows; r++) {
          const t = r / rows;
          for (const [v, u] of [[a, 0], [b, 1]] as const) {
            const dx = map.pos[v * 3] - eye.x, dy = map.pos[v * 3 + 1] - eye.y;
            const l = Math.hypot(dx, dy) || 1;
            // Subtle outer-corner flare (real lashes lengthen gently toward the temple side!)
            const lateral = (dx * sgn) / 0.016; // -1 inner corner .. +1 outer corner
            const sideTaper = 1 - 0.42 * Math.min(1, lateral * lateral) + 0.16 * Math.max(0, lateral);
            const L = (upper ? 0.0092 : 0.0040) * sideTaper * layer.lenMul;
            const dRoot = new THREE.Vector3((dx / l) * 0.42, (upper ? 0.35 : -0.45) + (dy / l) * 0.18, 0.84).normalize();
            const dTip = new THREE.Vector3((dx / l) * 0.52, (upper ? 0.92 : -0.82) + layer.curlY * 0.25, 0.46).normalize();
            const p = new THREE.Vector3(P0.getX(v), P0.getY(v), P0.getZ(v) + layer.zOff);
            const pt = p.clone().addScaledVector(dRoot, L * t * (1 - 0.35 * t)).addScaledVector(dTip, L * 0.45 * t * t);
            pos.push(pt.x, pt.y, pt.z);
            uv.push(u, t * layer.vTop);
            src.push(v);
          }
        }
        for (let r = 0; r < rows; r++) {
          const r0 = base + r * 2, r1 = base + (r + 1) * 2;
          tris.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
        }
      }
    }
  }
  if (!tris.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color, map: lashTexture(), alphaTest: 0.26, transparent: false, side: THREE.DoubleSide, roughness: 0.48 });
  return bindFaceCardsToBody(body, geo, src, mat, 'lashes', 1);
}

/**
 * MetaHuman wet lacrimal tear-line meniscus & subtle inner-corner caruncle ribbon hugging each lower eyelid rim.
 * Inherits all lid blink/squint/likeness morphs so the glossy wet highlight moves seamlessly with the eyelids.
 */
export function buildTearLine(map: BodyMap): THREE.SkinnedMesh | null {
  const body = map.body, g = body.geometry;
  const P0 = g.getAttribute('position') as THREE.BufferAttribute;
  const pos: number[] = [], col: number[] = [], tris: number[] = [], src: number[] = [];

  for (const { eye, rim } of findEyeLidRims(map)) {
    const sgn = Math.sign(eye.x || 1);
    for (const [a, b] of rim) {
      const ya = map.pos[a * 3 + 1], yb = map.pos[b * 3 + 1];
      // Lower eyelid tear meniscus + inner lacrimal corner caruncle
      const isLower = (ya + yb) * 0.5 <= eye.y + 0.002;
      if (!isLower) continue;
      const base = pos.length / 3;
      for (const v of [a, b]) {
        const vx = P0.getX(v), vy = P0.getY(v), vz = P0.getZ(v);
        const lateral = ((map.pos[v * 3] - eye.x) * sgn) / 0.015; // -1 inner corner .. +1 outer corner
        const isInner = Math.max(0, Math.min(1, (-lateral - 0.35) / 0.55));
        // Soft pale translucent tear-film color shifting gently warmer/pinker at the inner caruncle
        const cr = 0.94 + 0.04 * isInner, cg = 0.88 - 0.24 * isInner, cb = 0.90 - 0.26 * isInner;
        // Inner edge sits slightly back on eyeball contact; outer edge rolls onto the lower waterline rim
        const widthY = 0.0014 + 0.0011 * isInner;
        pos.push(vx, vy + widthY * 0.35, vz - 0.0005); col.push(cr, cg, cb); src.push(v);
        pos.push(vx, vy - widthY * 0.65, vz + 0.0007); col.push(cr, cg, cb); src.push(v);
      }
      tris.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  if (!tris.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.38,
    specularIntensity: 1.0,
    side: THREE.DoubleSide,
  });
  return bindFaceCardsToBody(body, geo, src, mat, 'eye:tearline', 3);
}

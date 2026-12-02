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

export interface HairStyle {
  id: string;
  name: string;
  group: 'Short' | 'Fade' | 'Textured' | 'Curly & coily' | 'Locs & braids' | 'Updos' | 'Medium' | 'Long' | 'None';
  /** shell thickness on top, and how it fades toward the neckline and ears (0 = even, 1 = skin at the bottom) */
  shell?: { top: number; fade?: number; noise?: number; noiseScale?: number; ridges?: number; volume?: number; hairline?: number };
  strands?: { kind: 'ribbon' | 'loc' | 'braid'; length: number; count: number; width: number; wave?: number; from?: 'back' | 'all' | 'crown'; bangs?: boolean };
  bun?: { size: number; at: 'crown' | 'nape' | 'top' };
  ponytail?: { length: number; at: 'crown' | 'nape' };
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
  s({ id: 'longWavy', name: 'Long wavy', group: 'Long', shell: { top: 0.016, fade: 0, noise: 0.15 }, strands: { kind: 'ribbon', length: 0.36, count: 280, width: 0.02, from: 'all', wave: 0.8 }, source: 'Women long wavy hairstyles sheet' }),
  s({ id: 'longCurly', name: 'Long curly', group: 'Long', shell: { top: 0.03, fade: 0, noise: 0.6, noiseScale: 30 }, strands: { kind: 'ribbon', length: 0.3, count: 260, width: 0.022, from: 'all', wave: 1.4 }, source: 'Women curly afro hair' }),
];

export interface FacialHairStyle { id: string; name: string; zone: 'none' | 'stubble' | 'boxed' | 'full' | 'goatee' | 'mustache' | 'chinstrap'; thickness: number }
export const BEARD_STYLES: FacialHairStyle[] = [
  { id: 'none', name: 'Clean shaven', zone: 'none', thickness: 0 },
  { id: 'stubble', name: '5 o\'clock shadow', zone: 'stubble', thickness: 0.0012 },
  { id: 'boxed', name: 'Short boxed beard', zone: 'boxed', thickness: 0.006 },
  { id: 'full', name: 'Full natural beard', zone: 'full', thickness: 0.016 },
  { id: 'goatee', name: 'Goatee', zone: 'goatee', thickness: 0.007 },
  { id: 'mustache', name: 'Mustache', zone: 'mustache', thickness: 0.005 },
  { id: 'chinstrap', name: 'Chinstrap', zone: 'chinstrap', thickness: 0.004 },
];
export const BROW_STYLES = [
  { id: 'natural', name: 'Natural', thick: 0.0045, width: 1 },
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
export function buildHair(map: BodyMap, style: HairStyle, color: string): THREE.Group {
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
  if (scalp.verts.length) grp.add(rigidPart(map, shellGeometry(map, scalp, thick), 'head', mat, 'hair:shell'));
  if (style.strands) {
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
  if (style.bun) {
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
  const inZone = (i: number) => {
    const r = map.region[i];
    if (r !== REGION.skin && r !== REGION.neck) return false;
    const x = map.pos[i * 3], y = map.pos[i * 3 + 1], z = map.pos[i * 3 + 2];
    if (z < earZ - 0.01 || y > noseY - 0.004) return false;
    const mouthDist = Math.hypot(x / 1.5, (y - H.mouthY) * 1.2);
    const nearMouth = mouthDist < 0.022;
    const underChin = y < H.chinY - 0.005;
    switch (style.zone) {
      case 'mustache': return y > H.mouthY + 0.004 && y < noseY - 0.006 && Math.abs(x) < 0.03;
      case 'goatee': return Math.abs(x) < 0.028 && y > H.chinY - 0.03 && !nearMouth && (y < H.mouthY - 0.006 || (y > H.mouthY + 0.004 && Math.abs(x) < 0.025));
      case 'chinstrap': return (y < H.chinY + 0.012 && y > H.chinY - 0.045) || (Math.abs(x) > 0.05 && y < H.mouthY + 0.02);
      case 'boxed': case 'stubble': return !nearMouth && y > H.chinY - 0.045 && (Math.abs(x) > 0.012 || y < H.mouthY + 0.02) && (!underChin || z > earZ + 0.02 || style.zone === 'stubble');
      case 'full': return !nearMouth && y > H.chinY - 0.06;
    }
    return false;
  };
  const p = patch(map, (i) => inZone(i));
  if (!p.verts.length) return grp;
  const geo = shellGeometry(map, p, (_i, P) => style.thickness * (style.zone === 'full' ? 1 + 1.2 * Math.max(0, (H.mouthY - P.y) / 0.08) : 1) * (0.8 + 0.4 * vnoise(P.x * 300, P.y * 300, P.z * 300)));
  const mat = hairMaterial(color);
  if (style.zone === 'stubble') { mat.transparent = true; mat.opacity = 0.55; mat.depthWrite = false; }
  grp.add(rigidPart(map, geo, 'head', mat, 'beard'));
  return grp;
}

/** Brows: a thin pad over each eye socket, arched. */
export function buildBrows(map: BodyMap, style: { thick: number; width: number }, color: string): THREE.Group {
  const grp = new THREE.Group(); grp.name = 'brows';
  if (!style.thick) return grp;
  for (const eye of [map.head.eyeL, map.head.eyeR]) {
    const p = patch(map, (i) => {
      if (map.region[i] !== REGION.skin && map.region[i] !== REGION.scalp) return false;
      const x = map.pos[i * 3] - eye.x, y = map.pos[i * 3 + 1] - eye.y, z = map.pos[i * 3 + 2];
      if (z < eye.z - 0.02) return false;
      const t = x / (0.028 * style.width) * Math.sign(eye.x || 1);     // −1 inner … +1 outer
      if (t < -1 || t > 1.05) return false;
      const arch = 0.022 + 0.005 * (1 - (t - 0.2) ** 2);
      return y > arch - 0.004 && y < arch + 0.006 * (1 - 0.4 * Math.max(0, t));
    });
    if (p.verts.length) grp.add(rigidPart(map, shellGeometry(map, p, () => style.thick * 0.35), 'head', hairMaterial(color), 'brow'));
  }
  return grp;
}

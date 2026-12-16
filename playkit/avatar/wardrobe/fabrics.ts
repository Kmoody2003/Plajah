/**
 * fabrics.ts — procedural fabric textures (canvas, cached) for wardrobe materials: denim twill, plaid, stripes, camo,
 * knit, leather grain, floral print, pinstripe, tweed, hi-vis. Patterns tile in the body's UV space.
 */
import * as THREE from 'three';

export type Pattern = 'plain' | 'denim' | 'plaid' | 'stripes' | 'pinstripe' | 'camo' | 'knit' | 'leather' | 'floral' | 'tweed' | 'hiviz' | 'suede' | 'canvas';

export interface FabricSpec {
  pattern?: Pattern;
  /** main colour, plus a second / third colour for plaid, stripes, camo, floral */
  color: string;
  color2?: string;
  color3?: string;
  /** optional tailored lapel / front-edge / hem piping accent colour (e.g. extracted from artwork sheets) */
  trimColor?: string;
  roughness?: number;
  sheen?: number;
  metalness?: number;
  /** pattern repeats across the UV square */
  repeat?: number;
}

const cache = new Map<string, THREE.Texture>();
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  seed = 7;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const shade = (hex: string, k: number) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return `#${c.getHexString()}`; };

function noise(g: CanvasRenderingContext2D, s: number, base: string, amp: number, n: number, size = 1) {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const k = 1 + (rnd() - 0.5) * amp;
    g.fillStyle = shade(base, k);
    g.fillRect(rnd() * s, rnd() * s, size, size);
  }
}

export function fabricTexture(f: FabricSpec): THREE.Texture | null {
  const pat = f.pattern ?? 'plain';
  if (pat === 'plain') return null;
  const key = `${pat}|${f.color}|${f.color2}|${f.color3}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c1 = f.color, c2 = f.color2 ?? shade(f.color, 0.6), c3 = f.color3 ?? shade(f.color, 1.25);
  const t = canvas(256, (g, s) => {
    switch (pat) {
      case 'denim': {
        noise(g, s, c1, 0.35, 9000);
        g.globalAlpha = 0.18; g.strokeStyle = '#ffffff';
        for (let i = -s; i < s; i += 3) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
        g.globalAlpha = 1; break;
      }
      case 'plaid': {
        g.fillStyle = c1; g.fillRect(0, 0, s, s);
        g.globalAlpha = 0.55; g.fillStyle = c2;
        for (const o of [0, 0.5]) { g.fillRect(o * s, 0, s * 0.22, s); g.fillRect(0, o * s, s, s * 0.22); }
        g.globalAlpha = 0.5; g.fillStyle = c3;
        for (const o of [0.33, 0.83]) { g.fillRect(o * s, 0, s * 0.03, s); g.fillRect(0, o * s, s, s * 0.03); }
        g.globalAlpha = 1; break;
      }
      case 'stripes': {
        g.fillStyle = c1; g.fillRect(0, 0, s, s);
        g.fillStyle = c2; for (let y = 0; y < s; y += s / 8) g.fillRect(0, y, s, s / 16);
        break;
      }
      case 'pinstripe': {
        noise(g, s, c1, 0.12, 4000);
        g.fillStyle = c2; for (let x = 0; x < s; x += s / 10) g.fillRect(x, 0, 1.2, s);
        break;
      }
      case 'camo': {
        g.fillStyle = c1; g.fillRect(0, 0, s, s);
        for (const [col, n] of [[c2, 16], [c3, 12], [shade(c1, 0.45), 10]] as const) {
          g.fillStyle = col;
          for (let i = 0; i < n; i++) { const x = rnd() * s, y = rnd() * s, r = 14 + rnd() * 30; g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.6), rnd() * 3, 0, 7); g.fill(); }
        }
        break;
      }
      case 'knit': {
        noise(g, s, c1, 0.25, 6000);
        g.globalAlpha = 0.16; g.fillStyle = '#000';
        for (let x = 0; x < s; x += 4) g.fillRect(x, 0, 1, s);
        g.globalAlpha = 1; break;
      }
      case 'leather': case 'suede': {
        noise(g, s, c1, pat === 'suede' ? 0.2 : 0.3, 14000, 2);
        g.globalAlpha = 0.08; g.strokeStyle = '#000';
        for (let i = 0; i < 60; i++) { g.beginPath(); g.moveTo(rnd() * s, rnd() * s); g.lineTo(rnd() * s, rnd() * s); g.stroke(); }
        g.globalAlpha = 1; break;
      }
      case 'tweed': {
        noise(g, s, c1, 0.6, 16000, 2);
        g.globalAlpha = 0.3; g.fillStyle = c2;
        for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 2, s);
        for (let y = 0; y < s; y += 16) g.fillRect(0, y, s, 2);
        g.globalAlpha = 1; break;
      }
      case 'floral': {
        g.fillStyle = c1; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 40; i++) {
          const x = rnd() * s, y = rnd() * s, r = 5 + rnd() * 6;
          g.fillStyle = rnd() > 0.5 ? c2 : c3;
          for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.7, 0, 7); g.fill(); }
          g.fillStyle = '#f2d16b'; g.beginPath(); g.arc(x, y, r * 0.45, 0, 7); g.fill();
        }
        break;
      }
      case 'hiviz': {
        g.fillStyle = c1; g.fillRect(0, 0, s, s);
        g.fillStyle = '#c9ccd0'; g.fillRect(0, s * 0.4, s, s * 0.1);
        g.fillStyle = '#e6ff3a'; g.fillRect(0, s * 0.37, s, s * 0.03); g.fillRect(0, s * 0.5, s, s * 0.03);
        break;
      }
      case 'canvas': noise(g, s, c1, 0.22, 10000); break;
    }
  });
  const rep = f.repeat ?? (pat === 'plaid' ? 6 : pat === 'stripes' ? 10 : pat === 'camo' ? 3 : pat === 'floral' ? 5 : pat === 'hiviz' ? 1 : 8);
  t.repeat.set(rep, rep);
  cache.set(key, t);
  return t;
}

const weaveCache = new Map<string, THREE.Texture>();
/**
 * The cloth's own surface: a normal map of its weave — denim's diagonal twill, a knit's rows of stitches, the
 * pebbled grain of leather, a plain weave for shirting and canvas — so light catches the threads, not a smooth plastic.
 */
export function weaveNormal(kind: 'twill' | 'knit' | 'grain' | 'plain' | 'nap'): THREE.Texture {
  const hit = weaveCache.get(kind);
  if (hit) return hit;
  const N = 256, h = new Float32Array(N * N);
  let sd = 13; const r = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    if (kind === 'twill') { const d = ((x + y) % 8) / 8; v = Math.sin(d * Math.PI * 2) * 0.6 + Math.sin(x * Math.PI / 2) * 0.25; }
    else if (kind === 'knit') { const cx = (x % 8) - 4, cy = (y % 12) - 6; v = Math.cos(cx / 4 * Math.PI * 0.5) * (1 - Math.abs(cy + (cx > 0 ? -2 : 2) * (cx / 4)) / 6); }
    else if (kind === 'plain') v = Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2) * 0.5;
    else if (kind === 'nap') v = (r() - 0.5) * 0.6;
    h[y * N + x] = v + (r() - 0.5) * 0.15;
  }
  if (kind === 'grain') {                               // leather: soft cells
    for (let i = 0; i < 900; i++) { const cx = r() * N, cy = r() * N, rad = 2 + r() * 4;
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        const k = Math.hypot(x - cx, y - cy) / rad; if (k < 1) h[((y + N) % N) * N + ((x + N) % N)] += (1 - k * k) * 0.8; } }
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)], hy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const l = Math.hypot(hx, hy, 1), i = (y * N + x) * 4;
    img.data[i] = Math.round((-hx / l * 0.5 + 0.5) * 255); img.data[i + 1] = Math.round((-hy / l * 0.5 + 0.5) * 255); img.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  weaveCache.set(kind, t);
  return t;
}

export function fabricMaterial(f: FabricSpec): THREE.MeshPhysicalMaterial {
  const pat = f.pattern ?? 'plain';
  const map = fabricTexture(f);
  const leather = pat === 'leather';
  const mat = new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : f.color,
    map,
    roughness: f.roughness ?? (leather ? 0.42 : pat === 'denim' ? 0.85 : 0.78),
    metalness: f.metalness ?? 0,
    sheen: f.sheen ?? (leather ? 0.05 : 0.18),
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(f.color),
    clearcoat: leather ? 0.35 : 0,
    side: THREE.DoubleSide,
  });
  mat.setValues((() => {
    // the weave, at the scale of real thread (body UVs: ~1 unit ≈ 45 cm, so 90 repeats of 256 px ≈ 0.02 mm/px)
    const kind = pat === 'denim' || pat === 'camo' || pat === 'tweed' ? 'twill' : pat === 'knit' ? 'knit' : pat === 'leather' ? 'grain' : pat === 'suede' ? 'nap' : 'plain';
    const n = weaveNormal(kind).clone(); n.needsUpdate = true;
    const rep = kind === 'knit' ? 70 : kind === 'grain' ? 40 : 110;
    n.repeat.set(rep, rep);
    return { normalMap: n, normalScale: new THREE.Vector2(kind === 'grain' ? 0.35 : 0.55, kind === 'grain' ? 0.35 : 0.55) };
  })());
  return mat;
}

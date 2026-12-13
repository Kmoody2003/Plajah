// Lumina's buildings and night lighting (2026-12-12). Kenne's brief: "a mix of Singapore and Monaco, very lit up at night, great architectural
// lighting like the modern big Chinese cities".
//
//   CBD (the head of the bay)   glass towers on the downtown grid, tallest at Lumina Tower (420 m) and stepping down to the edges; every tower
//                               has its own architectural lighting (outline, floor bands, crown, media strips), never uniform neon boxes
//   Bayfront                    beachfront residential towers behind the beach, facing the bay and the bridge
//   Port Lumen / Mont Lumen     Monaco: cream stucco mid-rises stepped up the terraced headland around the yacht harbour, warm windows
//   streets                     lamps along every Lumina road
// Everything merges into a few draws (geo.ts Buckets); the lighting runs off one night factor (update()).
import * as THREE from 'three';
import { Buckets, ledMaterial, type V3 } from './geo';
import { AVENUES_X, CBD, ESPLANADE_X, MARINA, STREETS_Z } from './plan';

export interface Footprint { x: number; z: number; w: number; d: number; rotY: number; h: number }
export interface LuminaCity { group: THREE.Group; footprints: Footprint[]; update(t: number, night: number): void }
interface Road { name: string; half: number; xz: number[][]; y: number[] }

function rng(seed: number): () => number { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** curtain wall: 16 x 16 bays per tile (3 m wide, 3.6 m floors); the emissive map lights ~40 % of the offices, warm and cool */
function facadeTextures(kind: 'glass' | 'stucco', seed: number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const S = 512, N = 16, b = S / N, r = rng(seed);
  const a = document.createElement('canvas'); a.width = a.height = S; const g = a.getContext('2d')!;
  const e = document.createElement('canvas'); e.width = e.height = S; const h = e.getContext('2d')!;
  h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
  if (kind === 'glass') {
    g.fillStyle = '#5d6c7c'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const v = 70 + r() * 45; g.fillStyle = `rgb(${v * 0.78},${v * 0.95},${v * 1.18})`; g.fillRect(i * b + 2, j * b + 3, b - 4, b - 5);
      if (r() < 0.42) { const warm = r() < 0.55; h.fillStyle = warm ? `rgba(255,${200 + r() * 40},${140 + r() * 40},${0.6 + r() * 0.4})` : `rgba(${190 + r() * 40},${225 + r() * 20},255,${0.6 + r() * 0.4})`; h.fillRect(i * b + 2, j * b + 3, b - 4, b - 5); }
    }
    g.fillStyle = '#8994a0'; for (let j = 0; j < N; j++) g.fillRect(0, j * b, S, 2);                 // spandrel lines at each floor
  } else {
    g.fillStyle = '#e6dccb'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      g.fillStyle = '#3c4148'; g.fillRect(i * b + 8, j * b + 7, b - 16, b - 12);
      g.fillStyle = '#b8a888'; g.fillRect(i * b + 4, j * b + b - 6, b - 8, 3);                           // balcony ledge
      if (r() < 0.5) { h.fillStyle = `rgba(255,${180 + r() * 50},${110 + r() * 40},${0.7 + r() * 0.3})`; h.fillRect(i * b + 8, j * b + 7, b - 16, b - 12); }
    }
  }
  const mk = (c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: mk(a, true), emissive: mk(e, true) };
}

/** a prism of `sides` from y0 to y1, radius r0 -> r1, turned `rot`; uv in façade tiles (48 m across x 57.6 m up) */
function prism(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, rot: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, Math.max(1, Math.round((y1 - y0) / 40)), false, rot);
  g.translate(cx, (y0 + y1) / 2, cz);
  const n = g.toNonIndexed(); g.dispose();
  const p = n.attributes.position, uv = new Float32Array(p.count * 2), perimTile = 2 * Math.PI * (r0 + r1) / 2 / 48;
  for (let t = 0; t < p.count; t += 3) {
    const cxs = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3 - cx, czs = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3 - cz, ac = Math.atan2(czs, cxs);
    for (let k = 0; k < 3; k++) {
      let a = Math.atan2(p.getZ(t + k) - cz, p.getX(t + k) - cx); while (a - ac > Math.PI) a -= 2 * Math.PI; while (ac - a > Math.PI) a += 2 * Math.PI;
      uv[(t + k) * 2] = (a / (2 * Math.PI)) * perimTile; uv[(t + k) * 2 + 1] = p.getY(t + k) / 57.6;
    }
  }
  n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return n;
}

type Scheme = 'gold' | 'cyan' | 'magenta' | 'rgb';
const SCHEME_HEX: Record<Scheme, number> = { gold: 0xffc46a, cyan: 0x5fe8ff, magenta: 0xff5fd2, rgb: 0xffffff };

export function buildLuminaCity(o: { ground: (x: number, z: number) => number; water: (x: number, z: number) => boolean; roads: Road[]; bridge: { x: number; z: number }[] }): LuminaCity {
  const group = new THREE.Group(); group.name = 'lumina-city';
  const bk = new Buckets(), foot: Footprint[] = [], r = rng(20261212);
  // clearance: roads (centre line + half + sidewalk), the bridge, other buildings
  const roadPts: { x: number; z: number; h: number }[] = [];
  for (const rd of o.roads) for (let i = 0; i < rd.xz.length; i += 2) roadPts.push({ x: rd.xz[i][0], z: rd.xz[i][1], h: rd.half });
  const cell = new Map<string, { x: number; z: number; h: number }[]>(), key = (x: number, z: number): string => Math.floor(x / 40) + ',' + Math.floor(z / 40);
  for (const p of [...roadPts, ...o.bridge.map((b) => ({ x: b.x, z: b.z, h: 22 }))]) { const k = key(p.x, p.z); const l = cell.get(k); if (l) l.push(p); else cell.set(k, [p]); }
  const roadClear = (x: number, z: number, rad: number): boolean => {
    const gx = Math.floor(x / 40), gz = Math.floor(z / 40), reach = Math.ceil((rad + 30) / 40);
    for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (const p of cell.get((gx + a) + ',' + (gz + b)) ?? []) if (Math.hypot(p.x - x, p.z - z) < rad + p.h + 7) return false;
    return true;
  };
  const free = (x: number, z: number, rad: number): boolean => {
    if (!roadClear(x, z, rad)) return false;
    for (const [dx, dz] of [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]]) if (o.water(x + dx, z + dz)) return false;
    for (const f of foot) if (Math.hypot(f.x - x, f.z - z) < rad + Math.max(f.w, f.d) / 2 + 8) return false;
    return true;
  };
  const baseY = (x: number, z: number, rad: number): number => Math.min(o.ground(x, z), o.ground(x + rad, z), o.ground(x - rad, z), o.ground(x, z + rad), o.ground(x, z - rad)) - 0.5;

  // ---- architectural lighting for one tower ----
  const led = (s: Scheme): string => 'led_' + s;
  const outline = (cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, rot: number, s: Scheme, hex: number): void => {
    for (let k = 0; k < sides; k++) {
      const a = rot + k * 2 * Math.PI / sides;
      // CylinderGeometry's vertex k sits at angle thetaStart + k * 2pi / sides measured from +z toward +x
      const A: V3 = [cx + Math.sin(a) * (r0 + 0.25), y0, cz + Math.cos(a) * (r0 + 0.25)], Bp: V3 = [cx + Math.sin(a) * (r1 + 0.25), y1, cz + Math.cos(a) * (r1 + 0.25)];
      bk.beam(led(s), A, Bp, 0.35, 0.35, hex);
    }
  };
  const ring = (cx: number, cz: number, y: number, rad: number, sides: number, rot: number, s: Scheme, hex: number, w = 0.45): void => {
    for (let k = 0; k < sides; k++) {
      const a = rot + k * 2 * Math.PI / sides, b = rot + (k + 1) * 2 * Math.PI / sides;
      bk.beam(led(s), [cx + Math.sin(a) * rad, y, cz + Math.cos(a) * rad], [cx + Math.sin(b) * rad, y, cz + Math.cos(b) * rad], w, w, hex);
    }
  };
  const tower = (x: number, z: number, h: number, rad: number, sides: number, s: Scheme, opts: { taper?: number; setbacks?: number; mat?: string; media?: boolean; podium?: boolean } = {}): void => {
    const y0 = baseY(x, z, rad), rot = r() * Math.PI, taper = opts.taper ?? 0.85, steps = opts.setbacks ?? (h > 200 ? 3 : h > 110 ? 2 : 1), mat = opts.mat ?? (r() < 0.6 ? 'glassBlue' : 'glassWarm');
    const hex = s === 'rgb' ? [0xff4fd8, 0x4fd0ff, 0xffd24f, 0x7dff6a][Math.floor(r() * 4)] : SCHEME_HEX[s];
    if (opts.podium !== false) {
      const pw = rad * 2.6, ph = 14 + r() * 10, yaw = rot;
      bk.box('podium', [x, y0 + ph / 2, z], pw, ph, pw * (0.8 + r() * 0.3), yaw, 0xcfd3d8);
      bk.box('led_gold', [x, y0 + ph - 1.2, z], pw + 0.6, 0.5, pw * (0.8 + r() * 0.3) + 0.6, yaw, 0xffd9a0);   // warm canopy band round the podium
    }
    let yb = y0, rb = rad;
    for (let k = 0; k < steps; k++) {
      const yt = y0 + h * (k + 1) / steps, rt = rad * (1 - (1 - taper) * (k + 1) / steps);
      bk.add(mat, prism(x, z, yb, yt, rb, rt, sides, rot));
      outline(x, z, yb, yt, rb, rt, sides, rot, s, hex);
      ring(x, z, yt + 0.3, rt + 0.3, sides, rot, s, hex, 0.6);                  // the setback's lit edge
      // floor bands every 4 floors on the gold/cyan schemes
      if (s === 'gold' || s === 'cyan') for (let y = yb + 14.4; y < yt - 3; y += 14.4) { const u = (y - yb) / (yt - yb); ring(x, z, y, rb + (rt - rb) * u + 0.22, sides, rot, s, hex, 0.22); }
      yb = yt; rb = rt * 0.92;
    }
    // crown: stacked rings and a lit spire (the skyline's signature at night)
    for (let k = 0; k < 3; k++) ring(x, z, yb + 2 + k * 3, rb * (0.8 - k * 0.15) + 0.2, sides, rot, s, hex, 0.5);
    if (h > 160) bk.beam(led(s), [x, yb, z], [x, yb + h * 0.12, z], 0.8, 0.8, hex);
    // media façade: vertical light strips over two faces (animated colour in update())
    if (opts.media) for (let k = 0; k < sides; k++) {
      const a0 = rot + k * 2 * Math.PI / sides, a1 = rot + (k + 1) * 2 * Math.PI / sides;
      for (let f = 0.1; f < 0.95; f += 0.1) {
        const a = a0 + (a1 - a0) * f, rr = rad * Math.cos(Math.PI / sides) + 0.3;
        bk.beam('led_rgb', [x + Math.sin(a) * rr, y0 + 30, z + Math.cos(a) * rr], [x + Math.sin(a) * rr * taper, y0 + h * 0.97, z + Math.cos(a) * rr * taper], 0.3, 0.3, [0xff4fd8, 0x4fd0ff, 0xb06aff][k % 3]);
      }
    }
    foot.push({ x, z, w: rad * 2, d: rad * 2, rotY: 0, h });
  };

  // ---- the CBD: blocks between the esplanade, the avenues and the streets ----
  const xs = [ESPLANADE_X, ...AVENUES_X, CBD.x1 - 40], zs = [CBD.z0 + 60, ...STREETS_Z];
  const HERO = { x: -4250, z: 6280 };
  tower(HERO.x, HERO.z, 420, 42, 8, 'rgb', { taper: 0.62, setbacks: 4, mat: 'glassBlue', media: true });     // Lumina Tower
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const bx0 = xs[i] + 18, bx1 = xs[i + 1] - 18, bz0 = zs[j] + 16, bz1 = zs[j + 1] - 16;
    for (let k = 0; k < 9; k++) {
      const x = bx0 + r() * (bx1 - bx0), z = bz0 + r() * (bz1 - bz0);
      const d = Math.hypot(x - HERO.x, z - HERO.z), water = Math.max(0, 1 - (x - ESPLANADE_X) / 500);
      const h = Math.min(310, 70 + 230 * Math.exp(-((d / 650) ** 2)) * (0.55 + r() * 0.5) + 50 * water * r());
      const rad = 20 + r() * 13 + h * 0.03, sides = [4, 4, 6, 8, 8, 24][Math.floor(r() * 6)];
      if (!free(x, z, rad * 1.4)) continue;
      const s: Scheme = (['gold', 'cyan', 'magenta', 'gold', 'rgb'] as Scheme[])[Math.floor(r() * 5)];
      tower(x, z, h, rad, sides, s, { media: h > 240 && r() < 0.5 });
    }
  }
  // the waterfront: a Marina-Bay-like trio of slim hotel towers carrying a lit sky deck, on the esplanade's bay side
  {
    const zc = 6290, x = ESPLANADE_X + 95, y0 = baseY(x, zc, 30), H = 190;
    const legs = [zc - 90, zc, zc + 90];
    if (legs.every((z) => free(x, z, 22))) {
      for (const z of legs) { bk.add('glassWarm', prism(x, z, y0, y0 + H, 22, 19, 4, Math.PI / 4)); outline(x, z, y0, y0 + H, 22, 19, 4, Math.PI / 4, 'gold', 0xffd08a); foot.push({ x, z, w: 40, d: 40, rotY: 0, h: H }); }
      bk.box('podium', [x + 6, y0 + H + 4, zc], 46, 8, 300, 0, 0xe0e4e8);                                    // the sky deck
      bk.box('led_cyan', [x + 6, y0 + H + 0.2, zc], 46.6, 0.6, 300.6, 0, 0x8ff0ff);
      bk.box('led_gold', [x + 6, y0 + H + 8.3, zc], 46.4, 0.4, 300.4, 0, 0xffe0a0);
      bk.box('podium', [x + 70, y0 + 12, zc], 80, 24, 280, 0, 0xd8dce0);                                     // the casino-and-mall podium behind
      bk.box('led_magenta', [x + 70, y0 + 23.5, zc], 80.6, 0.6, 280.6, 0, 0xff7ad8);
    }
  }
  // ---- Bayfront: residential towers behind the beach road, facing the bridge ----
  for (let k = 0; k < 60 && foot.length < 400; k++) {
    const x = -6450 + r() * 1500, z = 5030 + r() * 300, rad = 16 + r() * 8;
    if (!free(x, z, rad * 1.3)) continue;
    tower(x, z, 60 + r() * 90, rad, r() < 0.5 ? 4 : 6, (['gold', 'cyan', 'magenta'] as Scheme[])[k % 3], { podium: false, taper: 0.95, setbacks: 1, mat: r() < 0.5 ? 'glassWarm' : 'stucco' });
  }
  // ---- Port Lumen / Mont Lumen: Monaco on the terraces ----
  let monaco = 0;
  for (let k = 0; k < 1400 && monaco < 170; k++) {
    const x = -6250 + r() * 1700, z = 7170 + r() * 760;
    if (x > MARINA.x0 - 20 && x < MARINA.x1 + 20 && z > MARINA.z0 - 20 && z < MARINA.z1 + 14) continue;
    const g = o.ground(x, z); if (g < 3 || g > 120) continue;
    const w = 18 + r() * 18, d = 14 + r() * 10, rad = Math.hypot(w, d) / 2;
    const slope = Math.max(Math.abs(o.ground(x + rad, z) - o.ground(x - rad, z)), Math.abs(o.ground(x, z + rad) - o.ground(x, z - rad))) / (2 * rad);
    if (slope > 0.45 || !free(x, z, rad)) continue;
    const y0 = baseY(x, z, rad), floors = 4 + Math.floor(r() * (g < 40 ? 12 : 7)), h = floors * 3.4, yaw = (r() - 0.5) * 0.5;
    const gg = new THREE.BoxGeometry(w, h, d); gg.translate(0, h / 2, 0); gg.rotateY(yaw); gg.translate(x, y0, z);
    const nn = gg.toNonIndexed(); gg.dispose();
    const p = nn.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i)) / 48; uv[i * 2 + 1] = (p.getY(i) - y0) / 57.6; }
    nn.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    bk.add('stucco', nn, [0xfff4e2, 0xffe2c4, 0xf6efe6, 0xffd9a8, 0xf2e6c8, 0xffe9d6][Math.floor(r() * 6)]);
    bk.box('led_gold', [x, y0 + h + 0.25, z], w + 0.3, 0.3, d + 0.3, yaw, 0xffcf8a);                       // the lit roof terrace rail
    foot.push({ x, z, w, d, rotY: yaw, h }); monaco++;
  }
  // the harbour: quays round the basin, lit; yachts are later
  bk.box('podium', [(MARINA.x0 + MARINA.x1) / 2, 1.0, MARINA.z0 - 3], MARINA.x1 - MARINA.x0, 2.2, 8);
  for (const zq of [MARINA.z0 + 70, MARINA.z0 + 140]) { bk.box('podium', [MARINA.x0 + 140, 0.6, zq], 220, 1.2, 4); bk.box('led_cyan', [MARINA.x0 + 140, 1.3, zq], 220, 0.2, 4.2, 0, 0x9ff4ff); }

  // ---- street lamps along every Lumina road, both sides every 34 m ----
  for (const rd of o.roads) {
    for (let i = 4; i < rd.xz.length - 4; i += 8) {
      const a = rd.xz[i - 1], b = rd.xz[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l, y = rd.y[i];
      for (const s of [1, -1]) {
        const off = rd.half + 1.6, px = rd.xz[i][0] + nx * s * off, pz = rd.xz[i][1] + nz * s * off, top = y + 10;
        if (o.water(px, pz)) continue;
        bk.beam('pole', [px, y - 0.3, pz], [px, top, pz], 0.2);
        const hx = px - nx * s * 2.4, hz = pz - nz * s * 2.4;
        bk.beam('pole', [px, top, pz], [hx, top + 0.2, hz], 0.14);
        bk.box('led_lamp', [hx, top - 0.05, hz], 0.8, 0.25, 0.45, Math.atan2(dx, dz), 0xffd7a0);
      }
    }
  }

  // ---- materials ----
  const glass = (seed: number, tint: number): THREE.MeshStandardMaterial => {
    const t = facadeTextures('glass', seed);
    return new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0.0, color: tint, roughness: 0.14, metalness: 0.35, envMapIntensity: 1.6 });
  };
  const st = facadeTextures('stucco', 7);
  const mats: Record<string, THREE.Material> = {
    glassBlue: glass(11, 0xcfe0ff), glassWarm: glass(23, 0xffe6cc),
    stucco: new THREE.MeshStandardMaterial({ map: st.map, emissiveMap: st.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85, vertexColors: true }),
    podium: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }),
    pole: new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.5, metalness: 0.6 }),
    led_gold: ledMaterial(), led_cyan: ledMaterial(), led_magenta: ledMaterial(), led_rgb: ledMaterial(), led_lamp: ledMaterial(),
  };
  bk.build(group, mats, { glassBlue: true, glassWarm: true, stucco: true, podium: true });
  const L = mats as Record<string, THREE.MeshBasicMaterial & THREE.MeshStandardMaterial>;
  return {
    group, footprints: foot,
    update(t: number, night: number): void {
      const k = Math.max(0, Math.min(1, (night - 0.2) / 0.55));
      for (const m of [L.glassBlue, L.glassWarm]) m.emissiveIntensity = 0.04 + k * 1.25;
      L.stucco.emissiveIntensity = k * 1.1;
      L.led_lamp.color.setScalar(0.12 + k * 2.4);
      L.led_gold.color.setScalar(0.12 + k * (1.7 + 0.15 * Math.sin(t * 0.7)));
      L.led_cyan.color.setScalar(0.1 + k * (1.6 + 0.4 * Math.sin(t * 1.3)));
      L.led_magenta.color.setScalar(0.1 + k * (1.5 + 0.5 * Math.sin(t * 0.9 + 1.7)));
      // the media strips cycle through the spectrum (the megacity show)
      const h = (t * 0.06) % 1, c = new THREE.Color().setHSL(h, 0.9, 0.55);
      L.led_rgb.color.setRGB(0.1 + k * 2.2 * (0.4 + c.r), 0.1 + k * 2.2 * (0.4 + c.g), 0.1 + k * 2.2 * (0.4 + c.b));
    },
  };
}

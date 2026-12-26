// The table, drawn from the same numbers the physics uses, so a ball always meets the rubber you see.
// World: x along the table, y up (0 = the cloth), z = −(the physics' y).
import * as THREE from 'three';
import { Fn, abs, dot, float, max, mix, normalWorld, positionWorld, smoothstep, step, texture as tex, uniform, vec2, vec3 } from 'three/tsl';
import * as GPU from 'three/webgpu';
import type { TableShape } from '../../../playkit/physics/billiards';
import { POOL_ROOM } from '../../../services/jazz/club/poolRoomKit';
import type { TableLight } from './light3d';
/* eslint-disable @typescript-eslint/no-explicit-any */

/** The wood: how it is stained, how much of the walnut's own brown it keeps, and the line let in round the edge. */
const stain = uniform(new THREE.Vector3(0.62, 0.5, 0.44)), brown = uniform(1), inlay = uniform(new THREE.Vector3(0.62, 0.42, 0.21));
const WOODS: Record<string, { stain: [number, number, number]; brown: number; inlay: [number, number, number] }> = { walnut: { stain: [0.62, 0.5, 0.44], brown: 1, inlay: [0.62, 0.42, 0.21] }, cherry: { stain: [1.05, 0.42, 0.26], brown: 1, inlay: [0.72, 0.54, 0.3] }, ebony: { stain: [0.15, 0.13, 0.13], brown: 0.5, inlay: [0.78, 0.5, 0.16] }, ash: { stain: [2.0, 1.94, 1.86], brown: 0.08, inlay: [0.03, 0.025, 0.02] } };
export function dressTable(id: string): void { const w = WOODS[id] ?? WOODS.walnut; stain.value.set(...w.stain); brown.value = w.brown; inlay.value.set(...w.inlay); }

/** Walnut: long wavering grain with darker bands, drawn once. */
export function walnut(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512; const g = c.getContext('2d')!; g.fillStyle = '#7a4a2c'; g.fillRect(0, 0, 2048, 512); const TAU = Math.PI * 2;
  for (let i = 0; i < 900; i++) { const y = Math.random() * 512, a = 2 + Math.random() * 9, k = 1 + Math.floor(Math.random() * 3), p = Math.random() * TAU, dark = Math.random(); g.strokeStyle = dark < 0.62 ? `rgba(38,17,8,${0.05 + Math.random() * 0.16})` : `rgba(196,128,76,${0.04 + Math.random() * 0.1})`; g.lineWidth = 0.6 + Math.random() * Math.random() * 7; g.beginPath(); for (let x = 0; x <= 2048; x += 32) { const u = x / 2048, yy = y + a * Math.sin(u * TAU * k + p) + a * 0.4 * Math.sin(u * TAU * (k + 3) + p * 2); if (x) g.lineTo(x, yy); else g.moveTo(x, yy); } g.stroke(); }
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(24,10,4,${0.12 + Math.random() * 0.25})`; g.fillRect(Math.random() * 2048, Math.random() * 512, 6 + Math.random() * 26, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.8, 3.2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** What years of play leave on a cloth: chalk where cues come down, the spot, faint tracks from the break. */
function wear(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); let s = 41; const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  g.filter = 'blur(3px)'; for (let i = 0; i < 46; i++) { const x = 230 + (r() + r() - 1) * 120, y = 256 + (r() + r() - 1) * 170, a = Math.atan2(256 - y + (r() - 0.5) * 120, 760 - x); g.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.1})`; g.lineWidth = 1 + r() * 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (40 + r() * 420), y + Math.sin(a) * (40 + r() * 420)); g.stroke(); }
  g.filter = 'blur(1.2px)'; for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.5})`; g.beginPath(); g.arc(r() * 1024, r() * 512, 0.5 + r() * r() * 2.4, 0, 7); g.fill(); }
  g.filter = 'blur(6px)'; g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(752, 256, 12, 0, 7); g.fill(); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

/** The outline of the playing bed or of the hole in the wooden frame: a rectangle, cut or widened by the pockets. */
function outline(t: TableShape, grow: number, holes: 'cut' | 'widen', r: number): THREE.Vector2[] {
  const X = t.hx + grow, Y = t.hy + grow, out: THREE.Vector2[] = [], N = 2400;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); let d = Math.min(X / Math.max(1e-9, Math.abs(c)), Y / Math.max(1e-9, Math.abs(s)));
    for (const p of t.pockets) { const b = c * p.x + s * p.y, q = b * b - (p.x * p.x + p.y * p.y - (p.r + r) * (p.r + r)); if (b > 0 && q > 0) { const near = b - Math.sqrt(q), far = b + Math.sqrt(q); if (holes === 'cut') d = Math.min(d, near); else if (near < d) d = Math.max(d, far); } }
    const v = new THREE.Vector2(c * d, s * d), u = out[out.length - 1], w = out[out.length - 2];
    if (u && w && Math.abs((v.x - w.x) * (u.y - w.y) - (v.y - w.y) * (u.x - w.x)) < 1e-9) out[out.length - 1] = v; else out.push(v);
  }
  return out;
}

/** One cushion: the rubber's side view swept along the rail, its two ends cut to the pocket jaws. */
function cushion(len0: number, len1: number, slope0: number, slope1: number, place: (along: number, depth: number, h: number) => THREE.Vector3): THREE.BufferGeometry {
  const side: Array<[number, number]> = [[0.05, 0.002], [0.014, 0.004], [0.0045, 0.022], [0.0006, 0.0325], [0, 0.0363], [0.0012, 0.0392], [0.005, 0.0408], [0.05, 0.0445]], pos: number[] = [], uv: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void => { for (const v of [a, b, c, a, c, d]) { pos.push(v.x, v.y, v.z); uv.push(v.x, v.z + v.y); } };
  const end0 = side.map(([d, h]) => place(len0 + slope0 * d, d, h)), end1 = side.map(([d, h]) => place(len1 + slope1 * d, d, h));
  for (let i = 0; i + 1 < side.length; i++) quad(end0[i], end1[i], end1[i + 1], end0[i + 1]);
  for (const [e, flip] of [[end0, false], [end1, true]] as const) for (let i = 1; i + 1 < e.length; i++) for (const v of flip ? [e[0], e[i + 1], e[i]] : [e[0], e[i], e[i + 1]]) { pos.push(v.x, v.y, v.z); uv.push(v.x, v.z + v.y); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

export interface TableView { group: THREE.Group; lamp: THREE.Group; railTop: number; bed: THREE.Mesh }
export function buildTable(t: TableShape, light: TableLight): TableView {
  const group = new THREE.Group(), flat = (s: THREE.Shape, y: number, m: THREE.Material): THREE.Mesh => { const me = new THREE.Mesh(new THREE.ShapeGeometry(s), m); me.rotation.x = -Math.PI / 2; me.position.y = y; return me; };
  const clothRail = light.cloth(null), grain = walnut(), HX = t.hx, HY = t.hy;
  // walnut, its grain along each rail and mitred at the corners, a maple line let in round the edge, and a thick clear polish
  const wood = light.finish({ rough: 0.13, f0: 0.05, colour: Fn((): any => {
    const p: any = light.here(positionWorld), side: any = step(abs(p.z).sub(HY), abs(p.x).sub(HX)), top: any = smoothstep(0.7, 0.95, normalWorld.y), q: any = mix(vec2(p.x, p.z.add(p.y)), vec2(p.z, p.x.add(p.y)), side), a: any = tex(grain, q.mul(vec2(0.42, 1.7)).add(vec2(side.mul(0.37), 0))).rgb;
    const out: any = max(abs(p.x).sub(HX), abs(p.z).sub(HY)), line: any = smoothstep(0.0021, 0.0013, abs(out.sub(0.158))).mul(top), mitre: any = smoothstep(0.0011, 0.0003, abs(abs(p.x).sub(HX).sub(abs(p.z).sub(HY)))).mul(top);
    const throat: any = smoothstep(0.5, 0.2, normalWorld.y).mul(step(out, 0.172)); // where the frame is cut for a pocket it is lined with leather
    return mix(mix(mix(vec3(dot(a, vec3(0.3, 0.6, 0.1))), a, brown).mul(stain), inlay, line).mul(mitre.mul(-0.6).add(1)), vec3(0.012, 0.007, 0.005), throat);
  })() });
  const leather = light.finish({ colour: vec3(0.03, 0.017, 0.011), rough: 0.5, shine: 0.7 }), brass = light.finish({ colour: vec3(0.78, 0.53, 0.22), rough: 0.24, metal: 1 }), pearl = light.finish({ colour: vec3(0.78, 0.74, 0.66), rough: 0.12 }), dark = new THREE.MeshBasicMaterial({ color: 0x020101 }); leather.side = THREE.DoubleSide;
  const bed = flat(new THREE.Shape(outline(t, 0.052, 'cut', 0)), 0, light.cloth(wear())); group.add(bed);

  // cushions: slopes are the same angles the physics cuts its jaws to
  const corner = 0.788010753606722 / 0.6156614753256583, sideCut = 0.24192189559966773 / 0.9702957262759965, m = t.hx - t.segments[0].x2 * Math.sign(t.segments[0].x2), s = Math.abs(t.segments[0].x1);
  for (const sy of [1, -1]) for (const sx of [1, -1]) group.add(new THREE.Mesh(cushion(s, t.hx - m, -sideCut, corner, (a, d, h) => new THREE.Vector3(sx * a, h, -sy * (t.hy + d))), clothRail));
  for (const sx of [1, -1]) group.add(new THREE.Mesh(cushion(-(t.hy - m), t.hy - m, -corner, corner, (a, d, h) => new THREE.Vector3(sx * (t.hx + d), h, -a)), clothRail));

  // the wooden frame, bevelled, with the pockets let into it
  const railTop = 0.046, X = t.hx + 0.185, Y = t.hy + 0.185, r = 0.075, frame = new THREE.Shape(); frame.moveTo(-X + r, -Y); frame.lineTo(X - r, -Y); frame.quadraticCurveTo(X, -Y, X, -Y + r); frame.lineTo(X, Y - r); frame.quadraticCurveTo(X, Y, X - r, Y); frame.lineTo(-X + r, Y); frame.quadraticCurveTo(-X, Y, -X, Y - r); frame.lineTo(-X, -Y + r); frame.quadraticCurveTo(-X, -Y, -X + r, -Y);
  frame.holes.push(new THREE.Path(outline(t, 0.052, 'widen', 0.005).reverse()));
  const fg = new THREE.ExtrudeGeometry(frame, { depth: 0.15, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.0045, bevelOffset: -0.0045, bevelSegments: 3 }), fm = new THREE.Mesh(fg, wood); fm.rotation.x = -Math.PI / 2; fm.position.y = railTop - 0.157; group.add(fm);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); group.add(b); return b; };
  box(2 * X - 0.05, 0.02, 2 * Y - 0.05, 0, -0.145, 0, dark); box(2 * X - 0.12, 0.2, 2 * Y - 0.12, 0, -0.255, 0, wood); box(2 * X - 0.1, 0.012, 2 * Y - 0.1, 0, -0.126, 0, brass);
  for (const x of [-X + 0.28, X - 0.28]) for (const z of [-Y + 0.24, Y - 0.24]) { const leg = new THREE.Mesh(new THREE.LatheGeometry([[0.055, 0], [0.075, 0.015], [0.075, 0.05], [0.045, 0.08], [0.06, 0.2], [0.095, 0.38], [0.06, 0.47], [0.09, 0.5], [0.09, 0.52]].map(([a, b]) => new THREE.Vector2(a, b)), 28), wood); leg.position.set(x, -0.8, z); group.add(leg); }

  for (const p of t.pockets) { // a leather bucket with a stitched rim
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.004, p.r - 0.006, 0.12, 40, 1, true), leather); wall.position.set(p.x, -0.058, -p.y); group.add(wall);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(p.r, 32), dark); floor.rotation.x = -Math.PI / 2; floor.position.set(p.x, -0.112, -p.y); group.add(floor);
    const away = Math.atan2(p.side ? p.y : Math.sign(p.y), p.side ? 0 : Math.sign(p.x)), sweep = p.side ? 2.5 : 3.5, rim = new THREE.Mesh(new THREE.TorusGeometry(p.r + 0.006, 0.0065, 10, 40, sweep), leather); rim.rotation.set(-Math.PI / 2, 0, away - sweep / 2); rim.position.set(p.x, railTop, -p.y); group.add(rim);
  }
  const spot = new THREE.CylinderGeometry(0.0062, 0.0062, 0.0016, 20); for (const sy of [1, -1]) for (const k of [-3, -2, -1, 1, 2, 3]) { const d = new THREE.Mesh(spot, pearl); d.position.set((k / 4) * t.hx, railTop + 0.0003, -sy * (t.hy + 0.115)); group.add(d); }
  for (const sx of [1, -1]) for (const k of [-1, 0, 1]) { const d = new THREE.Mesh(spot, pearl); d.position.set(sx * (t.hx + 0.115), railTop + 0.0003, (k / 2) * t.hy); group.add(d); }
  const foot = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 20), new THREE.MeshBasicMaterial({ color: 0x03100b })); foot.rotation.x = -Math.PI / 2; foot.position.set(t.footX, 0.0004, 0); group.add(foot);

  const side = light.finish({ colour: vec3(0.03, 0.05, 0.11), rough: 0.7 }), top = light.finish({ colour: vec3(0.05, 0.22, 0.5), rough: 0.95, shine: 0.2 }), dent = side;
  for (const [x, z, a] of [[-0.62, 0.735, 0.4], [0.98, -0.74, 1.1]]) { // chalk on the rail
    const c = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.02, 0.022), [side, side, top, side, side, side]), d = new THREE.Mesh(new THREE.CircleGeometry(0.0065, 20), dent); b.position.y = 0.01; d.rotation.x = -Math.PI / 2; d.position.y = 0.0202; c.add(b, d); c.position.set(x, railTop, z); c.rotation.y = a; group.add(c); }
  return { group, lamp: buildLamp(light), railTop, bed };
}

/** Three green-glass shades, white inside, on a brass spine hung by chains. `y` 0 is the cloth. */
export function buildLamp(light: TableLight): THREE.Group {
  const g = new THREE.Group(), { lamp: L, cloth, height } = POOL_ROOM, H = L.h, brass = light.finish({ colour: vec3(0.8, 0.55, 0.23), rough: 0.18, metal: 1, shadow: false, low: 0.12 }), add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, rz = 0): void => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, 0); o.rotation.z = rz; g.add(o); }, lathe = (p: number[][], n = 56): THREE.LatheGeometry => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), n);
  // the glass glows a little where the bulb is behind it
  const glass = light.finish({ colour: vec3(0.004, 0.045, 0.026), rough: 0.06, shadow: false, low: 0.25 }), body = (glass as any).colorNode; glass.colorNode = body.add(vec3(0.004, 0.105, 0.05).mul(smoothstep(H + 0.165, H + 0.0, (positionWorld as any).y)));
  const opal = new GPU.MeshBasicNodeMaterial({ side: THREE.BackSide }), bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 7.6, 5.4) }); opal.colorNode = vec3(1.5, 1.2, 0.8).mul(mix(float(0.5), float(1.9), smoothstep(H, H + 0.13, (positionWorld as any).y)));
  const span = L.gap * 2 + 0.34; add(new THREE.CylinderGeometry(0.011, 0.011, span, 20), brass, 0, H + 0.27, Math.PI / 2); for (const s of [-1, 1]) { add(new THREE.SphereGeometry(0.02, 20, 14), brass, (s * span) / 2, H + 0.27); add(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 20), brass, s * (span / 2 - 0.03), H + 0.27, Math.PI / 2); }
  const shell = [[0.19, 0], [0.1885, 0.012], [0.178, 0.045], [0.152, 0.087], [0.112, 0.124], [0.068, 0.149], [0.034, 0.161], [0.03, 0.172]], inner = shell.map(([a, b]) => [a - 0.004, b - 0.001]);
  for (const x of [-L.gap, 0, L.gap]) { add(lathe(shell), glass, x, H); add(lathe(inner), opal, x, H); add(new THREE.TorusGeometry(0.1895, 0.0034, 10, 64).rotateX(Math.PI / 2), brass, x, H); add(new THREE.SphereGeometry(0.036, 24, 16), bulb, x, H + 0.075); add(lathe([[0.034, 0], [0.036, 0.006], [0.03, 0.012], [0.02, 0.03], [0.012, 0.045], [0.012, 0.09], [0.02, 0.1]], 28), brass, x, H + 0.168); }
  const up = height - cloth - H - 0.27, link = new THREE.TorusGeometry(0.0085, 0.002, 6, 14).scale(0.72, 1.25, 1), n = Math.floor(up / 0.0175), chain = new THREE.InstancedMesh(link, brass, n * 2), M = new THREE.Matrix4(); // the chains
  for (const [k, x] of [-L.gap * 0.62, L.gap * 0.62].entries()) { for (let i = 0; i < n; i++) chain.setMatrixAt(k * n + i, M.makeRotationY(i % 2 ? Math.PI / 2 : 0).setPosition(x, H + 0.288 + i * 0.0175, 0)); add(lathe([[0.06, 0.03], [0.055, 0.012], [0.02, 0], [0, 0]], 28), brass, x, H + 0.27 + up - 0.03); }
  chain.frustumCulled = false; g.add(chain); return g;
}

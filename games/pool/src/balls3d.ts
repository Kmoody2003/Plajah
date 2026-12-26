// The sixteen balls: drawn faces, polish, and turning that follows the real spin.
import * as THREE from 'three';
import { attribute, normalize, positionWorld, texture as tex, uv } from 'three/tsl';
import { type TableLight, ballAt, ballSpots, ballTint } from './light3d';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PathPiece, TableShape } from '../../../playkit/physics/billiards';

const SETS: Record<string, string[]> = {
  classic: ['#f7f3e6', '#f2b705', '#1746a8', '#d3281f', '#5a2a86', '#ee6a12', '#0f7a43', '#7d1a24', '#141414'],
  tour: ['#f7f3e6', '#ffd21a', '#1f5fd6', '#ef3340', '#ff5fa2', '#ff7a1a', '#19b3a6', '#8a4b2a', '#111111'],
  marble: ['#f7f3e6', '#d9a520', '#27509c', '#a52a2a', '#5e3f86', '#c4642a', '#2c6e4a', '#6e2230', '#1b1b1d'],
  deco: ['#f7f3e6', '#c78f1a', '#12306e', '#8f1d1d', '#3f1f5e', '#a9501a', '#0e4a33', '#4f1018', '#0c0c0e'],
}; let kit = 'classic';
export const colourOf = (id: number): string => SETS[kit][id > 8 ? id - 8 : id];

function face(id: number): THREE.Texture {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, white = '#f6f1e2'; g.fillStyle = id === 0 || id > 8 ? white : colourOf(id); g.fillRect(0, 0, W, H);
  if (id > 8) { g.fillStyle = colourOf(id); g.fillRect(0, H * 0.25, W, H * 0.5); }
  if (kit === 'marble' && id) for (let v = 0; v < 26; v++) { let x = Math.random() * W, y = Math.random() * H, a = Math.random() * 7; g.strokeStyle = v % 3 ? `rgba(255,255,255,${0.1 + Math.random() * 0.26})` : 'rgba(0,0,0,.22)'; g.lineWidth = 1 + Math.random() * Math.random() * 7; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { a += (Math.random() - 0.5) * 1.1; x += Math.cos(a) * 26; y += Math.sin(a) * 26; g.lineTo(x, y); } g.stroke(); }
  if (kit === 'deco' && id > 8) { g.fillStyle = '#d9b25a'; g.fillRect(0, H * 0.25 - 5, W, 10); g.fillRect(0, H * 0.75 - 5, W, 10); }
  if (id === 0) { g.fillStyle = '#c8291f'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(W * (0.125 + k * 0.25), H / 2, 17, 0, 7); g.fill(); } g.fillRect(0, 0, W, 17); g.fillRect(0, H - 17, W, 17); } // six dots, so you can read the spin
  else for (const u of [0.25, 0.75]) { g.fillStyle = white; g.beginPath(); g.arc(W * u, H / 2, 74, 0, 7); g.fill(); if (kit === 'deco' || kit === 'tour') { g.strokeStyle = kit === 'deco' ? '#d9b25a' : '#111'; g.lineWidth = kit === 'deco' ? 11 : 5; g.beginPath(); g.arc(W * u, H / 2, 72, 0, 7); g.stroke(); } g.fillStyle = '#111'; g.font = `700 ${id > 9 ? 92 : 104}px Outfit, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(id), W * u, H / 2 + 6); if (id === 6 || id === 9) g.fillRect(W * u - 26, H / 2 + 46, 52, 7); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

let stack: THREE.DataArrayTexture | null = null;
/** all sixteen faces in one picture stack, so all the balls are one material */
function faces(): THREE.DataArrayTexture {
  if (stack) return stack; stack = new THREE.DataArrayTexture(paintAll(new Uint8Array(1024 * 512 * 4 * 16)), 1024, 512, 16); stack.colorSpace = THREE.SRGBColorSpace; stack.minFilter = THREE.LinearMipmapLinearFilter; stack.magFilter = THREE.LinearFilter; stack.generateMipmaps = true; stack.anisotropy = 8; stack.wrapS = THREE.RepeatWrapping; stack.needsUpdate = true; return stack;
}
function paintAll(all: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const W = 1024, H = 512; for (let id = 0; id < 16; id++) { const d = (face(id).image as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, W, H).data; for (let y = 0; y < H; y++) all.set(d.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), (id * H + y) * W * 4); } return all;
}
const glow = (id: number): void => { const c = new THREE.Color(id === 0 || id > 8 ? '#f4eedd' : colourOf(id)); if (id > 8) c.lerp(new THREE.Color(colourOf(id)), 0.5); ballTint[id].set(c.r, c.g, c.b); };
/** Put another set of balls on the table: their faces, and the colour each throws on the cloth. */
export function dressBalls(id: string): void { if (id === kit || !SETS[id]) return; kit = id; for (let k = 0; k < 16; k++) glow(k); if (stack) { paintAll(stack.image.data as Uint8Array<ArrayBuffer>); stack.needsUpdate = true; } }
/** one ball: which it is, and (on a table nobody plays on) where it lies */
export function ballShape(id: number, r: number, at = new THREE.Vector3()): THREE.BufferGeometry { const g = new THREE.SphereGeometry(r, 64, 44), n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([id, at.x, at.y, at.z], i * 4); g.setAttribute('aBall', new THREE.BufferAttribute(a, 4)); return g; }
const skins = new Map<TableLight, THREE.Material>();
export function ballSkin(light: TableLight, live: boolean): THREE.Material {
  let m = skins.get(light); if (m) return m; const a = attribute('aBall', 'vec4') as any, k = a.x.add(0.5).toInt(), me = live ? (ballSpots as any).element(k).xyz : a.yzw; m = light.finish({ colour: (tex(faces(), uv()) as any).depth(k).rgb, rough: 0.018, f0: 0.05, normal: normalize(light.here(positionWorld).sub(me)), self: me }); skins.set(light, m); return m;
}

export class BallView {
  readonly mesh: THREE.Mesh; private spin = new THREE.Vector3(); private dq = new THREE.Quaternion(); private at: THREE.Vector4;
  constructor(readonly id: number, private table: TableShape, scene: THREE.Object3D, light: TableLight) {
    this.at = ballAt[id]; glow(id);
    this.mesh = new THREE.Mesh(ballShape(id, table.R), ballSkin(light, true));
    this.mesh.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)); this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  /** The light has to know where it is: call once a frame, after it was moved. */
  tell(): void { const p = this.mesh.position; this.at.set(p.x, p.y, p.z, this.mesh.visible ? 1 : 0); }
  place(x: number, y: number, z = 0): void { this.mesh.visible = true; this.mesh.position.set(x, z + this.table.R, -y); }
  hide(): void { this.mesh.visible = false; }
  /** Turn by the real spin over `s` seconds, `from` seconds into a piece of path. */
  turn(p: PathPiece, from: number, s: number): void {
    const mid = from + s / 2, x = p.wx + p.wax * mid, y = p.wy + p.way * mid, z = p.wz + p.waz * mid, w = Math.sqrt(x * x + y * y + z * z); if (w * s < 1e-7) return;
    this.dq.setFromAxisAngle(this.spin.set(x / w, z / w, -y / w), w * s); this.mesh.quaternion.premultiply(this.dq).normalize();
  }
}

/** A cue's length of wood drawn once: blue tip, white ferrule, maple shaft, ebony points with veneers, a linen wrap, ringwork. Runs tip to butt from left to right. */
interface Cue { shaft: string; butt: string; grain: string; vein: string; edge: string; wrap: string; thread: string; metal: string; pinstripe?: string; fans?: boolean }
const CUES: Record<string, Cue> = {
  house: { shaft: '#dcb981', butt: '#1c0f0b', grain: '110,58,36', vein: '#8e1f22', edge: '#f1e7d0', wrap: '#23262c', thread: '214,214,206', metal: '#d9dde0' },
  lantern: { shaft: '#e2c793', butt: '#0d2150', grain: '70,110,200', vein: '#d4a640', edge: '#f3e3b4', wrap: '#0a1734', thread: '96,130,205', metal: '#e6bd5a', fans: true },
  rosewood: { shaft: '#e0bf8b', butt: '#5b1a16', grain: '30,6,6', vein: '#efe8d8', edge: '#c9a86a', wrap: '#2a120c', thread: '90,48,34', metal: '#d9dde0' },
  conservatory: { shaft: '#e0c08a', butt: '#123d2b', grain: '60,130,90', vein: '#c99b45', edge: '#efe0b8', wrap: '#0d2219', thread: '120,160,130', metal: '#d8a84c', fans: true },
  chrome: { shaft: '#e9d8b4', butt: '#23272d', grain: '120,130,145', vein: '#d3281f', edge: '#e9edf0', wrap: '#101317', thread: '150,158,168', metal: '#f0f3f5', pinstripe: '#d3281f' },
  deacon: { shaft: '#33281f', butt: '#0b0a0a', grain: '60,48,34', vein: '#e3b64f', edge: '#7a5a1e', wrap: '#050505', thread: '70,62,48', metal: '#e3b64f', pinstripe: '#e3b64f' },
};
function cueWood(k0: Cue): THREE.Texture {
  const W = 4096, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, X = (m: number): number => (m / 1.47) * W, bar = (a: number, b: number, col: string): void => { g.fillStyle = col; g.fillRect(X(a), 0, X(b) - X(a) + 1, H); };
  bar(0, 1.47, k0.shaft); for (let i = 0; i < 1500; i++) { const x = Math.random() * W, l = 60 + Math.random() * 420; g.fillStyle = Math.random() < 0.65 ? `rgba(120,74,30,${0.04 + Math.random() * 0.12})` : `rgba(255,232,186,${0.05 + Math.random() * 0.12})`; g.fillRect(x, Math.random() * H, l, 1 + Math.random() * 1.6); }
  const dark = (a: number, b: number): void => { bar(a, b, k0.butt); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${k0.grain},${0.08 + Math.random() * 0.2})`; g.fillRect(X(a) + Math.random() * (X(b) - X(a)), Math.random() * H, 30 + Math.random() * 160, 1); } };
  for (let k = 0; k < 4; k++) for (const [grow, col] of [[11, k0.edge], [7, k0.vein], [0, k0.butt]] as const) { const y = (k + 0.5) * (H / 4); g.fillStyle = col; g.beginPath(); g.moveTo(X(0.80) - grow * 5, y); g.lineTo(X(0.985), y - 30 - grow * 0.6); g.lineTo(X(0.985), y + 30 + grow * 0.6); g.fill(); } // four points spliced into the forearm
  const ring = (a: number, w = 0.012): void => { bar(a, a + w, '#0d0b0a'); bar(a + w * 0.2, a + w * 0.34, k0.metal); bar(a + w * 0.66, a + w * 0.8, k0.metal); g.fillStyle = '#efe6d2'; for (let k = 0; k < 16; k++) g.fillRect(X(a + w * 0.42), k * 16 + 3, X(w * 0.16), 9); };
  dark(1.0, 1.006); bar(1.006, 1.3, k0.wrap); for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.4 ? `rgba(${k0.thread},.6)` : 'rgba(10,10,14,.5)'; g.fillRect(X(1.006) + Math.random() * X(0.294), Math.random() * H, 1.6, 5 + Math.random() * 9); } dark(1.3, 1.45); for (let k = 0; k < 4; k++) { const y = (k + 0.5) * (H / 4); if (k0.fans) { for (let f = -3; f <= 3; f++) { g.strokeStyle = f % 2 ? k0.edge : k0.vein; g.lineWidth = 5; g.beginPath(); g.moveTo(X(1.32), y); g.lineTo(X(1.425), y + f * 8); g.stroke(); } continue; } g.fillStyle = k0.edge; g.beginPath(); g.ellipse(X(1.375), y, 70, 13, 0, 0, 7); g.fill(); g.fillStyle = k0.vein; g.beginPath(); g.ellipse(X(1.375), y, 56, 8, 0, 0, 7); g.fill(); } if (k0.pinstripe) { g.fillStyle = k0.pinstripe; for (let k = 0; k < 4; k++) { g.fillRect(X(0.755), k * (H / 4) - 1, X(0.232), 3); g.fillRect(X(1.315), k * (H / 4) - 1, X(0.122), 3); } }
  ring(0.738); ring(0.99); ring(1.3); ring(1.44); bar(1.455, 1.47, '#0a0a0a'); bar(0.0098, 0.034, '#f3eee0'); bar(0.0085, 0.0099, '#1a1410'); bar(0, 0.0086, '#2f6fb4'); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const woods = new Map<string, THREE.Texture>(), wood = (id: string): THREE.Texture => { const k = id in CUES ? id : 'house'; let t = woods.get(k); if (!t) woods.set(k, (t = cueWood(CUES[k]))); return t; };
export interface CueView extends THREE.Group { /** Change which cue it is. */ dress(id: string): void }
/** The cue. Its tip is at the origin and it lies back along −x. */
export function buildCue(light: TableLight, id = 'house'): CueView {
  const at = (d: number): number => 0.0062 + (0.0145 - 0.0062) * Math.pow(Math.max(0, d) / 1.47, 1.25), n = 60, p: THREE.Vector2[] = [new THREE.Vector2(0, 0), new THREE.Vector2(0.004, 0.0004), new THREE.Vector2(0.0058, 0.0022)]; for (let i = 0; i <= n; i++) { const d = 0.004 + (1.462 * i) / n; p.push(new THREE.Vector2(at(d), d)); } p.push(new THREE.Vector2(0.012, 1.47), new THREE.Vector2(0, 1.47));
  const geo = new THREE.LatheGeometry(p, 32), P = geo.attributes.position, U = geo.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, P.getY(i) / 1.47, U.getX(i)); geo.rotateZ(Math.PI / 2);
  const skin = tex(wood(id), uv()) as any; const m = new THREE.Mesh(geo, light.finish({ colour: skin.rgb, rough: 0.14, shadow: false })); m.frustumCulled = false; const g = new THREE.Group() as CueView; g.add(m); let on = id; g.dress = (next) => { if (next !== on) { on = next; skin.value = wood(next); } }; return g;
}

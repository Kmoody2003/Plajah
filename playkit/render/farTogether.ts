// playkit/render/farTogether.ts
//
// Fixed scenery that is far away is drawn together. A park a kilometre off is hundreds of benches, rails and lamp posts, each with a draw of its own, and
// each draw costs the game thread the same whether it fills the picture or three points of it.
//
// The world is cut into squares. What stands still in a square is copied into one shape (a `Page`): every point carries its place, its direction, a tint and
// the number of its material, and a small picture (the palette) holds what each material looks like now: colour, roughness, metal, glow. A picture on a
// material becomes its average, which is what is left of it at that distance; `near` and `nearPictures` say from how far on that holds.
//
// The things themselves stay as they are and are only passed over, for the one given camera: shadows, reflections and rays still meet the originals. What
// is hidden, moved or painted anew leaves the page and draws itself again. Nothing is passed over before the page's own shader has really been drawn.
// WebGPU only (the palette is read by a node material).
import * as THREE from 'three/webgpu';
import { attribute, float, ivec2, texture, textureLoad, uv, varying, vec4 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** what a material amounts to from far away */
export interface FarLook {
  /** colour, roughness, glow, metal as they are now; false while it cannot tell yet (a picture that has not arrived). Asked every frame */
  now(to: FarColours): boolean;
  /** light and dark by place, in the world: a factor for r, g, b */
  shade?(x: number, y: number, z: number, ny: number, to: number[]): void;
  /** materials with a different word here do not share a page: `dress` can treat them differently */
  kind?: string;
  /** it has pictures: only joined from `nearPictures` on */
  pictures?: boolean;
}
export interface FarColours { r: number; g: number; b: number; rough: number; er: number; eg: number; eb: number; metal: number }
export type Average = (t: THREE.Texture) => ArrayLike<number> | null;

export interface FarTogetherOptions {
  scene: THREE.Object3D; camera: THREE.PerspectiveCamera;
  /** everything under these may be joined, except what moves, bends or is seen through */
  roots: () => readonly THREE.Object3D[];
  on: () => boolean;
  /** the average of a picture in linear light, or null while it is not known */
  average: Average;
  /** a material this file does not know; null: it cannot be joined */
  look?: (m: THREE.Material) => FarLook | null;
  /** a page's material before its first use */
  dress?: (m: THREE.MeshStandardNodeMaterial, kind: string) => void;
  /** is this thing, which is in the picture's field, not to be seen for another reason (hiddenBehind.ts)? A page with nothing else on it is not drawn */
  hidden?: (m: THREE.Mesh) => boolean;
  /** resolves when an object with this material has really been drawn */
  drawn?: (m: THREE.Material) => Promise<boolean>;
  /** metres from which things without pictures, and with them, are joined; how far off squares are still made; a square's side */
  near?: number; nearPictures?: number; reach?: number; cell?: number;
  /** more triangles than this, or a wider reach than this (metres): it keeps its own draw. (What is wider than a square goes with others of its size) */
  most?: number; widest?: number;
  /** megabytes all pages together may hold */
  room?: number;
}

const WIDE = 1024, ROWS = 3, BRIGHT = 1.5, plainRender = THREE.Object3D.prototype.onBeforeRender, plainAfter = THREE.Object3D.prototype.onAfterRender;
interface Thing { mesh: THREE.Mesh; look: FarLook; kind: string; slot: number; copies: number; verts: number; tris: number; x: number; y: number; z: number; r: number; near: number; vert: number; page: Page | null; /** its triangles are in the page's list */ in: boolean; want: boolean; dead: boolean; geometry: THREE.BufferGeometry; material: THREE.Material; made: number; tinted: number; count: number; place: Float64Array }
interface Page { mesh: THREE.Mesh; things: Thing[]; ready: { yes: boolean }; dirty: boolean; drawn: number; /** something on it can be seen, and which it was last time */ seen: boolean; last: number; bytes: number; cell: Cell; kind: string }
interface Cell { x: number; z: number; r: number; y: number; loose: Map<string, Thing[]> }
type Held = THREE.Object3D & { __farThing?: Thing; __farPage?: Page };

let live: FarTogether | null = null;
function install(): void {
  const proto = THREE.Frustum.prototype as unknown as { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean; __playkitFar?: boolean }; if (proto.__playkitFar) return; proto.__playkitFar = true;
  const stock = proto.intersectsObject;
  proto.intersectsObject = function (this: THREE.Frustum, o: Held, c?: THREE.Camera): boolean {
    const t = o.__farThing; if (t !== undefined) { if (t.in && live !== null && c === live.camera && t.page!.ready.yes) return false; }
    else if (o.__farPage !== undefined && (live === null || c !== live.camera || !o.__farPage.seen)) return false;
    return stock.call(this, o, c);
  };
}

const PICTURES = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap'];
/** three's own materials without a shader of their own */
export function plainLook(m: THREE.Material, average: Average): FarLook | null {
  const s = m as THREE.MeshStandardMaterial, basic = m.type === 'MeshBasicMaterial'; if (!basic && m.type !== 'MeshStandardMaterial') return null;
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || s.flatShading) return null;
  let pictures = false; for (const [k, v] of Object.entries(m)) if ((v as THREE.Texture | null)?.isTexture) { const t = v as THREE.Texture; if (k === 'envMap') continue; if (!PICTURES.includes(k) || (k !== 'bumpMap' && t.wrapS !== THREE.RepeatWrapping)) return null; pictures = true; }      // (a picture that does not repeat has its own place for everything: its average says nothing)
  return { pictures, kind: basic ? 'unlit' : 'plain', now(to) {
    const c = s.map ? average(s.map) : null; if (s.map && !c) return false; const r = s.color.r * (c ? c[0] : 1), g = s.color.g * (c ? c[1] : 1), b = s.color.b * (c ? c[2] : 1);
    if (basic) { to.r = to.g = to.b = 0; to.rough = to.metal = 1; to.er = r; to.eg = g; to.eb = b; return true; }                  // not lit: all of it is glow
    const q = s.roughnessMap ? average(s.roughnessMap) : null, w = s.metalnessMap ? average(s.metalnessMap) : null; if ((s.roughnessMap && !q) || (s.metalnessMap && !w)) return false;
    const e = s.emissiveIntensity; to.r = r; to.g = g; to.b = b; to.rough = s.roughness * (q ? q[1] : 1); to.metal = s.metalness * (w ? w[2] : 1); to.er = s.emissive.r * e; to.eg = s.emissive.g * e; to.eb = s.emissive.b * e; return true;
  } };
}

/** reads a picture's average off the graphics card: its smallest copy. Works where the page no longer has the picture, and for packed ones. Not to be called while a frame is being drawn */
export function cardAverage(rendererIn: object): Average {
  const r = rendererIn as N, known = new WeakMap<THREE.Texture, Float32Array | null>();
  const tries = new WeakMap<THREE.Texture, { n: number; next: number }>();
  let quad: N = null, rt: THREE.RenderTarget, node: N, busy = false;
  return (t) => {
    const had = known.get(t); if (had !== undefined) return had;
    const tr = tries.get(t); if (tr && performance.now() < tr.next) return null;
    if (busy) return null;                                                       // serialize 1x1 readbacks so one shared RT is never overwritten in flight or stalled 4x/frame
    const img = t.image as { width?: number } | undefined;
    if (!img?.width || (!t.generateMipmaps && !(t.mipmaps && t.mipmaps.length > 1))) return null;
    if (!quad) { rt = new THREE.RenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false }); node = texture(t, uv()).level(float(20)); const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false } as never); m.colorNode = vec4(node.rgb, 1); quad = new (THREE as N).QuadMesh(m); quad.name = 'far average'; }
    busy = true; known.set(t, null); node.value = t; const was = r.getRenderTarget(), mrt = r.getMRT();
    const retryOrZero = (): void => {
      busy = false;
      const n = (tr?.n ?? 0) + 1;
      if (n >= 3) known.set(t, Float32Array.of(0, 0, 0));
      else { known.delete(t); tries.set(t, { n, next: performance.now() + 2000 }); }
    };
    try {
      r.setMRT(null); r.setRenderTarget(rt); quad.render(r);
      void (r.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1) as Promise<Float32Array>).then((p) => {
        if (p[0] + p[1] + p[2] > 0) { busy = false; known.set(t, Float32Array.of(p[0], p[1], p[2])); }
        else retryOrZero();
      }, retryOrZero);
    } catch { retryOrZero(); }
    finally { r.setRenderTarget(was); r.setMRT(mrt); }
    return null;
  };
}

const M = new THREE.Matrix4(), NM = new THREE.Matrix3(), V = new THREE.Vector3(), S = new THREE.Sphere(), B = new THREE.Box3(), F = new THREE.Frustum();
const root8 = (v: number): number => Math.round(Math.sqrt(Math.max(0, Math.min(1, v / BRIGHT))) * 255);

/** call update() once a frame, when the camera has its place, and work() with what milliseconds there are to spare */
export class FarTogether {
  enabled = true;
  readonly camera: THREE.PerspectiveCamera;
  readonly group = new THREE.Group();
  /** joined: things passed over now (in the picture or not); drawn: pages drawn for them; mb: megabytes held */
  readonly stats = { things: 0, joined: 0, pages: 0, drawn: 0, mb: 0, triangles: 0, fills: 0, left: 0, ms: 0 };
  readonly pages: Page[] = [];
  private readonly o: Required<Omit<FarTogetherOptions, 'look' | 'dress' | 'drawn' | 'hidden'>> & FarTogetherOptions;
  private readonly known = new WeakSet<THREE.Object3D>(); private readonly cells = new Map<string, Cell>();
  private readonly slots = new Map<THREE.Material, { look: FarLook; at: number; ok: boolean }>(); private readonly data = new Float32Array(WIDE * ROWS * 4); readonly palette: THREE.DataTexture;
  private readonly kinds = new Map<string, { material: THREE.MeshStandardNodeMaterial; ready: { yes: boolean } }>(); private readonly c: FarColours = { r: 0, g: 0, b: 0, rough: 1, er: 0, eg: 0, eb: 0, metal: 0 };
  private job: Generator<void, void> | null = null; private scanAt = 0; private fullTill = 0;
  constructor(o: FarTogetherOptions) {
    this.o = { near: 500, nearPictures: 900, reach: 2600, cell: 600, most: 12000, widest: 2500, room: 110, ...o }; this.camera = o.camera; this.group.name = 'far together'; this.group.matrixAutoUpdate = false; o.scene.add(this.group);
    this.palette = new THREE.DataTexture(this.data, WIDE, ROWS, THREE.RGBAFormat, THREE.FloatType); this.palette.name = 'far palette'; this.palette.needsUpdate = true; install();
  }

  // ── what can be joined ──
  private lookOf(m: THREE.Material): { look: FarLook; at: number; ok: boolean } | null {
    const had = this.slots.get(m); if (had) return had; if (this.slots.size >= WIDE) return null; const look = this.o.look?.(m) ?? plainLook(m, this.o.average); if (!look) return null;
    const s = { look, at: this.slots.size, ok: false }; this.slots.set(m, s); s.ok = this.paint(s); return s;
  }
  private fits(mesh: THREE.Mesh): Thing | null {
    const m = mesh.material as THREE.MeshStandardMaterial, g = mesh.geometry, i = mesh as THREE.InstancedMesh, u = mesh.userData;
    if (!m || Array.isArray(m) || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh || (mesh as unknown as THREE.BatchedMesh).isBatchedMesh || mesh.layers.mask !== 1 || u.noJoin || mesh.renderOrder) return null;
    if (m.transparent || m.wireframe || m.alphaTest > 0 || m.alphaHash || m.side === THREE.BackSide || !m.depthTest || !m.depthWrite || !m.colorWrite || m.stencilWrite || !m.fog || !m.toneMapped || m.blending !== THREE.NormalBlending || !m.visible) return null;
    if (mesh.onBeforeRender !== plainRender || mesh.onAfterRender !== plainAfter || mesh.morphTargetInfluences?.length || (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || g.drawRange.start !== 0 || g.drawRange.count !== Infinity || g.indirect) return null;
    const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, held = (a?: THREE.BufferAttribute | null): boolean => !!a && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array.length >= a.count * a.itemSize;
    if (!held(p) || !held(n) || (g.index && !held(g.index)) || (m.vertexColors && !held(g.attributes.color as THREE.BufferAttribute)) || (i.isInstancedMesh && (!held(i.instanceMatrix) || i.instanceMatrix.usage !== THREE.StaticDrawUsage || i.morphTexture))) return null;
    const copies = i.isInstancedMesh ? i.count : 1, tris = (g.index ? g.index.count : p.count) / 3 * copies; if (!copies || !tris || tris > this.o.most) return null; const slot = this.lookOf(m); if (!slot) return null;
    if (!g.boundingSphere) g.computeBoundingSphere(); B.makeEmpty();
    if (i.isInstancedMesh) { for (let k = 0; k < copies; k++) { i.getMatrixAt(k, M); S.copy(g.boundingSphere!).applyMatrix4(M.premultiply(mesh.matrixWorld)); if (S.radius > 0) { B.expandByPoint(V.copy(S.center).addScalar(S.radius)); B.expandByPoint(V.copy(S.center).addScalar(-S.radius)); } } B.getBoundingSphere(S); } else S.copy(g.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    if (!(S.radius < this.o.widest) || !Number.isFinite(S.center.x + S.center.y + S.center.z)) return null; const e = mesh.matrixWorld.elements;
    return { mesh, look: slot.look, kind: `${slot.look.kind ?? 'plain'}|${m.side}|${m.isMeshStandardMaterial ? m.envMapIntensity : 1}|${m.polygonOffset ? m.polygonOffsetFactor + '|' + m.polygonOffsetUnits : ''}`, slot: slot.at, copies, verts: p.count * copies, tris, x: S.center.x, y: S.center.y, z: S.center.z, r: S.radius, near: slot.look.pictures ? this.o.nearPictures : this.o.near, vert: 0, page: null, in: false, want: false, dead: false, geometry: g, material: m, made: i.isInstancedMesh ? i.instanceMatrix.version : 0, tinted: i.instanceColor?.version ?? 0, count: copies, place: Float64Array.from(e) };
  }
  private *scan(): Generator<void, void> {
    const stack: THREE.Object3D[] = [...this.o.roots()]; let n = 0, added = 0;
    while (stack.length) {
      const x = stack.pop()!; if (x.userData.dynamicInstanced) continue; for (const c of x.children) stack.push(c); if ((++n & 63) === 0) yield;
      const m = x as THREE.Mesh; if (!m.isMesh || this.known.has(m)) continue; this.known.add(m); const t = this.fits(m); if (!t) { this.stats.left++; continue; }
      (m as Held).__farThing = t; this.stats.things++; const s = this.o.cell * (t.r > this.o.cell * 0.75 ? 8 : 1), cx = Math.floor(t.x / s), cz = Math.floor(t.z / s), k = s + ':' + cx + ',' + cz; let c = this.cells.get(k); if (!c) this.cells.set(k, c = { x: (cx + 0.5) * s, z: (cz + 0.5) * s, y: t.y, r: s * 0.71, loose: new Map() });
      const l = c.loose.get(t.kind); if (l) l.push(t); else c.loose.set(t.kind, [t]); if ((++added & 15) === 0) yield;
    }
  }

  // ── pages ──
  private kindOf(kind: string): { material: THREE.MeshStandardNodeMaterial; ready: { yes: boolean } } {
    let k = this.kinds.get(kind); if (k) return k; const [word, side, env, lift, units] = kind.split('|'), m = new THREE.MeshStandardNodeMaterial({ name: 'far together ' + word }); m.side = +side as THREE.Side; m.envMapIntensity = +env; if (lift) { m.polygonOffset = true; m.polygonOffsetFactor = +lift; m.polygonOffsetUnits = +units; }
    const tint: N = attribute('farTint', 'vec4'), at: N = tint.w.mul(255).round().add((attribute('farMore', 'float') as N).mul(256)).toInt(), row = (y: number): N => varying(textureLoad(this.palette, ivec2(at, y)) as N);
    const a: N = row(0), b: N = row(1), t: N = varying(tint.xyz.mul(tint.xyz).mul(BRIGHT));
    m.colorNode = a.rgb.mul(t); m.roughnessNode = a.a; m.metalnessNode = b.a; m.emissiveNode = word === 'unlit' ? b.rgb.mul(t) : b.rgb; this.o.dress?.(m, word);
    const ready = { yes: !this.o.drawn }; k = { material: m, ready }; this.kinds.set(kind, k); const ask = (): void => { void this.o.drawn!(m).then((ok) => { if (ok) ready.yes = true; else setTimeout(ask, 1000); }); }; if (this.o.drawn) ask(); return k;
  }
  /** the square most worth joining now */
  private next(): { cell: Cell; kind: string; things: Thing[] } | null {
    const e = this.camera.position; let best = null, most = 2;
    for (const cell of this.cells.values()) {
      if (Math.hypot(cell.x - e.x, cell.z - e.z) - cell.r > this.o.reach) continue;
      for (const [kind, things] of cell.loose) { let n = 0; for (const t of things) if (!t.dead && this.slotOk(t) && t.mesh.visible && this.away(t) > t.near) n++; if (n > most) { most = n; best = { cell, kind, things }; } }
    }
    return best;
  }
  private slotOk(t: Thing): boolean { return this.slots.get(t.material)?.ok === true; }
  private away(t: Thing): number { const e = this.camera.position; return Math.hypot(t.x - e.x, t.y - e.y, t.z - e.z) - t.r; }
  /** gives back the page farthest behind; false where all of them are still within reach */
  private leave(): boolean {
    const e = this.camera.position; let far = this.o.reach + 200, at = -1; this.pages.forEach((p, i) => { const b = p.mesh.geometry.boundingSphere!, d = b.center.distanceTo(e) - b.radius; if (d > far) { far = d; at = i; } }); if (at < 0) return false;
    const p = this.pages.splice(at, 1)[0], back = p.things.filter((t) => !t.dead), l = p.cell.loose.get(p.kind); for (const t of p.things) { t.page = null; t.in = t.want = false; } if (l) l.push(...back); else p.cell.loose.set(p.kind, back);
    p.mesh.removeFromParent(); p.mesh.geometry.dispose(); this.stats.mb -= p.bytes / 1e6; return true;
  }
  private *build(cell: Cell, kind: string, all: Thing[]): Generator<void, void> {
    const take: Thing[] = [], rest: Thing[] = []; let verts = 0, tris = 0; for (const t of all) { if (t.dead || !this.stands(t.mesh) || this.changed(t)) { t.dead = true; continue; } if (this.slotOk(t) && verts + t.verts < 600_000) { take.push(t); t.vert = verts; verts += t.verts; tris += t.tris; } else rest.push(t); }
    if (rest.length) cell.loose.set(kind, rest); else cell.loose.delete(kind); if (take.length < 2) return; const bytes = verts * 24 + tris * 12; 
    while (this.stats.mb + bytes / 1e6 > this.o.room) if (!this.leave()) { this.fullTill = performance.now() + 5000; cell.loose.set(kind, [...take, ...cell.loose.get(kind) ?? []]); return; }
    const pos = new Float32Array(verts * 3), nor = new Int8Array(verts * 4), tint = new Uint8Array(verts * 4), more = new Float32Array(verts), f = [1, 1, 1]; let work = 0; B.makeEmpty(); const box = new THREE.Box3();
    for (const t of take) {
      const g = t.geometry, i = t.mesh as THREE.InstancedMesh, p = g.attributes.position, n = g.attributes.normal, vc = (t.material as THREE.MeshStandardMaterial).vertexColors ? g.attributes.color : null, each = p.count; let v = t.vert, fit = true;
      for (let k = 0; k < t.copies; k++) {
        if (i.isInstancedMesh) { i.getMatrixAt(k, M); M.premultiply(t.mesh.matrixWorld); } else M.copy(t.mesh.matrixWorld); NM.getNormalMatrix(M); const e = [...M.elements], q = [...NM.elements], ic = i.instanceColor, r = ic ? ic.getX(k) : 1, gr = ic ? ic.getY(k) : 1, b = ic ? ic.getZ(k) : 1;
        for (let j = 0; j < each; j++, v++) {
          if (++work % 1000 === 0) yield; const x = p.getX(j), y = p.getY(j), z = p.getZ(j), a = v * 3, o = v * 4, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14]; pos[a] = X; pos[a + 1] = Y; pos[a + 2] = Z;
          const nx = n.getX(j), ny = n.getY(j), nz = n.getZ(j), A = q[0] * nx + q[3] * ny + q[6] * nz, C = q[1] * nx + q[4] * ny + q[7] * nz, D = q[2] * nx + q[5] * ny + q[8] * nz, l = Math.sqrt(A * A + C * C + D * D) || 1; nor[o] = Math.round(A / l * 127); nor[o + 1] = Math.round(C / l * 127); nor[o + 2] = Math.round(D / l * 127);
          f[0] = f[1] = f[2] = 1; t.look.shade?.(X, Y, Z, C / l, f); const R = f[0] * r * (vc ? vc.getX(j) : 1), G = f[1] * gr * (vc ? vc.getY(j) : 1), H = f[2] * b * (vc ? vc.getZ(j) : 1); if (R > BRIGHT || G > BRIGHT || H > BRIGHT) fit = false;
          tint[o] = root8(R); tint[o + 1] = root8(G); tint[o + 2] = root8(H); tint[o + 3] = t.slot & 255; more[v] = t.slot >> 8;
        }
      }
      if (!fit || this.changed(t)) t.dead = true; box.expandByPoint(V.set(t.x - t.r, t.y - t.r, t.z - t.r)); box.expandByPoint(V.set(t.x + t.r, t.y + t.r, t.z + t.r));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('farTint', new THREE.BufferAttribute(tint, 4, true)); g.setAttribute('farMore', new THREE.BufferAttribute(more, 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(tris * 3), 1)); g.setDrawRange(0, 0); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const k = this.kindOf(kind), mesh = new THREE.Mesh(g, k.material); mesh.name = 'far together'; mesh.matrixAutoUpdate = false; mesh.castShadow = mesh.receiveShadow = false; mesh.raycast = () => undefined; mesh.userData.noCull = true;
    const page: Page = { mesh, things: take, ready: k.ready, dirty: true, drawn: 0, seen: false, last: 0, bytes, cell, kind }; (mesh as Held).__farPage = page; for (const t of take) t.page = page; this.pages.push(page); this.stats.mb += bytes / 1e6; this.group.add(mesh);
  }
  /** looks for new things and makes pages, for about `ms` milliseconds. `look`: seconds until it looks through the roots again */
  work(ms: number, look = 5): void {
    const end = performance.now() + ms; if (!this.enabled || !this.o.on()) return;
    while (performance.now() < end) {
      if (!this.job) { const n = performance.now() < this.fullTill ? null : this.next(); if (n) this.job = this.build(n.cell, n.kind, n.things); else if (performance.now() > this.scanAt) { this.scanAt = performance.now() + look * 1000; this.job = this.scan(); } else return; }
      if (this.job.next().done) this.job = null;
    }
  }

  // ── every frame ──
  private paint(s: { look: FarLook; at: number }): boolean {
    const c = this.c; if (!s.look.now(c)) return false; const d = this.data, a = s.at * 4, b = (WIDE + s.at) * 4; let new_ = false; const put = (i: number, v: number): void => { const f = Math.fround(v); if (d[i] !== f) { d[i] = f; new_ = true; } };
    put(a, c.r); put(a + 1, c.g); put(a + 2, c.b); put(a + 3, c.rough); put(b, c.er); put(b + 1, c.eg); put(b + 2, c.eb); put(b + 3, c.metal); if (new_) this.palette.needsUpdate = true; return true;
  }
  private changed(t: Thing): boolean {
    const m = t.mesh as THREE.InstancedMesh, e = m.matrixWorld.elements, w = t.place; if (m.material !== t.material || m.geometry !== t.geometry || (m.isInstancedMesh && (m.instanceMatrix.version !== t.made || m.count !== t.count || (m.instanceColor?.version ?? 0) !== t.tinted))) return true;
    for (let i = 0; i < 16; i++) if (e[i] !== w[i]) return true; return false;
  }
  private stands(o: THREE.Object3D | null): boolean { while (o && o !== this.o.scene) o = o.parent; return o !== null; }
  private shown(o: THREE.Object3D | null): boolean { for (; o; o = o.parent) { if (!o.visible) return false; if (o === this.o.scene) return true; } return false; }
  update(): void {
    const t0 = performance.now(), on = this.enabled && this.o.on(); if (!on) { if (live === this) live = null; this.stats.joined = this.stats.drawn = 0; return; } live = this;
    for (const s of this.slots.values()) s.ok = this.paint(s) || s.ok; const cam = this.camera; F.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); let joined = 0, drawn = 0, tris = 0, fills = 0;
    // things in most frames of a race: a few hundred per square in the picture
    for (const p of this.pages) {
      if (!F.intersectsSphere(p.mesh.geometry.boundingSphere!)) continue;
      for (const t of p.things) {
        let want = false; const back = t.want ? 0 : 40;
        if (!t.dead && this.away(t) > t.near + back) { S.center.set(t.x, t.y, t.z); S.radius = t.r; if (this.changed(t)) t.dead = true; else want = !this.shown(t.mesh.parent) || !t.material.visible ? false : t.mesh.visible || (t.want && !F.intersectsSphere(S)); }     // out of the picture its own `visible` says nothing: games switch it off there
        if (want !== t.want) t.want = want; if (want !== t.in) p.dirty = true;
      }
      if (p.dirty && fills < 3) { this.fill(p); fills++; }
      p.seen = p.drawn > 0 && this.sighted(p); if (p.seen) { drawn++; tris += p.drawn; } if (p.drawn && p.ready.yes) for (const t of p.things) if (t.in) joined++;
    }
    this.stats.joined = joined; this.stats.drawn = drawn; this.stats.triangles = tris; this.stats.pages = this.pages.length; this.stats.fills += fills; this.stats.ms = performance.now() - t0;
  }
  private sighted(p: Page): boolean {
    for (let i = 0, n = p.things.length; i < n; i++) { const k = (p.last + i) % n, t = p.things[k]; if (!t.in) continue; S.center.set(t.x, t.y, t.z); S.radius = t.r; if (F.intersectsSphere(S) && !this.o.hidden?.(t.mesh)) { p.last = k; return true; } }
    return false;
  }
  /** the list of what the page draws now: what is on it is passed over, and nothing else is */
  private fill(p: Page): void {
    const index = p.mesh.geometry.index!, to = index.array as Uint32Array; let q = 0;
    for (const t of p.things) {
      t.in = t.want && !t.dead; if (!t.in) continue; const ix = t.geometry.index?.array, each = t.geometry.attributes.position.count, n = ix ? t.geometry.index!.count : each, i = t.mesh as THREE.InstancedMesh, turned = t.mesh.matrixWorld.determinant() < 0;
      for (let k = 0; k < t.copies; k++) { const from = t.vert + k * each; let flip = turned; if (i.isInstancedMesh) { i.getMatrixAt(k, M); if (M.determinant() < 0) flip = !flip; }
        if (flip) for (let j = 0; j < n; j += 3) { to[q++] = from + (ix ? ix[j] : j); to[q++] = from + (ix ? ix[j + 2] : j + 2); to[q++] = from + (ix ? ix[j + 1] : j + 1); } else if (ix) for (let j = 0; j < n; j++) to[q++] = from + ix[j]; else for (let j = 0; j < n; j++) to[q++] = from + j; }
    }
    p.dirty = false; p.drawn = q / 3; p.mesh.geometry.setDrawRange(0, q); index.clearUpdateRanges(); if (q) { index.addUpdateRange(0, q); index.needsUpdate = true; }
  }
  dispose(): void { if (live === this) live = null; for (const c of this.pages) { for (const t of c.things) delete (t.mesh as Held).__farThing; c.mesh.geometry.dispose(); } for (const c of this.cells.values()) for (const l of c.loose.values()) for (const t of l) delete (t.mesh as Held).__farThing; for (const k of this.kinds.values()) k.material.dispose(); this.group.removeFromParent(); this.palette.dispose(); this.pages.length = 0; }
}
